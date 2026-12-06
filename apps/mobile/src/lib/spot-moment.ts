// « Spotter ce moment » (retours du build 3, accord du fondateur du 26 novembre
// 2026) : quelle image part vers « Entourez la pièce » ? Logique pure, testée.
// Imports relatifs : fichier testé par vitest.
// - TikTok, serveur qui le permet (`frame: true`, lot 1) et temps du lecteur
//   connu : l'image du moment demandée à notre serveur, nette, sans les
//   pictogrammes de TikTok ;
// - sinon, ou si le serveur échoue : l'instantané de l'écran, s'il a passé le
//   contrôle (ni noir, ni blanc, ni flou : player-snapshot.ts) ;
// - sinon : aucune image ; instantané flou (lot 4b) : on reste sur le lecteur
//   (« Image floue à ce moment… ») ; noir, blanc ou impossible : l'écran de
//   secours (snapshot_failed).
// Lot 4b : l'instant est celui du doigt (timeAtTap), et l'instant noté avec
// le spot est celui de l'image rendue par le serveur s'il est proche
// (momentFromServer).
import type { VideoLinkFrameErrorCode, VideoLinkFrameResponse } from "@monapp/shared-types";
import type { PlayerPlatform } from "./player-link";

/** L'image du moment rendue par le serveur (api.ts fetchVideoLinkFrame, réponse vérifiée). */
export interface ServerFrame {
  image: string;
  width: number;
  height: number;
  /** Instant réel de l'image rendue (lot 4b) ; 0 quand le champ manquait (parseVideoLinkFrame). */
  timeSeconds?: number;
}

/** Instantané contrôlé (player-snapshot.ts). */
export interface SnapshotFrame {
  uri: string;
  width: number;
  height: number;
}

export type SnapshotError = "blank_frame" | "blurry_frame" | "other";

export type SpotImageChoice =
  | { source: "server"; image: string; width: number; height: number; timeSeconds: number | null }
  | { source: "snapshot"; uri: string; width: number; height: number }
  | { source: "none"; reason: "snapshot_failed" | "snapshot_blurry" };

/** TikTok : l'image du serveur d'abord ; sinon l'instantané net ; sinon le secours.
 * Instagram (build 7, lot 4 : le repli de la voie B) : l'instantané de l'écran
 * d'abord, ce que le membre voit (la carte d'Instagram ne suit pas toujours nos
 * sauts : captures 06-07) ; l'image du serveur seulement si l'instantané est
 * inutilisable. Un instantané présent alors que l'image du serveur est choisie
 * est à effacer par l'appelant (discardLocalFile). */
export function chooseSpotImage(input: { platform?: PlayerPlatform; server: ServerFrame | null; snapshot: SnapshotFrame | null; snapshotError: SnapshotError | null }): SpotImageChoice {
  const fromServer = (server: ServerFrame): SpotImageChoice => ({ source: "server", image: server.image, width: server.width, height: server.height, timeSeconds: server.timeSeconds ?? null });
  const fromSnapshot = (snapshot: SnapshotFrame): SpotImageChoice => ({ source: "snapshot", uri: snapshot.uri, width: snapshot.width, height: snapshot.height });
  if (input.platform === "instagram" && input.snapshot) return fromSnapshot(input.snapshot);
  if (input.server) return fromServer(input.server);
  if (input.snapshot) return fromSnapshot(input.snapshot);
  return { source: "none", reason: input.snapshotError === "blurry_frame" ? "snapshot_blurry" : "snapshot_failed" };
}

/** Demander l'image au serveur ? Serveur qui le permet (TikTok : `frame` ;
 * Instagram : `frame` ET `frameInstagram`, lot 4a) et temps du lecteur connu.
 * Dans le lot 4b, Instagram n'a jamais de temps : rien ne part pour lui. */
export function shouldAskServer(input: { platform: PlayerPlatform; frame: boolean; frameInstagram?: boolean; lastTime: number | null }): boolean {
  const allowed = input.platform === "tiktok" ? input.frame : input.frame && input.frameInstagram === true;
  return allowed && input.lastTime !== null && Number.isFinite(input.lastTime) && input.lastTime >= 0;
}

/** Au-delà de ce délai depuis le dernier temps reçu, on ne prolonge plus (le lecteur ne parle plus). */
export const TAP_EXTEND_MAX_MS = 1_500;

/** L'instant du doigt (lot 4b, lu AVANT toute attente) : en pause, la dernière position (que les sauts et
 * les pas écrivent) ; en lecture, le dernier temps reçu prolongé du temps écoulé depuis, s'il a moins de
 * 1,5 s, borné à la durée ; sinon le dernier temps tel quel ; aucun temps : null. */
export function timeAtTap(input: { lastTime: number | null; lastTimeAt: number | null; now: number; state: string | null; duration: number | null }): number | null {
  const { lastTime, lastTimeAt, now, state, duration } = input;
  if (lastTime === null || !Number.isFinite(lastTime) || lastTime < 0) return null;
  if (state !== "playing" || lastTimeAt === null) return lastTime;
  const elapsed = now - lastTimeAt;
  if (!(elapsed >= 0 && elapsed < TAP_EXTEND_MAX_MS)) return lastTime;
  const extended = Math.round((lastTime + elapsed / 1000) * 1000) / 1000;
  return duration !== null && Number.isFinite(duration) && duration > 0 ? Math.min(duration, extended) : extended;
}

/** Écart admis entre l'instant demandé et l'image rendue (la même tolérance que le serveur). */
export const SERVER_TIME_TOLERANCE_S = 1.5;

/** Moment noté avec le spot (secondes entières, vers le bas) quand l'image vient du serveur : l'instant
 * réel de l'image s'il est à 1,5 s au plus de l'instant visé, sinon l'instant visé. Un champ manquant
 * vaut 0 (parseVideoLinkFrame) : 0 n'est donc jamais pris pour un instant réel (sinon un moment visé à
 * 1,2 s serait noté « 0:00 ») ; viser avant 1 s donne de toute façon 0. */
export function momentFromServer(at: number | null, timeSeconds: number | null | undefined): number | null {
  const real = typeof timeSeconds === "number" && Number.isFinite(timeSeconds) && timeSeconds > 0 ? timeSeconds : null;
  if (at === null || !Number.isFinite(at)) return null;
  const chosen = real !== null && Math.abs(real - at) <= SERVER_TIME_TOLERANCE_S ? real : at;
  return Math.max(0, Math.floor(chosen));
}

/** Moment envoyé au serveur : arrondi à la milliseconde, borné à [0, 90] (durée maximale admise par le serveur). */
export function frameSeconds(lastTime: number): number {
  const safe = Number.isFinite(lastTime) ? lastTime : 0;
  return Math.round(Math.min(90, Math.max(0, safe)) * 1000) / 1000;
}

/** Code d'erreur de l'instantané (message de l'erreur levée par snapshotPlayer). */
export function snapshotErrorCode(error: unknown): SnapshotError {
  const message = error instanceof Error ? error.message : "";
  return message === "blank_frame" || message === "blurry_frame" ? message : "other";
}

/** Pourquoi l'image du serveur n'est pas venue (statistique player_frame_failed) :
 * un code du service vidéo, du serveur, ou de l'app. Jamais l'adresse ni le temps. */
export const FRAME_FAILURES = [
  "video_unavailable",
  "video_private",
  "video_too_long",
  "video_busy",
  "video_timeout",
  "invalid_link",
  "invalid_moment",
  "rate_limited",
  "server",
  "timeout",
  "network",
  "disabled",
  "invalid",
] as const;
export type FrameFailure = (typeof FRAME_FAILURES)[number];

/** Chaque code d'erreur que le serveur peut répondre (contrat partagé du lot 1,
 * VideoLinkFrameErrorCode) → raison de la statistique. Un code ajouté au
 * contrat sans être traité ici ne compile pas. L'app ne montre jamais le
 * message du serveur : elle retombe sur l'instantané ou le secours. */
const FRAME_ERROR_REASONS: Readonly<Record<VideoLinkFrameErrorCode, FrameFailure>> = {
  video_frame_disabled: "disabled",
  invalid_moment: "invalid_moment",
  invalid_link: "invalid_link",
  video_unavailable: "video_unavailable",
  video_private: "video_private",
  video_too_long: "video_too_long",
  video_busy: "video_busy",
  video_timeout: "video_timeout",
  rate_limited: "rate_limited",
  internal_error: "server",
};

/** Erreur de fetchVideoLinkFrame (ApiError { status, body.error }, « frame_timeout », réseau) → raison. */
export function frameFailureReason(error: unknown): FrameFailure {
  if (error instanceof Error && error.message === "frame_timeout") return "timeout";
  const record = typeof error === "object" && error !== null ? (error as { status?: unknown; body?: unknown }) : null;
  if (record && typeof record.status === "number") {
    const code = typeof record.body === "object" && record.body !== null ? (record.body as { error?: unknown }).error : undefined;
    if (code === "invalid_frame") return "invalid";
    if (typeof code === "string" && Object.prototype.hasOwnProperty.call(FRAME_ERROR_REASONS, code)) return FRAME_ERROR_REASONS[code as VideoLinkFrameErrorCode];
    if (record.status === 429) return "rate_limited";
    return "server";
  }
  return "network";
}

const FRAME_IMAGE_PREFIX = "data:image/jpeg;base64,";
const isFrameSide = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2_000;

/** Réponse de POST /api/video-links/frame (lot 1), vérifiée (jamais de confiance aveugle dans le réseau) :
 * une image JPEG en « data: », largeur et hauteur entières de 1 à 2 000. null : refusée. */
export function parseVideoLinkFrame(body: unknown): VideoLinkFrameResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  if (typeof record.image !== "string" || !record.image.startsWith(FRAME_IMAGE_PREFIX) || record.image.length <= FRAME_IMAGE_PREFIX.length) return null;
  if (!isFrameSide(record.width) || !isFrameSide(record.height)) return null;
  const timeSeconds = typeof record.timeSeconds === "number" && Number.isFinite(record.timeSeconds) ? record.timeSeconds : 0;
  return { image: record.image, width: record.width, height: record.height, timeSeconds };
}
