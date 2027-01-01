import type { FastifyInstance } from "fastify";
import { exclusionReason, withoutDuplicates } from "./matchFilters.js";
import { isListingPage } from "../lib/listingPage.js";
import { withoutDubiousOffers } from "../lib/shopTrust.js";
import { measureLens, type FilterCounts, type LensMeasure } from "./lensMeasure.js";
import { DEFAULT_LOCALE, type SearchLocale } from "./lensSettings.js";
import { serpApiProvider } from "./serpapi.js";
import type { ImageSearchResponse, ProviderVisualMatch, SearchProvider } from "./searchProvider.js";

export interface VisualMatch {
  rank: number;
  productName: string;
  /** Petite vignette hébergée par Google — toujours présente, sert de repli. */
  imageUrl: string;
  /** Image originale du marchand (haute définition), quand fournie. */
  imageHdUrl: string | null;
  merchantName: string | null;
  merchantUrl: string;
  priceValue: number | null;
  currency: string | null;
  /** Stock annoncé par Google Lens (alertes prix et stock), seulement quand
   * il l'annonce : true (en stock) ou false (épuisé). Jamais rangé dans
   * product_matches ; gardé dans le cache avec la réponse. */
  inStock?: boolean;
}

/** Le fournisseur de la recherche par image (un seul adaptateur pour
 * l'instant). Son nom est rangé avec chaque recherche. */
export const IMAGE_SEARCH_PROVIDER: SearchProvider = serpApiProvider;

// Nombre de propositions gardées (programme, étape 4.A, confirmé par le
// fondateur au Lot S : jusqu'à 30, l'app en montre 12 puis « Voir plus »).
// Google Lens en renvoie ~60, dont beaucoup sans prix.
export const MAX_MATCHES = 30;
// Règle des prix (décision du fondateur du 2026-10-21, petit lot) : aux 30
// premières s'ajoutent au plus 10 propositions avec un prix trouvées plus loin,
// dans l'ordre de Google. Rien n'est retiré : la liste passe à 40 au plus.
export const MAX_PRICED_ADDITIONS = 10;

type UsableMatch = ProviderVisualMatch & { title: string; link: string };

/** Titre, lien et image présents. */
function isComplete(match: ProviderVisualMatch): match is UsableMatch {
  return Boolean(match.title && (match.thumbnail || match.image) && match.link);
}

// Ce que la base sait ranger (product_matches) : aucun caractère nul, une
// devise de 3 caractères au plus (char(3)), un prix de moins de 100 millions
// (numeric(10,2)). Une valeur étrange n'annule jamais la proposition, ni les
// autres : le texte est nettoyé, le prix retiré (2026-10-15). Mêmes limites
// pour les propositions de Google Shopping (voie C, services/textSearch.ts).
const MAX_CURRENCY_CHARACTERS = 3;
export const MAX_PRICE = 99_999_999.99;

function withoutNul(text: string | undefined): string | undefined {
  return text?.replace(/\u0000/g, "");
}

export function withCleanTexts(match: ProviderVisualMatch): ProviderVisualMatch {
  return { ...match, title: withoutNul(match.title), link: withoutNul(match.link), source: withoutNul(match.source), thumbnail: withoutNul(match.thumbnail), image: withoutNul(match.image) };
}

// Un seul séparateur, suivi d'exactement trois chiffres (« 34,965 € ») : des
// milliers ou des décimales, selon la langue. Le fournisseur y lit toujours des
// milliers (essai du 1er janvier 2027 : des bottines à 34,965 €, soit 34,97 €,
// affichées 34 965 €).
const ONE_SEPARATOR_THREE_DIGITS = /^\D*(\d{1,3})([.,])(\d{3})\D*$/;

/** Le nombre d'un prix du fournisseur, relu avec la langue de la recherche
 * (`hl`) quand son texte est à double sens : le séparateur des décimales de
 * cette langue donne le prix au centime, celui des milliers garde le nombre
 * reçu, un autre ne prouve rien : aucun prix (la page de la boutique le
 * donnera peut-être). Sans texte, ou texte sans double sens : le nombre reçu. */
function readAmount(price: ProviderVisualMatch["price"], hl: string): number | undefined {
  const value = price?.extracted_value;
  const written = ONE_SEPARATOR_THREE_DIGITS.exec(price?.value ?? "");
  if (value === undefined || !written) return value;
  const [, units, separator, rest] = written;
  const parts = new Intl.NumberFormat(hl, { useGrouping: true }).formatToParts(1234567.8);
  if (units!.startsWith("0") || parts.some((part) => part.type === "decimal" && part.value === separator)) return Math.round(Number(`${units}.${rest}`) * 100) / 100;
  return parts.some((part) => part.type === "group" && part.value === separator) ? value : undefined;
}

/** Prix et devise rangeables tels quels, sinon aucun prix. Un prix sans devise
 * n'est pas gardé : sa devise n'est jamais devinée (avant le lot « premier
 * essai », il était enregistré en euros et affiché comme tel). `hl` : la langue
 * de la recherche, celle dans laquelle le prix est écrit (readAmount). */
export function storablePrice(price: ProviderVisualMatch["price"], hl: string = DEFAULT_LOCALE.hl): Pick<VisualMatch, "priceValue" | "currency"> {
  const value = readAmount(price, hl);
  const currency = withoutNul(price?.currency)?.trim() || null;
  const currencyFits = currency !== null && [...currency].length <= MAX_CURRENCY_CHARACTERS;
  if (value === undefined || !Number.isFinite(value) || value < 0 || value > MAX_PRICE || !currencyFits) {
    return { priceValue: null, currency: null };
  }
  return { priceValue: value, currency };
}

/** Le prix d'une proposition : aucun pour une page de liste reconnue à coup
 * sûr (lib/listingPage.ts, 30 décembre 2026) — c'est celui d'une autre pièce.
 * Sa place dans la réponse ne change pas ici (l'IA des boutiques lit les
 * titres dans l'ordre de Google) : elle passe après les vraies pages à
 * l'affichage (lib/searchRows.ts). */
export function offerPrice(link: string, price: ProviderVisualMatch["price"], hl?: string): Pick<VisualMatch, "priceValue" | "currency"> {
  return isListingPage(link) ? { priceValue: null, currency: null } : storablePrice(price, hl);
}

// Rang renuméroté APRÈS filtrage : le rang de Google compte aussi les
// réseaux sociaux écartés, et une liste qui commençait au rang 2 posait
// problème ailleurs (audit Lot Q, ROB-04).
function toVisualMatch(match: UsableMatch, index: number, hl?: string): VisualMatch {
  return {
    rank: index + 1,
    productName: match.title,
    imageUrl: (match.thumbnail ?? match.image)!,
    imageHdUrl: match.image ?? null,
    merchantName: match.source ?? null,
    merchantUrl: match.link,
    ...offerPrice(match.link, match.price, hl),
    ...(typeof match.in_stock === "boolean" ? { inStock: match.in_stock } : {}),
  };
}

/** Propositions gardées, DANS L'ORDRE DE GOOGLE (du plus proche au moins proche
 * de l'image : décision du fondateur du 30 décembre 2026, « classer ces
 * résultats, peu importe le prix, le stock, etc., du plus proche de la
 * recherche » ; avant, un prix dans la devise du pays ou un site du pays
 * passait devant à partir de la septième), ce que chaque filtre a écarté, et le
 * rang d'origine chez Google des propositions ajoutées au-delà des 30 premières
 * (pour la mesure ; elles viennent donc après elles). `country` : pays de la recherche, dont le site passe devant quand un
 * marchand propose le même article sur plusieurs sites de pays ; `hl` : sa
 * langue, celle des prix écrits. */
export function filterVisualMatches(
  response: Pick<ImageSearchResponse, "matches" | "received">,
  country: string,
  hl?: string
): { matches: VisualMatch[]; counts: FilterCounts; addedRanks: number[]; dubious: { hidden: number; suspicious: number } } {
  const complete = response.matches.map(withCleanTexts).filter(isComplete);
  const reasons = complete.map((match) => exclusionReason(match.link));
  const buyable = complete.filter((_, index) => reasons[index] === null);
  const unique = withoutDuplicates(buyable, country);
  // Boutiques douteuses (lib/shopTrust.ts) : boutique masquée, ou prix très
  // bas ET adresse douteuse — jamais rangées, ni gardées dans le cache ; elles
  // ne prennent la place d'aucune autre. Comptées à part (hors mesure : un
  // compteur de plus demanderait une migration).
  const dubious = withoutDubiousOffers(unique, (match) => ({ merchantUrl: match.link, ...offerPrice(match.link, match.price, hl) }));
  const trusted = dubious.kept;
  const added = trusted.slice(MAX_MATCHES).filter((match) => offerPrice(match.link, match.price, hl).priceValue !== null).slice(0, MAX_PRICED_ADDITIONS);
  return {
    matches: [...trusted.slice(0, MAX_MATCHES), ...added].map((match, index) => toVisualMatch(match, index, hl)),
    counts: {
      removedIncomplete: response.received - complete.length,
      // Pages sans vente : écartées comme les réseaux sociaux et comptées avec
      // eux (removed_social) — un compteur à part demanderait une migration.
      removedSocial: reasons.filter((reason) => reason === "social" || reason === "no_sale").length,
      removedProfessional: reasons.filter((reason) => reason === "professional").length,
      removedDuplicates: buyable.length - unique.length,
    },
    addedRanks: added.flatMap((match) => (match.position === undefined ? [] : [match.position])),
    dubious: { hidden: dubious.hidden, suspicious: dubious.suspicious },
  };
}

export function toVisualMatches(matches: ProviderVisualMatch[], country: string): VisualMatch[] {
  return filterVisualMatches({ matches, received: matches.length }, country).matches;
}

export interface VisualSearchOptions {
  locale?: SearchLocale;
  /** Arrêt de l'appel (voie C : plafond fixe de 12 s) ; sans lui, le délai
   * d'avant (15 s). Jamais l'« Annuler » de la personne. */
  signal?: AbortSignal;
  /** Build 9, recherche précise : le mot d'une catégorie de la liste fermée
   * (services/lensCategories.ts), interrupteur LENS_CATEGORY_ENABLED allumé ;
   * absent ou null : l'appel d'avant, sans aucun mot. */
  query?: string | null;
}

export interface VisualSearchResult {
  matches: VisualMatch[];
  measure: LensMeasure;
  /** Rang d'origine chez Google des propositions ajoutées par la règle des prix. */
  addedRanks: number[];
  /** Code de réponse du fournisseur (rangé avec la recherche). */
  statusCode: number;
}

/** Interroge Google Lens (par le fournisseur de la recherche par image) à
 * partir d'une image publiquement accessible et renvoie une liste normalisée
 * de produits candidats, avec la mesure de la recherche. Une panne lève une
 * `ProviderFailure` classée (services/searchProvider.ts).
 *
 * Exactement UN appel au fournisseur (1 crédit), jamais de repli : l'ancien
 * repli en type=all doublait le coût de chaque échec pour un résultat
 * généralement aussi vide sur une image non recadrée (Lot S, décision du
 * fondateur). Un échec se traite désormais en recadrant, pas en relançant. */
export async function searchProductsByImageUrl(
  fastify: FastifyInstance,
  imageUrl: string,
  options: VisualSearchOptions = {}
): Promise<VisualSearchResult> {
  const locale = options.locale ?? DEFAULT_LOCALE;
  // Le signal n'est transmis que s'il est donné : sans lui, l'appel reste
  // exactement celui d'avant la voie C. De même pour le mot de la catégorie
  // (recherche précise) : sans lui, l'appel d'avant.
  const query = options.query || null;
  const response = query
    ? await IMAGE_SEARCH_PROVIDER.searchByImage(imageUrl, locale, options.signal, query)
    : options.signal
      ? await IMAGE_SEARCH_PROVIDER.searchByImage(imageUrl, locale, options.signal)
      : await IMAGE_SEARCH_PROVIDER.searchByImage(imageUrl, locale);
  const { matches, counts, addedRanks, dubious } = filterVisualMatches(response, locale.country, locale.hl);
  // Des nombres seulement : jamais une adresse ni un titre.
  if (dubious.hidden + dubious.suspicious > 0) fastify.log.info({ provider: IMAGE_SEARCH_PROVIDER.name, ...dubious }, "Offres douteuses écartées");
  if (matches.length === 0) {
    fastify.log.info({ provider: IMAGE_SEARCH_PROVIDER.name }, "Recherche visuelle sans résultat");
  }
  return { matches, measure: measureLens(response, counts, matches, locale.country), addedRanks, statusCode: response.statusCode };
}
