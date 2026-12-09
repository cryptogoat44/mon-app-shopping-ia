import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CURRENT_LENS_SETTINGS } from "../src/services/lensSettings.js";
import {
  CREDITS_CATEGORIE_MAX,
  PIECES_MAX,
  bilanPiece,
  lignesDuPlan,
  lireOptions,
  lirePiecesCategorie,
  planMesure,
  propositionsDe,
  rangAttendu,
  verdictCategorie,
  type BilanPiece,
  type PropositionLue,
} from "../scripts/lib/mesure-categorie.js";
import { principal } from "../scripts/mesure-categorie.js";

// Build 9, lot « recherche précise » : l'outil qui mesurera, sur plusieurs pièces, l'effet de la catégorie envoyée avec
// l'image, avant d'allumer LENS_CATEGORY_ENABLED. Ici : ses règles, et le plan seul (aucun appel, espion sur fetch).
// Pièces, sites et marques fictifs.
const SAC = { nom: "sac-franges", categorie: "bag", image: "/tmp/sac.jpg", attendu: ["exemplemaison"] };
const pieces = (n: number) => Array.from({ length: n }, (_, i) => ({ ...SAC, nom: `piece-${i + 1}` }));

describe("le manifeste des pièces (hors de Git)", () => {
  it("permis : nom simple, catégorie de la liste fermée, image, zone facultative, mots attendus", () => {
    expect(lirePiecesCategorie([SAC])).toEqual([SAC]);
    expect(lirePiecesCategorie([{ ...SAC, zone: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 } }])[0]!.zone).toEqual({ x: 0.1, y: 0.2, width: 0.5, height: 0.5 });
  });

  it("refusé : catégorie hors de la liste (« sac », « BAG »), nom avec espaces, aucun mot attendu, clé inconnue, zone hors de l'image, noms en double", () => {
    expect(() => lirePiecesCategorie([{ ...SAC, categorie: "sac" }])).toThrow();
    expect(() => lirePiecesCategorie([{ ...SAC, categorie: "BAG" }])).toThrow();
    expect(() => lirePiecesCategorie([{ ...SAC, nom: "Sac franges" }])).toThrow();
    expect(() => lirePiecesCategorie([{ ...SAC, attendu: [] }])).toThrow();
    expect(() => lirePiecesCategorie([{ ...SAC, compte: "quelqu-un" }])).toThrow();
    expect(() => lirePiecesCategorie([{ ...SAC, zone: { x: 0.8, y: 0, width: 0.5, height: 1 } }])).toThrow(/Zone invalide/);
    expect(() => lirePiecesCategorie([SAC, SAC])).toThrow(/même nom/);
    expect(() => lirePiecesCategorie([])).toThrow();
  });

  it("refusé : plus de 6 pièces (plafond de 12 crédits) ; permis : 6", () => {
    expect(CREDITS_CATEGORIE_MAX).toBe(12);
    expect(PIECES_MAX).toBe(6);
    expect(lirePiecesCategorie(pieces(6))).toHaveLength(6);
    expect(() => lirePiecesCategorie(pieces(7))).toThrow(/plus de 12 crédits/);
  });
});

describe("le plan", () => {
  it("par pièce : l'image seule, puis l'image et le mot de sa catégorie ; réglages de l'app ; 2 crédits par pièce", () => {
    const plan = planMesure(lirePiecesCategorie([SAC, { ...SAC, nom: "baskets", categorie: "shoes" }]), "fr");
    expect(plan.credits).toBe(4);
    expect(plan.etapes.map((etape) => [etape.piece.nom, etape.essai.texte])).toEqual([
      ["sac-franges", null],
      ["sac-franges", "sac"],
      ["baskets", null],
      ["baskets", "chaussures"],
    ]);
    expect(plan.etapes.every((etape) => etape.essai.reglages.type === CURRENT_LENS_SETTINGS.type)).toBe(true);
    expect(plan.etapes.every((etape) => JSON.stringify(etape.essai.reglages.locale) === JSON.stringify({ country: "fr", hl: "fr" }))).toBe(true);
    expect(new Set(plan.etapes.map((etape) => etape.essai.numero)).size).toBe(4);
  });

  it("--langue en : les mots anglais, langue « en », pays « fr » (l'app en anglais, en France)", () => {
    const plan = planMesure(lirePiecesCategorie([SAC]), "en");
    expect(plan.etapes.map((etape) => etape.essai.texte)).toEqual([null, "bag"]);
    expect(plan.locale).toEqual({ country: "fr", hl: "en" });
  });

  it("ce qui s'affiche : les pièces, les mots envoyés, le total des crédits", () => {
    const lignes = lignesDuPlan(planMesure(lirePiecesCategorie([SAC]), "fr"));
    expect(lignes.join("\n")).toContain("sac-franges (bag) : image seule (1 crédit)");
    expect(lignes.join("\n")).toContain("sac-franges (bag) : image + « sac » (1 crédit)");
    expect(lignes.join("\n")).toContain("« sac » ; jamais d'autre mot");
    expect(lignes.join("\n")).toContain("Total : 2 recherche(s), 2 crédit(s) SerpApi au plus (plafond 12)");
  });
});

describe("rangAttendu et bilanPiece", () => {
  const p = (site: string | null, titre: string, prix = false): PropositionLue => ({ site, titre, prix });

  it("rang de la première proposition dont le site ou le titre contient un mot attendu, accents et casse ignorés", () => {
    const liste = [p("autre.fr", "Sac cabas"), p("galerie-exemple.fr", "Sac M ExempleMaison à franges", true), p("exemplemaison.com", "Sac", true)];
    expect(rangAttendu(liste, ["exemplemaison"])).toBe(2);
    expect(rangAttendu(liste, ["EXEMPLÉMAISON"])).toBe(2);
    expect(rangAttendu([p("exemplemaison.com", "Sac")], ["exemplemaison"])).toBe(1);
    expect(rangAttendu([p(null, "Sac Exemplemaison")], ["exemplemaison"])).toBe(1);
  });

  it("hors des 10 premières → null ; au 10ᵉ rang → 10", () => {
    const autres = Array.from({ length: 10 }, (_, i) => p(`autre-${i}.fr`, "Sac"));
    expect(rangAttendu([...autres, p("exemplemaison.com", "Sac")], ["exemplemaison"])).toBeNull();
    expect(rangAttendu([...autres.slice(0, 9), p("exemplemaison.com", "Sac")], ["exemplemaison"])).toBe(10);
    expect(rangAttendu([], ["exemplemaison"])).toBeNull();
  });

  it("le bilan : rangs sans et avec, attendues et prix dans les 10 premières ; jamais un titre ni un site", () => {
    const sans = [p("a.fr", "Sac"), p("b.fr", "Sac", true), p("c.fr", "Sac"), p("d.fr", "Sac"), p("exemplemaison.com", "Sac", true)];
    const avec = [p("x.fr", "Sac", true), p("exemplemaison.com", "Sac", true), p("galerie.fr", "Sac ExempleMaison", true), p("exemplemaison.com", "Sac M", true)];
    const bilan = bilanPiece(SAC as never, sans, avec);
    expect(bilan).toEqual({ nom: "sac-franges", categorie: "bag", rangSans: 5, rangAvec: 2, attendusSans: 1, attendusAvec: 3, prixSans: 2, prixAvec: 4 });
    expect(JSON.stringify(bilan)).not.toMatch(/exemplemaison\.com|galerie/);
  });

  it("propositionsDe : le site sans « www. », le titre, la présence d'un prix ; adresse illisible → site inconnu", () => {
    expect(propositionsDe([{ merchantUrl: "https://www.ExempleMaison.com/sac", productName: "Sac M", priceValue: 295 }, { merchantUrl: "pas une adresse", productName: "Sac", priceValue: null }])).toEqual([
      { site: "exemplemaison.com", titre: "Sac M", prix: true },
      { site: null, titre: "Sac", prix: false },
    ]);
  });
});

describe("verdictCategorie : la règle d'allumage", () => {
  const b = (rangSans: number | null, rangAvec: number | null, nom = "p"): BilanPiece => ({ nom, categorie: "bag", rangSans, rangAvec, attendusSans: 0, attendusAvec: 0, prixSans: 0, prixAvec: 0 });

  it("permis : 5 pièces, rang meilleur ou égal pour au moins 80 %, aucun recul de plus de 2, aucune sortie → allumer", () => {
    expect(verdictCategorie([b(5, 3), b(8, 8), b(2, 1), b(null, 4), b(3, 5)])).toMatchObject({ verdict: "allumer" });
    // Une pièce introuvable des deux côtés ne compte pas, et le verdict la nomme ; il reste 5 pièces trouvées.
    expect(verdictCategorie([b(5, 3), b(8, 8), b(2, 1), b(null, null, "ceinture"), b(1, 1), b(4, 4)])).toMatchObject({
      verdict: "allumer",
      raison: expect.stringContaining("5 pièce(s) sur 5 trouvée(s)"),
    });
  });

  it("refusé : moins de 5 pièces", () => {
    expect(verdictCategorie([b(5, 3), b(8, 2), b(2, 1), b(4, 1)])).toMatchObject({ verdict: "laisser éteint", raison: expect.stringContaining("au moins 5") });
    expect(verdictCategorie([]).verdict).toBe("laisser éteint");
  });

  it("refusé : sans preuve — pièces introuvables avec comme sans catégorie, jamais comptées comme « meilleures ou égales »", () => {
    // Relecture : 5 pièces jamais trouvées donnaient « allumer » (rang 11 de chaque côté = « égal »).
    const jamais = (nom: string) => b(null, null, nom);
    expect(verdictCategorie(["a", "b", "c", "d", "e"].map(jamais))).toMatchObject({ verdict: "laisser éteint", raison: expect.stringContaining("0 pièce(s) trouvée(s) dans les 10 premières sur 5 mesurée(s)") });
    // 4 introuvables et la seule preuve, une baisse du rang 9 au rang 10 : jamais « allumer ».
    const verdict = verdictCategorie([...["a", "b", "c", "d"].map(jamais), b(9, 10, "sac")]);
    expect(verdict).toMatchObject({ verdict: "laisser éteint", raison: expect.stringContaining("1 pièce(s) trouvée(s)") });
    expect(verdict.raison).toContain("non comptée(s) : a, b, c, d ; vérifiez leurs mots attendus");
    expect(verdict.raison).toContain("rang meilleur ou égal pour 0 pièce(s) sur 1 trouvée(s)");
    // 5 trouvées sur 6, mais une introuvable de plus ne remplace jamais une preuve manquante.
    expect(verdictCategorie([b(5, 3), b(8, 8), b(2, 1), b(1, 1), jamais("e"), jamais("f")]).verdict).toBe("laisser éteint");
  });

  it("refusé : moins de 80 % des pièces meilleures ou égales", () => {
    expect(verdictCategorie([b(5, 3), b(8, 8), b(2, 1), b(3, 4), b(3, 5)])).toMatchObject({ verdict: "laisser éteint", raison: expect.stringContaining("3 pièce(s) sur 5") });
  });

  it("refusé : une pièce recule de plus de 2 rangs", () => {
    expect(verdictCategorie([b(1, 1), b(2, 2), b(3, 3), b(4, 4), b(5, 3), b(2, 6, "veste")])).toMatchObject({ verdict: "laisser éteint", raison: expect.stringContaining("veste (2 → 6)") });
  });

  it("refusé : une pièce trouvée sans catégorie sort des 10 premières avec", () => {
    expect(verdictCategorie([b(1, 1), b(2, 2), b(3, 3), b(4, 4), b(5, 3), b(9, null, "robe")])).toMatchObject({ verdict: "laisser éteint", raison: expect.stringContaining("sortie des 10 premières avec la catégorie : robe") });
  });
});

describe("l'outil, en plan seul : aucun appel", () => {
  let dossier: string | null = null;
  afterEach(() => {
    if (dossier) rmSync(dossier, { recursive: true, force: true });
    dossier = null;
    vi.restoreAllMocks();
  });

  function manifeste(contenu: unknown): string {
    dossier = mkdtempSync(join(tmpdir(), "mesure-categorie-test-"));
    const chemin = join(dossier, "pieces.json");
    writeFileSync(chemin, JSON.stringify(contenu));
    return chemin;
  }

  it("sans --confirmer : le plan s'affiche (pièces, mots, crédits) et fetch n'est JAMAIS appelé, pas même la page d'état", async () => {
    const espion = vi.spyOn(globalThis, "fetch");
    const lignes: string[] = [];
    await principal([manifeste([SAC, { ...SAC, nom: "robe-soie", categorie: "dress" }])], (ligne) => lignes.push(ligne));
    expect(espion).not.toHaveBeenCalled();
    const texte = lignes.join("\n");
    expect(texte).toContain("sac-franges (bag) : image + « sac » (1 crédit)");
    expect(texte).toContain("robe-soie (dress) : image + « robe » (1 crédit)");
    expect(texte).toContain("Total : 4 recherche(s), 4 crédit(s) SerpApi au plus");
    expect(texte).toContain("Aucun appel lancé (ajoutez --confirmer");
  });

  it("--langue en : les mots anglais ; toujours aucun appel", async () => {
    const espion = vi.spyOn(globalThis, "fetch");
    const lignes: string[] = [];
    await principal([manifeste([SAC]), "--langue", "en"], (ligne) => lignes.push(ligne));
    expect(espion).not.toHaveBeenCalled();
    expect(lignes.join("\n")).toContain("image + « bag »");
  });

  it("refusé avant tout appel : catégorie hors de la liste, plus de 6 pièces, option inconnue ou mal tapée", async () => {
    const espion = vi.spyOn(globalThis, "fetch");
    await expect(principal([manifeste([{ ...SAC, categorie: "sac" }])], () => {})).rejects.toThrow();
    await expect(principal([manifeste(pieces(7))], () => {})).rejects.toThrow(/plus de 12 crédits/);
    await expect(principal([manifeste([SAC]), "--confirme"], () => {})).rejects.toThrow(/Option inconnue/);
    await expect(principal([manifeste([SAC]), "--langue", "de"], () => {})).rejects.toThrow(/fr ou en/);
    expect(espion).not.toHaveBeenCalled();
  });

  it("lireOptions : le manifeste d'abord ; fr par défaut ; --confirmer seulement s'il est écrit", () => {
    expect(lireOptions(["p.json"])).toEqual({ manifeste: "p.json", langue: "fr", confirmer: false });
    expect(lireOptions(["p.json", "--langue", "en", "--confirmer"])).toEqual({ manifeste: "p.json", langue: "en", confirmer: true });
    expect(() => lireOptions([])).toThrow(/fichier des pièces/);
    expect(() => lireOptions(["--confirmer"])).toThrow(/fichier des pièces/);
    expect(() => lireOptions(["p.json", "--langue"])).toThrow(/fr ou en/);
  });

  it("le script : plan seul sans --confirmer ; avec, les garde-fous de mesure-texte avant le premier appel", async () => {
    const { readFileSync } = await import("node:fs");
    const script = readFileSync(join(__dirname, "../scripts/mesure-categorie.ts"), "utf8");
    const garde = script.indexOf("if (!options.confirmer)");
    expect(garde).toBeGreaterThan(0);
    // Avant la garde : rien qui appelle le réseau.
    expect(script.slice(script.indexOf("export async function principal"), garde)).not.toMatch(/lireEtatLens|essaiLens|createClient|fetch\(/);
    expect(script).toContain('assertDevSupabaseUrl(env.SUPABASE_URL, "apps/backend/.env (SUPABASE_URL)");');
    expect(script).toContain('if (etat !== "operational") throw new Error(');
    expect(script).toContain("rmSync(travail, { recursive: true, force: true });");
    expect(script).toContain('new URL("../../../docs/mesure-categorie/", import.meta.url)');
    expect(readFileSync(join(__dirname, "../package.json"), "utf8")).toContain('"mesure-categorie": "tsx scripts/mesure-categorie.ts"');
  });
});
