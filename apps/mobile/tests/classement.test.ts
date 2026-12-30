import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ProductMatch, ProductSearch } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../src/api/types";
import { rememberLaunchExtras, withLaunchExtras } from "../src/api/spotSession";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { termsOfUse } from "../src/legal/conditions";
import { termsOfUseEn } from "../src/legal/conditions.en";
import { rankingNote, rankingNotePull, type RankingNote } from "../src/lib/ranking-note";
import { toSpotResult, withTextSearch } from "../src/lib/spot-result";
import { afterShops, shopsOutcomeOf } from "../src/lib/spot-shops";

// La mention du classement (relecture juridique du 30 décembre 2026) : elle dit comment la liste affichée est rangée,
// et n'affirme jamais plus que ce qui est vrai (lib/ranking-note.ts).
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const piece = (id: string, extra: Partial<Piece> = {}): Piece => ({ id, name: id, priceFrom: null, currency: null, real: true, ...extra }) as Piece;
const NB = "\u00a0";

function search(extra: Partial<ProductSearch> = {}): ProductSearch {
  const match = (id: string, rank: number) => ({ id, rank, productName: `Pièce ${id}`, brand: null, imageUrl: `https://boutique.test/${id}.jpg`, imageHdUrl: null, priceMin: null, priceMax: null, currency: null, merchantName: "Boutique", merchantUrl: `https://boutique.test/${id}`, affiliateUrl: `https://boutique.test/${id}`, feedbackReason: null }) as ProductMatch;
  return { id: "s-classement", sourceUrl: null, sourcePlatform: "photo", method: "manual_screenshot", status: "completed", errorMessage: null, query: null, createdAt: "2026-12-30T10:00:00.000Z", matches: [match("a", 1), match("b", 2)], complement: { status: null, suggestText: false, textStatus: null, pending: true }, ...extra };
}

describe("la mention dit la liste affichée, jamais plus", () => {
  const ranked = { pieces: [piece("a"), piece("b", { priceFrom: 30, inStock: false })], rankedByLikeness: true as const };

  it("« Classés par ressemblance » seulement quand le serveur l'a dit et que rien n'est passé devant", () => {
    expect(rankingNote(ranked, "relevance")).toBe("likeness");
    // Recherche rouverte, ancien serveur : on ne sait pas, rien n'est affirmé.
    expect(rankingNote({ pieces: ranked.pieces }, "relevance")).toBe("other");
    // Aucune recherche visuelle (vos mots seuls) : pas de ressemblance à dire.
    expect(rankingNote({ ...ranked, pieces: [] }, "relevance")).toBe("other");
  });

  it("vos mots, ou la pièce chez sa marque, sont dits quand ils passent devant", () => {
    expect(rankingNote({ ...ranked, sortedByWords: true }, "relevance")).toBe("words");
    expect(rankingNote({ ...ranked, pieces: [piece("a"), piece("b", { brandShop: true })] }, "relevance")).toBe("brand");
    const complement = { shopping: [], words: [piece("w", { origin: "words", brandShop: true })], status: "shown", query: null, suggestText: false, textStatus: null } as unknown as SpotResult["complement"];
    expect(rankingNote({ ...ranked, complement }, "relevance")).toBe("likeness");
  });

  it("un tri par prix choisi : ce tri, quel que soit le résultat", () => {
    for (const result of [ranked, { pieces: ranked.pieces }, { ...ranked, sortedByWords: true }]) {
      expect(rankingNote(result, "price_asc")).toBe("price_asc");
      expect(rankingNote(result, "price_desc")).toBe("price_desc");
    }
  });
});

describe("ce que dit le serveur suit le résultat", () => {
  it("seulement un vrai true ; gardé quand les boutiques puis vos mots arrivent", () => {
    expect(toSpotResult(search()).rankedByLikeness).toBeUndefined();
    expect(toSpotResult(search({ rankedByLikeness: "oui" as never })).rankedByLikeness).toBeUndefined();
    const launched = toSpotResult(search({ rankedByLikeness: true }));
    const shops = afterShops(launched, "s-classement", shopsOutcomeOf(search({ complement: { status: "empty", suggestText: true, textStatus: null } })));
    expect(shops.rankedByLikeness).toBe(true);
    expect(withTextSearch(shops, search({ complement: { status: "empty", suggestText: false, textStatus: "shown" } })).rankedByLikeness).toBe(true);
  });

  it("rouvert dans la même session : la mention du lancement revient ; une recherche inconnue : rien", () => {
    rememberLaunchExtras(toSpotResult(search({ rankedByLikeness: true })));
    expect(withLaunchExtras(toSpotResult(search())).rankedByLikeness).toBe(true);
    expect(withLaunchExtras(toSpotResult(search({ id: "autre" }))).rankedByLikeness).toBeUndefined();
  });
});

describe("l'écran et la feuille", () => {
  const screen = read("app/(app)/spot/result.tsx");
  const about = read("components/about-results.tsx");

  it("une seule mention, à droite du surtitre de la grande carte, avec le tri de l'écran ; rien de posé au-dessus de la photo", () => {
    expect(screen.match(/<RankingNoteLink /g)).toHaveLength(1);
    expect(screen).toContain("<RankingNoteLink note={rankingNote(result, view.sort)} available={pageWidth} />");
    expect(screen.indexOf("<RankingNoteLink ")).toBeGreaterThan(screen.indexOf("<Text style={styles.rankLabel}"));
    expect(screen.indexOf("<RankingNoteLink ")).toBeLessThan(screen.indexOf("<Text style={styles.name}"));
  });

  it("44 points sous le doigt, un bouton nommé ; la feuille d'« À propos », avec le lien des conditions", () => {
    expect(about).toContain("ranking: { minHeight: size.touchTarget,");
    // La zone remonte de ce que la ligne ne remplit pas : elle ne pousse rien. En grand texte, la mention passe sous le
    // surtitre : elle ne remonte plus sur lui.
    expect(rankingNotePull(1, 18, 44, 4)).toBe(22);
    expect(rankingNotePull(1.35, 18, 44, 4)).toBeCloseTo(15.7);
    for (const scale of [1.5, 2, 3.12]) expect(rankingNotePull(scale, 18, 44, 4)).toBe(0);
    expect(about).toContain("accessibilityHint={texts.hint}");
    expect(about.match(/<Sheet /g)).toHaveLength(1);
    expect(about.match(/<ExplanationSheet/g)).toHaveLength(2);
  });
});

describe("les textes : la même règle dans l'app et dans les conditions, en français et en anglais", () => {
  const blocks = (doc: typeof termsOfUse) => doc.sections.flatMap((section) => section.blocks.flat()).join("\n");
  const notes: RankingNote[] = ["likeness", "words", "brand", "price_asc", "price_desc", "other"];

  it("les mentions, courtes", () => {
    expect(fr.result.ranking.notes.likeness).toBe("Classés par ressemblance");
    expect(en.result.ranking.notes.likeness).toBe("Sorted by similarity");
    expect(fr.result.ranking.title).toBe("Comment nous classons les résultats");
    expect(en.result.ranking.title).toBe("How we rank results");
    for (const note of notes) for (const texts of [fr, en]) expect(texts.result.ranking.notes[note].length, note).toBeLessThanOrEqual(32);
  });

  it("le critère, les boutiques écartées, aucune commission", () => {
    const texts = fr.result.ranking;
    expect(texts.criterion).toContain("de la plus proche à la moins proche");
    expect(texts.criterion).toContain("Leur prix et leur stock n'y changent rien.");
    expect(texts.removed).toContain("vente en gros");
    expect(texts.commission).toContain("Cela ne change ni les pièces proposées, ni leur ordre.");
    expect(en.result.ranking.criterion).toContain("from the closest to the least close");
    expect(en.result.ranking.removed).toContain("wholesale");
    expect(en.result.ranking.commission).toContain("It changes neither the pieces suggested nor their order.");
    for (const text of [texts.chosenPrice, texts.criterion, texts.before, texts.shops, texts.removed, texts.commission]) expect(text, text).not.toMatch(/ [:;?!]|« | »/);
    expect(texts.shops).toContain(`«${NB}${fr.result.complementTitleAi}${NB}»`);
  });

  it("les conditions disent la même chose ; refusé : un ordre où le prix compte", () => {
    const frText = blocks(termsOfUse);
    const enText = blocks(termsOfUseEn);
    expect(frText).toContain("les propositions vont de la plus proche à la moins proche de votre recherche");
    expect(frText).toContain("Leur prix et leur stock ne changent pas cet ordre.");
    expect(frText).toContain("sites de vente en gros ou réservés aux professionnels");
    expect(enText).toContain("suggestions go from the closest to the least close to your search");
    expect(enText).toContain("Their price and stock do not change this order.");
    expect(enText).toContain("wholesale or trade-only sites");
    expect(frText).not.toMatch(/avec un prix (passent|d'abord)/);
    expect(enText).not.toMatch(/with a price (come )?first/);
  });
});
