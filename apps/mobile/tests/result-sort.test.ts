import { describe, expect, it } from "vitest";
import type { MatchOrigin, ProductMatch, ProductSearch, SearchComplement } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../src/api/types";
import { allPieces, type IndexedPiece } from "../src/lib/result-sections";
import { bestProposalIndex, priceFirstSections, startIndexOf, startProposalIndex, NO_CHOICE } from "../src/lib/price-first";
import { toSpotResult } from "../src/lib/spot-result";
import { afterShops, shopsOutcomeOf } from "../src/lib/spot-shops";
import { sanitizeProps } from "../src/lib/analytics-events";
import {
  bigCardShown,
  cheapestIndex,
  currencyGroups,
  currencyKey,
  DEFAULT_RESULT_VIEW,
  nothingWithPrice,
  PRICE_LIST_SHOWN_FIRST,
  priceListHeadCount,
  priceListShown,
  priceSortedList,
  priceSummary,
  resultLayout,
  mostExpensiveIndex,
  pieceOfferSummary,
  resultViewChangeProps,
  sectionsWithPriceOnly,
  shownProposalCount,
  sortedBigCardIndex,
  sortedCardLabel,
  type ResultView,
} from "../src/lib/result-sort";

// Tri des résultats (2026-11-08) : « Pertinence » inchangé ; « Prix croissant »
// et « Prix décroissant » en une seule liste, dans la devise la plus fréquente,
// les autres devises ensuite, les propositions sans prix en dernier ; « Avec
// prix seulement » ; la ligne des prix et « Le moins cher ». Jamais deux
// devises comparées comme des nombres.
// Décision du fondateur du 30 décembre 2026 : « Pertinence » va du plus proche
// au moins proche, prix et stock sans effet (plus de section « Sans prix ») ;
// trier par prix ou filtrer reste un choix du membre, pour cet écran seulement.
type Lists = Pick<SpotResult, "pieces" | "complement">;

/** Une proposition : identifiant, prix (null : sans prix), devise, origine. */
function piece(id: string, price: number | null, currency: string | null = "EUR", origin?: MatchOrigin): Piece {
  return {
    id,
    name: `Pièce ${id}`,
    reference: null,
    material: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    priceFrom: price,
    currency: price === null ? null : currency,
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    real: true,
    ...(origin ? { origin } : {}),
  };
}

function lists(lens: Piece[], shopping: Piece[] = [], words: Piece[] = []): Lists {
  return {
    pieces: lens,
    complement: {
      shopping: shopping.map((p) => ({ ...p, origin: "shopping" as const })),
      words: words.map((p) => ({ ...p, origin: "words" as const })),
      status: "shown",
      query: null,
      suggestText: false,
      textStatus: null,
    },
  };
}

const ids = (items: readonly IndexedPiece[]) => items.map(({ piece: p }) => p.id);
const ASC = "price_asc" as const;
const DESC = "price_desc" as const;
const PRICE_ASC: ResultView = { sort: ASC, withPriceOnly: false };
const PRICE_DESC: ResultView = { sort: DESC, withPriceOnly: false };

// Lens : sans prix, 49 €, 120 €, sans prix, 35 € ; boutiques : 42 €, sans prix ; vos mots : 35 €.
const MIXED = lists([piece("l1", null), piece("l2", 49), piece("l3", 120), piece("l4", null), piece("l5", 35)], [piece("s1", 42), piece("s2", null)], [piece("w1", 35)]);

describe("tri par prix : une seule liste de toutes les propositions", () => {
  it("prix croissant : Lens, boutiques et vos mots mêlés ; à prix égal, l'ordre de la recherche ; sans prix en dernier", () => {
    expect(ids(priceSortedList(MIXED, ASC))).toEqual(["l5", "w1", "s1", "l2", "l3", "l1", "l4", "s2"]);
  });

  it("prix décroissant : du plus cher au moins cher ; à prix égal, toujours l'ordre de la recherche ; sans prix en dernier, dans leur ordre", () => {
    expect(ids(priceSortedList(MIXED, DESC))).toEqual(["l3", "l2", "s1", "l5", "w1", "l1", "l4", "s2"]);
  });

  it("toutes les propositions de l'écran, une seule fois, chacune avec son propre indice (ses boutons visent sa pièce)", () => {
    for (const sort of [ASC, DESC]) {
      const list = priceSortedList(MIXED, sort);
      expect(list).toHaveLength(allPieces(MIXED).length);
      expect(new Set(list.map(({ index }) => index)).size).toBe(list.length);
      for (const { piece: p, index } of list) expect(allPieces(MIXED)[index]).toBe(p);
    }
  });

  it("aucun prix nulle part : l'ordre de la recherche, rien de perdu", () => {
    const none = lists([piece("l1", null), piece("l2", null)], [piece("s1", null)]);
    expect(ids(priceSortedList(none, ASC))).toEqual(["l1", "l2", "s1"]);
    expect(ids(priceSortedList(none, DESC))).toEqual(["l1", "l2", "s1"]);
  });

  it("un prix à 0 (donnée douteuse, relecture ORD-8) ne passe jamais devant un vrai prix : après les prix, avant les sans prix", () => {
    const zero = lists([piece("l1", null), piece("l2", 0), piece("l3", 89), piece("l4", 12)]);
    expect(ids(priceSortedList(zero, ASC))).toEqual(["l4", "l3", "l2", "l1"]);
    expect(ids(priceSortedList(zero, DESC))).toEqual(["l3", "l4", "l2", "l1"]);
  });

  it("la proposition touchée dans la liste triée passe en grand et quitte la liste ; rien d'autre ne bouge", () => {
    const list = priceSortedList(MIXED, ASC);
    expect(ids(priceListShown(list, 1))).toEqual(["l5", "w1", "s1", "l3", "l1", "l4", "s2"]);
    expect(priceListShown(list, null)).toEqual(list);
  });

  it("au-delà de 20 lignes, un « Voir plus »", () => {
    expect(PRICE_LIST_SHOWN_FIRST).toBe(20);
  });
});

describe("devises : jamais comparées entre elles", () => {
  it("une même devise écrite de plusieurs façons (Lens : « € », Google Shopping : « EUR ») est une seule devise", () => {
    expect(currencyKey("€")).toBe("EUR");
    expect(currencyKey("EUR")).toBe("EUR");
    expect(currencyKey(" eur ")).toBe("EUR");
    // La base complète la devise par des espaces (« €  », char(3)).
    expect(currencyKey("€  ")).toBe("EUR");
    expect(currencyKey("£")).toBe("GBP");
    expect(currencyKey("$US")).toBe("USD");
    expect(currencyKey("US$")).toBe("USD");
    // La table unique des devises (packages/shared-types) : « $MX » est le peso mexicain, comme « MXN ».
    expect(currencyKey("$MX")).toBe("MXN");
    expect(currencyKey("MXN")).toBe("MXN");
    // Une écriture que la table ne connaît pas reste à part, jamais mêlée aux autres.
    expect(currencyKey("¥")).toBe("¥");
    expect(currencyKey(null)).toBeNull();
    expect(currencyKey("  ")).toBeNull();
  });

  it("« $ » seul n'est le dollar américain que pour une recherche aux États-Unis", () => {
    expect(currencyKey("$", "us")).toBe("USD");
    expect(currencyKey("$", "fr")).toBe("$");
    expect(currencyKey("$")).toBe("$");
  });

  // Ménage avant le build 16 : la fonction `dominantCurrency`, que plus aucun écran n'appelait, est retirée ; la même règle
  // est lue sur `currencyGroups`, d'où le tri par prix la tire (son premier groupe).
  const dominantCurrency = (result: Lists, country?: string) => currencyGroups(allPieces(result).map((p, index) => ({ piece: p, index })), country)[0]?.currency ?? null;

  it("devise dominante : la plus fréquente, symboles et codes réunis", () => {
    const result = lists([piece("l1", 38, "$US"), piece("l2", 30, "€"), piece("l3", 20, "$US")], [piece("s1", 45, "EUR"), piece("s2", 50, "EUR")]);
    expect(dominantCurrency(result, "fr")).toBe("EUR");
    expect(currencyGroups(allPieces(result).map((p, index) => ({ piece: p, index })), "fr").map((g) => [g.currency, ids(g.items)])).toEqual([
      ["EUR", ["l2", "s1", "s2"]],
      ["USD", ["l1", "l3"]],
    ]);
  });

  it("égalité : l'euro quand l'app est en français (recherche en France) ; en anglais, la devise du pays, sinon la première apparue", () => {
    const tie = lists([piece("l1", 38, "$US"), piece("l2", 30, "€")]);
    expect(dominantCurrency(tie, "fr")).toBe("EUR");
    expect(dominantCurrency(tie, "us")).toBe("USD");
    // Pays dont la devise n'est pas parmi les ex æquo : la première dans l'ordre de la recherche.
    expect(dominantCurrency(tie, "gb")).toBe("USD");
    expect(dominantCurrency(tie)).toBe("USD");
    // La plus fréquente l'emporte toujours sur la devise du pays.
    expect(dominantCurrency(lists([piece("l1", 38, "$US"), piece("l2", 30, "€"), piece("l3", 9, "$US")]), "fr")).toBe("USD");
  });

  it("aucun prix utilisable (sans prix, prix à 0, prix sans devise) : pas de devise dominante", () => {
    expect(dominantCurrency(lists([piece("l1", null), piece("l2", 0), { ...piece("l3", 25), currency: null }]), "fr")).toBeNull();
  });

  it("tri : la devise dominante d'abord, les autres ensuite, chacune triée à part (jamais 20 $US avant 30 €), sans prix en dernier", () => {
    const result = lists(
      [piece("l1", 38, "$US"), piece("l2", null), piece("l3", 30, "€"), piece("l4", 20, "$US"), piece("l5", 269, "$MX")],
      [piece("s1", 45, "EUR"), piece("s2", 25, "EUR")]
    );
    expect(ids(priceSortedList(result, ASC, { country: "fr" }))).toEqual(["s2", "l3", "s1", "l4", "l1", "l5", "l2"]);
    expect(ids(priceSortedList(result, DESC, { country: "fr" }))).toEqual(["s1", "l3", "s2", "l1", "l4", "l5", "l2"]);
  });

  it("un prix sans devise ne se compare à rien : avec les prix douteux, après les autres devises", () => {
    const result = lists([{ ...piece("l1", 15), currency: null }, piece("l2", 40), piece("l3", 30, "$US"), piece("l4", null)]);
    expect(ids(priceSortedList(result, ASC, { country: "fr" }))).toEqual(["l2", "l3", "l1", "l4"]);
  });
});

describe("« Avec prix seulement » : les propositions sans prix masquées, dans tous les modes", () => {
  it("tri par prix : plus aucune ligne sans prix ; les prix, toutes devises, restent", () => {
    const list = priceSortedList(MIXED, ASC, { withPriceOnly: true });
    expect(ids(list)).toEqual(["l5", "w1", "s1", "l2", "l3"]);
    const currencies = lists([piece("l1", 38, "$US"), piece("l2", null), piece("l3", 30)]);
    expect(ids(priceSortedList(currencies, DESC, { country: "fr", withPriceOnly: true }))).toEqual(["l3", "l1"]);
  });

  it("« Pertinence » : les mêmes sections, dans le même ordre, sans les propositions sans prix", () => {
    const sections = priceFirstSections(MIXED, bestProposalIndex(MIXED, "fr"));
    expect(ids(sections.others)).toEqual(["l2", "l3", "l4", "l5"]);
    const filtered = sectionsWithPriceOnly(sections);
    expect(ids(filtered.others)).toEqual(["l2", "l3", "l5"]);
    expect(ids(filtered.shopping)).toEqual(["s1"]);
    expect(ids(filtered.words)).toEqual(["w1"]);
  });

  it("« Pertinence », aucun prix dans la recherche visuelle : la section se vide", () => {
    const result = lists([piece("l1", null), piece("l2", null)], [piece("s1", null)]);
    const filtered = sectionsWithPriceOnly(priceFirstSections(result, 0));
    expect(filtered).toEqual({ others: [], shopping: [], words: [] });
    expect(nothingWithPrice(result, { sort: "relevance", withPriceOnly: true })).toBe(true);
    expect(nothingWithPrice(result, DEFAULT_RESULT_VIEW)).toBe(false);
    expect(nothingWithPrice(MIXED, { sort: ASC, withPriceOnly: true })).toBe(false);
  });

  it("une grande carte sans prix n'est pas retenue par le filtre (pas changée) ; avec prix, elle l'est", () => {
    expect(bigCardShown({ sort: "relevance", withPriceOnly: true }, piece("l1", null))).toBe(false);
    expect(bigCardShown({ sort: "relevance", withPriceOnly: true }, piece("l1", 30))).toBe(true);
    expect(bigCardShown({ sort: ASC, withPriceOnly: true }, piece("l1", null))).toBe(false);
    // Retours du build 5 : le tri ne cache plus la grande carte, seuls les filtres le font.
    expect(bigCardShown(PRICE_ASC, piece("l1", 30))).toBe(true);
  });
});

// Recette dans le simulateur iPhone (retours du fondateur sur le build 11, point 33, 17 décembre 2026) : sous une pièce
// à 89,50 $US, « 1 offre · 1 250 € » parlait d'une autre proposition (la devise dominante de toutes les propositions).
// Sous le prix de la grande carte, la ligne décrit cette pièce, dans sa devise.
describe("la ligne des offres sous le prix de la grande carte : la même pièce, la même devise", () => {
  it("le cas du fondateur : grande carte en $US, une seule offre en € ailleurs → rien (jamais « 1 offre · 1 250 € »)", () => {
    const result = lists([piece("l1", 89.5, "USD"), piece("l2", 1250, "EUR"), piece("l3", null)]);
    expect(priceSummary(result, "fr")).toMatchObject({ count: 1, cheapest: { index: 1 } });
    expect(pieceOfferSummary(result, 0, "fr")).toBeNull();
  });

  it("les offres de la devise de la grande carte, elle comprise ; la moins chère d'entre elles", () => {
    const result = lists([piece("l1", 89.5, "USD"), piece("l2", 1250, "EUR"), piece("l3", 79, "USD"), piece("l4", 120, "EUR")], [piece("s1", 95, "USD")]);
    expect(pieceOfferSummary(result, 0, "fr")).toMatchObject({ count: 3, cheapest: { index: 2 } });
    // La grande carte en euros : les offres en euros seulement.
    expect(pieceOfferSummary(result, 3, "fr")).toMatchObject({ count: 2, cheapest: { index: 3 } });
  });

  it("rien quand la ligne répéterait le prix (seule offre de sa devise), ou que la pièce n'a pas de prix comparable", () => {
    expect(pieceOfferSummary(lists([piece("l1", 59), piece("l2", 30, "USD")]), 0, "fr")).toBeNull();
    expect(pieceOfferSummary(lists([piece("l1", null), piece("l2", 30), piece("l3", 40)]), 0, "fr")).toBeNull();
    expect(pieceOfferSummary(lists([piece("l1", 0), piece("l2", 30), piece("l3", 40)]), 0, "fr")).toBeNull();
    expect(pieceOfferSummary(lists([piece("l1", 30, null), piece("l2", 30), piece("l3", 40)]), 0, "fr")).toBeNull();
    // Hors de la liste : rien.
    expect(pieceOfferSummary(lists([piece("l1", 30), piece("l2", 40)]), 7, "fr")).toBeNull();
  });

  it("« Prix inhabituellement bas » et épuisée cachée par « En stock seulement » : la grande carte n'est pas une offre comptée", () => {
    const unusual = lists([{ ...piece("l1", 5), offerMark: "unusual_price" as const }, piece("l2", 30), piece("l3", 40)]);
    expect(pieceOfferSummary(unusual, 0, "fr")).toBeNull();
    expect(pieceOfferSummary(unusual, 1, "fr")).toMatchObject({ count: 2, cheapest: { index: 1 } });
    const soldOut = lists([{ ...piece("l1", 20), inStock: false }, piece("l2", 30), piece("l3", 40)]);
    expect(pieceOfferSummary(soldOut, 0, "fr", { inStockOnly: true })).toBeNull();
    expect(pieceOfferSummary(soldOut, 1, "fr", { inStockOnly: true })).toMatchObject({ count: 2, cheapest: { index: 1 } });
    expect(pieceOfferSummary(soldOut, 0, "fr")).toMatchObject({ count: 3, cheapest: { index: 0 } });
  });

  // Fondateur, 31 décembre 2026 : « je veux que ce soit le bon lien affiché ».
  it("un lien reconnu mauvais n'est ni compté, ni « à partir de », ni « Le moins cher »", () => {
    const bad = lists([{ ...piece("l1", 5), badLink: true as const }, piece("l2", 30), piece("l3", 40)]);
    expect(pieceOfferSummary(bad, 0, "fr")).toBeNull();
    expect(pieceOfferSummary(bad, 1, "fr")).toMatchObject({ count: 2, cheapest: { index: 1 } });
    expect(priceSummary(bad, "fr")).toMatchObject({ count: 2, cheapest: { index: 1 } });
    expect(cheapestIndex(bad, "fr")).toBe(1);
  });
});

describe("la ligne « N offres · à partir de X € » et « Le moins cher »", () => {
  it("les offres avec un prix dans la devise dominante, et la moins chère", () => {
    const summary = priceSummary(MIXED, "fr");
    expect(summary?.count).toBe(5);
    expect(summary?.cheapest.piece.id).toBe("l5");
    // À prix égal (l5 et w1 à 35 €) : la première de la recherche porte la pastille.
    expect(cheapestIndex(MIXED, "fr")).toBe(4);
  });

  it("autres devises : ni comptées, ni « moins chères » (20 $US n'est pas moins cher que 30 €)", () => {
    const result = lists([piece("l1", 20, "$US"), piece("l2", 30, "€"), piece("l3", 45)]);
    expect(priceSummary(result, "fr")).toMatchObject({ count: 2, cheapest: { index: 1 } });
    expect(cheapestIndex(result, "fr")).toBe(1);
  });

  it("aucun prix : ni ligne, ni pastille ; une seule offre : la ligne, sans pastille (rien à comparer) ; un prix à 0 ne compte pas", () => {
    expect(priceSummary(lists([piece("l1", null)]), "fr")).toBeNull();
    expect(cheapestIndex(lists([piece("l1", null)]), "fr")).toBeNull();
    expect(priceSummary(lists([piece("l1", null), piece("l2", 59)]), "fr")).toMatchObject({ count: 1, cheapest: { index: 1 } });
    expect(cheapestIndex(lists([piece("l1", null), piece("l2", 59)]), "fr")).toBeNull();
    expect(priceSummary(lists([piece("l1", 0), piece("l2", 59), piece("l3", 70)]), "fr")).toMatchObject({ count: 2, cheapest: { index: 1 } });
  });

  it("« Pertinence » : la pastille peut être sur la grande carte", () => {
    const result = lists([piece("l1", 19), piece("l2", null), piece("l3", 49)]);
    expect(cheapestIndex(result, "fr")).toBe(bestProposalIndex(result, "fr"));
    expect(resultLayout(result, DEFAULT_RESULT_VIEW, { selectedIndex: 0, pickedInPriceList: false, country: "fr" })).toMatchObject({ bigCard: 0, cheapest: 0 });
  });
});

// ---- Boutiques ensuite : boutiques arrivées après l'affichage ----

function match(id: string, rank: number, price: number | null, origin?: MatchOrigin, currency = "EUR"): ProductMatch {
  return {
    id,
    rank,
    productName: `Pièce ${id}`,
    brand: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    imageHdUrl: null,
    priceMin: price,
    priceMax: price,
    currency: price === null ? null : currency,
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    feedbackReason: null,
    ...(origin ? { origin } : {}),
  };
}

const PENDING: SearchComplement = { status: null, suggestText: false, textStatus: null, pending: true };

function search(matches: ProductMatch[], complement: SearchComplement): ProductSearch {
  return {
    id: "s1",
    sourceUrl: null,
    sourcePlatform: "photo",
    method: "manual_screenshot",
    status: "completed",
    errorMessage: null,
    query: null,
    createdAt: "2026-11-08T10:00:00.000Z",
    matches,
    complement,
  };
}

// Lens (devise écrite « € » par Google Lens) : sans prix, 59 €, sans prix, 89 € ; boutiques (« EUR ») : 45 €, 99 €, sans prix.
const LENS = [match("l1", 1, null), match("l2", 2, 59, undefined, "€"), match("l3", 3, null), match("l4", 4, 89, undefined, "€")];
const SHOPS = [match("s1", 5, 45, "shopping"), match("s2", 6, 99, "shopping"), match("s3", 7, null, "shopping")];
const launched = toSpotResult(search(LENS, PENDING));
const arrived = afterShops(launched, "s1", shopsOutcomeOf(search([...LENS, ...SHOPS], { status: "shown", query: "Exemplor veste", suggestText: false, textStatus: null })));

describe("boutiques ensuite : arrivées à leur place dans le tri, la grande carte ne change pas", () => {
  it("prix croissant : les boutiques prennent leur place ; la recherche visuelle garde son ordre relatif", () => {
    expect(ids(priceSortedList(launched, ASC, { country: "fr" }))).toEqual(["l2", "l4", "l1", "l3"]);
    expect(ids(priceSortedList(arrived, ASC, { country: "fr" }))).toEqual(["s1", "l2", "l4", "s2", "l1", "l3", "s3"]);
    expect(ids(priceSortedList(arrived, DESC, { country: "fr" }))).toEqual(["s2", "l4", "l2", "s1", "l1", "l3", "s3"]);
    // Les propositions déjà affichées gardent leur indice : leurs boutons visent la même pièce.
    allPieces(launched).forEach((p, index) => expect(allPieces(arrived)[index]?.id).toBe(p.id));
  });

  it("la ligne des prix et « Le moins cher » changent ; la grande carte, jamais", () => {
    expect(priceSummary(launched, "fr")).toMatchObject({ count: 2, cheapest: { piece: { id: "l2" } } });
    expect(priceSummary(arrived, "fr")).toMatchObject({ count: 4, cheapest: { piece: { id: "s1" } } });
    expect(allPieces(arrived)[cheapestIndex(arrived, "fr")!]?.id).toBe("s1");
    const start = startProposalIndex(launched, { country: "fr" });
    expect(startProposalIndex(arrived, { country: "fr" })).toBe(start);
    expect(allPieces(arrived)[start]?.id).toBe("l1");
  });

  it("« Pertinence » : même grande carte, même disposition au-dessus des boutiques, avant et après leur arrivée", () => {
    const country = "fr";
    const before = resultLayout(launched, DEFAULT_RESULT_VIEW, { selectedIndex: startIndexOf(NO_CHOICE, launched, { country }), pickedInPriceList: false, country });
    const after = resultLayout(arrived, DEFAULT_RESULT_VIEW, { selectedIndex: startIndexOf(NO_CHOICE, arrived, { country }), pickedInPriceList: false, country });
    expect(after.bigCard).toBe(before.bigCard);
    expect(allPieces(arrived)[after.bigCard!]?.id).toBe(allPieces(launched)[before.bigCard!]?.id);
    expect(ids(after.sections.others)).toEqual(ids(before.sections.others));
    expect(ids(after.sections.shopping)).toEqual(["s1", "s2", "s3"]);
    // Seules la ligne des prix et la pastille ont changé.
    expect([before.cheapest, after.cheapest]).toEqual([1, 4]);
  });

  it("tri par prix retenu sur l'appareil (retours du build 5) : en grand, la première du tri — sans geste, une boutique moins chère arrivée ensuite prend sa place ; touchée, elle ne bouge plus", () => {
    const country = "fr";
    for (const result of [launched, arrived]) {
      const layout = resultLayout(result, PRICE_ASC, { selectedIndex: startIndexOf(NO_CHOICE, result, { country }), pickedInPriceList: false, country });
      expect(layout.bigCard).toBe(priceSortedList(result, ASC, { country })[0]!.index);
      expect(layout.priceList).toHaveLength(allPieces(result).length - 1);
      expect(ids(layout.priceList!)).not.toContain(allPieces(result)[layout.bigCard!]!.id);
    }
    expect(allPieces(launched)[resultLayout(launched, PRICE_ASC, { selectedIndex: 0, pickedInPriceList: false, country }).bigCard!]?.id).toBe("l2");
    expect(allPieces(arrived)[resultLayout(arrived, PRICE_ASC, { selectedIndex: 0, pickedInPriceList: false, country }).bigCard!]?.id).toBe("s1");
    // Carte touchée (l2) avant l'arrivée : elle reste en grand.
    const held = resultLayout(arrived, PRICE_ASC, { selectedIndex: 1, pickedInPriceList: true, country });
    expect(allPieces(arrived)[held.bigCard!]?.id).toBe("l2");
  });

  it("aucun prix dans la recherche visuelle : la grande carte reste la 1re pièce Lens, la boutique avec prix devient « la moins chère »", () => {
    const lens = [match("l1", 1, null), match("l2", 2, null)];
    const before = toSpotResult(search(lens, PENDING));
    const after = afterShops(before, "s1", shopsOutcomeOf(search([...lens, match("s1", 3, 40, "shopping"), match("s2", 4, 55, "shopping")], { status: "shown", suggestText: false, textStatus: null })));
    const layout = resultLayout(after, DEFAULT_RESULT_VIEW, { selectedIndex: startIndexOf(NO_CHOICE, after, { country: "fr" }), pickedInPriceList: false, country: "fr" });
    expect(layout.bigCard).toBe(0);
    expect(allPieces(after)[layout.cheapest!]?.id).toBe("s1");
    expect(ids(priceSortedList(after, ASC, { country: "fr" }))).toEqual(["s1", "s2", "l1", "l2"]);
  });
});

describe("le contrôle de tri change la disposition de l'écran", () => {
  const options = { selectedIndex: bestProposalIndex(MIXED, "fr"), pickedInPriceList: false, country: "fr" };

  it("« Pertinence » (par défaut) : exactement l'écran d'avant — même grande carte, mêmes sections, aucune liste triée", () => {
    const layout = resultLayout(MIXED, DEFAULT_RESULT_VIEW, options);
    expect(layout.bigCard).toBe(options.selectedIndex);
    expect(layout.sections).toEqual(priceFirstSections(MIXED, options.selectedIndex));
    expect(layout.priceList).toBeNull();
    // Mêmes sections que price-first pour toute grande carte, résultat sans complément compris.
    for (const result of [MIXED, { pieces: [piece("l1", null), piece("l2", 30)] }, lists([piece("l1", null)], [piece("s1", 25)])]) {
      for (const [index] of allPieces(result).entries()) {
        expect(resultLayout(result, DEFAULT_RESULT_VIEW, { selectedIndex: index, pickedInPriceList: false, country: "fr" }).sections).toEqual(priceFirstSections(result, index));
      }
    }
  });

  it("« Prix croissant » puis « Prix décroissant » (retours du build 5) : la première du tri en grand, toutes les autres dans l'ordre du tri", () => {
    const asc = resultLayout(MIXED, PRICE_ASC, options);
    expect(asc.bigCard).toBe(4);
    expect(ids(asc.priceList!)).toEqual(ids(priceSortedList(MIXED, ASC, { country: "fr" })).slice(1));
    const desc = resultLayout(MIXED, PRICE_DESC, options);
    expect(desc.bigCard).toBe(2);
    expect(ids(desc.priceList!)).toEqual(["l2", "s1", "l5", "w1", "l1", "l4", "s2"]);
    // Le titre de la barre compte toujours chaque proposition une fois.
    expect(shownProposalCount(asc)).toBe(allPieces(MIXED).length);
    expect(shownProposalCount(desc)).toBe(allPieces(MIXED).length);
  });

  it("refusé : une carte touchée que « Avec prix seulement » cache reste en grand ; permis : la première du tri la remplace", () => {
    const layout = resultLayout(MIXED, { sort: ASC, withPriceOnly: true }, { ...options, selectedIndex: 0, pickedInPriceList: true });
    expect(layout.bigCard).toBe(4);
    expect(ids(layout.priceList!)).not.toContain("l1");
  });

  it("une carte touchée dans la liste triée passe en grand (ses boutons visent sa pièce) et quitte la liste", () => {
    const picked = resultLayout(MIXED, PRICE_ASC, { ...options, selectedIndex: 5, pickedInPriceList: true });
    expect(picked.bigCard).toBe(5);
    expect(allPieces(MIXED)[5]?.id).toBe("s1");
    expect(ids(picked.priceList!)).not.toContain("s1");
    expect(picked.priceList).toHaveLength(allPieces(MIXED).length - 1);
  });

  it("retour à « Pertinence » : sans geste, la grande carte d'avant le tri ; après une carte touchée dans la liste, celle-ci (geste retenu)", () => {
    expect(resultLayout(MIXED, DEFAULT_RESULT_VIEW, options).bigCard).toBe(0);
    const held = resultLayout(MIXED, DEFAULT_RESULT_VIEW, { ...options, selectedIndex: 5, pickedInPriceList: false });
    expect(held.bigCard).toBe(5);
    expect(ids(held.sections.shopping)).toEqual(["s2"]);
  });

  it("« Avec prix seulement » : une grande carte sans prix reste à sa place, marquée ; le filtre retiré, la même, sans marque", () => {
    // Build 11 (point 7a, décision du fondateur du 14 décembre 2026) : elle disparaissait et la page sautait.
    const filtered = resultLayout(MIXED, { sort: "relevance", withPriceOnly: true }, { ...options, selectedIndex: 0 });
    expect(filtered.bigCard).toBe(0);
    expect(filtered.bigCardOutside).toBe("price");
    // Pas comptée dans le titre : le filtre ne la retient pas ; jamais non plus dans les sections.
    expect(shownProposalCount(filtered)).toBe(filtered.sections.others.length + filtered.sections.shopping.length + filtered.sections.words.length);
    expect([...filtered.sections.others, ...filtered.sections.shopping, ...filtered.sections.words].map(({ index }) => index)).not.toContain(0);
    const all = resultLayout(MIXED, DEFAULT_RESULT_VIEW, { ...options, selectedIndex: 0 });
    expect(all.bigCard).toBe(0);
    expect(all.bigCardOutside).toBeNull();
    // Avec un prix : aucune marque. Tri par prix : la grande carte vient du tri, jamais marquée.
    expect(resultLayout(MIXED, { sort: "relevance", withPriceOnly: true }, { ...options, selectedIndex: 1 }).bigCardOutside).toBeNull();
    expect(resultLayout(MIXED, { sort: ASC, withPriceOnly: true }, { ...options, selectedIndex: 0 }).bigCardOutside).toBeNull();
  });
});

describe("au départ, aucun filtre (30 décembre 2026)", () => {
  it("« Pertinence », sans « Avec prix » ni « En stock »", () => {
    expect(DEFAULT_RESULT_VIEW).toEqual({ sort: "relevance", withPriceOnly: false });
    expect(DEFAULT_RESULT_VIEW.inStockOnly ?? false).toBe(false);
  });
});

describe("statistiques : un événement à valeurs fermées", () => {
  it("le nouveau tri ou filtre et ce qui a changé ; rien si rien n'a changé", () => {
    expect(resultViewChangeProps(DEFAULT_RESULT_VIEW, PRICE_ASC)).toEqual({ sort: "price_asc", with_price_only: false, in_stock_only: false, change: "sort" });
    expect(resultViewChangeProps(PRICE_ASC, { sort: "price_asc", withPriceOnly: true })).toEqual({ sort: "price_asc", with_price_only: true, in_stock_only: false, change: "filter" });
    expect(resultViewChangeProps(PRICE_ASC, PRICE_ASC)).toBeNull();
  });

  it("result_view_changed : aucune autre valeur ni aucun texte libre ne passe", () => {
    expect(sanitizeProps("result_view_changed", { sort: "price_desc", with_price_only: true, change: "sort" })).toEqual({ sort: "price_desc", with_price_only: true, change: "sort" });
    expect(sanitizeProps("result_view_changed", { sort: "veste en daim", with_price_only: "oui", change: "autre", query: "veste" })).toEqual({});
  });
});

// Retours du build 5 (« le même écrin partout ») : en tri par prix, la grande carte et son surtitre toujours vrai.
describe("tri par prix : la grande carte et son surtitre", () => {
  it("sortedBigCardIndex — permis : la première du tri, la carte touchée gardée ; refusé : une carte touchée absente de la liste ; liste vide : rien", () => {
    const asc = priceSortedList(MIXED, ASC, { country: "fr" });
    expect(sortedBigCardIndex(asc, null)).toBe(4);
    expect(sortedBigCardIndex(priceSortedList(MIXED, DESC, { country: "fr" }), null)).toBe(2);
    expect(sortedBigCardIndex(asc, 5)).toBe(5);
    // l1 (sans prix) n'est pas dans la liste « Avec prix seulement » : la première du tri.
    expect(sortedBigCardIndex(priceSortedList(MIXED, ASC, { country: "fr", withPriceOnly: true }), 0)).toBe(4);
    expect(sortedBigCardIndex([], 3)).toBeNull();
  });

  it("mostExpensiveIndex — permis : la plus chère de la devise dominante, la première de la recherche à prix égal", () => {
    expect(mostExpensiveIndex(MIXED, "fr")).toBe(2);
    expect(mostExpensiveIndex(lists([piece("a", 80), piece("b", 30), piece("c", 80)]), "fr")).toBe(0);
  });

  it("mostExpensiveIndex — refusé : une seule offre, une autre devise, une offre épuisée cachée, un prix inhabituellement bas", () => {
    expect(mostExpensiveIndex(lists([piece("a", 80)]), "fr")).toBeNull();
    // 300 $ n'est pas comparé à des euros : la plus chère des euros.
    expect(mostExpensiveIndex(lists([piece("a", 40), piece("b", 300, "USD"), piece("c", 60)]), "fr")).toBe(2);
    const soldOut = lists([piece("a", 40), { ...piece("b", 90), inStock: false }, piece("c", 60)]);
    expect(mostExpensiveIndex(soldOut, "fr", { inStockOnly: true })).toBe(2);
    expect(mostExpensiveIndex(soldOut, "fr")).toBe(1);
    expect(mostExpensiveIndex(lists([piece("a", 40), { ...piece("b", 900), offerMark: "unusual_price" }, piece("c", 60)]), "fr")).toBe(2);
    expect(mostExpensiveIndex(lists([piece("a", 40), { ...piece("b", 900), badLink: true }, piece("c", 60)]), "fr")).toBe(2);
  });

  it("sortedCardLabel — permis : « Le moins cher », « Le plus cher » (en « Prix décroissant » seulement), « vos mots », « Autre proposition »", () => {
    const marks = { cheapest: 4, mostExpensive: 2, matchesWords: false };
    expect(sortedCardLabel(4, ASC, marks)).toBe("cheapest");
    expect(sortedCardLabel(2, DESC, marks)).toBe("mostExpensive");
    expect(sortedCardLabel(5, ASC, { ...marks, matchesWords: true })).toBe("words");
    expect(sortedCardLabel(5, DESC, marks)).toBe("other");
  });

  it("sortedCardLabel — refusé : « Le plus cher » en « Prix croissant », « Le moins cher » sans pastille (offre douteuse en tête), jamais « Meilleure proposition »", () => {
    expect(sortedCardLabel(2, ASC, { cheapest: 4, mostExpensive: 2, matchesWords: false })).toBe("other");
    // Une offre « Prix inhabituellement bas » en tête du tri : cheapestIndex ne la désigne pas.
    const doubtful = lists([{ ...piece("a", 5), offerMark: "unusual_price" }, piece("b", 40), piece("c", 60)]);
    const first = priceSortedList(doubtful, ASC, { country: "fr" })[0]!.index;
    expect(first).toBe(0);
    expect(sortedCardLabel(first, ASC, { cheapest: cheapestIndex(doubtful, "fr"), mostExpensive: null, matchesWords: false })).toBe("other");
    for (const index of [0, 1, 2]) for (const sort of [ASC, DESC]) expect(["best", "brand"]).not.toContain(sortedCardLabel(index, sort, { cheapest: 1, mostExpensive: 2, matchesWords: false }));
  });

  it("priceListHeadCount — refusé : les propositions sans prix comptées sous « Autres propositions » quand des cartes avec prix y sont", () => {
    const items = [piece("a", 40), piece("b", 60), piece("c", null), piece("d", null)].map((p, index) => ({ piece: p, index }));
    expect(priceListHeadCount(items)).toBe(2);
  });

  it("priceListHeadCount — permis : toutes les cartes avec prix ; tout sans prix (pas de titre « Sans prix affiché ») : toutes ; liste vide : 0", () => {
    expect(priceListHeadCount([piece("a", 40), piece("b", 60)].map((p, index) => ({ piece: p, index })))).toBe(2);
    expect(priceListHeadCount([piece("c", null), piece("d", null)].map((p, index) => ({ piece: p, index })))).toBe(2);
    expect(priceListHeadCount([])).toBe(0);
  });
});
