// Build 9, lot « Instagram prévisible » : les pièces déjà trouvées depuis une
// vidéo, vues de l'app. Logique PURE, testée par vitest (imports relatifs) :
// - la lecture prudente des réponses du serveur (jamais de confiance aveugle
//   dans le réseau : une pièce mal formée est écartée, jamais affichée) ;
// - quand montrer « C'est bien cette pièce » sous « Votre pièce » (lien
//   probable seulement : recherche associée à une vidéo par une capture) ;
// - l'envoi de l'attestation, avec UNE nouvelle tentative après 1 s si le
//   spot n'est pas encore noté (il part juste avant, lib/video-context.ts).
// Rien ici n'est gardé sur l'appareil ; aucun identifiant de membre n'arrive.
import type { VideoFoundPiece, VideoFoundPieceDetail, VideoPieceOffer, VideoSpotSource } from "@monapp/shared-types";
import { PROBABLE_PIECE_ATTEST } from "./player-flags";

/** Sources d'un lien probable : une recherche associée à la vidéo hors de notre lecteur (capture dans les 10 minutes). */
export const PROBABLE_SOURCES: readonly VideoSpotSource[] = ["share", "visual_intelligence", "app", "web"];
/** Attente avant la seule nouvelle tentative de l'attestation (spot pas encore noté). */
export const ATTEST_RETRY_MS = 1_000;

const KEY = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PIECES_MAX = 12;
const OFFERS_MAX = 40;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const webUrl = (value: unknown): string | null => (typeof value === "string" && /^https?:\/\//i.test(value) ? value : null);
const price = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const count = (value: unknown): number => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0);

/** Une pièce lue dans la réponse, ou null si elle est inutilisable (nom, image ou lien manquants). */
export function readFoundPiece(value: unknown): VideoFoundPiece | null {
  if (!isObject(value)) return null;
  const productKey = typeof value.productKey === "string" && KEY.test(value.productKey) ? value.productKey : null;
  const productName = text(value.productName);
  const imageUrl = webUrl(value.imageUrl);
  const merchantUrl = webUrl(value.merchantUrl);
  if (!productKey || !productName || !imageUrl || !merchantUrl) return null;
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
    finders: Math.max(1, count(value.finders)),
    confirmations: count(value.confirmations),
  };
}

/** GET /api/video-links/pieces : les pièces, dans l'ordre du serveur (12 au plus). */
export function readFoundPieces(body: unknown): VideoFoundPiece[] {
  const list = isObject(body) && Array.isArray(body.pieces) ? body.pieces : [];
  return list
    .map(readFoundPiece)
    .filter((piece): piece is VideoFoundPiece => piece !== null)
    .slice(0, PIECES_MAX);
}

function readOffer(value: unknown): VideoPieceOffer | null {
  if (!isObject(value)) return null;
  const productName = text(value.productName);
  const imageUrl = webUrl(value.imageUrl);
  const merchantUrl = webUrl(value.merchantUrl);
  if (!productName || !imageUrl || !merchantUrl) return null;
  return {
    productName,
    brand: text(value.brand),
    imageUrl,
    priceValue: price(value.priceValue),
    currency: text(value.currency),
    merchantName: text(value.merchantName),
    merchantUrl,
    isAffiliate: value.isAffiliate === true,
  };
}

/** GET /api/video-links/piece : la pièce, ses autres boutiques et le jour des prix ; null si la réponse est illisible. */
export function readFoundPieceDetail(body: unknown): VideoFoundPieceDetail | null {
  if (!isObject(body)) return null;
  const piece = readFoundPiece(body.piece);
  const notedOn = typeof body.notedOn === "string" && DAY.test(body.notedOn) ? body.notedOn : null;
  if (!piece || !notedOn) return null;
  const offers = (Array.isArray(body.offers) ? body.offers : [])
    .map(readOffer)
    .filter((offer): offer is VideoPieceOffer => offer !== null)
    .slice(0, OFFERS_MAX);
  return { piece, offers, notedOn };
}

/** « C'est bien cette pièce » sous « Votre pièce » : interrupteur allumé, recherche qui vient d'être lancée (pas un
 * résultat rouvert), associée à une vidéo par une source PROBABLE (jamais depuis notre lecteur : le lien y est déjà
 * certain), et avec des résultats. `enabled` : PROBABLE_PIECE_ATTEST (paramètre pour les tests). */
export function attestLineShown(
  input: { fromLaunch: boolean; source: VideoSpotSource | null; hasResults: boolean; searchId: string | null },
  enabled: boolean = PROBABLE_PIECE_ATTEST
): boolean {
  return enabled && input.fromLaunch && input.hasResults && input.searchId !== null && input.source !== null && PROBABLE_SOURCES.includes(input.source);
}

export type AttestAnswer = "attested" | "not_needed" | "spot_not_found";

/** Envoie l'attestation ; si le serveur répond « spot_not_found » (le spot part juste avant et peut ne pas être encore
 * noté), une seule nouvelle tentative après ATTEST_RETRY_MS. Une autre erreur remonte telle quelle. */
export async function attestWithRetry(send: () => Promise<AttestAnswer>, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<AttestAnswer> {
  const first = await send();
  if (first !== "spot_not_found") return first;
  await wait(ATTEST_RETRY_MS);
  return send();
}
