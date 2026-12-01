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
    // Lot 7B : la même règle, suivie de namedPieceAi (tests/precisionParEcritIa.test.ts).
    expect(route).toContain("const withWords = wordsShopSearchEnabled() ? { ...answer, wordsShop: true } : answer;");
  });
});

// Correction du tour 1 (point 3) : familles de pièces sur de vrais noms de
// boutiques, français et anglais, avec les pièges (marques qui contiennent un
// mot de pièce ou une couleur, « pull-on », « Jean Paul », « rose gold »,
// pluriels, accents, ordre des mots en anglais). Chaque nom dit les phrases
// du membre qu'il remplit ; il ne remplit AUCUNE des autres. Jamais un « oui »
// sur une autre famille de pièce ; un « non » de trop reste plus rare.
describe("familles de pièces : table phrases × noms de boutiques (correction du tour 1)", () => {
  const PHRASES = {
    P1: "pantalon rose",
    P2: "jean bleu",
    P3: "le blouson",
    P4: "veste en cuir noire",
    P5: "robe",
    P6: "baskets blanches",
    P7: "sac",
    P8: "pull",
    P9: "jupe",
    P10: "chemise bleu marine",
    P11: "short",
    P12: "manteau",
  } as const;
  type Phrase = keyof typeof PHRASES;
  const TABLE: [string, Phrase[]][] = [
    ["Pink wide leg trousers", ["P1"]],
    ["Pantalon large rose femme", ["P1"]],
    ["Pink sweatpants", ["P1"]],
    ["Rose Pink Joggers", ["P1"]],
    ["Pink pull-on trousers", ["P1"]],
    ["Pull&Bear pink trousers", ["P1"]],
    ["Pink cargo pants", ["P1"]],
    ["Rose and black trousers", ["P1"]],
    ["Pantalon de survêtement rose", ["P1"]],
    ["Pantalons roses", ["P1"]],
    ["Rose gold buckle black trousers", []],
    ["Marine Serre black trousers", []],
    ["Light blue straight jeans", ["P2"]],
    ["Jean slim bleu délavé", ["P2"]],
    ["Jeans femme taille haute bleu brut", ["P2"]],
    ["Boot-cut blue jeans", ["P2"]],
    ["Navy blue chino trousers", ["P2"]],
    ["Pantalon bleu marine", ["P2"]],
    ["Jean Paul Gaultier pink jacket", ["P3"]],
    ["Tommy Jeans pink bomber jacket", ["P3"]],
    ["Veste en jean bleue", ["P3"]],
    ["Blue denim jacket", ["P3"]],
    ["Pink denim jacket", ["P3"]],
    ["Rose quartz bomber jacket", ["P3"]],
    ["Veste rose poudré", ["P3"]],
    ["Robe di Kappa track jacket", ["P3"]],
    ["Brown suede jacket", ["P3"]],
    ["Black puffer jacket", ["P3"]],
    ["Black leather biker jacket", ["P3", "P4"]],
    ["Blouson en cuir noir homme", ["P3", "P4"]],
    ["Perfecto cuir noir", ["P3", "P4"]],
    ["Leather jacket black", ["P3", "P4"]],
    ["Doudoune noire", ["P3", "P12"]],
    ["Black wool coat", ["P12"]],
    ["Manteau long camel", ["P12"]],
    ["Trench coat beige", ["P12"]],
    ["Manteau en laine", ["P12"]],
    ["Pink midi dress", ["P5"]],
    ["Robe chemise bleu marine", ["P5"]],
    ["Shirt dress in navy", ["P5"]],
    ["Sweater dress", ["P5"]],
    ["Short dress", ["P5"]],
    ["Robes d'été fleuries", ["P5"]],
    ["White leather sneakers", ["P6"]],
    ["Baskets blanches à scratch", ["P6"]],
    ["White canvas trainers", ["P6"]],
    ["Black sneakers with white sole", []],
    ["Black leather boots", []],
    ["Sac à main en cuir noir", ["P7"]],
    ["Black leather tote bag", ["P7"]],
    ["Belt bag", ["P7"]],
    ["Coach shoulder bag", ["P7"]],
    ["Pull en maille rose", ["P8"]],
    ["Pink cable knit sweater", ["P8"]],
    ["Pullover col roulé noir", ["P8"]],
    ["Cardigan rose", ["P8"]],
    ["Hoodie pink", []],
    ["T-shirt rose", []],
    ["Jupe plissée rose", ["P9"]],
    ["Pink pleated midi skirt", ["P9"]],
    ["Skirt and top set", ["P9"]],
    ["Navy blue oxford shirt", ["P10"]],
    ["Chemise en lin bleu marine", ["P10"]],
    ["Light blue shirt", ["P10"]],
    ["Chemises bleues", ["P10"]],
    ["Short sleeve shirt navy", ["P10"]],
    ["Denim shorts", ["P11"]],
    ["Short en jean bleu", ["P11"]],
    ["Bermuda beige", ["P11"]],
  ];

  it(`${TABLE.length} noms × ${Object.keys(PHRASES).length} phrases : chaque « oui » et chaque « non » attendus`, () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(40);
    const wrong: string[] = [];
    for (const [name, expected] of TABLE) {
      for (const [key, phrase] of Object.entries(PHRASES) as [Phrase, string][]) {
        const got = nameIsFullMatch(name, requestedPiece(phrase)!);
        if (got !== expected.includes(key)) wrong.push(`« ${phrase} » × « ${name} » : ${got ? "oui" : "non"} au lieu de ${got ? "non" : "oui"}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("les cas du tour 1 : refusés (jean rose / Jean Paul Gaultier, pull rose / pull-on) et permis (bleu marine / Navy, vert kaki / Khaki, rose / sweatpants)", () => {
    const c = (name: string, words: string) => sortByPiece([piece(name)], words);
    expect(c("Jean Paul Gaultier pink jacket", "jean rose")).toMatchObject({ fullCount: 0, unmatched: true });
    expect(c("Pink pull-on trousers", "pull rose")).toMatchObject({ fullCount: 0, unmatched: true });
    expect(c("Navy trousers", "pantalon bleu marine")).toMatchObject({ fullCount: 1, unmatched: false });
    expect(c("Blue trousers", "pantalon bleu marine")).toMatchObject({ fullCount: 1, unmatched: false });
    expect(c("Khaki trousers", "pantalon vert kaki")).toMatchObject({ fullCount: 1, unmatched: false });
    expect(c("Pink sweatpants", "pantalon rose")).toMatchObject({ fullCount: 1, unmatched: false });
    // Deux couleurs séparées restent deux couleurs ; une nuance seule n'accepte pas sa couleur de base.
    expect(c("Robe noire", "robe noire blanche")).toMatchObject({ fullCount: 0 });
    expect(c("Blue trousers", "pantalon marine")).toMatchObject({ fullCount: 0 });
  });

  it("les mots du membre en anglais, dans l'ordre anglais : la pièce est le dernier mot de pièce", () => {
    expect(nameIsFullMatch("Pantalon large rose", requestedPiece("the pink wide leg trousers")!)).toBe(true);
    expect(nameIsFullMatch("Pink shirt", requestedPiece("pink shirt dress")!)).toBe(false);
    expect(nameIsFullMatch("Robe rose", requestedPiece("pink shirt dress")!)).toBe(true);
  });
});
