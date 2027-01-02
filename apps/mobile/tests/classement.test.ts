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
import { rankingNote, type RankingNote } from "../src/lib/ranking-note";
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
    // Recherche rouverte, ancien serveur : on ne sait pas, rien n'est écrit.
    expect(rankingNote({ pieces: ranked.pieces }, "relevance")).toBeNull();
    // Aucune recherche visuelle (vos mots seuls) : pas de ressemblance à dire.
    expect(rankingNote({ ...ranked, pieces: [] }, "relevance")).toBeNull();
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

  // Croquis 47 « Une seule explication » (validé par le fondateur) : la mention avait d'abord son propre « ⓘ » et sa feuille
  // (30 décembre 2026), qui répétait « À propos ». Elle n'est plus qu'un texte ; « À propos ⓘ » dit tout, une fois.
  it("la mention : un simple texte, à droite du surtitre de la grande carte et lu après lui ; rien quand on ne sait pas ; rien au-dessus de la photo", () => {
    expect(screen.match(/testID="classement"/g)).toHaveLength(1);
    expect(screen).toContain("const rankedBy = rankingNote(result, view.sort);");
    const row = screen.slice(screen.indexOf("<View style={styles.rankRow}>"), screen.indexOf("<Text style={styles.name}"));
    expect(row.indexOf("<Text style={styles.rankLabel}")).toBeGreaterThan(-1);
    expect(row.indexOf("<Text style={styles.rankNote}")).toBeGreaterThan(row.indexOf("<Text style={styles.rankLabel}"));
    expect(row).toContain("{rankedByLabel ? (");
    expect(row).not.toMatch(/ⓘ|Pressable|onPress|accessibilityRole/);
  });

  // Point 6 de l'avocat : « accessible partout ». Sans compte, sans recherche : la page publique « Aide et contact ».
  it("la règle entière se lit aussi dans « Aide et contact », avec les mêmes phrases", () => {
    const help = read("app/aide.tsx");
    expect(help).toContain("return [`${ranking.criterion} ${ranking.otherSorts}`, ranking.words, ranking.brandFirst, ranking.shops, ranking.removed, `${about.affiliate} ${ranking.noPaidPlace}`];");
    expect(help).toContain("<SectionTitle title={t.result.ranking.title} />");
  });

  it("un seul « ⓘ » et une seule feuille : « À propos », qui commence par le classement", () => {
    expect(about.match(/\{"\\u00A0"\}ⓘ/g)).toHaveLength(1);
    expect(about.match(/<Sheet /g)).toHaveLength(1);
    expect(about.match(/<Pressable/g)).toHaveLength(1);
    // Un tri par prix choisi est dit en premier ; les autres règles, seulement quand elles servent à ce résultat.
    expect(about).toContain("...(facts.priceSort ? [ranking.chosenPrice, ranking.criterion] : [`${ranking.criterion} ${ranking.otherSorts}`]),");
    expect(about).toContain("...(facts.otherShops ? [ranking.shops] : []),");
    expect(about).toContain("return [`${texts.affiliate} ${ranking.noPaidPlace}`];");
  });

  it("aucune phrase dite deux fois dans la feuille, en français et en anglais", () => {
    for (const { ranking: r, about: a } of [fr.result, en.result]) {
      const all = [r.chosenPrice, r.criterion, r.otherSorts, r.words, r.brandFirst, r.shops, r.removed, r.noPaidPlace, a.verdict, a.affiliate, a.marks, a.marksOfficial, a.marksCheck, a.prices, a.stock, a.readPrice("x"), a.resale];
      const sentences = all.flatMap((text) => text.split(/(?<=\.)\s+/));
      expect(new Set(sentences).size).toBe(sentences.length);
      const count = (words: RegExp) => all.filter((text) => words.test(text)).length;
      expect(count(/ni leur ordre|nor their order/)).toBe(1);
      expect(count(/inhabituellement bas passent|low prices come last/)).toBe(1);
      expect(count(/remontent un peu|move up a little/)).toBe(1);
      expect(count(/ne paie pour|pays for a better/)).toBe(1);
    }
  });
});

describe("les textes : la même règle dans l'app et dans les conditions, en français et en anglais", () => {
  const blocks = (doc: typeof termsOfUse) => doc.sections.flatMap((section) => section.blocks.flat()).join("\n");
  const notes: RankingNote[] = ["likeness", "words", "brand", "price_asc", "price_desc"];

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
    expect(fr.result.about.affiliate).toContain("Cela ne change ni les pièces proposées, ni leur ordre.");
    expect(en.result.ranking.criterion).toContain("from the closest to the least close");
    expect(en.result.ranking.removed).toContain("wholesale");
    expect(en.result.about.affiliate).toContain("It changes neither the pieces suggested nor their order.");
    for (const text of [texts.chosenPrice, texts.criterion, texts.words, texts.brandFirst, texts.shops, texts.removed]) expect(text, text).not.toMatch(/ [:;?!]|« | »/);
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
