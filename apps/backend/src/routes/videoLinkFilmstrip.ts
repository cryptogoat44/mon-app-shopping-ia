// La pellicule (retours du build 5, lot « lecteur Instagram », décision du
// fondateur du 2 décembre 2026) : POST /api/video-links/filmstrip { url }.
// Quand le lecteur de l'app ne peut pas lire une vidéo (Instagram ne la
// laisse lire que chez lui, ou refuse de l'intégrer), le service vidéo tire
// quelques images fixes réparties sur toute la vidéo publique (6 à 16, déjà
// choisies nettes), sans IA ni appel payant ; l'app les fait défiler sous la
// grande barre et « Spotter ce moment » part tout de suite avec l'image
// choisie. Copie fidèle de POST /api/video-links/frame (routes/
// videoLinkAnalysis.ts) : compte actif, plafond par membre (videoLinkFilmstrip),
// lien relu et revérifié, plafond commun des vidéos demandées
// (videoLinkFetchGlobal), demandes en cours bornées, images effacées dès la
// réponse, journal sans adresse ni image.
// COUPÉE par défaut : VIDEO_LINK_FILMSTRIP_ENABLED (valeur exacte "true"),
// avec VIDEO_LINK_FRAME_ENABLED (le service vidéo réglé) ; Instagram seulement
// avec VIDEO_LINK_FRAME_INSTAGRAM_ENABLED aussi. Coupée : 503, aucun appel.
// Fichier à part (et non dans videoLinkAnalysis.ts) : le lot « netteté »
// modifie la route /frame en même temps.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  VIDEO_LINK_INPUT_MAX_LENGTH,
  parseVideoLink,
  type VideoLinkFilmstripErrorCode,
  type VideoLinkFilmstripFrame,
  type VideoLinkFilmstripResponse,
  type VideoPlatform,
} from "@monapp/shared-types";
import { env } from "../env.js";
import { noteFailure } from "../lib/alerts.js";
import { ImageQueueFullError } from "../lib/imageSafety.js";
import { optimizePhotoWithSize } from "../lib/photos.js";
import { resolveVideoLink } from "../lib/videoLinks.js";
import {
  fetchVideoFrames,
  readVideoWorkerConfig,
  VideoWorkerError,
  wipeFrames,
  workerVideoUrl,
  type VideoWorkerConfig,
  type VideoWorkerConfigState,
  type VideoWorkerFailure,
  type VideoWorkerFetch,
  type WorkerFrame,
} from "../lib/videoWorker.js";
import { consumeRateLimit } from "../plugins/rateLimit.js";
import { VIDEO_LINK_MOMENT_EDGE, WORKER_FAILURE_REPLIES } from "./videoLinkAnalysis.js";

/** Qualité des images de la pellicule : un peu sous celle de l'image du moment
 * (92), car 6 à 16 images partent ensemble vers le téléphone (environ 2 à 4 Mo
 * en tout, en 4G). À remonter ici si l'image cherchée paraît moins nette. */
export const FILMSTRIP_QUALITY = 85;
/** Images rendues au plus (le service vidéo en rend 16 au plus). */
export const FILMSTRIP_MAX_FRAMES = 16;
/** Demandes de pellicule en cours au plus sur ce serveur (chacune garde jusqu'à
 * 16 images en mémoire). Au-delà : 503 « video_busy ». */
export const MAX_PARALLEL_FILMSTRIPS = 2;
const MIN_FRAME_EDGE = 64;
const BODY_LIMIT = 16 * 1024;
const urlField = z.string().min(1).max(VIDEO_LINK_INPUT_MAX_LENGTH);

type FilmstripErrorBody = { error: VideoLinkFilmstripErrorCode; message: string };
const DISABLED: FilmstripErrorBody = {
  error: "video_filmstrip_disabled",
  message: "Les images de cette vidéo ne peuvent pas être préparées par nos serveurs en ce moment.",
};
const INVALID_LINK: FilmstripErrorBody = { error: "invalid_link", message: "Ce lien n'est pas celui d'une vidéo admise." };
const UNAVAILABLE: FilmstripErrorBody = {
  error: "video_unavailable",
  message: "Cette vidéo n'a pas pu être récupérée. Faites une capture de la vidéo au bon moment.",
};
const BUSY: FilmstripErrorBody = {
  error: "video_busy",
  message: "Les vidéos sont très demandées en ce moment. Réessayez dans un instant, ou faites une capture de la vidéo.",
};

/** Pannes du service vidéo lui-même (pas de la vidéo) : alerte « échecs répétés », comme /frame. */
const SERVICE_FAILURES: ReadonlySet<VideoWorkerFailure> = new Set(["timeout", "blocked", "unavailable", "bad_request", "unauthorized", "invalid_response", "unreachable"]);
const CONFIG_FAILURES: ReadonlySet<VideoWorkerFailure> = new Set(["bad_request", "unauthorized"]);

/** Interrupteur de la pellicule (lu à chaque demande : les tests le règlent). */
export function videoLinkFilmstripEnabled(): boolean {
  return env.VIDEO_LINK_FILMSTRIP_ENABLED === true;
}

/** Plateformes permises : celles de l'image du moment (TikTok ; Instagram avec son interrupteur). */
function filmstripPlatformAllowed(platform: VideoPlatform): boolean {
  return platform === "tiktok" || (platform === "instagram" && env.VIDEO_LINK_FRAME_INSTAGRAM_ENABLED === true);
}

class FilmstripStop extends Error {
  constructor(
    public readonly status: number,
    public readonly body: FilmstripErrorBody
  ) {
    super(body.error);
  }
}

/** Une image du service vidéo, réencodée (1 280 px au plus, sans métadonnées) ; octets effacés aussitôt. */
async function filmstripImage(frame: WorkerFrame): Promise<VideoLinkFilmstripFrame> {
  let encoded: Buffer;
  let width: number;
  let height: number;
  try {
    ({ data: encoded, width, height } = await optimizePhotoWithSize(frame.data, VIDEO_LINK_MOMENT_EDGE, FILMSTRIP_QUALITY));
  } catch (error) {
    if (error instanceof ImageQueueFullError) throw new FilmstripStop(503, BUSY);
    throw new VideoWorkerError("invalid_response");
  }
  try {
    if (width < MIN_FRAME_EDGE || height < MIN_FRAME_EDGE) throw new VideoWorkerError("invalid_response");
    return { timeSeconds: frame.timeSeconds, image: `data:image/jpeg;base64,${encoded.toString("base64")}`, width, height };
  } finally {
    encoded.fill(0);
  }
}

/** Les images reçues, relues : 1 à 16, instants finis entre 0 et la durée (à une demi-seconde près), triées. */
export function checkFilmstripFrames(durationSeconds: number, frames: readonly WorkerFrame[]): WorkerFrame[] | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  if (frames.length < 1 || frames.length > FILMSTRIP_MAX_FRAMES) return null;
  for (const frame of frames) if (!Number.isFinite(frame.timeSeconds) || frame.timeSeconds < 0 || frame.timeSeconds > durationSeconds + 0.5) return null;
  return [...frames].sort((a, b) => a.timeSeconds - b.timeSeconds);
}

export interface VideoLinkFilmstripOptions {
  /** Réglages du service vidéo déjà lus (tests) ; sinon lus de src/env.ts au démarrage. */
  workerConfig?: VideoWorkerConfigState;
  /** Appel HTTP vers le service vidéo (tests : un faux) ; sinon fetch. */
  workerFetch?: VideoWorkerFetch;
  /** Délai de la demande au service vidéo (tests) ; sinon 30 s. */
  workerTimeoutMs?: number;
}

export default async function videoLinkFilmstripRoutes(fastify: FastifyInstance, options: VideoLinkFilmstripOptions) {
  // Mêmes réglages que l'image du moment (lus une fois ; l'avertissement d'un
  // réglage invalide est déjà écrit par routes/videoLinkAnalysis.ts).
  const configState = options.workerConfig ?? readVideoWorkerConfig(env);
  let running = 0;

  function filmstripReady(): VideoWorkerConfig | null {
    if (configState.state !== "ready" || env.VIDEO_LINK_FRAME_ENABLED !== true || !videoLinkFilmstripEnabled()) return null;
    return configState.config;
  }

  fastify.post(
    "/api/video-links/filmstrip",
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoLinkFilmstrip")],
      config: { rateLimitName: "videoLinkFilmstrip" as const },
      bodyLimit: BODY_LIMIT,
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "no-store");
      const config = filmstripReady();
      if (!config) return reply.code(503).send(DISABLED);
      const log = request.log;

      const body = typeof request.body === "object" && request.body !== null && !Array.isArray(request.body) ? (request.body as Record<string, unknown>) : {};
      const input = urlField.safeParse(body.url);
      // Plateforme refusée reconnue dans l'adresse elle-même : aucun appel.
      const parsed = input.success ? parseVideoLink(input.data) : null;
      if (!input.success || !parsed || (parsed.kind === "video" && !filmstripPlatformAllowed(parsed.link.platform))) return reply.code(400).send(INVALID_LINK);

      const resolved = await resolveVideoLink(input.data, {
        beforeFetch: () => consumeRateLimit(request, "videoShortLink") && consumeRateLimit(request, "videoShortLinkGlobal"),
      });
      if (!resolved.link) {
        const transient = resolved.issue === "unreachable" || resolved.issue === "rate_limited";
        return transient ? reply.code(503).send(UNAVAILABLE) : reply.code(400).send(INVALID_LINK);
      }
      const link = resolved.link;
      if (!filmstripPlatformAllowed(link.platform)) return reply.code(400).send(INVALID_LINK);
      const platform = link.platform;
      const workerUrl = workerVideoUrl(link);
      if (!workerUrl) return reply.code(400).send(INVALID_LINK);

      if (running >= MAX_PARALLEL_FILMSTRIPS) return reply.code(503).send(BUSY);
      if (!consumeRateLimit(request, "videoLinkFetchGlobal")) return reply.code(503).send(BUSY);

      running += 1;
      let workerFrames: WorkerFrame[] = [];
      const startedAt = Date.now();
      try {
        // Sans instant : les images de toute la vidéo (le service les choisit nettes et distinctes).
        const fetched = await fetchVideoFrames(config, { url: workerUrl, platform }, { fetcher: options.workerFetch, timeoutMs: options.workerTimeoutMs });
        workerFrames = fetched.frames;
        const workerMs = Date.now() - startedAt;
        const ordered = checkFilmstripFrames(fetched.durationSeconds, workerFrames);
        if (!ordered) throw new VideoWorkerError("invalid_response");
        const frames: VideoLinkFilmstripFrame[] = [];
        for (const frame of ordered) frames.push(await filmstripImage(frame));
        // Des nombres seulement : jamais l'adresse, les instants ni les images.
        log.info({ platform, frames: frames.length, workerMs, totalMs: Date.now() - startedAt }, "Pellicule d'une vidéo");
        const response: VideoLinkFilmstripResponse = { durationSeconds: fetched.durationSeconds, frames };
        return reply.send(response);
      } catch (error) {
        if (error instanceof FilmstripStop) return reply.code(error.status).send(error.body);
        if (error instanceof VideoWorkerError) {
          const fields = { platform, failure: error.kind, status: error.status };
          if (CONFIG_FAILURES.has(error.kind)) log.error(fields, "Pellicule d'une vidéo : service vidéo mal réglé");
          else log.warn(fields, "Pellicule d'une vidéo : service vidéo en échec");
          if (SERVICE_FAILURES.has(error.kind)) noteFailure(log, "service_video");
          const failure = WORKER_FAILURE_REPLIES[error.kind];
          return reply.code(failure.status).send(failure.body);
        }
        throw error;
      } finally {
        running -= 1;
        // Effacées dès la réponse (ou dès l'échec) : le serveur ne garde rien.
        wipeFrames(workerFrames);
      }
    }
  );
}
