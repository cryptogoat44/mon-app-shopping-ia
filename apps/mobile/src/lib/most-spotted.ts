// Build 11, croquis 52 « Les plus spottées cette semaine » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience » n° 25), vu de l'app. Logique PURE, testée par vitest (imports relatifs) :
// - la lecture prudente de la réponse du serveur (GET /api/video-links/most-spotted) : une pièce mal formée est
//   écartée, jamais affichée ; aucun identifiant de membre n'arrive (le serveur n'en envoie pas) ;
// - les réponses qui veulent dire « rien à montrer » (interrupteur du serveur MOST_SPOTTED_ENABLED coupé, ce qui est
//   le réglage par défaut ; mémoire des vidéos absente ; serveur plus ancien sans cette route) : la section disparaît,
//   jamais une phrase d'échec ;
// - où mène une pièce : sa page (app/(app)/spot/piece-video.tsx), ses boutiques sans nouvelle recherche.
// Rien ici n'est gardé sur l'appareil.
import type { MostSpottedPiece } from "@monapp/shared-types";
import { ApiError } from "./api-error";

/** Pièces montrées au plus (celles du serveur, dans son ordre). */
export const MOST_SPOTTED_SHOWN_MAX = 10;

const KEY = /^[0-9a-f]{64}$/;
/** L'adresse publique d'une vidéo, telle que la mémoire la garde (TikTok ou Instagram, https). */
const VIDEO_URL = /^https:\/\/www\.(tiktok|instagram)\.com\//;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const webUrl = (value: unknown): string | null => (typeof value === "string" && /^https?:\/\//i.test(value) ? value : null);
const price = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

/** Une pièce lue dans la réponse, ou null si elle est inutilisable (clé, nom, image, lien, vidéo ou nombre manquants). */
export function readMostSpottedPiece(value: unknown): MostSpottedPiece | null {
  if (!isObject(value)) return null;
  const productKey = typeof value.productKey === "string" && KEY.test(value.productKey) ? value.productKey : null;
  const productName = text(value.productName);
  const imageUrl = webUrl(value.imageUrl);
  const merchantUrl = webUrl(value.merchantUrl);
  const videoUrl = typeof value.videoUrl === "string" && VIDEO_URL.test(value.videoUrl) ? value.videoUrl : null;
  const members = typeof value.members === "number" && Number.isInteger(value.members) && value.members > 0 ? value.members : null;
  if (!productKey || !productName || !imageUrl || !merchantUrl || !videoUrl || members === null) return null;
  return {
    productKey,
    productName,
    brand: text(value.brand),
    imageUrl,
    priceMin: price(value.priceMin),
    currency: text(value.currency),
    merchantName: text(value.merchantName),
    merchantUrl,
    isAffiliate: value.isAffiliate === true,
    members,
    videoUrl,
  };
}

/** GET /api/video-links/most-spotted : les pièces, dans l'ordre du serveur (MOST_SPOTTED_SHOWN_MAX au plus). */
export function readMostSpotted(body: unknown): MostSpottedPiece[] {
  const list = isObject(body) && Array.isArray(body.pieces) ? body.pieces : [];
  return list
    .map(readMostSpottedPiece)
    .filter((piece): piece is MostSpottedPiece => piece !== null)
    .slice(0, MOST_SPOTTED_SHOWN_MAX);
}

/** Les 404 qui veulent dire « rien à montrer » : interrupteur coupé (« most_spotted_off »), mémoire des vidéos absente
 * (« video_memory_unavailable »), ou serveur plus ancien sans cette route (« Not Found »). */
export function mostSpottedOff(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 404) return false;
  const code = error.body?.error;
  return code === "most_spotted_off" || code === "video_memory_unavailable" || code === "Not Found";
}

/** La page de la pièce (« La pièce trouvée depuis cette vidéo ») : la vidéo où elle a été le plus trouvée, et sa clé. */
export function mostSpottedPieceRoute(piece: Pick<MostSpottedPiece, "videoUrl" | "productKey">) {
  return { pathname: "/spot/piece-video" as const, params: { url: piece.videoUrl, key: piece.productKey } };
}
