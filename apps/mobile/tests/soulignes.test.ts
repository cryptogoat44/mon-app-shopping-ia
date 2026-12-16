import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Lot « soulignés nets et continus » (retours du build 4, captures 02 et 14) :
// un lien seul sur sa ligne avait un trait à nous, un lien dans une phrase le
// trait d'iOS, le site celui du navigateur.
// Retours du build 11 (décision du fondateur, 16 décembre 2026 au soir : « les
// barres soulignées, je trouve vraiment pas ça beau ») : plus AUCUN lien
// souligné, nulle part. Les deux styles communs d'un lien (theme/accent.ts,
// noms gardés) sont le demi-gras, sans trait ; le « › » qui suit déjà certains
// liens reste. Ce fichier tient la nouvelle vérité : refusés, la bordure
// basse, le trait d'iOS et celui du navigateur, sur un lien comme dans un
// écran ; refusé aussi, un lien qui remet un poids normal (il ne se
// distinguerait plus d'un texte).

const SRC = join(__dirname, "../src");

async function chargerAccent(os: "ios" | "web") {
  vi.resetModules();
  vi.doMock("react-native", () => ({
    Platform: { OS: os },
    // Comme React Native : la feuille garde les valeurs telles qu'elles sont lues.
    StyleSheet: { create: <T>(feuille: T) => feuille },
  }));
  const accent = await import("../src/theme/accent");
  const tokens = await import("../src/theme/tokens");
  return { ...accent, ...tokens };
}

afterEach(() => {
  vi.doUnmock("react-native");
});

describe("plus aucun trait sous un lien (iPhone et site) : le demi-gras le signale", () => {
  for (const os of ["ios", "web"] as const) {
    it(`${os} : les deux styles communs sont le demi-gras seul ; refusés : une bordure basse, le trait d'iOS ou du navigateur`, async () => {
      const { lienSouligne, lienDansUnePhrase, RETRAIT_DU_TRAIT, weight } = await chargerAccent(os);
      for (const style of [lienSouligne, lienDansUnePhrase]) {
        expect(style).toEqual({ fontWeight: weight.semibold });
        expect(style.borderBottomWidth).toBeUndefined();
        expect(style.textDecorationLine).toBeUndefined();
      }
      // Plus de trait, plus de hauteur à rendre : la marge basse des liens n'est plus retouchée.
      expect(RETRAIT_DU_TRAIT).toBe(0);
    });
  }
});

// --- Règle de source : chaque lien passe par l'un des deux styles communs ---

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return /\.tsx?$/.test(nom) ? [chemin] : [];
  });
}

const sources = fichiers(SRC)
  .map((chemin) => ({ fichier: relative(SRC, chemin).split("\\").join("/"), code: readFileSync(chemin, "utf8") }))
  .filter(({ fichier }) => !fichier.startsWith("legal/") && fichier !== "theme/accent.ts");

/** Styles d'une ligne : « fichier:clé » → définition. */
function styles(): { id: string; definition: string }[] {
  return sources.flatMap(({ fichier, code }) =>
    [...code.matchAll(/^\s*(\w+): \{([^\n]*)\},?$/gm)].map((m) => ({ id: `${fichier}:${m[1]}`, definition: m[2]! })),
  );
}

// Les seuls liens au milieu d'une phrase (texte imbriqué), avec leur raison.
const LIENS_DANS_UNE_PHRASE: Record<string, string> = {
  "components/mention-text.tsx:link": "« @pseudo » imbriqué dans le texte d'un commentaire ou d'un message",
  "components/spot-corrections.tsx:linkLabelWrapped": "« Ce n'est pas la bonne pièce ? » de la ligne du prix, seulement quand il passe sur deux lignes (onTextLayout)",
  "components/another-piece-link.tsx:labelWrapped": "« Une autre pièce de cette vidéo › », seulement quand il passe sur deux lignes (onTextLayout)",
  "app/(app)/spot/lecteur.tsx:consentLink": "« Réglages » imbriqué dans la phrase sous le lecteur (« … dans Réglages. »)",
  "components/instagram-elsewhere-card.tsx:inlineLink": "« Ouvrir dans Instagram › » imbriqué dans « Votre pièce n'y est pas ? » (toute la ligne est le lien, 44 points)",
  "components/instagram-precheck-gate.tsx:hintLink": "« Ouvrir dans Instagram › » imbriqué dans « La vidéo ne démarre pas ? » (toute la ligne est le lien, 44 points)",
  "components/official-gate.tsx:consentLink": "« Réglages » imbriqué dans la phrase d'accord sous le lecteur officiel (« … dans Réglages. »)",
  "components/official-spot.tsx:sentenceLink": "« Ouvrir dans Instagram › » imbriqué dans « La vidéo ne démarre pas ? » sous la carte d'Instagram telle quelle (toute la ligne est le lien, 44 points)",
};

// Les seuls traits écrits à la main : des blancs à remplir dans les pages
// d'aide et les documents (pas des liens, rien à toucher).
const TRAITS_QUI_NE_SONT_PAS_DES_LIENS: Record<string, string> = {
  "components/legal-document-view.tsx:placeholder": "blanc à remplir d'un document",
  "app/aide.tsx:placeholder": "blanc à remplir de la page d'aide",
};

/** Une ligne de style : refusée si elle écrit un trait à la main. */
const traitALaMain = (definition: string) => /textDecorationLine: "underline"/.test(definition);
/** Un style de lien (16 décembre 2026) : ni trait dessiné par une bordure basse, ni poids normal remis par-dessus le
 * demi-gras commun (le lien ne se distinguerait plus d'un texte). */
function lienConforme(definition: string): boolean {
  if (!/\.\.\.lien(Souligne|DansUnePhrase)\b/.test(definition)) return true;
  if (/borderBottomWidth|textDecorationLine/.test(definition)) return false;
  return !/fontWeight: (?:"[1-5]00"|"normal"|weight\.(?:regular|medium))/.test(definition);
}

describe("règle : un lien = ...lienSouligne (seul sur sa ligne) ou ...lienDansUnePhrase (dans une phrase)", () => {
  const tous = styles();

  it("aucun trait écrit à la main dans un écran ; seuls les blancs à remplir listés", () => {
    expect(tous.filter(({ id, definition }) => traitALaMain(definition) && !(id in TRAITS_QUI_NE_SONT_PAS_DES_LIENS)).map(({ id }) => id)).toEqual([]);
    // La liste ne garde rien de périmé.
    const ids = new Set(tous.map(({ id }) => id));
    expect(Object.keys(TRAITS_QUI_NE_SONT_PAS_DES_LIENS).filter((id) => !ids.has(id))).toEqual([]);
    // Ni sur plusieurs lignes, ni ailleurs qu'une ligne de style.
    const hors = sources.filter(({ fichier, code }) => (code.match(/textDecorationLine: "underline"/g) ?? []).length > tous.filter(({ id, definition }) => id.startsWith(`${fichier}:`) && traitALaMain(definition)).length);
    expect(hors.map(({ fichier }) => fichier)).toEqual([]);
  });

  it("le garde-fou refuse un trait à la main, et accepte les deux styles communs", () => {
    expect(traitALaMain(` fontSize: font.secondary, color: color.acier, textDecorationLine: "underline" `)).toBe(true);
    expect(traitALaMain(` ...lienSouligne, fontSize: font.secondary, color: color.vert `)).toBe(false);
    expect(traitALaMain(` ...lienDansUnePhrase, color: color.vert `)).toBe(false);
  });

  it("lienDansUnePhrase seulement pour un lien imbriqué listé avec sa raison ; refusé : un lien seul qui l'utilise", () => {
    const dansUnePhrase = tous.filter(({ definition }) => definition.includes("...lienDansUnePhrase")).map(({ id }) => id);
    expect(dansUnePhrase.sort()).toEqual(Object.keys(LIENS_DANS_UNE_PHRASE).sort());
    // Le lien des mentions est bien un texte imbriqué (À placer DANS un <Text>).
    const mention = readFileSync(join(SRC, "components/mention-text.tsx"), "utf8");
    expect(mention).toContain("À placer DANS un <Text>");
    expect(mention).toMatch(/<Text\s+key=\{index\}\s+style=\{\[styles\.link, linkStyle\]\}\s+onPress=/);
    // « Ce n'est pas la bonne pièce ? » : le style d'un lien dans une phrase seulement sur deux lignes.
    const corrections = readFileSync(join(SRC, "components/spot-corrections.tsx"), "utf8");
    expect(corrections).toContain("twoLines ? styles.linkLabelWrapped : styles.linkLabel");
    expect(corrections).toContain("setTwoLines(event.nativeEvent.lines.length > 1)");
    // Croquis 29 (16 décembre 2026) : « Votre pièce » est une pastille posée sur la grande image, toute entière le bouton
    // de son action ; plus aucun lien souligné écrit sous elle.
    const yourPiece = readFileSync(join(SRC, "components/your-piece.tsx"), "utf8");
    expect(yourPiece).not.toMatch(/lienSouligne|lienDansUnePhrase/);
  });

  it("un lien garde le demi-gras commun et n'a aucun trait ; refusé : une bordure basse, un trait ou un poids normal remis", () => {
    expect(tous.filter(({ definition }) => !lienConforme(definition)).map(({ id }) => id)).toEqual([]);
    expect(tous.filter(({ definition }) => /border\w*Color: ["'#]/.test(definition) && definition.includes("...lien")).map(({ id }) => id)).toEqual([]);
    // Le garde-fou lui-même.
    expect(lienConforme(` ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "400" `)).toBe(false);
    expect(lienConforme(` ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: weight.regular `)).toBe(false);
    expect(lienConforme(` ...lienSouligne, color: color.acier, borderBottomWidth: 1, borderBottomColor: color.acier `)).toBe(false);
    expect(lienConforme(` ...lienDansUnePhrase, color: color.vert, textDecorationLine: "underline" `)).toBe(false);
    expect(lienConforme(` ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: weight.semibold `)).toBe(true);
    expect(lienConforme(` ...lienDansUnePhrase, color: color.vert `)).toBe(true);
    expect(lienConforme(` fontSize: font.secondary, fontWeight: "400" `)).toBe(true);
  });
});
