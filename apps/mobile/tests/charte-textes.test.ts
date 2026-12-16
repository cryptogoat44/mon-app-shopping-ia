import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règle R30 (décision du fondateur du 16 décembre 2026 : « une application homogène,
// élégante… Je ne veux que tu rates aucun endroit » ; glossaire des textes du même jour) : un mot par chose, un verbe
// par action, dans les deux catalogues. Les tournures écartées par le glossaire ne reviennent pas dans les textes
// français de l'app (commentaires exclus ; les documents juridiques, relus par l'avocat, ne sont pas relus ici).

const CATALOG = "i18n/fr.ts";

/** Les tournures écartées, et ce qui les remplace. */
const BANNED: { pattern: RegExp; instead: string }[] = [
  { pattern: /, réessayez\b/, instead: "« … . Réessayez. » (une phrase à part)" },
  { pattern: /\b[Cc]liquez\b|\b[Aa]ppuyez\b/, instead: "« Touchez » (le geste de l'iPhone)" },
  { pattern: /Erreur inconnue/, instead: "dire ce qui n'a pas pu se faire, puis « Réessayez. »" },
  { pattern: /J'ai compris/, instead: "« OK » (accuser réception)" },
  { pattern: /Rechercher une personne|Rechercher un membre|Aucun membre trouvé/, instead: "« Rechercher un profil », « Aucun profil trouvé. »" },
  { pattern: /Aucune notification/, instead: "« Aucune activité » dans l'écran Activité" },
  { pattern: /\b(?:le|du|au) Spotter\b/, instead: "« Spotter » sans article (« dans Spotter », « depuis Spotter »)" },
  // Décision du fondateur du 16 décembre 2026 : « Vault » devient « Mes achats » (« vos achats » dans une phrase).
  { pattern: /\bVault\b|\b(?:le|du|au|votre|mon) vault\b/, instead: "« Mes achats » (« vos achats » dans une phrase)" },
  // Glossaire du 16 décembre 2026 (passe « textes ») : les mots qui en sont sortis ne reviennent pas.
  { pattern: /\bmarchands?\b/, instead: "« boutique »" },
  { pattern: /(?<!\p{L})(?:allumée?s?|éteinte?s?|allumer|rallumer|éteindre)(?!\p{L})/iu, instead: "« Activer » / « Désactiver » (« Couper le son » reste)" },
  { pattern: /\(e\)|·e\b/, instead: "ni « (e) » ni « · » : une tournure épicène, sinon le masculin générique" },
  { pattern: /\bpseudo\b/, instead: "« nom d'utilisateur »" },
  { pattern: /«\s*j'aime\s*»/, instead: "j'aime, sans guillemets" },
];

/** Le catalogue anglais : les mêmes décisions (« My purchases », « shop », « Try again. » sans « Please »). */
const EN_CATALOG = "i18n/en.ts";
const BANNED_EN: { pattern: RegExp; instead: string }[] = [
  { pattern: /\bVault\b|\b(?:the|your|my) vault\b/, instead: "“My purchases” (“your purchases” in a sentence)" },
  { pattern: /\bretailers?\b/i, instead: "“shop”" },
  { pattern: /\bplease try again\b/i, instead: "“Try again.”" },
];

/** Les tournures écartées présentes dans un catalogue (commentaires exclus). */
function bannedFindings(source: Source, banned = BANNED): string[] {
  return banned.flatMap(({ pattern, instead }) =>
    [...source.code.matchAll(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`))].map(
      (match) => `${source.name}:${lineOf(source.code, match.index)} « ${match[0]} » → ${instead}`,
    ),
  );
}

describe("R30 : les mots du glossaire, dans les textes français de l'app", () => {
  it("aucune tournure écartée par le glossaire dans le catalogue français", () => {
    expect(bannedFindings(appSources().find((source) => source.name === CATALOG)!)).toEqual([]);
  });

  it("aucune tournure écartée dans le catalogue anglais", () => {
    expect(bannedFindings(appSources().find((source) => source.name === EN_CATALOG)!, BANNED_EN)).toEqual([]);
  });

  it("le garde-fou refuse « Vault », « marchand », « éteindre », « (e) » ; permis : « Mes achats », « Couper le son »", () => {
    const bad = fakeSource(CATALOG, 'a: "Ajoutée au Vault",\nb: "Voir chez le marchand",\nc: "Vous pouvez l\'éteindre dans Réglages.",\nd: "vous a mentionné(e)",');
    expect(bannedFindings(bad).map((finding) => finding.split(" « ")[0])).toEqual([`${CATALOG}:1`, `${CATALOG}:2`, `${CATALOG}:3`, `${CATALOG}:4`]);
    const fine = fakeSource(CATALOG, '// L\'ancien « Vault » ne revient pas.\na: "Ajoutée à Mes achats",\nb: "Couper le son",\nc: "Vous pouvez désactiver ce partage dans Réglages.",');
    expect(bannedFindings(fine)).toEqual([]);
    const badEn = fakeSource(EN_CATALOG, 'a: "Added to the Vault",\nb: "Please try again.",');
    expect(bannedFindings(badEn, BANNED_EN)).toHaveLength(2);
  });

  // Décision du fondateur du 16 décembre 2026 : « Vault » devient « Mes achats » dans TOUT ce que lit un membre, pas
  // seulement dans les deux catalogues : l'essayage du site, les documents juridiques (FR, EN), les phrases
  // d'autorisation d'iOS (app.json, locales/*.json), la description de l'App Store et les notes pour la relecture
  // d'Apple (les blocs « text » à coller). Les noms dans le code (routes, clés, types) restent ; les commentaires aussi.
  it("« Vault » ne revient dans aucun texte lu par un membre (catalogues, documents, autorisations d'iOS, App Store)", () => {
    const vault = /\bVault\b/;
    const userFacing = appSources().filter((source) => /^i18n\/|^legal\//.test(source.name));
    expect(userFacing.length).toBeGreaterThanOrEqual(10);
    expect(userFacing.filter((source) => vault.test(source.code)).map((source) => source.name)).toEqual([]);
    const root = join(__dirname, "..");
    for (const file of ["app.json", "locales/fr.json", "locales/en.json"]) {
      expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(vault);
    }
    for (const file of ["app-store/FICHE.md", "app-store/NOTES-VALIDATION.md"]) {
      const blocks = [...readFileSync(join(root, file), "utf8").matchAll(/`{3}text\n([\s\S]*?)\n`{3}/g)].map((match) => match[1]!);
      expect(blocks.length, file).toBeGreaterThan(1);
      expect(blocks.filter((block) => vault.test(block)), file).toEqual([]);
    }
  });

  it("le garde-fou refuse les tournures écartées ; un commentaire qui les cite ne compte pas ; « Spotter une pièce » reste", () => {
    const bad = fakeSource(CATALOG, 'a: "Une erreur est survenue, réessayez.",\nb: "Cliquez sur le lien.",\nc: "Dans le Spotter, importez une photo.",');
    expect(bannedFindings(bad).map((finding) => finding.split(" « ")[0])).toEqual([`${CATALOG}:1`, `${CATALOG}:2`, `${CATALOG}:3`]);
    const fine = fakeSource(CATALOG, '// Jamais « , réessayez » ni « J\'ai compris ».\na: "Une erreur est survenue. Réessayez.",\nb: "Spotter une pièce",\nc: "Dans Spotter, importez une photo.",');
    expect(bannedFindings(fine)).toEqual([]);
  });
});
