// Tri et filtre des résultats (demande du fondateur, 2026-11-08 : « je veux
// les prix »). Écran Résultat seulement, affichage seulement : le serveur, ses
// résultats et leurs rangs ne changent pas.
// - « Pertinence » (par défaut) : l'écran d'aujourd'hui, inchangé (grande
//   carte, sections, « Sans prix » replié : lib/price-first.ts).
// - « Prix croissant » / « Prix décroissant » : la même page qu'en
//   « Pertinence » (retours du build 5, « le même écrin partout ») : en grand,
//   la première du tri (ou la carte touchée), puis toutes les autres
//   propositions (recherche visuelle, boutiques, vos mots), triées par prix,
//   en cartes à deux colonnes sous « Autres propositions ».
// - Une devise n'est jamais convertie ni comparée à une autre : le tri se fait
//   dans la devise la plus fréquente des résultats ; les autres devises
//   viennent après, chacune triée à part ; les propositions sans prix en
//   dernier, dans l'ordre de la recherche.
// - « Avec prix seulement » masque les propositions sans prix, dans tous les modes.
// - « En stock seulement » (lot « stock visible ») masque les offres que Google
//   disait épuisées au moment de la recherche, dans tous les modes ; celles
//   dont le stock est inconnu restent.
// - Build 11 (point 7a) : en « Pertinence », la grande carte n'est jamais
//   retirée par ces deux filtres (la page sautait) ; elle reste à sa place,
//   estompée, avec ce qui lui manque (« Sans prix affiché », « Épuisée »).
// - Les indices restent ceux de la liste complète de l'écran (allPieces) :
//   chaque carte et ses boutons visent toujours sa propre pièce.
// Logique pure, testée. Imports relatifs : fichier testé par vitest.
import { alertCurrency, COUNTRY_CURRENCIES } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../api/types";
import { allPieces, type IndexedPiece } from "./result-sections";
import { hasPrice, isSoldOut, priceFirstSections, type PriceFirstSections } from "./price-first";

type ResultLists = Pick<SpotResult, "pieces" | "complement">;

export const RESULT_SORTS = ["relevance", "price_asc", "price_desc"] as const;
export type ResultSort = (typeof RESULT_SORTS)[number];
export type PriceSort = Exclude<ResultSort, "relevance">;

/** Le tri (pour la recherche en cours, spot/result.tsx) et les filtres choisis (gardés sur l'appareil, preferences-context.tsx). */
export interface ResultView {
  sort: ResultSort;
  withPriceOnly: boolean;
  /** « En stock seulement » (lot « stock visible »). Absent : non (choix
   * gardé avant ce lot, ou jamais touché). */
  inStockOnly?: boolean;
}

export const DEFAULT_RESULT_VIEW: ResultView = { sort: "relevance", withPriceOnly: false };

export const RESULT_VIEW_STORAGE_KEY = "spotto.tri-resultats";

export function isPriceSort(sort: ResultSort): sort is PriceSort {
  return sort === "price_asc" || sort === "price_desc";
}

/** Valeur gardée sur l'appareil ; illisible ou absente : le choix par défaut. */
export function parseResultView(raw: unknown): ResultView {
  if (typeof raw !== "string") return DEFAULT_RESULT_VIEW;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULT_RESULT_VIEW;
    const { sort, withPriceOnly, inStockOnly } = value as { sort?: unknown; withPriceOnly?: unknown; inStockOnly?: unknown };
    return {
      sort: typeof sort === "string" && (RESULT_SORTS as readonly string[]).includes(sort) ? (sort as ResultSort) : "relevance",
      withPriceOnly: withPriceOnly === true,
      ...(inStockOnly === true ? { inStockOnly: true } : {}),
    };
  } catch {
    return DEFAULT_RESULT_VIEW;
  }
}

export function serializeResultView(view: ResultView): string {
  return JSON.stringify({ sort: view.sort, withPriceOnly: view.withPriceOnly, ...(view.inStockOnly === true ? { inStockOnly: true } : {}) });
}

/** Ce que l'app garde d'un tri et d'un filtre choisis, en mémoire comme sur
 * l'appareil : les filtres seulement (b9 : un « Prix décroissant » choisi une
 * fois passait des articles chers hors sujet devant la vraie pièce à toutes
 * les recherches suivantes). Le tri vaut pour la recherche en cours
 * (spot/result.tsx) : chaque nouvelle recherche s'ouvre en « Pertinence », et
 * un tri gardé par une version précédente de l'app est ignoré. */
export function keptResultView(view: ResultView): ResultView {
  return { ...view, sort: DEFAULT_RESULT_VIEW.sort };
}

// ---- Devises ----

// Écritures d'une même devise : Google Lens écrit souvent un symbole, Google
// Shopping un code (« EUR ») — LA table de packages/shared-types
// (alertCurrency, COUNTRY_CURRENCIES), la même que lib/foreign-shop.ts, le
// serveur et les alertes prix ; jamais une copie ici. « $ » seul n'est le
// dollar américain que pour une recherche faite aux États-Unis (ailleurs :
// dollar canadien, australien…) ; il reste à part sinon, comme toute écriture
// que la table ne connaît pas (un groupe à elle, jamais mêlé aux autres).

/** La devise d'un prix, écrite d'une seule façon (« € » et « EUR » → « EUR »).
 * null sans devise. `country` : pays de la recherche (lib/foreign-shop.ts). */
export function currencyKey(currency: string | null | undefined, country?: string): string | null {
  const code = currency?.trim().toUpperCase();
  if (!code) return null;
  return alertCurrency(code, country ?? null) ?? code;
}

/** Un prix qu'on peut trier : supérieur à 0 (un prix à 0 est une donnée
 * douteuse, relecture ORD-8) et avec sa devise. */
function sortablePrice(piece: Pick<Piece, "priceFrom" | "currency">, country?: string): { amount: number; currency: string } | null {
  const currency = currencyKey(piece.currency, country);
  if (piece.priceFrom === null || !(piece.priceFrom > 0) || currency === null) return null;
  return { amount: piece.priceFrom, currency };
}

export interface CurrencyGroup {
  currency: string;
  /** Propositions avec un prix dans cette devise, dans l'ordre de la recherche. */
  items: IndexedPiece[];
}

/** Les propositions avec un prix, groupées par devise. La première est la
 * devise dominante : la plus fréquente ; à égalité, celle du pays de la
 * recherche (l'euro quand l'app est en français), sinon celle qui apparaît
 * la première dans l'ordre de la recherche. Les autres suivent dans le même ordre. */
export function currencyGroups(items: readonly IndexedPiece[], country?: string): CurrencyGroup[] {
  const groups = new Map<string, IndexedPiece[]>();
  for (const item of items) {
    const price = sortablePrice(item.piece, country);
    if (!price) continue;
    const list = groups.get(price.currency) ?? [];
    list.push(item);
    groups.set(price.currency, list);
  }
  const preferred = country ? COUNTRY_CURRENCIES[country] : undefined;
  const firstIndex = (group: CurrencyGroup) => Math.min(...group.items.map(({ index }) => index));
  return [...groups]
    .map(([currency, list]) => ({ currency, items: [...list].sort((a, b) => a.index - b.index) }))
    .sort(
      (a, b) =>
        b.items.length - a.items.length || Number(b.currency === preferred) - Number(a.currency === preferred) || firstIndex(a) - firstIndex(b)
    );
}

function indexed(result: ResultLists): IndexedPiece[] {
  return allPieces(result).map((piece, index) => ({ piece, index }));
}

/** Devise dominante des résultats affichés (currencyGroups) ; null si aucun prix. */
export function dominantCurrency(result: ResultLists, country?: string): string | null {
  return currencyGroups(indexed(result), country)[0]?.currency ?? null;
}

/** Une seule liste de toutes les propositions de l'écran, triée par prix :
 * 1. la devise dominante, du moins cher au plus cher (ou l'inverse) ;
 * 2. les autres devises, chacune triée à part ;
 * 3. les prix douteux (0, ou sans devise), dans l'ordre de la recherche ;
 * 4. les propositions sans prix, dans l'ordre de la recherche — sauf avec
 *    « Avec prix seulement ».
 * À prix égal, l'ordre de la recherche décide. Des boutiques arrivées après
 * le premier affichage prennent simplement leur place dans le tri. */
export function priceSortedList(result: ResultLists, sort: PriceSort, options: { country?: string; withPriceOnly?: boolean; inStockOnly?: boolean } = {}): IndexedPiece[] {
  const items = options.inStockOnly ? indexed(result).filter(({ piece }) => !isSoldOut(piece)) : indexed(result);
  const direction = sort === "price_asc" ? 1 : -1;
  const amount = (item: IndexedPiece) => item.piece.priceFrom ?? 0;
  const sorted = currencyGroups(items, options.country).flatMap((group) =>
    [...group.items].sort((a, b) => direction * (amount(a) - amount(b)) || a.index - b.index)
  );
  const placed = new Set(sorted.map(({ index }) => index));
  const doubtful = items.filter((item) => !placed.has(item.index) && hasPrice(item.piece));
  const withoutPrice = options.withPriceOnly ? [] : items.filter((item) => !hasPrice(item.piece));
  return [...sorted, ...doubtful, ...withoutPrice];
}

/** La liste triée affichée, sans la proposition mise en grand, qui la quitte
 * comme en mode « Pertinence ». */
export function priceListShown(list: readonly IndexedPiece[], bigCardIndex: number | null): IndexedPiece[] {
  return bigCardIndex === null ? [...list] : list.filter(({ index }) => index !== bigCardIndex);
}

/** Compteur de « Autres propositions » en tri par prix : les seules cartes
 * avec prix rangées sous ce titre (les sans prix ont leur titre « Sans prix
 * affiché », sans compteur, comme en « Pertinence ») ; tout sans prix : toutes. */
export function priceListHeadCount(list: readonly IndexedPiece[]): number {
  const priced = list.filter(({ piece }) => hasPrice(piece)).length;
  return priced > 0 ? priced : list.length;
}

/** Propositions de la liste triée montrées d'emblée, avant son « Voir plus ». */
export const PRICE_LIST_SHOWN_FIRST = 20;

export interface PriceSummary {
  /** Offres avec un prix dans la devise dominante. */
  count: number;
  /** La moins chère d'entre elles (la première de la recherche à prix égal). */
  cheapest: IndexedPiece;
}

/** Ligne « N offres · à partir de X € » : offres avec un prix dans la devise
 * dominante, et la moins chère. null sans aucun prix. Comptée sur toutes les
 * propositions, quel que soit le tri : elle change quand les boutiques
 * arrivent, jamais la grande carte. Boutiques douteuses (lot « recherche
 * confiance ») : une offre « Prix inhabituellement bas » n'y compte pas —
 * jamais « à partir de » ni « Le moins cher » sur elle ; elle reste dans la
 * liste triée, à sa place, avec sa mention. « En stock seulement »
 * (`inStockOnly`) : les offres épuisées, cachées, n'y comptent pas — jamais
 * un « à partir de » ni un « Le moins cher » sur une carte absente de l'écran. */
export function priceSummary(result: ResultLists, country?: string, options: { inStockOnly?: boolean } = {}): PriceSummary | null {
  const group = currencyGroups(
    indexed(result).filter(({ piece }) => piece.offerMark !== "unusual_price" && !(options.inStockOnly && isSoldOut(piece))),
    country
  )[0];
  if (!group) return null;
  const cheapest = group.items.reduce((best, item) => ((item.piece.priceFrom ?? 0) < (best.piece.priceFrom ?? 0) ? item : best));
  return { count: group.items.length, cheapest };
}

/** La ligne « N offres · à partir de X » posée SOUS LE PRIX de la grande carte (croquis 29). Recette dans le simulateur
 * (retours du fondateur sur le build 11, point 33, 17 décembre 2026) : sous une pièce à 89,50 dollars US, la ligne disait
 * « 1 offre · 1 250 € ». Cause : elle était comptée dans la devise DOMINANTE de toutes les propositions (l'euro, en
 * France), sans regarder la pièce au-dessus d'elle ; elle parlait donc d'une autre proposition, dans une autre devise.
 * Elle décrit désormais la pièce montrée en grand (`pieceIndex`), dans SA devise : les offres de cette devise, elle
 * comprise, et la moins chère d'entre elles. null quand elle n'aurait rien à apprendre ou serait fausse : la pièce sans
 * prix comparable (sans prix, prix à 0, sans devise), une offre « Prix inhabituellement bas » ou épuisée cachée par
 * « En stock seulement » (elle ne compte pas parmi les offres), ou la seule offre de sa devise (la ligne répéterait le
 * prix juste au-dessus). Jamais deux devises comparées. */
export function pieceOfferSummary(result: ResultLists, pieceIndex: number, country?: string, options: { inStockOnly?: boolean } = {}): PriceSummary | null {
  const offers = indexed(result).filter(({ piece }) => piece.offerMark !== "unusual_price" && !(options.inStockOnly && isSoldOut(piece)));
  const shown = offers.find(({ index }) => index === pieceIndex);
  const price = shown ? sortablePrice(shown.piece, country) : null;
  if (!price) return null;
  const group = currencyGroups(offers, country).find(({ currency }) => currency === price.currency);
  if (!group || group.items.length < 2) return null;
  const cheapest = group.items.reduce((best, item) => ((item.piece.priceFrom ?? 0) < (best.piece.priceFrom ?? 0) ? item : best));
  return { count: group.items.length, cheapest };
}

/** Indice de la proposition marquée « Le moins cher » : la moins chère de la
 * devise dominante, s'il y a au moins deux offres à comparer dans cette
 * devise ; null sinon. Elle peut être la grande carte en mode « Pertinence ». */
export function cheapestIndex(result: ResultLists, country?: string, options: { inStockOnly?: boolean } = {}): number | null {
  return cheapestOf(priceSummary(result, country, options));
}

function cheapestOf(summary: PriceSummary | null): number | null {
  return summary && summary.count >= 2 ? summary.cheapest.index : null;
}

/** Miroir de cheapestIndex (retours du build 5) : la proposition la plus
 * chère de la devise dominante (la première de la recherche à prix égal),
 * avec les mêmes garde-fous — au moins deux offres à comparer, jamais une
 * offre « Prix inhabituellement bas », jamais une offre épuisée cachée par
 * « En stock seulement » ; null sinon. */
export function mostExpensiveIndex(result: ResultLists, country?: string, options: { inStockOnly?: boolean } = {}): number | null {
  const group = currencyGroups(
    indexed(result).filter(({ piece }) => piece.offerMark !== "unusual_price" && !(options.inStockOnly && isSoldOut(piece))),
    country
  )[0];
  if (!group || group.items.length < 2) return null;
  return group.items.reduce((top, item) => ((item.piece.priceFrom ?? 0) > (top.piece.priceFrom ?? 0) ? item : top)).index;
}

/** Tri par prix : la proposition montrée en grand — la carte touchée
 * (`picked`) tant que les filtres la laissent dans la liste, sinon la
 * première du tri ; null si la liste est vide. Sans geste, elle suit le tri
 * (une boutique moins chère arrivée ensuite prend la place). */
export function sortedBigCardIndex(list: readonly IndexedPiece[], picked: number | null): number | null {
  if (picked !== null && list.some(({ index }) => index === picked)) return picked;
  return list[0]?.index ?? null;
}

export type SortedCardLabel = "cheapest" | "mostExpensive" | "words" | "other";

/** Surtitre de la grande carte en tri par prix, toujours exactement vrai :
 * « Le moins cher » seulement sur la pièce que désigne cheapestIndex, « Le
 * plus cher » seulement en « Prix décroissant » sur celle que désigne
 * mostExpensiveIndex, « Correspond à vos mots » si elle les nomme, sinon
 * « Autre proposition ». Jamais « Meilleure proposition » en tri par prix. */
export function sortedCardLabel(index: number, sort: PriceSort, marks: { cheapest: number | null; mostExpensive: number | null; matchesWords: boolean }): SortedCardLabel {
  if (index === marks.cheapest) return "cheapest";
  if (sort === "price_desc" && index === marks.mostExpensive) return "mostExpensive";
  return marks.matchesWords ? "words" : "other";
}

/** « Avec prix seulement » en mode « Pertinence » : les mêmes sections, dans
 * le même ordre, sans les propositions sans prix ; « Sans prix » disparaît. */
export function sectionsWithPriceOnly(sections: PriceFirstSections): PriceFirstSections {
  const priced = (list: IndexedPiece[]) => list.filter(({ piece }) => hasPrice(piece));
  return { others: priced(sections.others), shopping: priced(sections.shopping), words: priced(sections.words), withoutPrice: [] };
}

/** « En stock seulement » : les mêmes sections, dans le même ordre, sans les
 * offres épuisées (les inconnues restent). */
export function sectionsInStockOnly(sections: PriceFirstSections): PriceFirstSections {
  const available = (list: IndexedPiece[]) => list.filter(({ piece }) => !isSoldOut(piece));
  return { others: available(sections.others), shopping: available(sections.shopping), words: available(sections.words), withoutPrice: available(sections.withoutPrice) };
}

/** Le filtre que la grande carte ne remplit pas : « price » (« Avec prix
 * seulement », elle n'a pas de prix), sinon « stock » (« En stock seulement »,
 * elle est annoncée épuisée) ; null quand les filtres la retiennent. */
export type BigCardMiss = "price" | "stock";

export function bigCardFilterMiss(view: ResultView, bigCard: Pick<Piece, "priceFrom" | "inStock">): BigCardMiss | null {
  if (view.withPriceOnly && !hasPrice(bigCard)) return "price";
  return view.inStockOnly && isSoldOut(bigCard) ? "stock" : null;
}

/** Les filtres retiennent-ils la grande carte de « Pertinence » (toujours la
 * même, lib/price-first.ts) ? Non pour une carte sans prix avec « Avec prix
 * seulement », ni pour une carte épuisée avec « En stock seulement ».
 * Build 11 (point 7a, décision du fondateur du 14 décembre 2026) : elle n'est
 * plus retirée de l'écran pour autant (la page sautait) ; elle reste à sa
 * place, estompée, avec ce qui lui manque (resultLayout, bigCardOutside).
 * En tri par prix, la grande carte vient de la liste triée (sortedBigCardIndex),
 * qui respecte déjà les filtres. */
export function bigCardShown(view: ResultView, bigCard: Pick<Piece, "priceFrom" | "inStock">): boolean {
  return bigCardFilterMiss(view, bigCard) === null;
}

/** Plus aucune proposition à montrer avec « Avec prix seulement » : l'écran le
 * dit, avec un bouton pour retirer le filtre, au lieu d'une page vide. */
export function nothingWithPrice(result: ResultLists, view: ResultView): boolean {
  return view.withPriceOnly && !allPieces(result).some(hasPrice);
}

/** Plus aucune proposition à montrer avec les filtres choisis (« Avec prix
 * seulement », « En stock seulement », ou les deux) : l'écran le dit, avec un
 * bouton pour retirer les filtres. */
export function nothingWithFilters(result: ResultLists, view: ResultView): boolean {
  if (!view.withPriceOnly && !view.inStockOnly) return false;
  return !allPieces(result).some((piece) => (!view.withPriceOnly || hasPrice(piece)) && (!view.inStockOnly || !isSoldOut(piece)));
}

/** Les offres de l'écran disent-elles quelque chose du stock ? Sinon le
 * filtre « En stock seulement » n'est pas proposé (il ne retirerait rien),
 * sauf s'il est déjà choisi : il reste alors visible pour pouvoir le retirer. */
export function stockFilterShown(result: ResultLists, view: ResultView): boolean {
  return view.inStockOnly === true || allPieces(result).some((piece) => typeof piece.inStock === "boolean");
}

/** Ce que l'écran Résultat affiche pour un tri et un filtre donnés. */
export interface ResultLayout {
  /** Indice de la proposition montrée en grand (allPieces), ou null : pas de grande carte. */
  bigCard: number | null;
  /** « Pertinence » : la grande carte reste à sa place quand un filtre ne la retient pas (build 11, point 7a) ;
   * ce qui lui manque (bigCardFilterMiss), null quand elle remplit les filtres. Toujours null en tri par prix. */
  bigCardOutside: BigCardMiss | null;
  /** Sections de « Pertinence » (lib/price-first.ts), filtrées par « Avec prix seulement ». */
  sections: PriceFirstSections;
  /** Tri par prix : la liste unique, sans la grande carte ; null en « Pertinence ». */
  priceList: IndexedPiece[] | null;
  summary: PriceSummary | null;
  cheapest: number | null;
  /** La plus chère (mostExpensiveIndex), pour le surtitre « Le plus cher » en « Prix décroissant ». */
  mostExpensive: number | null;
  /** « Avec prix seulement » et rien avec un prix : le dire, avec de quoi retirer le filtre. */
  emptyWithFilter: boolean;
  /** « En stock seulement » choisi et plus rien à montrer (avec ou sans « Avec prix seulement ») : le dire, avec de quoi retirer les filtres. */
  emptyWithStockFilter: boolean;
}

/** La disposition de l'écran. `selectedIndex` : la grande carte de
 * « Pertinence » (choix de la personne, sinon celle d'office —
 * lib/price-first.ts) ; `pickedInPriceList` : en tri par prix, la personne a
 * touché `selectedIndex` (ou agi sur elle) — elle reste en grand ; sinon la
 * première du tri y est (sortedBigCardIndex). En « Pertinence » sans filtre :
 * exactement l'écran d'avant (mêmes sections, même grande carte). */
export function resultLayout(result: ResultLists, view: ResultView, options: { selectedIndex: number; pickedInPriceList: boolean; country?: string }): ResultLayout {
  const { selectedIndex, pickedInPriceList, country } = options;
  const bigCard = allPieces(result)[selectedIndex];
  const sections = priceFirstSections(result, selectedIndex);
  const priced = view.withPriceOnly ? sectionsWithPriceOnly(sections) : sections;
  const priceOptions = { country, withPriceOnly: view.withPriceOnly, ...(view.inStockOnly ? { inStockOnly: true } : {}) };
  // « En stock seulement » vide l'écran : un seul message, celui des filtres (jamais les deux).
  const emptyWithStockFilter = view.inStockOnly === true && nothingWithFilters(result, view);
  const summary = priceSummary(result, country, { inStockOnly: view.inStockOnly === true });
  const sorted = isPriceSort(view.sort) ? priceSortedList(result, view.sort, priceOptions) : null;
  // « Pertinence » : la grande carte ne quitte jamais l'écran pour un filtre (build 11, point 7a) : elle est marquée.
  const shown = sorted ? sortedBigCardIndex(sorted, pickedInPriceList ? selectedIndex : null) : bigCard !== undefined ? selectedIndex : null;
  return {
    bigCard: shown,
    bigCardOutside: !sorted && bigCard !== undefined ? bigCardFilterMiss(view, bigCard) : null,
    sections: view.inStockOnly ? sectionsInStockOnly(priced) : priced,
    priceList: sorted ? priceListShown(sorted, shown) : null,
    summary,
    cheapest: cheapestOf(summary),
    mostExpensive: mostExpensiveIndex(result, country, { inStockOnly: view.inStockOnly === true }),
    emptyWithFilter: !emptyWithStockFilter && nothingWithPrice(result, view),
    emptyWithStockFilter,
  };
}

/** Titre de la barre du Résultat (lot « fidélité aux maquettes ») : le nombre
 * de propositions que l'écran peut montrer avec le tri et les filtres choisis
 * — la grande carte comprise, et ce qui attend derrière « Voir plus » ou dans
 * la section repliée « Sans prix ». Les sections et la liste triée ne
 * contiennent jamais la grande carte (priceFirstSections, priceListShown) :
 * elle n'est comptée qu'une fois. Restée à sa place hors des filtres
 * (bigCardOutside) : pas comptée, les filtres ne la retiennent pas. */
export function shownProposalCount(layout: ResultLayout): number {
  const { sections } = layout;
  const listed = layout.priceList ? layout.priceList.length : sections.others.length + sections.shopping.length + sections.words.length + sections.withoutPrice.length;
  return (layout.bigCard !== null && layout.bigCardOutside === null ? 1 : 0) + listed;
}

/** Propriétés de l'événement « result_view_changed » (analytics-events.ts) :
 * le nouveau choix et ce qui a changé, des valeurs fermées seulement. */
export function resultViewChangeProps(
  previous: ResultView,
  next: ResultView
): { sort: ResultSort; with_price_only: boolean; in_stock_only: boolean; change: "sort" | "filter" | "stock_filter" } | null {
  // Stock affiché : « filter » garde son sens (« Avec prix seulement ») ;
  // « stock_filter » est « En stock seulement », in_stock_only son nouvel état.
  const props = { sort: next.sort, with_price_only: next.withPriceOnly, in_stock_only: next.inStockOnly === true };
  if (previous.sort !== next.sort) return { ...props, change: "sort" };
  if (previous.withPriceOnly !== next.withPriceOnly) return { ...props, change: "filter" };
  if ((previous.inStockOnly === true) !== (next.inStockOnly === true)) return { ...props, change: "stock_filter" };
  return null;
}
