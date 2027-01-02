// Retours du build 5 (demandes 8, 10 et 11 du fondateur, 2 décembre 2026 :
// « ce que je veux c'est surtout pouvoir récupérer les images de la pièce et
// le prix ») : le prix et le stock que NOTRE serveur a lus sur la page
// publique de la boutique, pour une proposition que Google donnait sans prix
// (interrupteur du serveur MERCHANT_PAGE_FACTS_ENABLED ; éteint, rien de tout
// cela n'arrive et l'écran est celui du build 5).
//
// - Un prix lu se dit : « Prix lu sur le site ⓘ » (components/shop-price-note.tsx),
//   jamais « d'après Google » ; plusieurs prix sur la page : « à partir de ».
// - Rien ne saute : un prix déjà connu à l'ouverture compte comme un prix
//   (« price ») ; un prix arrivé pendant la visite s'écrit sur la carte, à sa
//   place (« attach »), et ne compte dans l'ordre, les sections et les filtres
//   qu'au prochain geste de tri ou de filtre (spot/result.tsx).
// - Les cartes affichées sans prix demandent le prix une seule fois chacune,
//   2 à la fois, 24 par écran au plus (createOfferQueue), et seulement quand
//   le serveur l'annonce (`shopOffers` de la recherche).
// Logique pure, testée. Imports relatifs ou de paquets : fichier lu par vitest.
import { readPriceShown, type ProductSearch, type ShopImage, type ShopOffer, type ShopSize, type ShopSizes } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../api/types";

/** Demandes « prix » en même temps, au plus. */
export const OFFER_CONCURRENCY = 2;
/** Demandes « prix » par écran de résultats, au plus. */
export const OFFER_MAX_PER_SCREEN = 24;

const URL_MAX = 2048;

/** Un prix lu, revérifié (jamais de confiance aveugle dans le réseau) ; toute autre forme : null. */
export function readShopOffer(value: unknown): ShopOffer | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const price = raw.price;
  const currency = raw.currency;
  const readAt = raw.readAt;
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  if (typeof readAt !== "string" || !Number.isFinite(Date.parse(readAt))) return null;
  return {
    price,
    currency,
    ...(raw.from === true ? { from: true as const } : {}),
    ...(typeof raw.inStock === "boolean" ? { inStock: raw.inStock } : {}),
    readAt,
  };
}

/** Tailles montrées au plus, et longueur au plus d'une taille (comme le serveur, lib/shopSizes.ts). */
const SIZES_MAX = 40;
const SIZE_LABEL_MAX = 20;

/** Les tailles lues par notre serveur sur la page de la boutique (demande du fondateur, 27 décembre 2026), revérifiées.
 * Une forme inattendue, ou aucune taille dont on sache si elle reste : null (rien n'est montré). */
export function readShopSizes(value: unknown): ShopSizes | null {
  if (!value || typeof value !== "object") return null;
  const { list, readAt } = value as Record<string, unknown>;
  if (!Array.isArray(list) || list.length === 0 || list.length > SIZES_MAX) return null;
  if (typeof readAt !== "string" || !Number.isFinite(Date.parse(readAt))) return null;
  const sizes: ShopSize[] = [];
  for (const entry of list as unknown[]) {
    if (!entry || typeof entry !== "object") return null;
    const { label, inStock } = entry as Record<string, unknown>;
    if (typeof label !== "string" || label.trim() === "" || label.length > SIZE_LABEL_MAX || sizes.some((size) => size.label === label)) return null;
    sizes.push({ label, ...(typeof inStock === "boolean" ? { inStock } : {}) });
  }
  return sizes.some((size) => size.inStock !== undefined) ? { list: sizes, readAt } : null;
}

/** L'image principale vérifiée par le serveur : https, tailles positives ; sinon null. */
export function readShopImage(value: unknown): ShopImage | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const { url, width, height } = raw;
  if (typeof url !== "string" || url.length > URL_MAX || !url.startsWith("https://")) return null;
  if (typeof width !== "number" || typeof height !== "number" || !(width > 0) || !(height > 0)) return null;
  return { url, width, height };
}

/** Le prix lu, dans la devise écrite par la page (« si la pièce a un prix, il faut l'afficher », fondateur, 31 décembre
 * 2026) : la règle commune readPriceShown, que le serveur applique déjà, revérifiée ici. Jamais converti. */
export function offerForCountry(offer: ShopOffer | null, country: string | undefined): ShopOffer | null {
  if (!offer || !country) return null;
  return readPriceShown(offer.currency, country) ? offer : null;
}

/** Une proposition reçoit un prix lu seulement si elle n'a pas de prix à elle. */
function lacksPrice(piece: Piece): boolean {
  return piece.priceFrom === null && piece.priceReadOnSite !== true;
}

/** Le prix lu compté comme un prix (ordre, sections, filtres, « Le moins cher ») ; le stock lu seulement si Google n'a rien dit. */
export function pieceWithOffer(piece: Piece, offer: ShopOffer): Piece {
  if (!lacksPrice(piece)) return piece;
  const stock = typeof piece.inStock !== "boolean" && typeof offer.inStock === "boolean" ? { inStock: offer.inStock, stockReadOnSite: true as const } : {};
  return { ...piece, shopOffer: offer, priceFrom: offer.price, currency: offer.currency, priceReadOnSite: true, ...stock };
}

/** Ajoute les prix lus aux propositions sans prix :
 * - « price » : comptés comme des prix (pieceWithOffer) ;
 * - « attach » : seulement écrits sur la carte (`shopOffer`), l'ordre, les
 *   sections et les filtres ne bougent pas.
 * Rien de neuf : le même objet. */
export function withOffers(result: SpotResult, offers: ReadonlyMap<string, ShopOffer>, mode: "price" | "attach"): SpotResult {
  if (offers.size === 0) return result;
  let changed = false;
  const merge = (pieces: Piece[]): Piece[] => {
    let listChanged = false;
    const next = pieces.map((piece) => {
      const offer = offers.get(piece.id);
      if (!offer || !lacksPrice(piece)) return piece;
      if (mode === "attach" && piece.shopOffer === offer) return piece;
      listChanged = true;
      return mode === "price" ? pieceWithOffer(piece, offer) : { ...piece, shopOffer: offer };
    });
    if (!listChanged) return pieces;
    changed = true;
    return next;
  };
  const pieces = merge(result.pieces);
  const complement = result.complement ? { ...result.complement, shopping: merge(result.complement.shopping), words: merge(result.complement.words) } : undefined;
  if (!changed) return result;
  return { ...result, pieces, ...(complement ? { complement } : {}) };
}

/** Le prix montré sur une carte ou la grande carte : celui de Google, ou celui lu sur le site (compté ou seulement écrit). */
export function shownPrice(piece: Pick<Piece, "priceFrom" | "currency" | "shopOffer" | "priceReadOnSite">): { amount: number; currency: string | null; from: boolean; read: boolean } | null {
  if (piece.priceFrom !== null) {
    const read = piece.priceReadOnSite === true;
    return { amount: piece.priceFrom, currency: piece.currency, from: read && piece.shopOffer?.from === true, read };
  }
  const offer = piece.shopOffer;
  return offer ? { amount: offer.price, currency: offer.currency, from: offer.from === true, read: true } : null;
}

/** Le stock montré : celui de Google d'abord ; sinon celui lu sur la page (`read`). Inconnu : null. */
export function shownStock(piece: Pick<Piece, "inStock" | "shopOffer" | "stockReadOnSite">): { inStock: boolean; read: boolean } | null {
  if (typeof piece.inStock === "boolean") return { inStock: piece.inStock, read: piece.stockReadOnSite === true };
  const read = piece.shopOffer?.inStock;
  return typeof read === "boolean" ? { inStock: read, read: true } : null;
}

/** La carte doit-elle demander son prix ? Une vraie proposition, sans prix, sans prix lu, quand le serveur l'annonce. */
export function offerWanted(piece: Pick<Piece, "real" | "priceFrom" | "shopOffer" | "priceReadOnSite">, enabled: boolean): boolean {
  return enabled && piece.real === true && piece.priceFrom === null && piece.priceReadOnSite !== true && piece.shopOffer === undefined;
}

/** Les prix lus que porte une recherche relue (`shopOffer` des propositions), par identifiant, pour le pays de la recherche. */
export function offersOfSearch(search: Pick<ProductSearch, "matches">, country: string | undefined): Map<string, ShopOffer> {
  const offers = new Map<string, ShopOffer>();
  for (const match of search.matches) {
    const offer = offerForCountry(readShopOffer(match.shopOffer), country);
    if (offer && match.priceMin === null) offers.set(match.id, offer);
  }
  return offers;
}

/** « Garder » (Envies) : le prix lu par nous n'est pas recopié dans l'Envie (ni dans son alerte) : la pièce telle que Google l'a donnée. */
export function withoutReadPrice(piece: Piece): Piece {
  if (piece.priceReadOnSite !== true && piece.stockReadOnSite !== true && piece.shopOffer === undefined) return piece;
  const { shopOffer: _offer, priceReadOnSite: _price, stockReadOnSite: _stock, ...rest } = piece;
  return {
    ...rest,
    ...(piece.priceReadOnSite ? { priceFrom: null, currency: null } : {}),
    ...(piece.stockReadOnSite ? { inStock: undefined } : {}),
  };
}

/** File des demandes « prix » d'un écran : une seule fois par proposition, `concurrency` à la fois, `max` au plus.
 * `enqueue` rend faux quand la demande n'est pas prise (déjà demandée, plafond atteint). Une panne vaut « pas de prix »
 * (jamais redemandée pendant la visite). */
export function createOfferQueue(
  fetcher: (matchId: string) => Promise<ShopOffer | null>,
  onOffer: (matchId: string, offer: ShopOffer) => void,
  options: { concurrency?: number; max?: number } = {},
) {
  const concurrency = options.concurrency ?? OFFER_CONCURRENCY;
  const max = options.max ?? OFFER_MAX_PER_SCREEN;
  const requested = new Set<string>();
  const waiting: string[] = [];
  let running = 0;
  let stopped = false;
  const pump = () => {
    while (!stopped && running < concurrency && waiting.length > 0) {
      const id = waiting.shift()!;
      running += 1;
      Promise.resolve()
        .then(() => fetcher(id))
        .catch(() => null)
        .then((offer) => {
          running -= 1;
          if (offer && !stopped) onOffer(id, offer);
          pump();
        });
    }
  };
  return {
    enqueue(matchId: string): boolean {
      if (stopped || requested.has(matchId) || requested.size >= max) return false;
      requested.add(matchId);
      waiting.push(matchId);
      pump();
      return true;
    },
    has: (matchId: string) => requested.has(matchId),
    /** L'écran se ferme : plus rien ne part, les réponses en route sont ignorées. */
    stop() {
      stopped = true;
      waiting.length = 0;
    },
  };
}
