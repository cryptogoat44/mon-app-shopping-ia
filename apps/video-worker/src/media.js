// Relais d'une publication vers le lecteur de l'app (voie B, build 7 ;
// décision A du fondateur du 5 décembre 2026, Instagram en second chemin).
// Le service va chercher la vidéo (ou les photos) UNE fois, la garde en
// MÉMOIRE deux minutes au plus, et le serveur principal la relaie au
// téléphone (GET /media/:token, requêtes partielles admises). Rien sur le
// disque ; jamais l'adresse d'un fichier ni le jeton dans le journal.
//
// - TikTok (vidéo ou photos) : tiktok_post.py, UN processus qui lit la page
//   puis télécharge avec les mêmes cookies (sans eux : 403).
// - Instagram (/reel/ et /tv/ seulement) : ce que le service fait déjà pour
//   l'image d'un reel (yt-dlp, deux passages), avec la règle « lecteur »
//   (choosePlayerFormats) : un MP4 avec son, jamais une piste sans son.
// - Un seul travail par publication à la fois (deux demandes simultanées
//   rejoignent le même) ; une publication déjà en mémoire est resservie
//   pendant sa durée de vie (elle compte alors une demande de plus).
// - Effacement (fill(0)) : dès que chaque demande a lu chaque fichier en
//   entier, sinon 60 s sans aucune lecture, au plus tard 120 s après la
//   récupération (une lecture en cours finit d'abord).
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { LIMITS, WorkerError } from "./contract.js";
import { runProgram } from "./run.js";
import { isAcceptableMediaUrl } from "./urls.js";
import { choosePlayerFormats, classifyYtDlpError, downloadMedia, probeVideo } from "./ytdlp.js";

/** Le programme Python (Python de /opt/yt-dlp, isolé : -I, sans .pyc : -B). */
export const TIKTOK_POST = Object.freeze({ command: "/opt/yt-dlp/bin/python3", args: ["-I", "-B", fileURLToPath(new URL("./tiktok_post.py", import.meta.url))] });

const TIKTOK_MEDIA_URL = /^https:\/\/www\.tiktok\.com\/@([a-z0-9._]{0,30})\/(?:video|photo)\/(\d{6,25})$/;
const INSTAGRAM_MEDIA_URL = /^https:\/\/www\.instagram\.com\/(?:reel|tv)\/([A-Za-z0-9_-]{5,64})\/$/;
const HANDLE = /^[a-z0-9._]{1,30}$/;
const TOKEN = /^[0-9a-f]{32}$/;
/** Erreurs passagères de yt-dlp (défi anti-robot) : un second essai, s'il reste le temps. */
const RETRYABLE = new Set(["extractor_failed", "unknown_error", "ytdlp_bad_json"]);
const RETRY_MIN_REMAINING_MS = 12_000;
/** Instagram : refus ou absence du premier fichier → le suivant, s'il reste ce temps. */
const SECOND_FILE = new Set(["media_forbidden", "media_not_found"]);
const SECOND_FILE_MIN_REMAINING_MS = 8_000;
const RETRY_PAUSE_MS = 800;

/** Codes fixes de tiktok_post.py (ligne JSON) → code du contrat. */
const POST_ERRORS = Object.freeze({
  no_media: ["unsupported", "no_media"],
  too_many_photos: ["unsupported", "too_many_photos"],
  too_long: ["too_long", "too_long_metadata"],
  media_too_large: ["unsupported", "media_too_large"],
  media_empty: ["unavailable", "media_empty"],
  media_forbidden: ["blocked", "media_forbidden"],
  media_not_found: ["unavailable", "media_not_found"],
});

/**
 * La clé d'une publication (plateforme et identifiant), si l'adresse
 * canonique est admise par le relais ; sinon null. TikTok : vidéo ou photos ;
 * Instagram : /reel/ et /tv/ seulement (une publication /p/ est lue par le
 * téléphone dans la page d'intégration ; le relais n'en est jamais chargé).
 * @param {unknown} url
 * @param {unknown} platform
 * @returns {string | null}
 */
export function mediaKey(url, platform) {
  if (typeof url !== "string") return null;
  if (platform === "tiktok") {
    const match = TIKTOK_MEDIA_URL.exec(url);
    return match ? `tiktok:${match[2]}` : null;
  }
  if (platform === "instagram") {
    const match = INSTAGRAM_MEDIA_URL.exec(url);
    return match ? `instagram:${match[1]}` : null;
  }
  return null;
}

/** Type d'une image reconnu par ses premiers octets (JPEG, PNG, WebP) ; sinon null. */
export function imageTypeOf(/** @type {Buffer} */ data) {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 12 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Un MP4 commence par une boîte « ftyp » (octets 4 à 8). */
export function isMp4(/** @type {Buffer} */ data) {
  return data.length >= 12 && data.toString("latin1", 4, 8) === "ftyp";
}

/** @param {unknown} value */
function dimension(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 16384 ? value : null;
}

/** @param {unknown} value */
function handleOf(value) {
  return typeof value === "string" && HANDLE.test(value) ? value : null;
}

/**
 * @typedef {object} MediaItem
 * @property {string} token
 * @property {Buffer} data
 * @property {string} contentType
 * @property {number | null} width
 * @property {number | null} height
 * @property {number} fullReads Lectures du fichier entier, d'un seul tenant.
 * @property {number} activeReads
 */

/**
 * @typedef {object} FetchedMedia
 * @property {"video" | "photos"} kind
 * @property {{ data: Buffer, contentType: string, width: number | null, height: number | null }[]} items
 * @property {number | null} durationSeconds
 * @property {string | null} creatorHandle
 * @property {Record<string, string | number | boolean | undefined>} stats Pour le journal : des nombres et des codes.
 */

/**
 * @typedef {object} MediaGroup
 * @property {string} key
 * @property {"video" | "photos"} kind
 * @property {MediaItem[]} items
 * @property {number | null} durationSeconds
 * @property {string | null} creatorHandle
 * @property {number} readers Demandes servies avec cette publication.
 * @property {number} bytes
 * @property {number} createdAt
 * @property {number} lastActivity
 * @property {boolean} expired Plus aucune lecture nouvelle ; effacée dès la fin des lectures en cours.
 * @property {boolean} wiped
 */

/** Le magasin en mémoire des publications relayées. */
export class MediaStore {
  /**
   * @param {{ maxBytes?: number, maxEntries?: number, ttlMs?: number, idleMs?: number, now?: () => number }} [options]
   */
  constructor({ maxBytes = LIMITS.maxStoreBytes, maxEntries = LIMITS.maxStoreEntries, ttlMs = LIMITS.storeTtlMs, idleMs = LIMITS.storeIdleMs, now = Date.now } = {}) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.idleMs = idleMs;
    this.now = now;
    /** @type {Map<string, MediaGroup>} */
    this.groups = new Map();
    /** @type {Map<string, { group: MediaGroup, item: MediaItem }>} */
    this.tokens = new Map();
    /** @type {NodeJS.Timeout | null} */
    this.timer = null;
  }

  get bytes() {
    let total = 0;
    for (const group of this.groups.values()) total += group.bytes;
    return total;
  }

  get count() {
    return this.groups.size;
  }

  /** Publication encore servie pour cette clé : une demande de plus la lira. */
  join(/** @type {string} */ key) {
    this.sweep();
    const group = this.groups.get(key);
    if (!group || group.expired) return null;
    group.readers += 1;
    group.lastActivity = this.now();
    return group;
  }

  /**
   * Range une publication récupérée ; magasin plein : busy (rien n'est gardé).
   * @param {string} key
   * @param {FetchedMedia} media
   * @returns {MediaGroup}
   */
  add(key, media) {
    this.sweep();
    const bytes = media.items.reduce((sum, item) => sum + item.data.length, 0);
    if (this.groups.has(key) || this.groups.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) throw new WorkerError("busy", "store_full");
    const now = this.now();
    /** @type {MediaGroup} */
    const group = {
      key,
      kind: media.kind,
      items: media.items.map((item) => ({ ...item, token: randomBytes(16).toString("hex"), fullReads: 0, activeReads: 0 })),
      durationSeconds: media.durationSeconds,
      creatorHandle: media.creatorHandle,
      readers: 1,
      bytes,
      createdAt: now,
      lastActivity: now,
      expired: false,
      wiped: false,
    };
    this.groups.set(key, group);
    for (const item of group.items) this.tokens.set(item.token, { group, item });
    this.#arm();
    return group;
  }

  /**
   * Début d'une lecture : le fichier, ou null (inconnu, expiré, effacé).
   * @param {string} token
   */
  open(token) {
    if (!TOKEN.test(token)) return null;
    this.sweep();
    const entry = this.tokens.get(token);
    if (!entry || entry.group.expired || entry.group.wiped) return null;
    entry.item.activeReads += 1;
    entry.group.lastActivity = this.now();
    return entry;
  }

  /**
   * Fin d'une lecture. `complete` : le fichier est parti en entier, du
   * premier au dernier octet, dans cette seule lecture (un lecteur qui lit la
   * fin d'abord, puis le début, ne fait pas effacer le média : le délai s'en charge).
   * @param {{ group: MediaGroup, item: MediaItem }} entry
   * @param {boolean} complete
   */
  close(entry, complete) {
    entry.item.activeReads = Math.max(0, entry.item.activeReads - 1);
    if (complete) entry.item.fullReads += 1;
    entry.group.lastActivity = this.now();
    const everyoneDone = entry.group.items.every((item) => item.fullReads >= entry.group.readers);
    if (everyoneDone) entry.group.expired = true;
    this.#wipeIfIdle(entry.group);
  }

  /** Temps de vie qui reste à une publication (une lecture n'a pas le droit de la prolonger). */
  remainingMs(/** @type {MediaGroup} */ group) {
    return Math.max(0, group.createdAt + this.ttlMs - this.now());
  }

  /** Expire les publications trop vieilles ou sans lecture, et efface ce qui peut l'être. */
  sweep() {
    const now = this.now();
    for (const group of [...this.groups.values()]) {
      if (now - group.createdAt >= this.ttlMs || now - group.lastActivity >= this.idleMs) group.expired = true;
      this.#wipeIfIdle(group);
    }
  }

  /** Tout effacer (arrêt du service). */
  clear() {
    for (const group of [...this.groups.values()]) {
      group.expired = true;
      this.#wipe(group);
    }
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** @param {MediaGroup} group */
  #wipeIfIdle(group) {
    if (group.expired && group.items.every((item) => item.activeReads === 0)) this.#wipe(group);
  }

  /** @param {MediaGroup} group */
  #wipe(group) {
    if (group.wiped) return;
    group.wiped = true;
    for (const item of group.items) {
      item.data.fill(0);
      item.data = Buffer.alloc(0);
      this.tokens.delete(item.token);
    }
    if (this.groups.get(group.key) === group) this.groups.delete(group.key);
    if (this.groups.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  #arm() {
    if (this.timer) return;
    this.timer = setInterval(() => this.sweep(), 1_000);
    this.timer.unref();
  }
}

/**
 * Le corps de la réponse de POST /media (jamais l'adresse d'un fichier).
 * @param {MediaGroup} group
 */
export function mediaBody(group) {
  const handle = group.creatorHandle ? { creatorHandle: group.creatorHandle } : {};
  if (group.kind === "video") {
    const [item] = group.items;
    return { kind: "video", token: item.token, contentType: item.contentType, bytes: item.data.length, durationSeconds: group.durationSeconds, width: item.width, height: item.height, ...handle };
  }
  return { kind: "photos", photos: group.items.map((item) => ({ token: item.token, contentType: item.contentType, bytes: item.data.length, width: item.width, height: item.height })), ...handle };
}

/**
 * La ligne JSON de tiktok_post.py et ses octets → la publication, vérifiée
 * (tailles exactes, type reconnu par les premiers octets). Toute forme
 * inattendue : « unavailable » (rien n'est gardé).
 * @param {unknown} meta
 * @param {Buffer} data
 * @returns {FetchedMedia}
 */
export function tiktokMediaFrom(meta, data) {
  if (typeof meta !== "object" || meta === null || Array.isArray(meta)) throw new WorkerError("unavailable", "post_bad_meta");
  const record = /** @type {Record<string, unknown>} */ (meta);
  const creatorHandle = handleOf(record.handle);
  if (record.kind === "video") {
    if (record.bytes !== data.length || data.length === 0 || data.length > LIMITS.maxRelayVideoBytes) throw new WorkerError("unavailable", "post_bad_size");
    if (!isMp4(data)) throw new WorkerError("unavailable", "post_not_mp4");
    const duration = typeof record.durationSeconds === "number" && Number.isFinite(record.durationSeconds) && record.durationSeconds > 0 ? record.durationSeconds : null;
    if (duration !== null && duration > LIMITS.maxVideoSeconds) throw new WorkerError("too_long", "too_long_metadata");
    return {
      kind: "video",
      items: [{ data, contentType: "video/mp4", width: dimension(record.width), height: dimension(record.height) }],
      durationSeconds: duration,
      creatorHandle,
      stats: { codec: typeof record.codec === "string" ? record.codec.slice(0, 10) : undefined, attempts: typeof record.attempts === "number" ? record.attempts : undefined },
    };
  }
  if (record.kind === "photos") {
    const photos = Array.isArray(record.photos) ? record.photos : [];
    if (photos.length === 0 || photos.length > LIMITS.maxRelayPhotos || data.length > LIMITS.maxRelayTotalBytes) throw new WorkerError("unavailable", "post_bad_size");
    const items = [];
    let offset = 0;
    for (const photo of photos) {
      const bytes = typeof photo === "object" && photo !== null ? photo.bytes : undefined;
      const width = dimension(photo?.width);
      const height = dimension(photo?.height);
      if (!Number.isInteger(bytes) || bytes < 1 || bytes > LIMITS.maxRelayPhotoBytes || offset + bytes > data.length || !width || !height) throw new WorkerError("unavailable", "post_bad_size");
      const slice = data.subarray(offset, offset + bytes);
      const contentType = imageTypeOf(slice);
      if (!contentType) throw new WorkerError("unsupported", "photo_type");
      items.push({ data: slice, contentType, width, height });
      offset += bytes;
    }
    if (offset !== data.length) throw new WorkerError("unavailable", "post_bad_size");
    return { kind: "photos", items, durationSeconds: null, creatorHandle, stats: { photos: items.length } };
  }
  throw new WorkerError("unavailable", "post_bad_meta");
}

/**
 * TikTok : tiktok_post.py, un seul processus.
 * @param {string} url
 * @param {{ env: Record<string, string>, signal: AbortSignal, timeoutMs: number, program: { command: string, args: string[] } }} options
 * @returns {Promise<FetchedMedia>}
 */
export async function fetchTiktokMedia(url, { env, signal, timeoutMs, program }) {
  const args = [
    ...program.args,
    "--max-video-bytes",
    String(LIMITS.maxRelayVideoBytes),
    "--max-photo-bytes",
    String(LIMITS.maxRelayPhotoBytes),
    "--max-photos",
    String(LIMITS.maxRelayPhotos),
    "--max-total-bytes",
    String(LIMITS.maxRelayTotalBytes),
    "--max-seconds",
    String(LIMITS.maxVideoSeconds),
    url,
  ];
  const result = await runProgram(program.command, args, { env, signal, timeoutMs, maxStdoutBytes: Math.max(LIMITS.maxRelayVideoBytes, LIMITS.maxRelayTotalBytes), extraOutputFd: 3, maxExtraBytes: LIMITS.maxRelayMetaBytes });
  let kept = false;
  try {
    if (result.stopReason === "aborted") throw new WorkerError("timeout", "deadline");
    if (result.stopReason === "timeout") throw new WorkerError("timeout", "post_timeout");
    if (result.stopReason === "overflow") throw new WorkerError("unsupported", "media_too_large");
    if (result.spawnError) throw new WorkerError("unavailable", "post_missing");
    let meta;
    try {
      meta = JSON.parse(result.extra.toString("utf8").trim().split("\n").at(-1) ?? "");
    } catch {
      meta = undefined;
    }
    if (result.exitCode === 2 && meta && typeof meta.error === "string") {
      const known = Object.hasOwn(POST_ERRORS, meta.error) ? POST_ERRORS[/** @type {keyof typeof POST_ERRORS} */ (meta.error)] : null;
      throw known ? new WorkerError(/** @type {WorkerError["code"]} */ (known[0]), known[1]) : new WorkerError("unavailable", "post_failed");
    }
    if (result.exitCode !== 0) {
      // Erreur de yt-dlp (« ERROR: … ») : mêmes règles que les images du moment.
      const { code, detail } = classifyYtDlpError(result.stderr);
      throw new WorkerError(code, detail);
    }
    const media = tiktokMediaFrom(meta, result.stdout);
    kept = true;
    return media;
  } finally {
    if (!kept) result.stdout.fill(0);
    result.extra.fill(0);
  }
}

/**
 * Instagram : informations (yt-dlp), règle « lecteur », puis le fichier.
 * @param {string} url
 * @param {{ env: Record<string, string>, signal: AbortSignal, deadlineAt: number, command: string, stats: Record<string, number | string | undefined> }} options
 * @returns {Promise<FetchedMedia>}
 */
export async function fetchInstagramMedia(url, { env, signal, deadlineAt, command, stats }) {
  const remaining = () => deadlineAt - Date.now();
  let info;
  for (let attempt = 1; ; attempt += 1) {
    const startedAt = Date.now();
    try {
      info = await probeVideo(url, { env, signal, timeoutMs: Math.max(1000, remaining() - 6_000), command });
      stats.ytDlpMs = (Number(stats.ytDlpMs) || 0) + Date.now() - startedAt;
      break;
    } catch (error) {
      stats.ytDlpMs = (Number(stats.ytDlpMs) || 0) + Date.now() - startedAt;
      if (attempt === 1 && error instanceof WorkerError && RETRYABLE.has(error.detail) && remaining() > RETRY_MIN_REMAINING_MS) {
        await pause(RETRY_PAUSE_MS, signal);
        continue;
      }
      throw error;
    }
  }
  if (info.isLive) throw new WorkerError("unsupported", "live");
  // Un reel n'est jamais un carrousel : une liste ici n'est pas pour le relais.
  if (info.playlistIndex !== null) throw new WorkerError("unsupported", "carousel");
  if (info.durationSeconds !== null && info.durationSeconds > LIMITS.maxVideoSeconds) throw new WorkerError("too_long", "too_long_metadata");
  const formats = choosePlayerFormats(info).filter((format) => isAcceptableMediaUrl(format.url));
  // Pistes séparées seulement (vidéo sans son) : refusé plutôt que fusionné.
  if (formats.length === 0) throw new WorkerError("unsupported", "no_player_format");
  // Un fichier à la fois : le « / » de yt-dlp ne passe au suivant que si le
  // premier est absent de la liste, jamais s'il est refusé. Refus (403) ou
  // fichier introuvable (404) : second essai sur le fichier suivant, s'il
  // reste assez de temps. Les dimensions annoncées sont celles du fichier servi.
  const tries = formats.slice(0, 2);
  const startedAt = Date.now();
  /** @type {Buffer | undefined} */
  let data;
  let chosen = tries[0];
  try {
    for (let index = 0; ; index += 1) {
      chosen = tries[index];
      stats.codec = chosen.codec;
      try {
        data = await downloadMedia(url, { formatId: null, playlistIndex: null, playerFormats: [chosen.formatId], maxBytes: LIMITS.maxRelayVideoBytes }, { env, signal, timeoutMs: Math.max(1000, remaining() - 300), command });
        break;
      } catch (error) {
        const next = index + 1 < tries.length && error instanceof WorkerError && SECOND_FILE.has(error.detail) && remaining() > SECOND_FILE_MIN_REMAINING_MS;
        if (next) continue;
        // --max-filesize ou plafond : le fichier dépasse 40 Mo.
        if (error instanceof WorkerError && (error.detail === "media_empty" || error.detail === "media_too_large")) throw new WorkerError("unsupported", "media_too_large");
        throw error;
      }
    }
  } finally {
    stats.downloadMs = Date.now() - startedAt;
  }
  if (!isMp4(data)) {
    data.fill(0);
    throw new WorkerError("unavailable", "not_mp4");
  }
  return { kind: "video", items: [{ data, contentType: "video/mp4", width: chosen.width, height: chosen.height }], durationSeconds: info.durationSeconds, creatorHandle: info.creator ?? null, stats: {} };
}

/** Pause interrompue par l'annulation. */
function pause(/** @type {number} */ ms, /** @type {AbortSignal} */ signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new WorkerError("timeout", "deadline"));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(undefined);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new WorkerError("timeout", "deadline"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
