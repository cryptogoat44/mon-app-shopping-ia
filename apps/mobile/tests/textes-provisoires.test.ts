import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// Revue « site web » du 16 décembre 2026 : la liste, NON bloquante, des textes provisoires qui partiraient avec une
// version de l'app ou du site (scripts/lister-textes-provisoires.js) : chaque « [À compléter : …] » / « [À vérifier :
// …] » restant, avec son fichier et sa ligne, les réglages de l'éditeur (EXPO_PUBLIC_PUBLISHER_*) absents, par leur
// NOM seulement, et les documents juridiques encore en projet. Elle ne fait que lister : elle ne fait échouer ni un
// build ni ce test, quel que soit l'état des textes (le build « production » d'EAS a son propre arrêt,
// scripts/verifier-build.js, mêmes règles).
const require = createRequire(import.meta.url);
const { passagesProvisoiresDe, reglagesEditeurAbsents, documentsEnProjet, rapport, extraits } = require("../scripts/lister-textes-provisoires.js");
const { REGLAGES_EDITEUR } = require("../scripts/verifier-build.js");

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const dossiers: string[] = [];
afterAll(() => {
  for (const dossier of dossiers) rmSync(dossier, { recursive: true, force: true });
});

function dossier(fichiers: Record<string, string>): string {
  const racine = mkdtempSync(join(tmpdir(), "textes-provisoires-"));
  dossiers.push(racine);
  for (const [nom, texte] of Object.entries(fichiers)) {
    mkdirSync(join(racine, nom, ".."), { recursive: true });
    writeFileSync(join(racine, nom), texte);
  }
  return racine;
}

describe("la liste des textes provisoires (scripts/lister-textes-provisoires.js)", () => {
  it("chaque passage, avec son fichier et sa ligne ; jamais les commentaires, ni les textes de repli de l'éditeur", () => {
    const racine = dossier({
      "src/legal/conditions.ts": ['// « [À compléter : …] » en commentaire', 'const A = "Délais : [À compléter : délais de traitement.]";', 'const B = "ok";'].join("\n"),
      "src/legal/publisher.ts": [
        "const PLACEHOLDERS = {",
        '  fr: { name: "[À compléter : nom de l\'éditeur]" },',
        "};",
        'export const HOSTS = { supabase: "Supabase — [À compléter : téléphone]" };',
      ].join("\n"),
      "src/app/ecran.tsx": "/* [À vérifier : x] */\nconst C = <Text>Rien à remplir</Text>;\n",
      "public/page.html": "<p>[To be verified: court]</p>\n",
    });
    expect(passagesProvisoiresDe([join(racine, "src"), join(racine, "public"), join(racine, "absent")], racine)).toEqual([
      { fichier: "src/legal/conditions.ts", ligne: 2, texte: "[À compléter : délais de traitement.]" },
      { fichier: "src/legal/publisher.ts", ligne: 4, texte: "[À compléter : téléphone]" },
      { fichier: "public/page.html", ligne: 1, texte: "[To be verified: court]" },
    ]);
  });

  it("deux passages sur une ligne : les deux, dans l'ordre ; un passage très long : coupé", () => {
    expect(extraits('"[À vérifier : a] puis [À compléter : b]"')).toEqual(["[À vérifier : a]", "[À compléter : b]"]);
    const long = extraits(`"[À vérifier : ${"x".repeat(200)}]"`)[0];
    expect(long.length).toBe(110);
    expect(long.endsWith("…")).toBe(true);
  });

  it("les réglages de l'éditeur : vides, absents ou entre crochets sont listés par leur NOM, jamais par leur valeur", () => {
    expect(reglagesEditeurAbsents({})).toEqual(REGLAGES_EDITEUR);
    const env = {
      EXPO_PUBLIC_PUBLISHER_NAME: "Valeur-de-test-jamais-affichee",
      EXPO_PUBLIC_PUBLISHER_STATUS: "  ",
      EXPO_PUBLIC_PUBLISHER_ADDRESS: "[À compléter : adresse postale]",
      EXPO_PUBLIC_PUBLISHER_EMAIL: "contact@exemple-factice.invalid",
      EXPO_PUBLIC_PUBLISHER_PHONE: "0100000000",
    };
    expect(reglagesEditeurAbsents(env)).toEqual(["EXPO_PUBLIC_PUBLISHER_STATUS", "EXPO_PUBLIC_PUBLISHER_ADDRESS"]);
    const texte = rapport([{ fichier: "src/legal/x.ts", ligne: 3, texte: "[À vérifier : y]" }], reglagesEditeurAbsents(env), [{ document: "terms", version: "projet-2026-09-25" }]);
    expect(texte).toContain("  • EXPO_PUBLIC_PUBLISHER_STATUS");
    expect(texte).toContain("  • src/legal/x.ts:3 — [À vérifier : y]");
    expect(texte).toContain("  • terms : projet-2026-09-25");
    for (const valeur of Object.values(env).filter((valeur) => valeur.trim() !== "")) expect(texte).not.toContain(valeur);
  });

  it("les documents encore en projet : lus dans LEGAL_DOCUMENT_VERSIONS des types partagés", () => {
    const source = 'export const LEGAL_DOCUMENT_VERSIONS: Record<T, string> = {\n  terms: "projet-2026-09-25",\n  // « projet-x » ancien\n  privacy_policy: "2027-01-10",\n};\nconst AUTRE = { x: "projet-1" };';
    expect(documentsEnProjet(source)).toEqual([{ document: "terms", version: "projet-2026-09-25" }]);
    expect(documentsEnProjet("")).toEqual([]);
    expect(documentsEnProjet(lire("../../../packages/shared-types/src/index.ts")).every(({ version }: { version: string }) => version.startsWith("projet-"))).toBe(true);
  });

  it("lancé tel quel : il lit les vrais textes, n'affiche aucune valeur de réglage et ne bloque jamais (code 0)", () => {
    const SECRET = "Valeur-de-test-jamais-affichee";
    const lancer = spawnSync(process.execPath, ["scripts/lister-textes-provisoires.js"], {
      cwd: new URL("..", import.meta.url),
      // Seulement ce réglage factice : rien de l'ordinateur qui lance les tests.
      env: { EXPO_PUBLIC_PUBLISHER_NAME: SECRET, PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    expect(lancer.status).toBe(0);
    expect(lancer.stdout).toContain("Textes provisoires qui partiraient avec cette version");
    expect(lancer.stdout).toMatch(/Total : \d+ passages? dans \d+ fichiers? ; 4 réglages de l'éditeur absents\./);
    expect(lancer.stdout).not.toContain(SECRET);
    expect(lancer.stdout).not.toContain("EXPO_PUBLIC_PUBLISHER_NAME");
    // Sans dépendance, comme le contrôle du build : seulement les modules de Node et ce contrôle.
    const modules = [...lire("../scripts/lister-textes-provisoires.js").matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1]);
    expect(modules.every((nom) => nom!.startsWith("node:") || nom === "./verifier-build.js")).toBe(true);
  });
});
