import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règle R12 (décision du fondateur du 16 décembre 2026 : « une application homogène,
// élégante… Je ne veux que tu rates aucun endroit ») : toute couleur de l'interface vient des jetons
// (src/theme/tokens.ts, une palette claire et une sombre), jamais d'une valeur écrite dans un écran ou un composant
// (elle resterait la même dans l'autre thème). Hors des jetons, seules les places listées, chacune avec sa raison.

/** Les fichiers où une couleur écrite est permise, et pourquoi. */
const COLOR_ALLOWED: Record<string, string> = {
  "theme/tokens.ts": "LES jetons : les deux palettes, les teintes des photos de profil",
  "lib/player-host-page.ts": "réglages validés du lecteur (page hôte injectée, tests/reglages-valides.test.ts) : intouchables",
  "lib/instagram-frame-script.ts": "réglages validés du lecteur (fond du cadre Instagram, tests/reglages-valides.test.ts) : intouchables",
  "lib/instagram-standard-embed.ts": "le code « Intégrer » d'Instagram, recopié au caractère près (le même que celui de notre serveur) : son style, pas le nôtre",
  "lib/trace-light.ts":
    "le trait, la pastille du « S » et la consigne posés SUR une photo (ivoire, noir translucide) : les mêmes dans les deux thèmes, comme surImage ; tests/trace-light.test.ts",
  "lib/tryon-photo.web.ts": "le fond blanc d'un canevas avant l'export JPEG (les pixels de la photo, pas l'interface)",
};

/** #RGB, #RRGGBB, #RRGGBBAA, rgb(…), rgba(…), hsl(…), hsla(…). */
const WRITTEN_COLOR = /#(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3,4})\b|\b(?:rgba?|hsla?)\(/g;
/** Un nom de couleur CSS donné à une propriété de couleur (« white », « black »…) ; « transparent » reste permis. */
const NAMED_COLOR = /\b(?:color|backgroundColor|borderColor|border(?:Top|Bottom|Left|Right)Color|tintColor|shadowColor|textShadowColor|placeholderTextColor|fill|stroke|tint)\s*[:=]\s*\{?\s*["'](?:white|black|red|green|blue|gray|grey|yellow|orange|purple|pink|silver|gold)["']/g;

function hits(source: Source): number[] {
  return [...new Set([...source.code.matchAll(WRITTEN_COLOR), ...source.code.matchAll(NAMED_COLOR)].map((match) => lineOf(source.code, match.index)))].sort((a, b) => a - b);
}

/** Les couleurs écrites hors des jetons et des places listées. */
function colorFindings(sources: Source[]): string[] {
  return sources.filter((source) => !(source.name in COLOR_ALLOWED)).flatMap((source) => hits(source).map((line) => `${source.name}:${line}`));
}

describe("R12 : les couleurs viennent des jetons (les deux thèmes)", () => {
  const sources = appSources();

  it("aucune couleur écrite (hexadécimale, rgb, rgba, hsl, nom CSS) hors des jetons et des places listées", () => {
    expect(colorFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque place permise écrit encore une couleur", () => {
    for (const file of Object.keys(COLOR_ALLOWED)) expect(hits(sources.find((source) => source.name === file)!).length, file).toBeGreaterThan(0);
  });

  it("le garde-fou refuse une couleur écrite dans un composant ; permet les jetons, « transparent » et un commentaire", () => {
    expect(colorFindings([fakeSource("components/x.tsx", 'const styles = themedStyles(() => ({\n  card: { backgroundColor: "#FFFFFF" },\n  veil: { backgroundColor: "rgba(0,0,0,0.4)" },\n}));')])).toEqual([
      "components/x.tsx:2",
      "components/x.tsx:3",
    ]);
    expect(colorFindings([fakeSource("components/x.tsx", '<Svg><Path stroke="white" /></Svg>\n<ActivityIndicator color="#999" />')])).toEqual(["components/x.tsx:1", "components/x.tsx:2"]);
    expect(
      colorFindings([fakeSource("components/x.tsx", '// L\'ancienne valeur #1D1D1F : l\'encre.\nconst styles = themedStyles(() => ({ card: { backgroundColor: color.surface, borderColor: "transparent" } }));')]),
    ).toEqual([]);
  });
});
