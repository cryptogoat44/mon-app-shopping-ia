// « Garder » une carte qui mène à une page de liste (défaut signalé par le
// fondateur le 30 décembre 2026, lib/listingPage.ts) : quand la même
// recherche a la vraie page de la MÊME pièce, c'est elle qui est gardée.
// Règle stricte, sinon rien ne change :
// - le nom de la carte porte un numéro de référence (« 128238 »,
//   « 116610LN », « M47542 ») ; deux pièces qui se ressemblent seulement
//   n'en partagent jamais un, et un nom sans référence ne prouve rien ;
// - la vraie page porte cette référence ET tous les autres mots du nom (la
//   marque, le modèle), les mots de boutique et de vente en moins ;
// - elle n'est ni une page de liste, ni une page de Google, ni retirée
//   (boutiques douteuses), ni épuisée, ni trouvée avec « vos mots ».
// La mieux classée de celles-là. Aucun appel à l'extérieur : la base seule,
// et seulement quand la carte gardée est une page de liste.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { isGoogleLink, siteOf } from "../services/matchFilters.js";
import { allTokensPresent, referenceTokens, titleTokens } from "./lightSort.js";
import { isListingPage } from "./listingPage.js";
import { findOwnMatchRow, type OwnMatch } from "./ownMatches.js";
import { keptMatchRows, parseMatchRows, type MatchRow } from "./searchRows.js";
import { webUrlOrNull } from "./validation.js";
import { wordsOf } from "./wordSort.js";

/** Mots d'une page de liste ou d'une annonce qui ne nomment pas la pièce. */
const SALE_WORDS: ReadonlySet<string> = new Set([
  "ref", "reference", "references", "annonce", "annonces", "montre", "montres", "prix", "acheter", "achetez", "vente", "vendre", "occasion", "neuf", "neuve", "resultats", "offres",
  "listing", "listings", "watch", "watches", "price", "prices", "buy", "shop", "sale", "sell", "used", "new", "results", "offers", "all", "from", "online",
]);
const YEAR = /^(?:19|20)\d\d$/;

/** Un numéro de référence : 4 chiffres au moins (jamais une année), ou des
 * lettres et des chiffres mêlés, 5 signes au moins. */
export function isReferenceToken(word: string): boolean {
  if (YEAR.test(word)) return false;
  return /^\d{4,}$/.test(word) || (word.length >= 5 && /^[a-z\d]+$/.test(word) && /\d/.test(word) && /[a-z]/.test(word));
}

type NamedRow = Pick<MatchRow, "id" | "product_name" | "merchant_name" | "merchant_url">;

/** Ce que le nom d'une page de liste dit de la pièce, sans les mots de la boutique ni de la vente ; null sans référence. */
function pieceWords(listing: Omit<NamedRow, "id">): string[] | null {
  const shop = new Set([...wordsOf(listing.merchant_name ?? ""), ...wordsOf(siteOf(new URL(listing.merchant_url).hostname).name)]);
  const words = referenceTokens(listing.product_name).filter((word) => !shop.has(word) && !SALE_WORDS.has(word) && word.length >= 2);
  return words.some(isReferenceToken) && words.length >= 2 ? words : null;
}

/** La vraie page de la même pièce parmi les propositions de la même recherche (`rows`, par rang), ou null. Pure. */
export function realPageAmong(listing: Omit<NamedRow, "id">, rows: readonly MatchRow[]): MatchRow | null {
  const words = pieceWords(listing);
  if (!words) return null;
  const real = keptMatchRows(rows).find(
    (row) =>
      (row.origin ?? "lens") !== "words" &&
      row.in_stock !== false &&
      webUrlOrNull(row.merchant_url) !== null &&
      !isGoogleLink(row.merchant_url) &&
      !isListingPage(row.merchant_url) &&
      allTokensPresent(words, titleTokens(row.product_name))
  );
  return real ?? null;
}

/** La vraie page à garder à la place de `match` (un résultat de `userId`,
 * déjà vérifié) quand il mène à une page de liste ; null sinon, et dans le
 * doute. Ne lève jamais d'erreur : « Garder » garde alors la carte telle quelle. */
export async function realPageOfListing(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, match: Pick<OwnMatch, "id" | "merchantUrl">): Promise<MatchRow | null> {
  if (!isListingPage(match.merchantUrl)) return null;
  try {
    const listing = await findOwnMatchRow(fastify, userId, match.id);
    if (!listing) return null;
    const { data, error } = await fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", listing.search_id).order("rank", { ascending: true });
    const rows = error ? null : parseMatchRows(data);
    if (!rows) {
      log.error({ code: error?.code ?? null }, "Vraie page d'une pièce gardée : lecture impossible");
      return null;
    }
    return realPageAmong(listing, rows);
  } catch (error) {
    log.error({ errorName: error instanceof Error ? error.name : "inconnue" }, "Vraie page d'une pièce gardée : lecture impossible");
    return null;
  }
}
