import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MatchOrigin, ProductMatch } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../src/api/types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { sanitizeProps } from "../src/lib/analytics-events";
import { matchToPiece } from "../src/lib/spot-result";
import { bestProposalIndex, bigCardLabel, closestIndex, isSoldOut, priceFirstSections } from "../src/lib/price-first";
import {
  bigCardShown,
  DEFAULT_RESULT_VIEW,
  nothingWithFilters,
  priceSortedList,
  priceSummary,
  resultLayout,
  resultViewChangeProps,
  stockFilterShown,
  type ResultView,
} from "../src/lib/result-sort";
import type { IndexedPiece } from "../src/lib/result-sections";

// Stock affiché (lot « stock visible ») : « En stock » ou « Épuisée » quand
// Google le disait au moment de la recherche (serveur, migration 0056), rien
// quand c'est inconnu ; le filtre « En stock seulement » retire les offres
// épuisées et garde les inconnues. Décision du fondateur du 30 décembre 2026
// (« peu importe le prix, le stock ») : une offre épuisée garde sa place,
// grande carte comprise, avec sa mention « Épuisée ».
type Lists = Pick<SpotResult, "pieces" | "complement">;

/** Une proposition : identifiant, prix (null : sans prix), stock (undefined : inconnu). */
function piece(id: string, price: number | null, inStock?: boolean, origin?: MatchOrigin): Piece {
  return {
    id,
    name: `Pièce ${id}`,
    reference: null,
    material: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    priceFrom: price,
    currency: price === null ? null : "EUR",
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    real: true,
    ...(origin ? { origin } : {}),
    ...(inStock === undefined ? {} : { inStock }),
  };
}

function lists(lens: Piece[], shopping: Piece[] = []): Lists {
  return {
    pieces: lens,
    complement: { shopping: shopping.map((p) => ({ ...p, origin: "shopping" as const })), words: [], status: "shown", query: null, suggestText: false, textStatus: null },
  };
}

const ids = (items: readonly IndexedPiece[]) => items.map(({ piece: p }) => p.id);
const STOCK_ONLY: ResultView = { sort: "relevance", withPriceOnly: false, inStockOnly: true };
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

const match = (extra: Record<string, unknown>): ProductMatch =>
  ({
    id: "m1",
    rank: 1,
    productName: "Veste",
    brand: null,
    imageUrl: "https://boutique.test/m1.jpg",
    imageHdUrl: null,
    priceMin: 49,
    priceMax: 49,
    currency: "EUR",
    merchantName: "Boutique",
    merchantUrl: "https://boutique.test/m1",
    affiliateUrl: "https://boutique.test/m1",
    feedbackReason: null,
    ...extra,
  }) as ProductMatch;

describe("la réponse du serveur : seulement un vrai oui ou non", () => {
  it("permis : en stock et épuisée sont gardés sur la pièce", () => {
    expect(matchToPiece(match({ inStock: true })).inStock).toBe(true);
    expect(matchToPiece(match({ inStock: false })).inStock).toBe(false);
  });

  it("refusé : absent (ancien serveur, inconnu) ou autre chose qu'un oui / non — rien sur la pièce", () => {
    for (const value of [undefined, null, "yes", 1]) expect("inStock" in matchToPiece(match({ inStock: value })), String(value)).toBe(false);
  });
});

describe("la grande carte d'office : le stock ne change aucune place (30 décembre 2026)", () => {
  it("la plus proche reste en grand, même épuisée, et reste « Meilleure proposition » ; avant, la suivante en stock passait devant", () => {
    const result = lists([piece("l1", 30, false), piece("l2", 40), piece("l3", 50, true)], [piece("s1", 20, true)]);
    const best = bestProposalIndex(result, "fr");
    expect(best).toBe(0);
    expect(bigCardLabel(best, closestIndex(result), result.pieces[best])).toBe("best");
    expect(ids(priceFirstSections(result, best).others)).toEqual(["l2", "l3"]);
    for (const other of [lists([piece("l1", null, false), piece("l2", null)]), lists([piece("l1", 30, false), piece("l2", 40, false)]), lists([piece("l1", 30), piece("l2", 40, true)])]) expect(bestProposalIndex(other, "fr")).toBe(0);
  });

  it("la pièce chez sa marque épuisée n'est pas mise en avant : elle garde sa place", () => {
    const result = lists([piece("l1", null), { ...piece("l2", 40, false), brandShop: true }]);
    expect(bestProposalIndex(result, "fr")).toBe(0);
  });

  it("aucune vraie page dans la recherche visuelle : la première REÇUE des boutiques, jamais celle que le serveur remonte (aucune marque mise en avant)", () => {
    const shop = (id: string, price: number | null, rank: number, extra: Partial<Piece> = {}): Piece => ({ ...piece(id, price), rank, ...extra });
    const result = lists([{ ...piece("l1", null), listing: true }], [shop("brand", 50, 12, { offerMark: "official_shop" }), shop("s1", 40, 11, { inStock: false })]);
    expect(bestProposalIndex(result, "fr")).toBe(2);
    expect(bigCardLabel(1, closestIndex(result), result.complement!.shopping[0])).toBe("other");
  });
});

describe("« En stock seulement » : les épuisées retirées, les inconnues gardées", () => {
  const result = lists([piece("l1", 30, true), piece("l2", 40, false), piece("l3", null), piece("l4", null, false)], [piece("s1", 25, false), piece("s2", 35)]);

  it("permis : en « Pertinence », dans chaque section ; trié par prix, dans la liste unique", () => {
    const layout = resultLayout(result, STOCK_ONLY, { selectedIndex: 0, pickedInPriceList: false, country: "fr" });
    expect(ids(layout.sections.others)).toEqual(["l3"]);
    expect(ids(layout.sections.shopping)).toEqual(["s2"]);
    expect(ids(priceSortedList(result, "price_asc", { country: "fr", inStockOnly: true }))).toEqual(["l1", "s2", "l3"]);
    expect(layout.emptyWithStockFilter).toBe(false);
  });

  it("refusé : filtre éteint, rien n'est retiré (l'écran d'avant) ; une grande carte épuisée n'est pas retenue par le filtre", () => {
    const layout = resultLayout(result, DEFAULT_RESULT_VIEW, { selectedIndex: 0, pickedInPriceList: false, country: "fr" });
    expect(layout.sections).toEqual(priceFirstSections(result, 0));
    expect(ids(priceSortedList(result, "price_asc", { country: "fr" }))).toEqual(["s1", "l1", "s2", "l2", "l3", "l4"]);
    expect(bigCardShown(STOCK_ONLY, piece("l2", 40, false))).toBe(false);
    expect(bigCardShown(STOCK_ONLY, piece("l3", null))).toBe(true);
    expect(bigCardShown(DEFAULT_RESULT_VIEW, piece("l2", 40, false))).toBe(true);
  });

  it("permis : plus rien à montrer — un seul message, celui des filtres ; refusé : jamais quand une offre reste", () => {
    const soldOut = lists([piece("l1", 30, false)]);
    expect(nothingWithFilters(soldOut, STOCK_ONLY)).toBe(true);
    // Build 11 (point 7a) : la grande carte épuisée reste à sa place, marquée « Épuisée » (la page ne saute plus).
    expect(resultLayout(soldOut, STOCK_ONLY, { selectedIndex: 0, pickedInPriceList: false })).toMatchObject({ emptyWithStockFilter: true, emptyWithFilter: false, bigCard: 0, bigCardOutside: "stock" });
    // Avec les deux filtres : une offre en stock sans prix ne suffit pas.
    expect(resultLayout(lists([piece("l1", null, true), piece("l2", 30, false)]), { ...STOCK_ONLY, withPriceOnly: true }, { selectedIndex: 0, pickedInPriceList: false })).toMatchObject({ emptyWithStockFilter: true, emptyWithFilter: false });
    expect(nothingWithFilters(lists([piece("l1", 30, false), piece("l2", null)]), STOCK_ONLY)).toBe(false);
    expect(nothingWithFilters(soldOut, DEFAULT_RESULT_VIEW)).toBe(false);
  });

  it("refusé : avec le filtre, ni « à partir de » ni « Le moins cher » sur une offre épuisée cachée", () => {
    const offers = lists([piece("a", 30, false), piece("b", 45, true), piece("c", 50)]);
    const layout = resultLayout(offers, { ...STOCK_ONLY, sort: "price_asc" }, { selectedIndex: 1, pickedInPriceList: false, country: "fr" });
    expect(layout.summary).toMatchObject({ count: 2, cheapest: { index: 1 } });
    expect(layout.cheapest).toBe(1);
    expect(priceSummary(offers, "fr", { inStockOnly: true })?.cheapest.piece.priceFrom).toBe(45);
    expect(resultLayout(lists([piece("a", 30, false), piece("b", 45)]), STOCK_ONLY, { selectedIndex: 1, pickedInPriceList: false, country: "fr" }).cheapest).toBeNull();
  });

  it("permis : filtre éteint, le résumé compte toutes les offres, comme avant (l'épuisée reste visible, avec sa mention)", () => {
    const offers = lists([piece("a", 30, false), piece("b", 45, true), piece("c", 50)]);
    const layout = resultLayout(offers, DEFAULT_RESULT_VIEW, { selectedIndex: 1, pickedInPriceList: false, country: "fr" });
    expect(layout.summary).toEqual(priceSummary(offers, "fr"));
    expect(layout.summary).toMatchObject({ count: 3, cheapest: { index: 0 } });
    expect(layout.cheapest).toBe(0);
  });

  it("proposé seulement quand une offre dit son stock, ou quand il est déjà choisi (pour le retirer)", () => {
    expect(stockFilterShown(lists([piece("l1", 30, true)]), DEFAULT_RESULT_VIEW)).toBe(true);
    expect(stockFilterShown(lists([piece("l1", 30)]), DEFAULT_RESULT_VIEW)).toBe(false);
    expect(stockFilterShown(lists([piece("l1", 30)]), STOCK_ONLY)).toBe(true);
    expect(isSoldOut(piece("l1", 30))).toBe(false);
  });
});

describe("statistiques : result_view_changed, sans changer le sens des propriétés d'avant", () => {
  it("permis : « stock_filter » quand c'est lui qui change, et in_stock_only à chaque changement", () => {
    expect(resultViewChangeProps(DEFAULT_RESULT_VIEW, { ...DEFAULT_RESULT_VIEW, inStockOnly: true })).toEqual({ sort: "relevance", with_price_only: false, in_stock_only: true, change: "stock_filter" });
    expect(resultViewChangeProps(STOCK_ONLY, { ...STOCK_ONLY, withPriceOnly: true })).toEqual({ sort: "relevance", with_price_only: true, in_stock_only: true, change: "filter" });
    expect(sanitizeProps("result_view_changed", { sort: "relevance", with_price_only: false, in_stock_only: true, change: "stock_filter" })).toEqual({ sort: "relevance", with_price_only: false, in_stock_only: true, change: "stock_filter" });
  });

  it("refusé : rien quand le filtre ne change pas (absent ou éteint, c'est pareil) ; aucune autre valeur ni texte", () => {
    expect(resultViewChangeProps(DEFAULT_RESULT_VIEW, { ...DEFAULT_RESULT_VIEW, inStockOnly: false })).toBeNull();
    expect(sanitizeProps("result_view_changed", { sort: "relevance", with_price_only: false, in_stock_only: "oui", change: "stock", platform: "web", merchant: "Boutique" })).toEqual({ sort: "relevance", with_price_only: false });
  });

  it("le mode d'emploi le dit", () => {
    const doc = read("STATISTIQUES.md");
    expect(doc).toContain("`stock_filter` (« En stock\n  seulement »)");
    expect(doc).toContain("`in_stock_only` = « En stock seulement »");
  });
});

describe("les textes et l'accessibilité", () => {
  it("les textes exacts, en français et en anglais, avec d'où et de quand vient le stock", () => {
    // Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : plus de feuille ⓘ à la mention ;
    // d'où et de quand vient le stock est dit dans « À propos » (section « Prix et stock »), et lu par VoiceOver (`source`).
    expect(fr.result.stock).toEqual({
      inStock: "En stock",
      soldOut: "Épuisée",
      source: "d'après Google, au moment de la recherche",
    });
    expect(en.result.stock).toEqual({
      inStock: "In stock",
      soldOut: "Sold out",
      source: "according to Google, at the time of the search",
    });
    expect(fr.result.about.prices).toBe("Relevés au moment de la recherche ; ils ont pu changer depuis. Vérifiez-les chez la boutique avant d'acheter.");
    expect(fr.result.about.stock).toBe("« En stock » et « Épuisée » : d'après Google au moment de la recherche, ou d'après la page de la boutique lue par Spotto. Toutes les tailles ne sont pas forcément disponibles. Quand Spotto a pu les lire sur la page de la boutique, elles sont écrites sous le prix ; elles ont pu changer depuis.");
    expect(en.result.about.prices).toBe("Recorded at the time of the search; they may have changed since. Check them at the shop before you buy.");
    expect(en.result.about.stock).toBe("“In stock” and “Sold out”: according to Google at the time of the search, or to the shop's page as read by Spotto. Not every size is necessarily available. When Spotto was able to read them on the shop's page, they are written under the price; they may have changed since.");
    expect([fr.result.inStockOnly, en.result.inStockOnly]).toEqual(["En stock seulement", "In stock only"]);
    // Retours du build 5 (relecture du lot « résultats-données ») : le filtre masque aussi ce que la page de la boutique dit épuisé.
    expect(fr.result.inStockOnlyHint).toBe("Masque les offres annoncées épuisées, par Google ou sur la page de la boutique. Celles dont le stock est inconnu restent.");
    expect(en.result.inStockOnlyHint).toBe("Hides offers listed as sold out, by Google or on the shop's page. Offers with unknown stock stay.");
    expect([fr.result.filtersEmpty, en.result.filtersEmpty]).toEqual(["Aucune proposition ne correspond à ces filtres pour l'instant.", "No suggestions match these filters for now."]);
    expect([fr.result.showAllWithoutFilters, en.result.showAllWithoutFilters]).toEqual(["Afficher toutes les propositions", "Show all suggestions"]);
    // Jamais de mot de vente forcée.
    expect(JSON.stringify([fr.result.stock, en.result.stock])).not.toMatch(/authentique|promotion|dernière|vite|hurry|last one/i);
  });

  it("la mention : une zone à part, écrite, dont le libellé lu dit la source ; rien quand c'est inconnu", () => {
    const note = read("src/components/stock-note.tsx");
    // Retours du build 5 : le stock de Google d'abord, sinon celui lu sur la page (shownStock) ; inconnu : rien.
    expect(note).toContain("const found = shownStock(piece);");
    expect(note).toContain("const stock = found && (withReadStock || !found.read) ? found : null;\n  if (!stock) return null;");
    expect(note).toContain("const source = stock.read ? t.result.shopPrice.stockSource : t.result.stock.source;");
    // Croquis 47 (16 décembre 2026) : un seul élément lu (libellé, source, et l'heure d'un stock lu sur la page) ; plus de
    // « ⓘ », de bouton ni de feuille à elle : l'explication est dans « À propos ».
    expect(note).toContain('<View style={styles.note} accessible accessibilityLabel={[label, source, when].filter(Boolean).join(", ")} testID="mention-stock">');
    expect(note).not.toMatch(/<Text style=\{styles\.more\}>|accessibilityRole="button"|<Sheet|<Pressable/);
  });

  it("sur la grande carte, les cartes des sections et la liste triée, juste après la mention de la boutique", () => {
    const card = read("src/components/proposal-card.tsx");
    // Lot « fidélité aux maquettes » : sur la carte de la grille, un « · » (non lu) sépare les deux mentions quand les deux sont là.
    // 26 décembre 2026 : posé dans l'écart (absolu), dans la même case que « En stock » ; passé à la ligne, la rangée le coupe.
    // 1er janvier 2027 : la case seulement quand il y a un stock à dire (vide, son écart décalait « Prix lu sur le site »).
    expect(card).toContain("const stockShown = stock !== null && !stock.read;");
    const dot = String.raw`(?:\s*\{\/\*[^*]*\*\/\}\n)+\s*\{stockShown \? \(\n\s*<View style=\{styles\.stock\}>\n\s*\{piece\.offerMark \? \(\n\s*<Text style=\{styles\.markDot\} accessible=\{false\}>\n\s*·\n\s*<\/Text>\n\s*\) : null\}\n`;
    // Retours du build 5 : la ligne de la liste triée a disparu ; la liste triée montre les mêmes cartes de grille.
    expect(card.match(new RegExp(String.raw`<OfferMarkNote piece=\{piece\} maxWidth=\{cardWidth\} \/>\n` + dot + String.raw`\s*<StockNote piece=\{piece\} withReadStock=\{false\} maxWidth=\{cardWidth\} \/>`, "g"))).toHaveLength(1);
    expect(card).toMatch(/  marks: \{[^}]*columnGap: space\.md[^}]*overflow: "hidden" \}/);
    expect(card).toMatch(/  markDot: \{ position: "absolute", left: -space\.md, width: space\.md/);
    expect(read("src/components/price-sorted-list.tsx")).toContain("<ProposalCard");
    const screen = read("src/app/(app)/spot/result.tsx");
    expect(screen.indexOf("<OfferMarkNote piece={piece} maxWidth={pageWidth} />")).toBeGreaterThan(-1);
    expect(screen.indexOf("<StockNote piece={piece} maxWidth={pageWidth} />")).toBeGreaterThan(screen.indexOf("<OfferMarkNote piece={piece} maxWidth={pageWidth} />"));
    expect(screen).toContain("bigCardLabel(selectedIndex, closestIndex(result), allPieces(result)[selectedIndex], pieceMatchesWords(result, selectedIndex))");
  });

  it("le filtre : un interrupteur, avec son libellé et ce qu'il fait, juste sous la barre de tri", () => {
    const bar = read("src/components/result-sort-bar.tsx");
    expect(bar).toContain("aria-checked={checked}");
    expect(bar).toContain("accessibilityLabel={t.result.inStockOnly}");
    expect(bar).toContain("accessibilityHint={t.result.inStockOnlyHint}");
    expect(bar).toContain("onChange({ ...view, inStockOnly: !checked })");
    // Lot « vitrine » (retours du build 3) : à côté de « Avec prix seulement », dans la même ligne de pastilles de la barre.
    const filters = bar.slice(bar.indexOf("contentContainerStyle={styles.filters}"), bar.indexOf("export function InStockOnlyToggle"));
    expect(filters.indexOf('testID="with-price-only"')).toBeGreaterThan(-1);
    expect(filters.indexOf("{stockShown ? <InStockOnlyToggle view={view} onChange={onChange} /> : null}")).toBeGreaterThan(filters.indexOf('testID="with-price-only"'));
    const screen = read("src/app/(app)/spot/result.tsx");
    const sortBar = screen.indexOf("<ResultSortBar\n          view={view}\n          onChange={changeView}\n          summary={summaryText}\n          stockShown={stockFilterShown(result, view)}\n          verdict={verdictNode}\n          onLayout={heroReveal.onStickyLayout}\n          // Croquis 47 : UN « À propos ⓘ » au bout de la rangée collée, à la place des ⓘ éparpillés.\n          trailing={<AboutResultsLink facts={about} />}\n        />");
    expect(sortBar).toBeGreaterThan(-1);
    // Croquis 29 (16 décembre 2026) : « Votre pièce » est une pastille posée sur la grande image, sous la barre.
    expect(sortBar).toBeLessThan(screen.indexOf("<YourPieceChip image={yourPiece} action={yourPieceAction} />"));
    // Refusé : plus de rendu séparé sous la barre.
    expect(screen).not.toContain("<InStockOnlyToggle");
    expect(screen).toContain("changeView({ ...view, withPriceOnly: false, inStockOnly: false })");
  });
});
