import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Lot « soulignés nets et continus » (retours du build 4, captures 02 et 14) :
// sur iPhone, le trait d'iOS s'interrompait sous chaque lettre qui descend
// (y, p, ç, ?). Un lien seul sur sa ligne a maintenant un trait à nous (la
// bordure basse de son texte), continu, de la couleur du lien, lue pour le
// thème en cours ; un lien dans une phrase garde le trait d'iOS ; sur le site,
// le trait du navigateur, rendu continu.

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
  const { themedStyles } = await import("../src/theme/themed-styles");
  return { ...accent, ...tokens, themedStyles };
}

afterEach(() => {
  vi.doUnmock("react-native");
});

describe("iPhone : un lien seul sur sa ligne a un trait à nous, continu", () => {
  it("permis : une bordure basse d'un point, 2 points sous les lettres, sans le trait d'iOS ; la hauteur ajoutée est rendue par la marge", async () => {
    const { lienSouligne, RETRAIT_DU_TRAIT } = await chargerAccent("ios");
    const style = { ...lienSouligne };
    expect(style.borderBottomWidth).toBe(1);
    expect(style.paddingBottom).toBe(2);
    expect(style.marginBottom).toBe(-3);
    expect(RETRAIT_DU_TRAIT).toBe(-3);
    // Refusé : le trait d'iOS (interrompu sous y, p, ç, ?) sur un lien seul.
    expect(style.textDecorationLine).toBeUndefined();
  });

  it("la couleur du trait suit le thème (lue à chaque feuille construite) ; refusé : une couleur figée au chargement", async () => {
    const { lienSouligne, setActiveScheme, lightPalette, darkPalette, themedStyles } = await chargerAccent("ios");
    expect(lightPalette.vert).not.toBe(darkPalette.vert);
    // Refusé : une valeur posée une fois pour toutes dans l'objet commun.
    const descripteur = Object.getOwnPropertyDescriptor(lienSouligne, "borderBottomColor");
    expect(descripteur?.get).toBeTypeOf("function");
    expect("value" in (descripteur ?? {})).toBe(false);
    // Permis : la feuille d'un écran, construite une fois par thème, prend la couleur de ce thème.
    const styles = themedStyles(() => ({ lien: { ...lienSouligne, fontSize: 13 } }));
    setActiveScheme("light");
    expect(styles.lien.borderBottomColor).toBe(lightPalette.vert);
    setActiveScheme("dark");
    expect(styles.lien.borderBottomColor).toBe(darkPalette.vert);
    setActiveScheme("light");
    expect(styles.lien.borderBottomColor).toBe(lightPalette.vert);
  });

  it("un lien dans une phrase garde le trait d'iOS (un texte imbriqué ne dessine pas de bordure)", async () => {
    const { lienDansUnePhrase } = await chargerAccent("ios");
    expect(lienDansUnePhrase).toEqual({ textDecorationLine: "underline" });
  });
});

describe("site : le trait du navigateur, continu sous les lettres qui descendent", () => {
  it("permis : souligné, à 3 pixels, d'un pixel, sans saut d'encre ; refusé : une bordure (le trait serait doublé) ou une marge négative", async () => {
    const { lienSouligne, lienDansUnePhrase, RETRAIT_DU_TRAIT } = await chargerAccent("web");
    for (const style of [lienSouligne, lienDansUnePhrase]) {
      expect(style).toEqual({ textDecorationLine: "underline", textUnderlineOffset: 3, textDecorationThickness: 1, textDecorationSkipInk: "none" });
      expect(style.borderBottomWidth).toBeUndefined();
    }
    expect(RETRAIT_DU_TRAIT).toBe(0);
  });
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
  "components/spot-corrections.tsx:linkLabelWrapped": "« Ce n'est pas la bonne pièce ? » de la ligne du prix, seulement quand il passe sur deux lignes (onTextLayout) : un trait par ligne",
  "components/another-piece-link.tsx:labelWrapped": "« Une autre pièce de cette vidéo › », seulement quand il passe sur deux lignes (onTextLayout) : un trait par ligne",
  "components/your-piece.tsx:actionWrapped": "« Entourer à nouveau » sous « Votre pièce », seulement quand il passe sur deux lignes (onTextLayout) : un trait par ligne",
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
/** Un lien d'une autre couleur que l'accent doit donner la même couleur à son trait. */
function couleurDuTraitConforme(definition: string): boolean {
  if (!definition.includes("...lienSouligne")) return true;
  const texte = /\bcolor: color\.(\w+)/.exec(definition)?.[1];
  if (!texte || texte === "vert") return !/borderBottomColor/.test(definition);
  return definition.includes(`borderBottomColor: color.${texte}`);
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
    // « Ce n'est pas la bonne pièce ? » : le trait d'iOS seulement sur deux lignes ; sur une ligne, le trait continu.
    const corrections = readFileSync(join(SRC, "components/spot-corrections.tsx"), "utf8");
    expect(corrections).toContain("twoLines ? styles.linkLabelWrapped : styles.linkLabel");
    expect(corrections).toContain("setTwoLines(event.nativeEvent.lines.length > 1)");
    // « Entourer à nouveau » (build 7) : la même règle, à côté de lui.
    const yourPiece = readFileSync(join(SRC, "components/your-piece.tsx"), "utf8");
    expect(yourPiece).toContain("twoLines ? styles.actionWrapped : styles.action");
    expect(yourPiece).toContain("setTwoLines(event.nativeEvent.lines.length > 1)");
  });

  it("couleur du trait : celle du lien, lue dans le thème ; refusé : une couleur en dur ou un trait d'une autre couleur que le texte", () => {
    expect(tous.filter(({ definition }) => !couleurDuTraitConforme(definition)).map(({ id }) => id)).toEqual([]);
    expect(tous.filter(({ definition }) => /border\w*Color: ["'#]/.test(definition) && definition.includes("...lien")).map(({ id }) => id)).toEqual([]);
    // Le garde-fou lui-même.
    expect(couleurDuTraitConforme(` ...lienSouligne, color: color.acier `)).toBe(false);
    expect(couleurDuTraitConforme(` ...lienSouligne, color: color.acier, borderBottomColor: color.encre `)).toBe(false);
    expect(couleurDuTraitConforme(` ...lienSouligne, color: color.acier, borderBottomColor: color.acier `)).toBe(true);
    expect(couleurDuTraitConforme(` ...lienSouligne, color: color.vert `)).toBe(true);
  });
});
