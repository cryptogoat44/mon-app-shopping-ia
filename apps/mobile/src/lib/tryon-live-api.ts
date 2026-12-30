// Vidéo et miroir de l'essayage : les appels au serveur, et eux seuls (comme lib/tryon-api.ts pour la photo). Toutes les
// réponses sont relues (lib/tryon-live-read.ts). Chaque appel a son délai : passé ce temps, il est abandonné et l'erreur dit
// « pas de réponse » (LiveTimeoutError). Abandonné par l'écran (`signal`) : LiveCancelledError, rien à dire au membre.
// lib/tryon-live-flow.ts lit ces erreurs (`liveFailureOf`) et en fait un message. Aucun suivi d'usage, aucun journal : ni le
// jeton du direct, ni les images.
import type { TryonConsentRequest, TryonConsentState, TryonLiveBeatResponse, TryonLiveEndResponse, TryonLivePieceRequest, TryonLivePieceResponse, TryonLiveStartRequest, TryonLiveStartResponse } from "@monapp/shared-types";
import { authorizedFetch } from "./api";
import { abortForTimeout, wasTimedOut } from "./app-timeout";
import { TryonResponseError } from "./tryon-api";
import { isMp4, readLiveBeat, readLiveEnd, readLivePiece, readLiveStart, readVideoJob, readVideoStart, type VideoJob } from "./tryon-live-read";
import type { NewCabinMode } from "./tryon-modes";
import { isGuid, readConsentResponse } from "./tryon-read";

const TRYON_PATH = "/api/tryon";

/** Le serveur reçoit le clip (2 min au plus), le prépare puis le confie à son prestataire (90 s au plus) avant de répondre. */
const VIDEO_START_TIMEOUT_MS = 230_000;
/** La vidéo produite, relayée en entier. */
const VIDEO_CONTENT_TIMEOUT_MS = 180_000;
/** Un direct accordé et abandonné ici coûte sa durée entière : on attend sa réponse plus longtemps qu'une lecture. */
const LIVE_START_TIMEOUT_MS = 45_000;
/** Moins que l'écart entre deux signes de vie (5 s) : ils ne se chevauchent jamais. */
const LIVE_BEAT_TIMEOUT_MS = 4_500;
const SHORT_TIMEOUT_MS = 20_000;

export class LiveTimeoutError extends Error {
  constructor() {
    super("tryon_live_no_answer");
    this.name = "LiveTimeoutError";
  }
}

export class LiveCancelledError extends Error {
  constructor() {
    super("tryon_live_cancelled");
    this.name = "LiveCancelledError";
  }
}

/** Un appel, sa réponse lue jusqu'au bout, dans son délai. */
async function call<T>(timeoutMs: number, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (signal?.aborted) throw new LiveCancelledError();
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop);
  const timer = setTimeout(() => abortForTimeout(controller), timeoutMs);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (wasTimedOut(controller.signal)) throw new LiveTimeoutError();
    if (signal?.aborted) throw new LiveCancelledError();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

async function readJson<T>(timeoutMs: number, signal: AbortSignal | undefined, path: string, init: RequestInit, read: (body: unknown) => T | null): Promise<T> {
  return call(timeoutMs, signal, async (inner) => {
    const response = await authorizedFetch(`${TRYON_PATH}${path}`, { ...init, signal: inner });
    // Réponse coupée en route : l'erreur du réseau remonte telle quelle ; illisible : une réponse sans forme.
    const body: unknown = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
    const value = read(body);
    if (value === null) throw new TryonResponseError();
    return value;
  });
}

function eventPath(kind: "video" | "live", eventId: string, end = ""): string {
  if (!isGuid(eventId)) throw new TryonResponseError();
  return `/${kind}/${eventId}${end}`;
}

// ---- L'accord propre à Decart, un par mode (lus avec celui de la photo : fetchTryonConsents) ----

/** Le miroir s'appelle « live » dans le contrat du serveur. */
const consentMode = (mode: NewCabinMode) => (mode === "video" ? "video" : "live");

/** `version` : celle du texte affiché (TRYON_LIVE_CONSENT_TEXT_VERSION), jamais celle que le serveur annonce. */
export async function acceptLiveConsent(mode: NewCabinMode, version: string): Promise<TryonConsentState> {
  const body: TryonConsentRequest = { version, mode: consentMode(mode) };
  return readJson(SHORT_TIMEOUT_MS, undefined, "/consent", { method: "POST", body: JSON.stringify(body) }, readConsentResponse);
}

export async function withdrawLiveConsent(mode: NewCabinMode): Promise<TryonConsentState> {
  return readJson(SHORT_TIMEOUT_MS, undefined, `/consent?mode=${consentMode(mode)}`, { method: "DELETE" }, readConsentResponse);
}

// ---- La vidéo ----

export interface StartVideoRequest {
  itemId: string;
  /** Le clip filmé (lib/tryon-clip.ts, clipFile) : 1 à 10 s, 25 Mo au plus. */
  clip: Blob;
  /** « Cette personne, c'est moi » : dit par l'accord. Sans elle, rien ne part. */
  attestSelf: true;
  signal?: AbortSignal;
}

/** Envoie le clip ; rend l'identifiant de l'essai, à suivre avec fetchVideoJob. */
export async function startVideo({ itemId, clip, attestSelf, signal }: StartVideoRequest): Promise<string> {
  if (!isGuid(itemId) || attestSelf !== true) throw new TryonResponseError();
  const form = new FormData();
  // Les champs de texte partent avant le fichier : le serveur les lit sans l'attendre.
  form.append("itemId", itemId);
  form.append("attestSelf", "true");
  form.append("video", clip, "clip.mov");
  return readJson(VIDEO_START_TIMEOUT_MS, signal, "/video", { method: "POST", body: form }, readVideoStart);
}

/** Où en est la vidéo. À demander toutes les VIDEO_POLL_MS (lib/tryon-live-flow.ts). */
export async function fetchVideoJob(eventId: string, signal?: AbortSignal): Promise<VideoJob> {
  return readJson(SHORT_TIMEOUT_MS, signal, eventPath("video", eventId), { cache: "no-store" }, readVideoJob);
}

/** La vidéo produite, en entier : le serveur ne la donne pas par morceaux. À ranger avec keepResultClip (lib/tryon-clip.ts). */
export async function downloadVideo(eventId: string, signal?: AbortSignal): Promise<Uint8Array> {
  return call(VIDEO_CONTENT_TIMEOUT_MS, signal, async (inner) => {
    const response = await authorizedFetch(`${TRYON_PATH}${eventPath("video", eventId, "/content")}`, { cache: "no-store", signal: inner });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!isMp4(bytes)) throw new TryonResponseError();
    return bytes;
  });
}

// ---- Le miroir ----

/** Demande un direct. ⚠️ À appeler UNE fois, quand tout le reste est prêt (accord, caméra allumée) : un direct accordé puis
 * jamais commencé coûte sa durée entière. Le jeton vaut une minute. */
export async function startLive(itemId: string, signal?: AbortSignal): Promise<TryonLiveStartResponse> {
  if (!isGuid(itemId)) throw new TryonResponseError();
  const body: TryonLiveStartRequest = { itemId, attestSelf: true };
  return readJson(LIVE_START_TIMEOUT_MS, signal, "/live", { method: "POST", body: JSON.stringify(body) }, readLiveStart);
}

/** Signe de vie : dès la connexion, puis toutes les LIVE_BEAT_MS (lib/tryon-live-flow.ts). */
export async function beatLive(eventId: string, signal?: AbortSignal): Promise<TryonLiveBeatResponse> {
  return readJson(LIVE_BEAT_TIMEOUT_MS, signal, eventPath("live", eventId, "/beat"), { method: "POST" }, readLiveBeat);
}

/** Fin du direct, sans effet s'il l'est déjà. Pas de `signal` : elle doit partir même quand l'écran se ferme. */
export async function endLive(eventId: string): Promise<TryonLiveEndResponse> {
  return readJson(SHORT_TIMEOUT_MS, undefined, eventPath("live", eventId, "/end"), { method: "POST" }, readLiveEnd);
}

/** Une autre pièce pendant le direct : son image et sa consigne, à donner telles quelles. */
export async function changeLivePiece(eventId: string, itemId: string, signal?: AbortSignal): Promise<TryonLivePieceResponse> {
  if (!isGuid(itemId)) throw new TryonResponseError();
  const body: TryonLivePieceRequest = { itemId };
  return readJson(SHORT_TIMEOUT_MS, signal, eventPath("live", eventId, "/piece"), { method: "POST", body: JSON.stringify(body) }, readLivePiece);
}
