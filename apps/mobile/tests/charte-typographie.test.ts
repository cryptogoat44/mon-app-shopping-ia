import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règles R21 et R20 (décision du fondateur du 16 décembre 2026 : « une application
// homogène, élégante… Je ne veux que tu rates aucun endroit ») :
// - R21 : une taille de texte vient des jetons (`font.display`, `part`, `title`, `body`, `button`, `secondary`, `caption`,
//   `label` : src/theme/tokens.ts), jamais d'un nombre écrit dans un écran (11,5, 12, 14, 22…) ni d'un calcul sur un
//   jeton (`font.caption + 2`). Hors des jetons : seules les places listées, chacune avec sa raison.
// - R20 : le texte agrandi de l'iPhone (« Texte plus grand ») n'est plafonné que là où la mise en page ne peut pas
//   grandir, et alors jamais sous 1,4 fois.

const TOKEN = /^font\.(display|part|title|body|button|secondary|caption|label)$/;

/** Les tailles hors des jetons (« fichier » → valeur écrite → raison). */
const SIZE_ALLOWED: Record<string, Record<string, string>> = {
  "components/message-actions-sheet.tsx": {
    GLYPH_TOUCHED: "les émojis des réactions (❤️ 😂 …) : des images, pas du texte, dessinées à leur grande taille (54, sous le doigt ; essai du build 16, 1er janvier 2027) et réduites à 26 dans la capsule",
    "font.body * labelScale": "les libellés du menu : le jeton, à l'agrandissement du téléphone écrit ici (lot 11 : un plafond qui change laissait à iOS une largeur périmée, « Répondr »)",
    "OVERLINE.size * dateScale": "la date en tête du menu : la taille du surtitre commun, même raison",
  },
  "app/(app)/conversation.tsx": {
    "14": "l'émoji d'une réaction dans sa pastille au coin de la bulle (croquis « Réactions » : 14 points) : une image, pas du texte",
  },
  "components/reaction-picker.tsx": { "30": "les émojis de la grille du « + » (croquis validé le 28 décembre 2026) : des images, pas du texte" },
  "components/avatar.tsx": {
    "Math.max(11, Math.round(size * 0.38))": "les initiales d'une photo de profil : 38 % du rond, jamais sous 11, quelle que soit sa taille (texte du téléphone non appliqué)",
  },
  "components/link-entry.tsx": {
    INPUT_FONT_SIZE: "16 sur le site (Safari agrandit la page au toucher d'un champ de moins de 16 px), `font.secondary` ailleurs",
  },
  "lib/capped-type.ts": {
    "fontSize * scale": "le jeton reçu, à l'agrandissement plafonné écrit en clair (React Native confond deux plafonds d'un même texte)",
  },
  "components/spot-launch-views.tsx": {
    BOXED_FONT_SIZE: "16 sur le site (Safari agrandit la page au toucher d'un champ de moins de 16 px), `font.secondary` ailleurs",
  },
  // Essayage vidéo (croquis « vcompte », validé le 30 décembre 2026) : l'iPhone est posé, la personne recule.
  "components/tryon-video-countdown.tsx": { NUMERAL: "le chiffre du minuteur, 148 points : lu à deux mètres, il n'a pas de taille de texte (texte du téléphone non appliqué)" },
};

/** Les hauteurs de ligne hors des jetons (`lineHeight.*`, `serifLineHeight.*`) : « fichier » → valeur écrite → raison. */
const LINE_ALLOWED: Record<string, Record<string, string>> = {
  "app/(app)/conversation.tsx": { "18": "l'émoji d'une réaction dans sa pastille (14 sur 18) : une image, pas du texte" },
  "components/message-actions-sheet.tsx": {
    GLYPH_BOX: "les émojis des réactions (54 sur 66, réduits dans la capsule) : des images, pas du texte",
    "lineHeight.body * labelScale": "les libellés du menu : le jeton, à l'agrandissement écrit ici (lot 11)",
    "SURTITRE_LINE * dateScale": "la date en tête du menu : la ligne du surtitre commun, même raison",
  },
  "components/reaction-picker.tsx": { "38": "les émojis de la grille du « + » (30 sur 38) : des images, pas du texte" },
  "lib/capped-type.ts": { "lineHeight * scale": "la ligne du jeton reçu, même agrandissement que sa taille" },
  "components/avatar.tsx": { size: "les initiales d'une photo de profil, centrées sur la hauteur du rond (texte du téléphone non appliqué)" },
  "components/tab-bar.tsx": {
    "16": "le nombre de non lus dans la pastille de 20 pt cerclée de 2 de l'onglet Messages (croquis 53) : la hauteur du rond, texte non agrandi",
  },
  "app/(app)/spot/result.tsx": { "28": "le prix en grand (taille du titre, police du téléphone, retours du build 5) : 23 sur 28" },
  "app/(app)/spot/piece-video.tsx": { "28": "le prix en grand, comme sur les résultats : 23 sur 28" },
  "components/tryon-video-countdown.tsx": { NUMERAL_LINE: "la ligne du chiffre du minuteur : 1,46 fois ses 148 points, comme toute la police éditoriale" },
};

/** Les plafonds sous 1,4 (« fichier » → raison). */
const SCALE_ALLOWED: Record<string, string> = {
  "components/wordmark.tsx":
    "le mot-symbole (logo, lu « image » par VoiceOver) : au-delà de 1,25, ses capitales espacées ne tiennent plus sur une ligne de 320 points (tests/wordmark.test.ts)",
};

/** L'expression qui commence à `start`, jusqu'à la virgule, l'accolade ou la fin de ligne hors de ses parenthèses. */
function expressionAt(code: string, start: number): string {
  let depth = 0;
  for (let i = start; i < code.length; i += 1) {
    const c = code[i]!;
    if (c === "(" || c === "[") depth += 1;
    else if (c === ")" || c === "]") depth -= 1;
    else if (depth === 0 && (c === "," || c === "}" || c === ";" || c === "\n")) return code.slice(start, i).trim();
  }
  return code.slice(start).trim();
}

/** Les valeurs données à `fontSize` dans un style (hors des types : `fontSize: number`). */
function fontSizes(source: Source): { line: number; value: string }[] {
  return [...source.code.matchAll(/\bfontSize\??\s*:\s*/g)]
    .map((match) => ({ line: lineOf(source.code, match.index), value: expressionAt(source.code, match.index + match[0].length) }))
    .filter(({ value }) => value !== "number");
}

/** Les écarts à R21 : une taille hors des jetons et des places listées. Les jetons eux-mêmes (theme/) et le calcul du
 * mot-symbole (lib/wordmark.ts, ses tailles viennent des jetons) ne sont pas relus. */
function sizeFindings(sources: Source[]): string[] {
  return sources
    .filter((source) => !source.name.startsWith("theme/") && source.name !== "lib/wordmark.ts")
    .flatMap((source) =>
      fontSizes(source)
        .filter(({ value }) => !TOKEN.test(value) && !(value in (SIZE_ALLOWED[source.name] ?? {})))
        .map(({ line, value }) => `${source.name}:${line} fontSize: ${value}`),
    );
}

/** Les valeurs données à `lineHeight` dans un style (hors des types). */
function lineHeights(source: Source): { line: number; value: string }[] {
  return [...source.code.matchAll(/\blineHeight\??\s*:\s*/g)]
    .map((match) => ({ line: lineOf(source.code, match.index), value: expressionAt(source.code, match.index + match[0].length) }))
    .filter(({ value }) => value !== "number");
}

/** Les écarts à R21 : une hauteur de ligne hors des jetons et des places listées. */
function lineFindings(sources: Source[]): string[] {
  return sources
    .filter((source) => !source.name.startsWith("theme/") && source.name !== "lib/wordmark.ts")
    .flatMap((source) =>
      lineHeights(source)
        .filter(({ value }) => !/^(lineHeight|serifLineHeight)\.\w+$/.test(value) && !(value in (LINE_ALLOWED[source.name] ?? {})))
        .map(({ line, value }) => `${source.name}:${line} lineHeight: ${value}`),
    );
}

/** Les plafonds du texte agrandi : la valeur écrite, ou celle de la constante du fichier qu'elle nomme. */
function scaleCaps(source: Source): { line: number; value: number }[] {
  return [...source.code.matchAll(/\bmaxFontSizeMultiplier=\{([^}]+)\}/g)].flatMap((match) => {
    const written = match[1]!.trim();
    const constant = new RegExp(`\\b${written.replace(/\W/g, "")}\\s*=\\s*([0-9.]+)\\s*;`).exec(source.code)?.[1];
    const value = Number(/^[0-9.]+$/.test(written) ? written : constant);
    // Une valeur reçue d'un parent (une propriété) : relue là où elle est écrite.
    return Number.isFinite(value) ? [{ line: lineOf(source.code, match.index), value }] : [];
  });
}

/** Les écarts à R20 : un plafond sous 1,4 hors des places listées. */
function scaleFindings(sources: Source[]): string[] {
  return sources
    .filter((source) => !(source.name in SCALE_ALLOWED))
    .flatMap((source) => scaleCaps(source).filter(({ value }) => value < 1.4).map(({ line, value }) => `${source.name}:${line} ${value}`));
}

describe("R21 : les tailles de texte viennent des jetons", () => {
  const sources = appSources();

  it("aucune taille écrite à la main (nombre, calcul sur un jeton, constante) hors des places listées", () => {
    expect(sizeFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque taille permise est encore écrite là", () => {
    for (const [file, values] of Object.entries(SIZE_ALLOWED)) {
      const found = fontSizes(sources.find((source) => source.name === file)!).map(({ value }) => value);
      for (const value of Object.keys(values)) expect(found, `${file} ${value}`).toContain(value);
    }
  });

  it("le garde-fou refuse 12, 11.5 et un calcul sur un jeton ; permet les jetons (part et label compris) et un type", () => {
    const handmade = fakeSource(
      "components/x.tsx",
      "const styles = themedStyles(() => ({\n  a: { fontSize: 12, color: color.acier },\n  b: { fontSize: 11.5 },\n  c: { fontSize: font.caption + 2 },\n  d: { color: color.encre, fontSize: SIZE },\n}));",
    );
    expect(sizeFindings([handmade])).toEqual([
      "components/x.tsx:2 fontSize: 12",
      "components/x.tsx:3 fontSize: 11.5",
      "components/x.tsx:4 fontSize: font.caption + 2",
      "components/x.tsx:5 fontSize: SIZE",
    ]);
    const fine = fakeSource(
      "components/x.tsx",
      "interface M { fontSize: number }\nconst styles = themedStyles(() => ({ a: { fontSize: font.label }, b: { fontSize: font.button, lineHeight: lineHeight.button }, c: { fontSize: font.part, lineHeight: serifLineHeight.part } }));",
    );
    expect(sizeFindings([fine])).toEqual([]);
  });
});

describe("R21 : les hauteurs de ligne viennent des jetons", () => {
  const sources = appSources();

  it("aucune hauteur de ligne écrite à la main hors des places listées (13/18, 15/21, 17/22, 16/21, 12/17)", () => {
    expect(lineFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque hauteur permise est encore écrite là", () => {
    for (const [file, values] of Object.entries(LINE_ALLOWED)) {
      const found = lineHeights(sources.find((source) => source.name === file)!).map(({ value }) => value);
      for (const value of Object.keys(values)) expect(found, `${file} ${value}`).toContain(value);
    }
  });

  it("le garde-fou refuse 18, 20 et un calcul ; permet les jetons des deux polices", () => {
    const handmade = fakeSource("components/x.tsx", "const styles = themedStyles(() => ({\n  a: { fontSize: font.caption, lineHeight: 18 },\n  b: { fontSize: font.secondary, lineHeight: 20 },\n  c: { lineHeight: font.title + 2 },\n}));");
    expect(lineFindings([handmade])).toEqual(["components/x.tsx:2 lineHeight: 18", "components/x.tsx:3 lineHeight: 20", "components/x.tsx:4 lineHeight: font.title + 2"]);
    const fine = fakeSource("components/x.tsx", "const styles = themedStyles(() => ({ a: { fontSize: font.caption, lineHeight: lineHeight.caption }, b: { fontFamily: serifFont, fontSize: font.title, lineHeight: serifLineHeight.title } }));");
    expect(lineFindings([fine])).toEqual([]);
  });
});

describe("R20 : le texte agrandi n'est plafonné qu'au moins à 1,4", () => {
  const sources = appSources();

  it("aucun plafond sous 1,4 (écrit, ou par une constante du fichier) hors des places listées", () => {
    expect(scaleFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque place permise plafonne encore sous 1,4", () => {
    for (const file of Object.keys(SCALE_ALLOWED)) {
      expect(scaleCaps(sources.find((source) => source.name === file)!).some(({ value }) => value < 1.4), file).toBe(true);
    }
  });

  it("le garde-fou refuse 1,3 écrit ou par une constante ; permet 1,4 et plus", () => {
    expect(scaleFindings([fakeSource("components/x.tsx", "<Text maxFontSizeMultiplier={1.3}>{a}</Text>")])).toEqual(["components/x.tsx:1 1.3"]);
    expect(scaleFindings([fakeSource("components/x.tsx", "const CAP = 1.2;\n<Text maxFontSizeMultiplier={CAP}>{a}</Text>")])).toEqual(["components/x.tsx:2 1.2"]);
    expect(scaleFindings([fakeSource("components/x.tsx", "export const CAP = 1.4;\n<Text maxFontSizeMultiplier={CAP}>{a}</Text>\n<Text maxFontSizeMultiplier={1.6}>{b}</Text>")])).toEqual([]);
  });
});
