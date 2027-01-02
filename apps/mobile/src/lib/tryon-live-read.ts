// Vidéo et miroir de l'essayage : lecture stricte des réponses du serveur, comme lib/tryon-read.ts. Une réponse qui n'a pas la
// forme attendue n'est jamais crue : null, et l'appelant dit que ça n'a pas abouti.
// Logique pure, testée (tests/tryon-live-read.test.ts). Imports relatifs : fichier lu par vitest.
import type { TryonConsentReadResponse, TryonLiveBeatResponse, TryonLiveEndResponse, TryonLivePieceResponse, TryonLiveStartResponse, TryonVideoJobResponse } from "@monapp/shared-types";
import { isCount, isGuid, isIsoDate, isJpegDataUri, isRecord, readConsentReadResponse } from "./tryon-read";

const MAX_CODE_LENGTH = 60;
const MAX_MESSAGE_LENGTH = 300;
const MAX_TOKEN_LENGTH = 8_000;
const MAX_PROMPT_LENGTH = 4_000;
const MAX_ADDRESS_LENGTH = 4_000;

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/** GET /api/tryon/consent : l'accord propre à la vidéo, ou au miroir (« live ») ; absent tant qu'il n'y a rien à y accepter ni à
 * y retirer. */
export function readLiveConsent(body: unknown, mode: "video" | "live"): TryonConsentReadResponse["consent"] | null {
  return isRecord(body) ? readConsentReadResponse({ consent: body[mode] }) : null;
}

export function readVideoStart(body: unknown): string | null {
  return isRecord(body) && isGuid(body.eventId) ? body.eventId : null;
}

/** Le code et le message d'un échec : du texte borné, jamais cru sur parole (le catalogue a le sien pour les codes connus). */
export type VideoJob = { status: "pending" } | { status: "done" } | { status: "failed"; error: string; message: string | null };

export function readVideoJob(body: unknown): VideoJob | null {
  if (!isRecord(body)) return null;
  const status = body.status as TryonVideoJobResponse["status"];
  if (status === "pending" || status === "done") return { status };
  if (status !== "failed") return null;
  return { status, error: isText(body.error, MAX_CODE_LENGTH) ? body.error : "tryon_video_failed", message: isText(body.message, MAX_MESSAGE_LENGTH) ? body.message : null };
}

/** Une vidéo mp4 commence par sa boîte « ftyp » : une page d'erreur ou un fichier vide n'est jamais donné au lecteur. */
export function isMp4(bytes: Uint8Array): boolean {
  return bytes.length > 12 && String.fromCharCode(bytes[4]!, bytes[5]!, bytes[6]!, bytes[7]!) === "ftyp";
}

/** L'image de la pièce : une image JPEG en mémoire, ou à défaut son adresse https. */
function isGarment(value: unknown): value is string {
  return isJpegDataUri(value) || (isText(value, MAX_ADDRESS_LENGTH) && value.startsWith("https://"));
}

export function readLivePiece(body: unknown): TryonLivePieceResponse | null {
  if (!isRecord(body) || !isGarment(body.garmentImage) || !isText(body.prompt, MAX_PROMPT_LENGTH)) return null;
  return { garmentImage: body.garmentImage, prompt: body.prompt };
}

export function readLiveStart(body: unknown): TryonLiveStartResponse | null {
  const piece = readLivePiece(body);
  if (!piece || !isRecord(body) || !isGuid(body.eventId) || !isText(body.token, MAX_TOKEN_LENGTH) || !isIsoDate(body.expiresAt)) return null;
  if (!isCount(body.maxSeconds) || body.maxSeconds < 1) return null;
  return { ...piece, eventId: body.eventId, token: body.token, expiresAt: body.expiresAt, maxSeconds: body.maxSeconds };
}

export function readLiveBeat(body: unknown): TryonLiveBeatResponse | null {
  if (!isRecord(body) || !isCount(body.elapsedSeconds) || !isCount(body.maxSeconds)) return null;
  return { elapsedSeconds: body.elapsedSeconds, maxSeconds: body.maxSeconds };
}

export function readLiveEnd(body: unknown): TryonLiveEndResponse | null {
  if (!isRecord(body) || !isCount(body.seconds)) return null;
  return { seconds: body.seconds, remainingSeconds: isCount(body.remainingSeconds) ? body.remainingSeconds : null };
}
