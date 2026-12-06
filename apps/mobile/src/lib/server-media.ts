// Voie B (build 7, lot « branchement ») : le client du RELAIS de notre serveur (lot « relais » :
// POST /api/video-links/media, puis GET /api/video-links/media/:mediaId). Le serveur fait chercher la vidéo ou les
// photos publiques par le service vidéo et les passe au téléphone sans rien garder (2 minutes en mémoire au plus).
// TikTok passe par lui (décision A du fondateur) ; Instagram seulement en second chemin, pour un reel que la page
// d'intégration ne donne pas (« je veux pouvoir lire toutes les vidéos »).
//
// Règles :
//  - le relais n'est appelé QUE si le statut des liens vidéo le dit allumé pour la plateforme (`media` pour TikTok,
//    `mediaInstagram` pour Instagram, valeur exacte `true`) ; Instagram : seulement un lien `/reel/` ou `/tv/` ;
//  - chaque fichier est rendu avec l'adresse de NOTRE serveur et l'en-tête d'autorisation du membre (le
//    téléchargeur, importMedia, envoie les en-têtes donnés) ;
//  - tout échec (code d'erreur, 404 d'un serveur plus ancien, réponse hors contrat, réseau) → `{ ok: false }` :
//    jamais d'exception, jamais de message ; c'est le repli (lecteur officiel) qui prend la suite ;
//  - l'adresse d'un fichier et l'autorisation ne sont jamais écrites dans un journal, une statistique ni une erreur.
import { normalizeVideoLink, type VideoPlatform } from "@monapp/shared-types";
import { readVideoLinkStatusBody, requestVideoLinkMedia, videoLinkMediaFile } from "./api";
import { ApiError } from "./api-error";
import { MEDIA_MAX_ITEMS, type MediaFailure, type RemoteMedia, type RemoteMediaItem, type SpotMediaContext } from "./spot-media";

/** Ce que le serveur laisse allumé : le relais TikTok (`media`) et le relais Instagram (`mediaInstagram`). */
export interface RelaySwitches {
  tiktok: boolean;
  instagram: boolean;
}

/** Repli : tout éteint (statut illisible, serveur plus ancien ou injoignable). */
export const RELAY_OFF: RelaySwitches = { tiktok: false, instagram: false };

/** Le statut n'a que ce temps pour répondre ; au-delà, le relais est tenu pour éteint (le repli ne doit pas attendre). */
export const RELAY_STATUS_TIMEOUT_MS = 4_000;

export type ServerMediaResult = { ok: true; media: RemoteMedia } | { ok: false; reason: MediaFailure };

/** Les deux interrupteurs, lus dans le statut : seule la valeur exacte `true` allume. */
export function relaySwitches(body: unknown): RelaySwitches {
  if (typeof body !== "object" || body === null) return RELAY_OFF;
  const record = body as Record<string, unknown>;
  return { tiktok: record.media === true, instagram: record.mediaInstagram === true };
}

/** Le statut, demandé à notre serveur (jamais à la plateforme) ; toute erreur, ou plus de 4 s : éteint. */
export async function fetchRelaySwitches(signal?: AbortSignal): Promise<RelaySwitches> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RELAY_STATUS_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    return relaySwitches(await readVideoLinkStatusBody(controller.signal));
  } catch {
    return RELAY_OFF;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Le relais accepte-t-il ce lien, avec ces interrupteurs ? TikTok : tout lien (le serveur résout les liens courts) ;
 * Instagram : un reel (`/reel/`, `/tv/`) seulement, jamais `/p/` (le serveur le refuse). */
export function relayAccepts(context: Pick<SpotMediaContext, "url" | "platform">, relay: RelaySwitches): boolean {
  if (context.platform === "tiktok") return relay.tiktok;
  if (context.platform !== "instagram" || !relay.instagram) return false;
  const link = normalizeVideoLink(context.url);
  return link !== null && link.platform === "instagram" && /^https:\/\/www\.instagram\.com\/(reel|tv)\//.test(link.canonicalUrl);
}

const MEDIA_ID = /^[0-9a-f]{32}$/;
const HANDLE = /^[a-z0-9._]{1,30}$/;
const VIDEO_TYPES = ["video/mp4", "video/quicktime"];
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

const isDimension = (value: unknown): value is number | null => value === null || (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 10_000);
const isBytes = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

/** Un fichier annoncé par le relais, vérifié (forme du contrat), ou null. */
interface RelayFile {
  mediaId: string;
  width: number | null;
  height: number | null;
}
function relayFile(raw: unknown, types: readonly string[]): RelayFile | null {
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if (typeof file.mediaId !== "string" || !MEDIA_ID.test(file.mediaId)) return null;
  if (typeof file.contentType !== "string" || !types.includes(file.contentType)) return null;
  if (!isBytes(file.bytes)) return null;
  const width = file.width ?? null;
  const height = file.height ?? null;
  if (!isDimension(width) || !isDimension(height)) return null;
  return { mediaId: file.mediaId, width, height };
}

/** La réponse 200 du relais, lue sans confiance aveugle : une vidéo, ou des photos (1 à 20 ; au-delà, `too_large`,
 * le lecteur de Spotto n'en montre pas plus), le nom du compte s'il a une forme sûre, et l'adresse canonique du lien
 * (`canonicalUrl`, ajout de la relecture finale) si c'est bien celle d'une publication de cette plateforme, sinon null. */
export type RelayAnswer =
  | { ok: true; kind: "video"; file: RelayFile; durationSeconds: number | null; creatorHandle: string | null; canonicalUrl: string | null }
  | { ok: true; kind: "photos"; files: RelayFile[]; creatorHandle: string | null; canonicalUrl: string | null }
  | { ok: false; reason: MediaFailure };

/** L'adresse canonique annoncée par le relais, gardée seulement si elle se relit comme une publication de la plateforme
 * demandée (jamais une autre plateforme, un profil ou un lien court) ; sinon null. */
function relayCanonical(raw: unknown, platform: VideoPlatform | undefined): string | null {
  if (typeof raw !== "string" || !platform) return null;
  const link = normalizeVideoLink(raw);
  return link !== null && link.platform === platform ? link.canonicalUrl : null;
}

export function readRelayAnswer(body: unknown, platform?: VideoPlatform): RelayAnswer {
  if (typeof body !== "object" || body === null) return { ok: false, reason: "no_media" };
  const record = body as Record<string, unknown>;
  const handle = typeof record.creatorHandle === "string" && HANDLE.test(record.creatorHandle) ? record.creatorHandle : null;
  const canonicalUrl = relayCanonical(record.canonicalUrl, platform);
  if (record.kind === "video") {
    const file = relayFile(record, VIDEO_TYPES);
    const duration = record.durationSeconds ?? null;
    if (!file || !(duration === null || (typeof duration === "number" && Number.isFinite(duration) && duration > 0))) return { ok: false, reason: "no_media" };
    return { ok: true, kind: "video", file, durationSeconds: duration, creatorHandle: handle, canonicalUrl };
  }
  if (record.kind === "photos") {
    if (!Array.isArray(record.photos) || record.photos.length === 0) return { ok: false, reason: "no_media" };
    if (record.photos.length > MEDIA_MAX_ITEMS) return { ok: false, reason: "too_large" };
    const files = record.photos.map((photo) => relayFile(photo, PHOTO_TYPES));
    if (files.some((file) => file === null)) return { ok: false, reason: "no_media" };
    return { ok: true, kind: "photos", files: files as RelayFile[], creatorHandle: handle, canonicalUrl };
  }
  return { ok: false, reason: "no_media" };
}

/** Pourquoi le relais n'a rien donné, sans jamais lire le message (ni l'écrire) : le code seul. */
export function relayFailure(error: unknown, aborted: boolean): MediaFailure {
  if (aborted) return "cancelled";
  if (error instanceof ApiError) {
    const code = error.body?.error;
    // Éteint, lien refusé, privé, supprimé : rien à obtenir.
    if (code === "media_disabled" || code === "invalid_link" || code === "video_private" || code === "video_not_found") return "no_media";
    // Occupé, plafond atteint, service en panne : passager.
    if (code === "video_busy" || code === "rate_limited" || code === "video_unavailable" || error.status >= 500 || error.status === 429) return "unreachable";
    // 404 d'un serveur plus ancien (sans la route), compte inactif, réponse inconnue : rien à obtenir.
    return "no_media";
  }
  // Réseau coupé, session absente, réponse illisible : rien n'a pu être joint.
  return "unreachable";
}

/** Les adresses des fichiers d'une publication, servies par NOTRE serveur ; sinon pourquoi. Ne lève jamais. */
export async function fetchServerMedia(context: SpotMediaContext, opts: { signal?: AbortSignal } = {}): Promise<ServerMediaResult> {
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
  let body: unknown;
  try {
    body = await requestVideoLinkMedia(context.url, opts.signal);
  } catch (error) {
    return { ok: false, reason: relayFailure(error, opts.signal?.aborted === true) };
  }
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
  const answer = readRelayAnswer(body, context.platform);
  if (!answer.ok) return answer;
  try {
    const files = answer.kind === "video" ? [answer.file] : answer.files;
    const items: RemoteMediaItem[] = [];
    for (const file of files) {
      const access = await videoLinkMediaFile(file.mediaId);
      if (!access) return { ok: false, reason: "no_media" };
      items.push(
        answer.kind === "video"
          ? { kind: "video", url: access.url, width: file.width, height: file.height, durationSeconds: answer.durationSeconds, headers: access.headers }
          : { kind: "photo", url: access.url, width: file.width, height: file.height, headers: access.headers }
      );
    }
    const platform: VideoPlatform = context.platform;
    // L'adresse canonique du relais (un lien court TikTok résolu) : la publication est gardée, retrouvée et notée
    // sous la même clé que son lien complet (« Mes vidéos », « Une autre pièce de cette vidéo »).
    const url = answer.canonicalUrl ?? context.url;
    return { ok: true, media: { context: { url, platform, creatorHandle: context.creatorHandle ?? answer.creatorHandle }, items, origin: "server" } };
  } catch {
    return { ok: false, reason: "no_media" };
  }
}
