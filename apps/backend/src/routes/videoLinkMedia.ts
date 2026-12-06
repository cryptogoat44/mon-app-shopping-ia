// Le relais vers le lecteur de l'app (build 7, voie B, décision du fondateur
// du 5 décembre 2026) : Spotto montre lui-même la vidéo ou les photos d'une
// publication publique, dans son propre lecteur.
//
// - POST /api/video-links/media { url } : compte actif, plafond par membre
//   (videoLinkMedia, 30 par heure), lien relu et revérifié (comme la
//   pellicule), plafond commun des vidéos demandées (videoLinkFetchGlobal).
//   Le service vidéo cherche la publication et la garde EN MÉMOIRE, 2 minutes
//   au plus ; la réponse donne, pour chaque fichier, un ticket `mediaId` lié
//   au membre (lib/mediaTickets.ts), jamais le jeton du service vidéo.
// - GET /api/video-links/media/:mediaId : même en-tête d'autorisation ; le
//   fichier passe en flux du service vidéo au téléphone (requêtes partielles
//   « Range » transmises), « Cache-Control: no-store ». Ce serveur ne garde
//   rien : seuls existent les tampons du transit. 4 lectures à la fois par
//   membre au plus (MAX_MEMBER_READS), au-delà « video_busy ».
// - Deux demandes simultanées du même membre pour la même publication : un
//   seul appel au service vidéo (singleFlight).
// - Instagram (reels /reel/ et /tv/ seulement, jamais /p/) : chaque échec
//   donne « video_unavailable » ; un petit disjoncteur en mémoire (5 échecs
//   du service de suite : plus aucun appel pendant 5 minutes) ménage les
//   adresses de Render. L'app passe alors au lecteur officiel.
// - Jamais l'adresse d'un fichier, ni le lien, ni un ticket, ni le nom du
//   compte dans le journal : des nombres et des codes.
// COUPÉ par défaut, plateforme par plateforme : VIDEO_LINK_MEDIA_ENABLED
// (TikTok : vidéos et photos) et VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED (reels
// Instagram), valeur exacte "true". Coupé : 503 « media_disabled », aucun appel.
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  VIDEO_LINK_INPUT_MAX_LENGTH,
  parseVideoLink,
  type VideoLink,
  type VideoLinkMediaErrorCode,
  type VideoLinkMediaFile,
  type VideoLinkMediaResponse,
  type VideoPlatform,
} from "@monapp/shared-types";
import { env } from "../env.js";
import { noteFailure } from "../lib/alerts.js";
import { issueMediaTicket, readMediaTicket } from "../lib/mediaTickets.js";
import { singleFlight, singleFlightBusy } from "../lib/singleFlight.js";
import { resolveVideoLink } from "../lib/videoLinks.js";
import {
  MEDIA_CONFIG_WARNING,
  forwardableRange,
  openWorkerMedia,
  readVideoWorkerConfig,
  startWorkerMedia,
  VideoWorkerError,
  workerVideoUrl,
  type VideoWorkerConfig,
  type VideoWorkerConfigState,
  type VideoWorkerFailure,
  type VideoWorkerFetch,
  type WorkerMedia,
  type WorkerMediaFile,
} from "../lib/videoWorker.js";
import { consumeRateLimit } from "../plugins/rateLimit.js";

/** Demandes au service vidéo en cours au plus sur ce serveur (hors demandes
 * rattachées à un appel déjà en cours). Au-delà : 503 « video_busy ». Le
 * service vidéo, lui, en traite 2 à la fois. */
export const MAX_PARALLEL_MEDIA = 4;
/** Lecture d'un fichier : 2 minutes au plus (le fichier n'existe pas plus longtemps). */
export const MEDIA_READ_DEADLINE_MS = 2 * 60 * 1000;
/** Lectures ouvertes en même temps par un même membre, au plus (celles que
 * l'app lance à la fois). Au-delà : 503 « video_busy » ; un seul membre ne peut
 * pas prendre toutes les places de lecture du service vidéo. */
export const MAX_MEMBER_READS = 4;
/** Disjoncteur d'Instagram : après tant d'échecs du service de suite… */
export const INSTAGRAM_BREAKER_FAILURES = 5;
/** … plus aucun appel pendant ce temps. */
export const INSTAGRAM_BREAKER_PAUSE_MS = 5 * 60 * 1000;
const BODY_LIMIT = 16 * 1024;
const urlField = z.string().min(1).max(VIDEO_LINK_INPUT_MAX_LENGTH);
const INSTAGRAM_PLAYABLE = /^https:\/\/www\.instagram\.com\/(?:reel|tv)\//;

type MediaErrorBody = { error: VideoLinkMediaErrorCode; message: string };
const DISABLED: MediaErrorBody = { error: "media_disabled", message: "Cette publication ne peut pas être ouverte ici en ce moment." };
const INVALID_LINK: MediaErrorBody = { error: "invalid_link", message: "Ce lien n'est pas celui d'une publication admise." };
const PRIVATE: MediaErrorBody = { error: "video_private", message: "Cette publication est privée." };
const NOT_FOUND: MediaErrorBody = { error: "video_not_found", message: "Cette publication n'existe plus, ou ce fichier n'est plus disponible." };
const UNAVAILABLE: MediaErrorBody = { error: "video_unavailable", message: "Cette publication n'a pas pu être récupérée." };
const BUSY: MediaErrorBody = { error: "video_busy", message: "Les publications sont très demandées en ce moment. Réessayez dans un instant." };

/** Pannes du service vidéo lui-même (pas de la publication) : alerte
 * « échecs répétés », et disjoncteur d'Instagram. */
const SERVICE_FAILURES: ReadonlySet<VideoWorkerFailure> = new Set(["timeout", "blocked", "unavailable", "bad_request", "unauthorized", "invalid_response", "unreachable"]);
const CONFIG_FAILURES: ReadonlySet<VideoWorkerFailure> = new Set(["bad_request", "unauthorized"]);

/** La réponse à un échec du service vidéo. Instagram : toujours « video_unavailable ». */
export function mediaFailureReply(platform: VideoPlatform, failure: VideoWorkerFailure): { status: number; body: MediaErrorBody } {
  if (failure === "busy") return { status: 503, body: BUSY };
  if (platform === "instagram") return { status: 502, body: UNAVAILABLE };
  if (failure === "private") return { status: 422, body: PRIVATE };
  if (failure === "not_found") return { status: 422, body: NOT_FOUND };
  return { status: 502, body: UNAVAILABLE };
}

/** Interrupteur de la plateforme (lu à chaque demande : les tests le règlent). */
export function videoLinkMediaEnabled(platform: VideoPlatform): boolean {
  return platform === "tiktok" ? env.VIDEO_LINK_MEDIA_ENABLED === true : env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED === true;
}

// ---- Disjoncteur d'Instagram (en mémoire, une instance) ----

const breaker = { failures: 0, openUntil: 0 };

export function instagramBreakerOpen(now = Date.now()): boolean {
  return breaker.openUntil > now;
}

/** Échec du service pour Instagram : compté ; au 5e de suite, plus d'appel pendant 5 minutes. */
function noteInstagramFailure(now = Date.now()): boolean {
  breaker.failures += 1;
  if (breaker.failures < INSTAGRAM_BREAKER_FAILURES) return false;
  breaker.failures = 0;
  breaker.openUntil = now + INSTAGRAM_BREAKER_PAUSE_MS;
  return true;
}

function noteInstagramSuccess(): void {
  breaker.failures = 0;
}

/** Tests seulement. */
export function resetMediaBreakerForTests(): void {
  breaker.failures = 0;
  breaker.openUntil = 0;
}

class MediaStop extends Error {
  constructor(
    public readonly status: number,
    public readonly body: MediaErrorBody
  ) {
    super(body.error);
  }
}

/** Le fichier tel que l'app le voit : un ticket à la place du jeton. */
function publicFile(userId: string, file: WorkerMediaFile): VideoLinkMediaFile {
  return { mediaId: issueMediaTicket(userId, file), contentType: file.contentType, bytes: file.bytes, width: file.width, height: file.height };
}

/** `canonicalUrl` : l'adresse canonique du lien admis (un lien court déjà résolu), pour que l'app range la
 * publication sous la même clé que le lien complet (« Mes vidéos », « Une autre pièce »). */
function responseFor(userId: string, media: WorkerMedia, canonicalUrl: string): VideoLinkMediaResponse {
  const handle = media.creatorHandle !== null ? { creatorHandle: media.creatorHandle } : {};
  if (media.kind === "video") return { kind: "video", ...publicFile(userId, media.file), durationSeconds: media.durationSeconds, ...handle, canonicalUrl };
  return { kind: "photos", photos: media.photos.map((file) => publicFile(userId, file)), ...handle, canonicalUrl };
}

export interface VideoLinkMediaOptions {
  /** Réglages du service vidéo déjà lus (tests) ; sinon lus de src/env.ts au démarrage. */
  workerConfig?: VideoWorkerConfigState;
  /** Appel HTTP vers le service vidéo (tests : un faux) ; sinon fetch. */
  workerFetch?: VideoWorkerFetch;
  /** Délai du POST au service vidéo (tests) ; sinon 25 s. */
  workerTimeoutMs?: number;
}

export default async function videoLinkMediaRoutes(fastify: FastifyInstance, options: VideoLinkMediaOptions) {
  const configState = options.workerConfig ?? readVideoWorkerConfig(env);
  // Seul le relais allumé, réglages invalides : une ligne, sans valeur (les
  // autres cas sont déjà écrits par routes/videoLinkAnalysis.ts).
  if (configState.state === "invalid" && env.VIDEO_LINK_ANALYSIS_ENABLED !== true && env.VIDEO_LINK_FRAME_ENABLED !== true) {
    fastify.log.warn({ problems: configState.problems }, MEDIA_CONFIG_WARNING);
  }
  let running = 0;
  /** Lectures ouvertes, par membre (en mémoire ; rendues à la fermeture de la réponse). */
  const openReads = new Map<string, number>();

  function workerReady(): VideoWorkerConfig | null {
    return configState.state === "ready" ? configState.config : null;
  }

  /** Le lien relu, s'il est admis par le relais ; sinon la réponse à donner. */
  async function admittedLink(request: FastifyRequest, raw: unknown): Promise<{ link: VideoLink; workerUrl: string }> {
    const input = urlField.safeParse(raw);
    const parsed = input.success ? parseVideoLink(input.data) : null;
    if (!input.success || !parsed) throw new MediaStop(400, INVALID_LINK);
    // Plateforme coupée reconnue dans l'adresse elle-même : aucun appel.
    if (parsed.kind === "video" && !videoLinkMediaEnabled(parsed.link.platform)) throw new MediaStop(503, DISABLED);
    if (parsed.kind === "tiktok_short" && !videoLinkMediaEnabled("tiktok")) throw new MediaStop(503, DISABLED);
    const resolved = await resolveVideoLink(input.data, {
      beforeFetch: () => consumeRateLimit(request, "videoShortLink") && consumeRateLimit(request, "videoShortLinkGlobal"),
    });
    if (!resolved.link) {
      const transient = resolved.issue === "unreachable" || resolved.issue === "rate_limited";
      throw transient ? new MediaStop(503, UNAVAILABLE) : new MediaStop(400, INVALID_LINK);
    }
    const link = resolved.link;
    if (!videoLinkMediaEnabled(link.platform)) throw new MediaStop(503, DISABLED);
    const workerUrl = workerVideoUrl(link);
    if (!workerUrl) throw new MediaStop(400, INVALID_LINK);
    // Instagram : un reel seulement (une publication /p/ peut être un carrousel de photos).
    if (link.platform === "instagram" && !INSTAGRAM_PLAYABLE.test(workerUrl)) throw new MediaStop(400, INVALID_LINK);
    return { link, workerUrl };
  }

  fastify.post(
    "/api/video-links/media",
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoLinkMedia")],
      config: { rateLimitName: "videoLinkMedia" as const },
      bodyLimit: BODY_LIMIT,
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "no-store");
      const config = workerReady();
      if (!config || (!videoLinkMediaEnabled("tiktok") && !videoLinkMediaEnabled("instagram"))) return reply.code(503).send(DISABLED);
      const userId = request.user!.id;
      const log = request.log;
      const body = typeof request.body === "object" && request.body !== null && !Array.isArray(request.body) ? (request.body as Record<string, unknown>) : {};

      let platform: VideoPlatform | null = null;
      const startedAt = Date.now();
      try {
        const { link, workerUrl } = await admittedLink(request, body.url);
        platform = link.platform;
        if (platform === "instagram" && instagramBreakerOpen()) throw new MediaStop(503, UNAVAILABLE);
        const key = `media:${userId}:${platform}:${link.videoKey}`;
        const joined = singleFlightBusy(key);
        if (!joined) {
          if (running >= MAX_PARALLEL_MEDIA) throw new MediaStop(503, BUSY);
          if (!consumeRateLimit(request, "videoLinkFetchGlobal")) throw new MediaStop(503, BUSY);
        }
        const target = { url: workerUrl, platform };
        const media = await singleFlight(key, async () => {
          running += 1;
          try {
            return await startWorkerMedia(config, target, { fetcher: options.workerFetch, timeoutMs: options.workerTimeoutMs });
          } finally {
            running -= 1;
          }
        });
        if (platform === "instagram") noteInstagramSuccess();
        // Des nombres seulement : jamais le lien, un ticket ni le nom du compte.
        log.info(
          { platform, kind: media.kind, photos: media.kind === "photos" ? media.photos.length : undefined, kb: Math.round((media.kind === "video" ? media.file.bytes : media.photos.reduce((sum, file) => sum + file.bytes, 0)) / 1024), joined, ms: Date.now() - startedAt },
          "Média d'une publication prêt"
        );
        return reply.send(responseFor(userId, media, link.canonicalUrl));
      } catch (error) {
        if (error instanceof MediaStop) return reply.code(error.status).send(error.body);
        if (error instanceof VideoWorkerError && platform) {
          const fields = { platform, failure: error.kind, status: error.status, ms: Date.now() - startedAt };
          if (CONFIG_FAILURES.has(error.kind)) log.error(fields, "Média d'une publication : service vidéo mal réglé");
          else log.warn(fields, "Média d'une publication : service vidéo en échec");
          if (SERVICE_FAILURES.has(error.kind)) {
            noteFailure(log, "service_video");
            if (platform === "instagram" && noteInstagramFailure()) log.warn({ platform, pauseMinutes: INSTAGRAM_BREAKER_PAUSE_MS / 60_000 }, "Média d'une publication : Instagram mis en pause");
          }
          const failure = mediaFailureReply(platform, error.kind);
          return reply.code(failure.status).send(failure.body);
        }
        throw error;
      }
    }
  );

  // GET (et HEAD, ajouté par Fastify) : le fichier en flux, sans rien garder.
  fastify.get<{ Params: { mediaId: string } }>("/api/video-links/media/:mediaId", { preHandler: fastify.requireAuth }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    reply.header("X-Content-Type-Options", "nosniff");
    const config = workerReady();
    if (!config) return reply.code(503).send(DISABLED);
    const file = readMediaTicket(request.user!.id, request.params.mediaId);
    // Inconnu, expiré ou d'un autre membre : la même réponse.
    if (!file) return reply.code(404).send(NOT_FOUND);
    const userId = request.user!.id;
    const open = openReads.get(userId) ?? 0;
    if (open >= MAX_MEMBER_READS) return reply.code(503).send(BUSY);
    openReads.set(userId, open + 1);
    reply.raw.once("close", () => {
      const left = (openReads.get(userId) ?? 1) - 1;
      if (left > 0) openReads.set(userId, left);
      else openReads.delete(userId);
    });

    const controller = new AbortController();
    const abort = () => controller.abort();
    reply.raw.once("close", abort);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(MEDIA_READ_DEADLINE_MS)]);
    const method = request.method === "HEAD" ? "HEAD" : "GET";
    const startedAt = Date.now();
    try {
      const opened = await openWorkerMedia(config, file, { method, range: forwardableRange(request.headers.range), signal }, { fetcher: options.workerFetch });
      reply.code(opened.status);
      reply.header("Accept-Ranges", "bytes");
      if (opened.contentType) reply.header("Content-Type", opened.contentType);
      if (opened.contentRange) reply.header("Content-Range", opened.contentRange);
      request.log.info({ status: opened.status, range: opened.status === 206, kb: opened.contentLength === null ? undefined : Math.round(opened.contentLength / 1024), ms: Date.now() - startedAt }, "Média d'une publication lu");
      if (!opened.body) {
        if (method === "HEAD" && opened.contentLength !== null) {
          // Fastify écrirait « Content-Length: 0 » pour un HEAD sans corps : un flux vide garde la vraie taille.
          reply.header("Content-Length", String(opened.contentLength));
          return reply.send(Readable.from([]));
        }
        return reply.send();
      }
      if (opened.contentLength !== null) reply.header("Content-Length", String(opened.contentLength));
      const stream = Readable.fromWeb(opened.body as import("node:stream/web").ReadableStream<Uint8Array>);
      stream.once("close", () => reply.raw.off("close", abort));
      return reply.send(stream);
    } catch (error) {
      reply.raw.off("close", abort);
      if (error instanceof VideoWorkerError) {
        request.log.warn({ failure: error.kind, status: error.status, ms: Date.now() - startedAt }, "Média d'une publication : lecture en échec");
        if (error.kind === "not_found") return reply.code(404).send(NOT_FOUND);
        if (error.kind === "busy") return reply.code(503).send(BUSY);
        return reply.code(502).send(UNAVAILABLE);
      }
      throw error;
    }
  });
}
