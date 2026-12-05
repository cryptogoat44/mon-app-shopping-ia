// Serveur HTTP du service vidéo : POST /frames, et le relais vers le lecteur
// de l'app (voie B, build 7) POST /media et GET /media/:token, avec le secret ;
// GET /health sans secret. Contrat : contract.js et README.md.
import http from "node:http";
import { finished } from "node:stream/promises";
import { createAuthorizer } from "./config.js";
import { LIMITS, WorkerError } from "./contract.js";
import { extractFrames } from "./job.js";
import { Limiter } from "./limiter.js";
import { createLogger, durationBucket } from "./log.js";
import { fetchInstagramMedia, fetchTiktokMedia, MediaStore, mediaBody, mediaKey, TIKTOK_POST } from "./media.js";
import { serveRange } from "./rangeServe.js";
import { childEnvironment } from "./run.js";
import { acceptedVideoUrl } from "./urls.js";

const JSON_TYPE = /^application\/json\s*(?:;.*)?$/i;

/**
 * @typedef {object} WorkerOptions
 * @property {string | null} secret Secret valide (config.js) ; null : tout est refusé.
 * @property {{ ytDlp: string | null, ffmpeg: string | null }} [versions] Versions lues au démarrage.
 * @property {import("./log.js").Logger} [logger]
 * @property {Record<string, string>} [childEnv] Environnement des programmes.
 * @property {{ ytDlp: string, ffmpeg: string, tiktokPost?: { command: string, args: string[] } }} [tools] Noms des programmes (cherchés dans PATH) ; tiktokPost : le programme Python du relais (media.js).
 * @property {Partial<Pick<typeof LIMITS, "requestDeadlineMs" | "maxConcurrentJobs" | "maxQueuedJobs" | "maxQueueWaitMs" | "mediaDeadlineMs" | "maxConcurrentReads" | "readIdleMs" | "readDeadlineMs">>} [limits] Tests seulement.
 * @property {MediaStore} [store] Magasin du relais (tests seulement).
 * @property {boolean} [momentSharpSelection] Réglage MOMENT_SHARP_SELECTION (config.js) : règle v2 de l'image du moment ; faux par défaut.
 * @property {boolean} [momentCalmSelection] Réglage MOMENT_CALM_SELECTION (config.js) : avec la v2, règle v3 ; faux par défaut ici (config.js l'allume par défaut).
 * @property {boolean} [momentHighRes] Réglage MOMENT_HIGH_RES (config.js) : champ "maxEdge" lu ; faux par défaut.
 */

/**
 * @param {WorkerOptions} options
 */
export function createWorker(options) {
  const { secret, versions = { ytDlp: null, ffmpeg: null }, logger = createLogger(), childEnv = childEnvironment(process.env), tools = { ytDlp: "yt-dlp", ffmpeg: "ffmpeg" }, momentSharpSelection = false, momentCalmSelection = false, momentHighRes = false } = options;
  const limits = { ...LIMITS, ...options.limits };
  const authorize = createAuthorizer(secret);
  // Un seul limiteur pour /frames et /media : au plus 2 travaux à la fois,
  // donc au plus 2 processus yt-dlp en tout (chaque travail en lance un à la fois).
  const limiter = new Limiter({ maxActive: limits.maxConcurrentJobs, maxQueued: limits.maxQueuedJobs, maxWaitMs: limits.maxQueueWaitMs });
  const totals = { served: 0, failed: 0 };
  const store = options.store ?? new MediaStore();
  const tiktokPost = tools.tiktokPost ?? TIKTOK_POST;
  /** Travaux « média » en cours, par publication : une demande simultanée les rejoint. */
  /** @type {Map<string, Promise<import("./media.js").MediaGroup>>} */
  const inflight = new Map();
  let reading = 0;
  /** @type {Set<Promise<void>>} */
  const running = new Set();
  let shuttingDown = false;

  const server = http.createServer((request, response) => {
    // Une demande compte jusqu'à la fin de l'ENVOI de sa réponse, pas
    // seulement jusqu'à response.end() : quelques Mo d'images partent encore
    // après, et un arrêt propre (close) ne doit pas couper ce transfert.
    const task = route(request, response)
      .catch(() => {
        send(response, 500, { error: "unavailable" }, { close: true });
      })
      .then(() => finished(response).catch(() => undefined));
    running.add(task);
    task.finally(() => running.delete(task));
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = limits.requestDeadlineMs + 5_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;
  server.maxConnections = 64;

  /** @param {http.IncomingMessage} request @param {http.ServerResponse} response */
  async function route(request, response) {
    const path = (request.url ?? "/").split("?")[0];
    if (path === "/health") {
      if (request.method !== "GET" && request.method !== "HEAD") return send(response, 405, { error: "bad_request" }, { allow: "GET, HEAD", close: true });
      return health(request, response);
    }
    if (path === "/frames") {
      if (request.method !== "POST") return send(response, 405, { error: "bad_request" }, { allow: "POST", close: true });
      return frames(request, response);
    }
    if (path === "/media") {
      if (request.method !== "POST") return send(response, 405, { error: "bad_request" }, { allow: "POST", close: true });
      return media(request, response);
    }
    const read = /^\/media\/([0-9a-f]{32})$/.exec(path);
    if (read) {
      if (request.method !== "GET" && request.method !== "HEAD") return send(response, 405, { error: "bad_request" }, { allow: "GET, HEAD", close: true });
      return mediaRead(request, response, read[1]);
    }
    return send(response, 404, { error: "bad_request" }, { close: true });
  }

  /** @param {http.IncomingMessage} request @param {http.ServerResponse} response */
  function health(request, response) {
    request.resume();
    const ready = secret !== null && versions.ytDlp !== null && versions.ffmpeg !== null && !shuttingDown;
    send(response, ready ? 200 : 503, { status: ready ? "ok" : "unavailable", ytDlp: versions.ytDlp, ffmpeg: versions.ffmpeg }, { head: request.method === "HEAD" });
  }

  /** @param {http.IncomingMessage} request @param {http.ServerResponse} response */
  async function frames(request, response) {
    const startedAt = Date.now();
    const deadlineAt = startedAt + limits.requestDeadlineMs;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort("deadline"), limits.requestDeadlineMs);
    // La personne en face a raccroché : tout s'arrête (programmes compris).
    const onClose = () => {
      if (!response.writableFinished) controller.abort("client_gone");
    };
    response.on("close", onClose);
    /** @type {import("./job.js").JobStats} */
    const stats = { attempts: 0, ytDlpMs: 0, downloadMs: 0, downloadAttempts: 0, mediaKb: undefined, ffmpegMs: 0, mode: undefined, codec: undefined, candidates: undefined, frames: undefined, durationSeconds: undefined };
    /** @type {(() => void) | null} */
    let releaseSlot = null;
    /** @type {(() => void) | null} */
    let releaseImages = null;
    /** @type {string | undefined} */
    let platform;
    // Présence seulement du champ atSeconds dans le journal, jamais sa valeur.
    let moment = false;
    let result = "ok";
    let detail = "ok";
    let status = 200;
    try {
      if (shuttingDown) throw new WorkerError("busy", "shutting_down");
      if (!authorize(request.headers.authorization)) throw new WorkerError("unauthorized");
      const body = await readJsonBody(request, limits.maxBodyBytes, controller.signal);
      const url = isRecord(body) ? acceptedVideoUrl(body.url, body.platform, limits.maxUrlLength) : null;
      if (!url || !isRecord(body)) throw new WorkerError("bad_request", "url_refused");
      platform = String(body.platform);
      // Image du moment (retours du build 3) : `atSeconds` facultatif ; absent,
      // rien ne change. Refusé AVANT toute place prise dans le limiteur.
      const atSeconds = momentField(body.atSeconds, limits.maxVideoSeconds);
      moment = atSeconds !== undefined;
      // Haute résolution (lot « netteté ») : champ "maxEdge" facultatif, lu
      // seulement avec le réglage MOMENT_HIGH_RES ; invalide : ignoré.
      const maxEdge = moment && momentHighRes ? maxEdgeField(body.maxEdge) : undefined;
      releaseSlot = await limiter.acquire(controller.signal);
      const job = await extractFrames({ url, platform, atSeconds }, { env: childEnv, signal: controller.signal, deadlineAt, tools, stats, sharpMoment: momentSharpSelection, calmMoment: momentCalmSelection, maxEdge });
      releaseImages = job.release;
      if (controller.signal.aborted) throw new WorkerError("timeout", "deadline");
      send(response, 200, job.body);
      totals.served += 1;
    } catch (error) {
      const failure = toWorkerError(error, controller.signal);
      result = failure.code;
      detail = failure.detail;
      status = failure.status;
      totals.failed += 1;
      // Erreur avant la lecture du corps : la connexion est fermée.
      send(response, failure.status, { error: failure.code }, { close: !request.complete });
    } finally {
      clearTimeout(deadline);
      response.off("close", onClose);
      releaseImages?.();
      releaseSlot?.();
      logger.info("frames", {
        result,
        detail,
        status,
        platform,
        moment,
        // Mode « moment » : la règle appliquée ; en v2, la qualité de l'image et
        // l'écart à l'instant demandé (arrondi à 10 ms), jamais l'instant lui-même.
        selection: stats.selection,
        quality: stats.quality,
        momentGapMs: stats.momentGapMs,
        // Règle v3 : image remplacée par une plus calme ; tailles de l'image
        // rendue et du fichier choisi (jamais l'adresse ni l'image).
        calm: stats.calm,
        frameWidth: stats.frameWidth,
        frameHeight: stats.frameHeight,
        srcShortSide: stats.srcShortSide,
        ms: Date.now() - startedAt,
        attempts: stats.attempts,
        ytDlpMs: stats.ytDlpMs,
        downloadMs: stats.downloadMs,
        downloadAttempts: stats.downloadAttempts,
        mediaKb: stats.mediaKb,
        ffmpegMs: stats.ffmpegMs,
        mode: stats.mode,
        codec: stats.codec,
        duration: durationBucket(stats.durationSeconds),
        candidates: stats.candidates,
        frames: stats.frames,
        active: limiter.active,
        queued: limiter.queued,
        served: totals.served,
        failed: totals.failed,
      });
    }
  }

  /**
   * POST /media : la publication est récupérée (ou rejointe), rangée en
   * mémoire, et la réponse donne ses jetons, tailles et dimensions.
   * @param {http.IncomingMessage} request @param {http.ServerResponse} response
   */
  async function media(request, response) {
    const startedAt = Date.now();
    const deadlineAt = startedAt + limits.mediaDeadlineMs;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort("deadline"), limits.mediaDeadlineMs);
    const onClose = () => {
      if (!response.writableFinished) controller.abort("client_gone");
    };
    response.on("close", onClose);
    /** @type {Record<string, string | number | boolean | undefined>} */
    const stats = {};
    /** @type {string | undefined} */
    let platform;
    /** @type {string | undefined} */
    let kind;
    let joined = false;
    let result = "ok";
    let detail = "ok";
    let status = 200;
    /** @type {number | undefined} */
    let mediaKb;
    /** @type {number | undefined} */
    let photos;
    try {
      if (shuttingDown) throw new WorkerError("busy", "shutting_down");
      if (!authorize(request.headers.authorization)) throw new WorkerError("unauthorized");
      const body = await readJsonBody(request, limits.maxBodyBytes, controller.signal);
      const url = isRecord(body) && typeof body.url === "string" && body.url.length <= limits.maxUrlLength ? body.url : null;
      const key = isRecord(body) ? mediaKey(url, body.platform) : null;
      if (!url || !key || !isRecord(body)) throw new WorkerError("bad_request", "url_refused");
      platform = String(body.platform);
      let group = store.join(key);
      joined = group !== null;
      if (!group) {
        const running = inflight.get(key);
        if (running) {
          joined = true;
          group = await withSignal(running, controller.signal);
          // Le travail rejoint compte une demande de plus.
          if (group.wiped || group.expired) throw new WorkerError("unavailable", "joined_expired");
          group.readers += 1;
        } else {
          const work = fetchAndStore(key, url, platform, deadlineAt, stats);
          inflight.set(key, work);
          work.finally(() => inflight.delete(key)).catch(() => undefined);
          group = await withSignal(work, controller.signal);
        }
      }
      kind = group.kind;
      mediaKb = Math.round(group.bytes / 1024);
      photos = group.kind === "photos" ? group.items.length : undefined;
      if (controller.signal.aborted) throw new WorkerError("timeout", "deadline");
      send(response, 200, mediaBody(group));
      totals.served += 1;
    } catch (error) {
      const failure = toWorkerError(error, controller.signal);
      result = failure.code;
      detail = failure.detail;
      status = failure.status;
      totals.failed += 1;
      send(response, failure.status, { error: failure.code }, { close: !request.complete });
    } finally {
      clearTimeout(deadline);
      response.off("close", onClose);
      // Des compteurs et des codes : jamais l'adresse, le jeton ni le nom du compte.
      logger.info("media", {
        result,
        detail,
        status,
        platform,
        kind,
        joined,
        ms: Date.now() - startedAt,
        ytDlpMs: typeof stats.ytDlpMs === "number" ? stats.ytDlpMs : undefined,
        downloadMs: typeof stats.downloadMs === "number" ? stats.downloadMs : undefined,
        mediaKb,
        photos,
        codec: typeof stats.codec === "string" ? stats.codec : undefined,
        attempts: typeof stats.attempts === "number" ? stats.attempts : undefined,
        storeKb: Math.round(store.bytes / 1024),
        storeCount: store.count,
        active: limiter.active,
        queued: limiter.queued,
      });
    }
  }

  /**
   * Un travail « média » : une place du limiteur commun, la publication
   * récupérée, puis rangée (magasin plein : busy, et tout est effacé).
   * Le travail a son propre délai (celui de la première demande) : il n'est
   * pas arrêté si elle raccroche, une autre demande l'a peut-être rejoint.
   * @param {string} key @param {string} url @param {string} platform @param {number} deadlineAt
   * @param {Record<string, string | number | boolean | undefined>} stats
   */
  async function fetchAndStore(key, url, platform, deadlineAt, stats) {
    const signal = AbortSignal.timeout(Math.max(1, deadlineAt - Date.now()));
    const release = await limiter.acquire(signal);
    try {
      const remaining = Math.max(1, deadlineAt - Date.now() - 300);
      const startedAt = Date.now();
      const fetched =
        platform === "tiktok"
          ? await fetchTiktokMedia(url, { env: childEnv, signal, timeoutMs: remaining, program: tiktokPost })
          : await fetchInstagramMedia(url, { env: childEnv, signal, deadlineAt, command: tools.ytDlp, stats });
      if (platform === "tiktok") stats.ytDlpMs = Date.now() - startedAt;
      Object.assign(stats, fetched.stats);
      try {
        return store.add(key, fetched);
      } catch (error) {
        for (const item of fetched.items) item.data.fill(0);
        throw error;
      }
    } finally {
      release();
    }
  }

  /**
   * GET /media/:token : le fichier, servi depuis la mémoire, requêtes
   * partielles admises ; inconnu, expiré ou effacé : 404.
   * @param {http.IncomingMessage} request @param {http.ServerResponse} response @param {string} token
   */
  async function mediaRead(request, response, token) {
    request.resume();
    if (shuttingDown) return send(response, 503, { error: "busy" }, { close: true });
    if (!authorize(request.headers.authorization)) return send(response, 401, { error: "unauthorized" }, { close: true });
    if (reading >= limits.maxConcurrentReads) return send(response, 503, { error: "busy" });
    const entry = store.open(token);
    if (!entry) return send(response, 404, { error: "not_found" });
    reading += 1;
    const startedAt = Date.now();
    const size = entry.item.data.length;
    let sent = { status: 0, start: 0, end: -1 };
    // Silence ou durée de trop : la connexion est coupée. Une lecture ne
    // dépasse jamais la vie de la publication (2 minutes après sa
    // récupération) : coupée à ce moment, le fichier est effacé aussitôt.
    // « cut » : c'est nous qui avons coupé ; une lecture coupée n'est jamais comptée comme complète.
    let cut = false;
    const idle = () => {
      cut = true;
      response.destroy();
    };
    response.setTimeout(limits.readIdleMs, idle);
    const tooLong = setTimeout(idle, Math.min(limits.readDeadlineMs, store.remainingMs(entry.group)));
    try {
      sent = serveRange(request, response, entry.item.data, { contentType: entry.item.contentType, headers: { "x-content-type-options": "nosniff" } });
      await finished(response).catch(() => undefined);
    } finally {
      clearTimeout(tooLong);
      reading -= 1;
      const complete = request.method === "GET" && !cut && response.writableFinished && (sent.status === 200 || sent.status === 206) && sent.start === 0 && sent.end === size - 1;
      store.close(entry, complete);
      logger.info("media_read", { status: sent.status, kb: sent.end >= sent.start ? Math.round((sent.end - sent.start + 1) / 1024) : 0, range: sent.status === 206, complete, ms: Date.now() - startedAt, reading, storeCount: store.count });
    }
  }

  return {
    server,
    totals,
    limiter,
    store,
    /** @param {number} port @param {string} [host] */
    listen(port, host = "0.0.0.0") {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.off("error", reject);
          const address = server.address();
          resolve(typeof address === "object" && address ? address.port : port);
        });
      });
    },
    /**
     * Arrêt propre : plus aucune nouvelle demande, celles en cours finissent
     * (25 s au plus, leur propre délai) et leur réponse part en entier, puis
     * les connexions sont fermées (au plus tard après `graceMs`).
     * @param {number} [graceMs]
     */
    async close(graceMs = limits.requestDeadlineMs + 2_000) {
      shuttingDown = true;
      const closed = new Promise((resolve) => server.close(() => resolve(undefined)));
      server.closeIdleConnections();
      await Promise.race([Promise.allSettled([...running]), new Promise((resolve) => setTimeout(resolve, graceMs).unref())]);
      server.closeAllConnections();
      await closed;
      store.clear();
    },
  };
}

/**
 * Corps JSON de la demande, lu avec un plafond.
 * @param {http.IncomingMessage} request
 * @param {number} maxBytes
 * @param {AbortSignal} signal
 * @returns {Promise<unknown>}
 */
function readJsonBody(request, maxBytes, signal) {
  return new Promise((resolve, reject) => {
    const type = request.headers["content-type"];
    if (typeof type !== "string" || !JSON_TYPE.test(type)) {
      reject(new WorkerError("bad_request", "content_type"));
      return;
    }
    const declared = Number(request.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      reject(new WorkerError("bad_request", "body_too_large"));
      return;
    }
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (/** @type {() => void} */ action) => {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", onAbort);
      request.off("data", onData);
      request.off("end", onEnd);
      request.off("error", onError);
      action();
    };
    const onAbort = () => finish(() => reject(new WorkerError("timeout", "deadline")));
    const onData = (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        finish(() => reject(new WorkerError("bad_request", "body_too_large")));
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () =>
      finish(() => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new WorkerError("bad_request", "bad_json"));
        }
      });
    const onError = () => finish(() => reject(new WorkerError("bad_request", "body_read")));
    signal.addEventListener("abort", onAbort, { once: true });
    request.on("data", onData);
    request.on("end", onEnd);
    request.on("error", onError);
  });
}

/**
 * Toute erreur → erreur du contrat. Annulation : « timeout » (délai) ou
 * départ de la personne en face (rien n'est alors envoyé).
 * @param {unknown} error
 * @param {AbortSignal} signal
 */
function toWorkerError(error, signal) {
  if (signal.aborted && signal.reason === "client_gone") return new WorkerError("timeout", "client_gone");
  if (signal.aborted) return new WorkerError("timeout", "deadline");
  if (error instanceof WorkerError) return error;
  return new WorkerError("unavailable", "internal");
}

/**
 * @param {http.ServerResponse} response
 * @param {number} status
 * @param {unknown} body
 * @param {{ allow?: string, close?: boolean, head?: boolean }} [extra]
 */
function send(response, status, body, extra = {}) {
  if (response.headersSent || response.destroyed || response.writableEnded) return;
  const json = JSON.stringify(body);
  /** @type {Record<string, string | number>} */
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(json),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  };
  if (extra.allow) headers.allow = extra.allow;
  if (extra.close) headers.connection = "close";
  response.writeHead(status, headers);
  response.end(extra.head ? undefined : json);
}

/**
 * Champ facultatif `atSeconds` : absent → undefined ; sinon un nombre fini
 * de 0 à `maxSeconds` (un texte, NaN ou l'infini sont refusés).
 * @param {unknown} value
 * @param {number} maxSeconds
 * @returns {number | undefined}
 */
export function momentField(value, maxSeconds) {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > maxSeconds) throw new WorkerError("bad_request", "at_refused");
  return value;
}

/**
 * Champ facultatif `maxEdge` (lot « netteté ») : un entier de 1 281 à 1 920
 * (LIMITS.maxMomentHighResEdge) ; sinon (absent, texte, trop grand ou trop
 * petit) : undefined, l'image de 1 280 px d'aujourd'hui. Jamais d'erreur.
 * @param {unknown} value
 * @returns {number | undefined}
 */
export function maxEdgeField(value) {
  return typeof value === "number" && Number.isInteger(value) && value > LIMITS.maxFrameEdge && value <= LIMITS.maxMomentHighResEdge ? value : undefined;
}

/**
 * Attend `promise`, ou l'annulation (« timeout », sans arrêter le travail rejoint).
 * @template T
 * @param {Promise<T>} promise
 * @param {AbortSignal} signal
 * @returns {Promise<T>}
 */
function withSignal(promise, signal) {
  if (signal.aborted) return Promise.reject(new WorkerError("timeout", "deadline"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new WorkerError("timeout", "deadline"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

