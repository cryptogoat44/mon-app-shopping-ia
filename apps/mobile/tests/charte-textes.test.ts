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
];

/** Les tournures écartées présentes dans un catalogue (commentaires exclus). */
function bannedFindings(source: Source): string[] {
  return BANNED.flatMap(({ pattern, instead }) =>
    [...source.code.matchAll(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`))].map(
      (match) => `${source.name}:${lineOf(source.code, match.index)} « ${match[0]} » → ${instead}`,
    ),
  );
}

describe("R30 : les mots du glossaire, dans les textes français de l'app", () => {
  it("aucune tournure écartée par le glossaire dans le catalogue français", () => {
    expect(bannedFindings(appSources().find((source) => source.name === CATALOG)!)).toEqual([]);
  });

  it("le garde-fou refuse les tournures écartées ; un commentaire qui les cite ne compte pas ; « Spotter une pièce » reste", () => {
    const bad = fakeSource(CATALOG, 'a: "Une erreur est survenue, réessayez.",\nb: "Cliquez sur le lien.",\nc: "Dans le Spotter, importez une photo.",');
    expect(bannedFindings(bad).map((finding) => finding.split(" « ")[0])).toEqual([`${CATALOG}:1`, `${CATALOG}:2`, `${CATALOG}:3`]);
    const fine = fakeSource(CATALOG, '// Jamais « , réessayez » ni « J\'ai compris ».\na: "Une erreur est survenue. Réessayez.",\nb: "Spotter une pièce",\nc: "Dans Spotter, importez une photo.",');
    expect(bannedFindings(fine)).toEqual([]);
  });
});
