import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// Retours du build 4, lot 7A (29 novembre 2026) : préciser la pièce par
// écrit, sans IA. Le cas du fondateur : toute une personne entourée,
// « pantalon rose » écrit, et le blouson en tête. Ici : le tri « par pièce »
// (lib/wordSort.ts, sortByPiece) et la décision d'envoyer les mots à la
// recherche « autres boutiques » (routes/searches.ts, wordsForShops), derrière
// WORDS_SHOP_SEARCH_ENABLED. Aucun réseau. Marques et sites fictifs.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, VOIE_C_ENABLED: false, VOIE_C_AI_ENABLED: false, ANTHROPIC_PHOTO_ENABLED: false, WORDS_SHOP_SEARCH_ENABLED: false } };
});

import { env } from "../src/env.js";
import { wordsShopSearchEnabled } from "../src/lib/aiSwitches.js";
import { nameIsFullMatch, requestedPiece, sortByPiece, sortByWords } from "../src/lib/wordSort.js";
import { wordsForShops } from "../src/routes/searches.js";

const piece = (productName: string) => ({ productName });
const noms = (liste: { productName: string }[]) => liste.map((p) => p.productName);

/** Ce que Lens a pu rendre pour toute la personne de la capture 16 : des blousons, un jean bleu. */
const FOUNDER_LENS = [
  piece("Orten Leather Bomber Jacket Black | Boutique Cuir"),
  piece("Black leather biker jacket"),
  piece("Slim jeans blue denim"),
  piece("Rose quartz bomber jacket"),
  piece("Pink denim jacket"),
  piece("Black trousers"),
];

describe("tri par pièce : le cas du fondateur", () => {
  it("« pantalon rose » sur des blousons et un jean bleu : l'ordre ne bouge pas, rien n'est « trié selon vos mots », et l'app dira qu'aucune ne correspond", () => {
    const result = sortByPiece(FOUNDER_LENS, "pantalon rose");
    expect(noms(result.matches)).toEqual(noms(FOUNDER_LENS));
    expect(result).toMatchObject({ sorted: false, fullCount: 0, unmatched: true });
  });

  it("refusé : un seul mot ne suffit plus — « Black trousers » (pas rose), « Rose quartz bomber jacket » et « Pink denim jacket » (pas un pantalon) ne remontent pas", () => {
    const request = requestedPiece("pantalon rose")!;
    for (const name of ["Black trousers", "Rose quartz bomber jacket", "Pink denim jacket", "Slim jeans blue denim"]) expect(nameIsFullMatch(name, request), name).toBe(false);
    // Avant ce lot, chacune passait devant (un des mots suffisait).
    expect(sortByWords(FOUNDER_LENS, "pantalon rose").sorted).toBe(true);
  });

  it("permis : « Pink wide leg jeans » au 8ᵉ rang passe en tête, seule ; le reste garde son ordre", () => {
    const lens = [...FOUNDER_LENS, piece("Veste rose"), piece("Pink wide leg jeans"), piece("Chemise")];
    const result = sortByPiece(lens, "pantalon rose");
    expect(result).toMatchObject({ sorted: true, fullCount: 1, unmatched: false });
    expect(noms(result.matches)).toEqual(["Pink wide leg jeans", ...noms(FOUNDER_LENS), "Veste rose", "Chemise"]);
    expect(result.matches).toHaveLength(lens.length);
  });

  it("familles : pantalon ≈ jean ≈ trousers ≈ pants, au pluriel aussi ; « denim » seul n'est pas un pantalon", () => {
    const request = requestedPiece("le pantalon rose")!;
    for (const name of ["Pink trousers", "Jean rose délavé", "PINK PANTS", "Pantalons roses", "Pink jeans"]) expect(nameIsFullMatch(name, request), name).toBe(true);
    expect(nameIsFullMatch("Pink denim", request)).toBe(false);
  });

  it("couleurs : toutes celles demandées doivent y être ; sans couleur, la pièce suffit", () => {
    expect(nameIsFullMatch("Black leather jacket", requestedPiece("veste noire")!)).toBe(true);
    expect(nameIsFullMatch("Brown leather jacket", requestedPiece("veste noire")!)).toBe(false);
    expect(nameIsFullMatch("Brown leather jacket", requestedPiece("blouson")!)).toBe(true);
    expect(nameIsFullMatch("Robe noire et blanche", requestedPiece("robe noire blanche")!)).toBe(true);
    expect(nameIsFullMatch("Robe noire", requestedPiece("robe noire blanche")!)).toBe(false);
  });

  it("« t-shirt » est un t-shirt, pas une chemise", () => {
    expect(nameIsFullMatch("White T-shirt", requestedPiece("chemise blanche")!)).toBe(false);
    expect(nameIsFullMatch("White T-shirt", requestedPiece("t-shirt blanc")!)).toBe(true);
    expect(nameIsFullMatch("White shirt", requestedPiece("chemise blanche")!)).toBe(true);
  });

  it("sans mot de pièce (« rose » seul, une marque) : le tri d'avant, à l'identique, et jamais « aucune correspondance »", () => {
    for (const words of ["rose", "Exemplor", "en cuir", "", null, undefined]) {
      const before = sortByWords(FOUNDER_LENS, words);
      const after = sortByPiece(FOUNDER_LENS, words);
      expect(noms(after.matches), String(words)).toEqual(noms(before.matches));
      expect(after.sorted).toBe(before.sorted);
      expect(after).toMatchObject({ fullCount: 0, unmatched: false });
    }
  });
});

describe("les mots vers la recherche « autres boutiques » (interrupteur WORDS_SHOP_SEARCH_ENABLED)", () => {
  it("éteint par défaut ; seule la valeur exacte \"true\" l'allume (lu comme les autres interrupteurs)", () => {
    expect(env.WORDS_SHOP_SEARCH_ENABLED).toBe(false);
    expect(wordsShopSearchEnabled()).toBe(false);
    const envSource = readFileSync(join(__dirname, "../src/env.ts"), "utf8");
    const block = envSource.slice(envSource.indexOf("  WORDS_SHOP_SEARCH_ENABLED: z"), envSource.indexOf("  WORDS_SHOP_SEARCH_ENABLED: z") + 140);
    expect(block).toContain('.transform((value) => value === "true")');
  });

  it("refusé, interrupteur éteint : rien n'est donné, même dans le cas du fondateur", () => {
    expect(wordsForShops("pantalon rose", FOUNDER_LENS)).toBeUndefined();
    expect(wordsForShops("pantalon rose", FOUNDER_LENS, false)).toBeUndefined();
  });

  it("permis, interrupteur allumé : le cas du fondateur donne ses mots, en requête sûre", () => {
    expect(wordsForShops("pantalon rose", FOUNDER_LENS, true)).toBe("pantalon rose");
    expect(wordsForShops("pantalon rose site:exemple.fr", FOUNDER_LENS, true)).toBe("pantalon rose");
  });

  it("refusé, même allumé : une proposition nomme déjà la pièce ; aucun mot de pièce ; pas de mots ; une requête vide après nettoyage", () => {
    expect(wordsForShops("pantalon rose", [...FOUNDER_LENS, piece("Pink trousers")], true)).toBeUndefined();
    expect(wordsForShops("rose", FOUNDER_LENS, true)).toBeUndefined();
    expect(wordsForShops("", FOUNDER_LENS, true)).toBeUndefined();
    expect(wordsForShops(undefined, FOUNDER_LENS, true)).toBeUndefined();
  });

  it("hors de la liste des variables modifiables par les outils (render-guard) : le fondateur seul l'allume, à la main", async () => {
    const { assertEditableVariable } = await import("../scripts/lib/render-guard.js");
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "WORDS_SHOP_SEARCH_ENABLED", value)).toThrow(/refusée/);
    }
  });

  it("le compteur des recherches l'annonce à l'app (wordsShop) seulement allumé : l'app choisit la note sous le champ", () => {
    const route = readFileSync(join(__dirname, "../src/routes/searchCapacity.ts"), "utf8");
    expect(route).toContain("return reply.send(wordsShopSearchEnabled() ? { ...answer, wordsShop: true } : answer);");
  });
});
