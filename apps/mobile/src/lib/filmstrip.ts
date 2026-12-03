// La pellicule (retours du build 5, lot « lecteur Instagram ») : quand le
// lecteur ne peut pas lire une vidéo Instagram, quelques images fixes de toute
// la vidéo, tirées par notre service vidéo (POST /api/video-links/filmstrip),
// défilent sous la grande barre (un cran par image). Logique pure et testée ;
// imports relatifs : fichier testé par vitest.
import type { VideoLinkFilmstripFrame, VideoLinkFilmstripResponse } from "@monapp/shared-types";
import type { FallbackReason } from "./player-decision";

const IMAGE_PREFIX = "data:image/jpeg;base64,";
/** Images admises au plus (le serveur en rend 16 au plus). */
export const FILMSTRIP_MAX_FRAMES = 16;
const MAX_SIDE = 4_000;

const isSide = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SIDE;
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Réponse du serveur relue sans confiance aveugle : durée finie > 0, 1 à 16 images JPEG « data: », tailles
 * entières, instants dans la vidéo (à une demi-seconde près) et dans l'ordre du temps. Sinon null. */
export function parseFilmstrip(body: unknown): VideoLinkFilmstripResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  const duration = record.durationSeconds;
  if (!isTime(duration) || duration <= 0) return null;
  if (!Array.isArray(record.frames) || record.frames.length < 1 || record.frames.length > FILMSTRIP_MAX_FRAMES) return null;
  const frames: VideoLinkFilmstripFrame[] = [];
  for (const item of record.frames as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const frame = item as Record<string, unknown>;
    if (typeof frame.image !== "string" || !frame.image.startsWith(IMAGE_PREFIX) || frame.image.length <= IMAGE_PREFIX.length) return null;
    if (!isSide(frame.width) || !isSide(frame.height) || !isTime(frame.timeSeconds) || frame.timeSeconds > duration + 0.5) return null;
    const previous = frames[frames.length - 1];
    if (previous && frame.timeSeconds < previous.timeSeconds) return null;
    frames.push({ timeSeconds: frame.timeSeconds, image: frame.image, width: frame.width, height: frame.height });
  }
  return { durationSeconds: duration, frames };
}

/** L'image la plus proche d'un instant (la première à égalité). */
export function nearestStopIndex(stops: readonly number[], seconds: number): number {
  let best = 0;
  for (let index = 1; index < stops.length; index += 1) if (Math.abs(stops[index]! - seconds) < Math.abs(stops[best]! - seconds)) best = index;
  return best;
}

/** Le cran le plus proche (la barre « s'aimante » sur les images). */
export function snapToStop(stops: readonly number[], seconds: number): number {
  return stops.length === 0 ? seconds : stops[nearestStopIndex(stops, seconds)]!;
}

/** « ‹ » « › » : l'image d'avant ou d'après celle qui est montrée ; null au bout (rien ne bouge). */
export function adjacentStop(stops: readonly number[], seconds: number, direction: 1 | -1): number | null {
  if (stops.length === 0) return null;
  const next = nearestStopIndex(stops, seconds) + direction;
  return next >= 0 && next < stops.length ? stops[next]! : null;
}

/** Les raisons pour lesquelles le lecteur Instagram ne peut pas lire : vidéo absente de sa page, refus ou
 * silence d'Instagram, lecteur muet ou arrêté, deux images du moment ratées de suite. Jamais un accord
 * refusé, un lecteur coupé (build, serveur, « player_off ») ni le site. */
const UNPLAYABLE: ReadonlySet<FallbackReason> = new Set(["embed_not_playable", "embed_refused", "embed_busy", "no_answer", "webview_error", "snapshot_failed"]);

/** Après un lecteur qui ne peut pas lire : la pellicule (app iPhone, Instagram, vidéo reconnue, annoncée par le
 * serveur, pas déjà essayée pour ce lien), sinon l'écran de secours de l'étape 1. Pellicule coupée : toujours
 * l'écran de secours, exactement comme sans elle. */
export function afterUnplayable(input: { reason: FallbackReason; platform: string | null; os: string; announced: boolean; linkKnown: boolean; tried: boolean }): "filmstrip" | "guide" {
  if (!input.announced || input.tried || !input.linkKnown) return "guide";
  if (input.os !== "ios" || input.platform !== "instagram") return "guide";
  return UNPLAYABLE.has(input.reason) ? "filmstrip" : "guide";
}
