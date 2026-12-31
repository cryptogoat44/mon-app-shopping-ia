import type { WishlistItem as RemoteWishlistItem } from "@monapp/shared-types";
import { addWishlistItem, fetchCollectionWishlist, fetchSearch, fetchWishlist, listRecentSearches } from "@/lib/api";
import { matchToPiece, pieceTitle, toSpotResult } from "@/lib/spot-result";
import { ownedMarks } from "@/lib/owned-marks";
import { readKeptMatchAlerts } from "@/lib/wish-alerts";
import { HISTORY_PAGE_SIZE, matchesHistoryQuery } from "@/lib/recent-searches";
import type { Piece, SpotResult, WishlistItem } from "./types";

function wishlistRowToItem(row: RemoteWishlistItem): WishlistItem {
  return {
    id: row.id,
    name: row.title,
    reference: row.reference,
    material: null,
    imageUrl: row.imageUrl,
    imageHdUrl: row.imageHdUrl,
    edgeColor: row.edgeColor ?? null,
    priceFrom: row.priceMin,
    currency: row.currency,
    merchantName: row.merchantName,
    merchantUrl: row.merchantUrl,
    // Lien affilié de la pièce identifiée d'origine s'il existe, sinon le
    // lien marchand tel quel.
    affiliateUrl: row.affiliateUrl ?? row.merchantUrl,
    real: true,
    addedAt: row.createdAt,
    productMatchId: row.productMatchId,
  };
}

// Relit une recherche déjà faite (écran Résultat rouvert ou rechargé) —
// aucun nouvel appel SerpApi, seulement la lecture de ce qui est en base.
// Avec ce que la personne en a déjà gardé ou acheté, et l'alerte de ce qu'elle garde.
export async function loadSpotResult(searchId: string): Promise<SpotResult> {
  const search = await fetchSearch(searchId);
  return { ...toSpotResult(search), owned: { ...ownedMarks(search), alerts: readKeptMatchAlerts(search.wishlistAlerts) } };
}

// Branché sur le vrai historique de recherches (table product_searches) —
// même logique de reconnexion que getWishlist.
export async function getRecentlySpotted(): Promise<Piece[]> {
  return (await getRecentSearches()).map((entry) => entry.piece);
}

/** Recherches récentes avec leur meilleure proposition et leur date — pour
 * rouvrir un résultat depuis « Récemment spottées ». `limit` : 6 par défaut
 * côté serveur, 20 au plus (lib/recent-searches.ts). */
export async function getRecentSearches(limit?: number): Promise<{ searchId: string; createdAt: string; piece: Piece }[]> {
  const searches = await listRecentSearches(limit);
  return searches.flatMap((search) => {
    const best = search.matches[0];
    return best ? [{ searchId: search.id, createdAt: search.createdAt, piece: matchToPiece(best) }] : [];
  });
}

/** Le serveur ne sait pas encore chercher dans l'historique (plus ancien que l'app). */
export class HistorySearchUnavailableError extends Error {}

/** Une page de l'historique (lot « historique ») : 20 recherches, plus
 * anciennes que `before` ; avec `q`, seulement celles dont une pièce
 * correspond, et c'est CETTE pièce qui est renvoyée (rouverte en grand). Un
 * serveur qui renverrait une pièce qui ne correspond pas ignore `q` :
 * HistorySearchUnavailableError, jamais un résultat faux à l'écran. */
export async function getHistoryPage(options: { before?: string | null; q?: string | null }): Promise<{ searchId: string; createdAt: string; piece: Piece; kept?: true; alerted?: true; bought?: true; links?: true }[]> {
  const searches = await listRecentSearches(HISTORY_PAGE_SIZE, options);
  const q = options.q;
  if (q && searches.some((search) => search.matches[0] !== undefined && !matchesHistoryQuery(search.matches[0], q))) throw new HistorySearchUnavailableError();
  return searches.flatMap((search) => {
    const shown = search.matches[0];
    // Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : la pièce de la case est-elle
    // gardée ou achetée ? Dit par un serveur récent (lib/recent-search-state.ts) ; sinon rien, la case d'avant.
    return shown ? [{ searchId: search.id, createdAt: search.createdAt, piece: matchToPiece(shown), ...shownOwnership(search, shown.id), ...(search.complement?.suggestText === true || search.sourceUrl ? { links: true as const } : {}) }] : [];
  });
}

/** Les mentions de la case : seulement un vrai « oui » du serveur pour SA proposition (jamais `false` écrit : une case sans
 * mention garde exactement la forme d'avant). `alerted` : son alerte est allumée (la petite cloche). */
function shownOwnership(search: { wishlistMatchIds?: unknown; alertMatchIds?: unknown; vaultMatchIds?: unknown }, shownId: string): { kept?: true; alerted?: true; bought?: true } {
  const has = (ids: unknown) => Array.isArray(ids) && ids.includes(shownId);
  return { ...(has(search.wishlistMatchIds) ? { kept: true as const } : {}), ...(has(search.vaultMatchIds) ? { bought: true as const } : {}), ...(has(search.alertMatchIds) ? { alerted: true as const } : {}) };
}

// Branché sur le vrai backend (table wishlist_items) — "Garder" persiste
// vraiment pour les pièces issues d'une recherche réelle.
export async function getWishlist(cursor?: string): Promise<{ items: WishlistItem[]; nextCursor: string | null }> {
  const page = await fetchWishlist(cursor);
  return { items: page.items.map(wishlistRowToItem), nextCursor: page.nextCursor };
}

// Lot collections : les envies d'une de ses collections (puce de l'écran
// Envies), sous la même forme que getWishlist.
export async function getCollectionWishlist(collectionId: string, cursor?: string): Promise<{ items: WishlistItem[]; nextCursor: string | null }> {
  const page = await fetchCollectionWishlist(collectionId, cursor);
  return { items: page.items.map(wishlistRowToItem), nextCursor: page.nextCursor };
}

// Parcours 3 : l'Envie créée est rendue (son identifiant sert à allumer son
// alerte de baisse de prix, lib/keep-alert.ts) ; null pour une pièce de
// démonstration, qui n'en a pas.
export async function addToWishlist(piece: Piece): Promise<RemoteWishlistItem | null> {
  // Pièce de démonstration : pas de vraie pièce à référencer, rien n'est gardé.
  if (!piece.real) return null;
  return await addWishlistItem({
    title: pieceTitle(piece.name),
    imageUrl: piece.imageUrl,
    reference: piece.reference,
    priceMin: piece.priceFrom,
    currency: piece.currency,
    merchantName: piece.merchantName,
    merchantUrl: piece.merchantUrl,
    productMatchId: piece.id,
  });
}
