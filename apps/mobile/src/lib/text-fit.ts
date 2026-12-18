// Lot « finitions de l'œil » : un texte tient-il sur une ligne ? Logique pure,
// pour décider d'une mise en page AVANT de dessiner (rangée d'actions du
// Résultat, boutons de la fiche d'une envie, textes d'attente des champs),
// sans mesure qui ferait sauter l'écran. La largeur d'un texte est estimée
// d'après son nombre de caractères : 0,48 fois la taille de la police par
// caractère, un peu plus que la police système de l'iPhone et du site
// (« Je l'ai achetée » en 12 points : 83 points mesurés sur le site, 86,4
// estimés). L'estimation est volontairement large : dans le doute, la mise en
// page « grand texte » (plus de place), jamais un mot coupé.
// Import relatif : fichier lu par vitest.
import { font, space } from "../theme/tokens";

/** Largeur d'un caractère, en fois la taille de la police (estimation large). */
export const CHAR_WIDTH_EM = 0.48;

/** Largeur estimée (points) d'un texte d'une ligne, à la taille du texte de l'appareil. */
export function estimatedTextWidth(text: string, fontSize: number, fontScale: number): number {
  return [...text].length * CHAR_WIDTH_EM * fontSize * Math.max(1, fontScale || 1);
}

/** Le texte tient-il sur une ligne dans `available` points ? */
export function fitsOnOneLine(text: string, fontSize: number, fontScale: number, available: number): boolean {
  return available > 0 && estimatedTextWidth(text, fontSize, fontScale) <= available;
}

/** Largeur du contenu des écrans de pièce (Résultat, fiche d'une envie) : 16 points de chaque côté, 480 au plus. */
export function contentWidth(windowWidth: number, maxWidth = 480, gutter = 16): number {
  return Math.min(windowWidth, maxWidth) - 2 * gutter;
}

/** Rangée « Garder / Je l'ai achetée / Partager / Plus » (spot/result.tsx) : en deux rangées de deux dès qu'un
 * libellé ne tient plus sur une ligne dans sa case (quart de la rangée ; aucune marge intérieure sur les côtés),
 * selon la largeur ET la taille du texte. `cells` : 4 (ou 3 sans « Plus »). Libellés en 12 points. Build 11
 * (croquis 10, décision du fondateur du 14 décembre 2026) : la rangée n'a plus ni cadre ni filets, la case est la
 * part entière de la largeur (rien à retirer). Pictogrammes en 26 points (ceux du croquis). */
export const ACTION_LABEL_SIZE = font.label;
export const ACTION_ICON_SIZE = 26;
export function actionsInTwoRows(windowWidth: number, fontScale: number, labels: readonly string[], cells = 4): boolean {
  const cell = contentWidth(windowWidth) / cells;
  return labels.some((label) => !fitsOnOneLine(label, ACTION_LABEL_SIZE, fontScale, cell));
}

/** Fiche d'une envie : « Je l'ai achetée » et « Créer une alerte » l'un sous l'autre dès que l'un des deux ne tient
 * plus sur une ligne dans sa moitié (bouton : filet, 12 points de marge de chaque côté, pictogramme de 18 et 8
 * d'écart ; 8 points entre les deux boutons). Libellés en 15 points. */
export const PAIR_LABEL_SIZE = 15;
export function pairStacked(windowWidth: number, fontScale: number, labels: readonly string[]): boolean {
  if (labels.length < 2) return false;
  const half = (contentWidth(windowWidth) - 8) / 2;
  const available = half - 2 - 24 - 18 - 8;
  return labels.some((label) => !fitsOnOneLine(label, PAIR_LABEL_SIZE, fontScale, available));
}

/** Texte d'attente d'un champ : le long s'il tient dans la largeur mesurée du champ, sinon le court (jamais coupé au
 * milieu d'une lettre). Largeur inconnue (0, pas encore mesurée) : le court si le texte est agrandi, sinon le long.
 * Recette du build 12 : `longWidth`, la largeur du texte long MESURÉE à l'écran (components/placeholder-measure.tsx),
 * décide quand elle est connue (2 points d'air) ; sinon, l'estimation d'après le nombre de lettres. */
export function placeholderFor(long: string, short: string, fieldWidth: number, fontSize: number, fontScale: number, longWidth?: number | null): string {
  if (!(fieldWidth > 0)) return fontScale > 1 ? short : long;
  if (longWidth != null && longWidth > 0) return longWidth + PLACEHOLDER_AIR <= fieldWidth ? long : short;
  return fitsOnOneLine(long, fontSize, fontScale, fieldWidth) ? long : short;
}

/** L'air laissé au bout d'un texte d'attente mesuré (arrondis, curseur). */
export const PLACEHOLDER_AIR = 2;

/** Recette du build 12, lot 3 (très grand texte, 17 décembre 2026) : quand même le texte d'attente court ne tient pas
 * dans le champ (« Lien de la vidéo » à la première taille d'accessibilité d'iOS, à côté de « Coller »), le plus court
 * (« Lien »), jamais coupé au milieu d'une lettre ; le nom lu reste le libellé entier. `shortWidth` : la largeur du
 * court MESURÉE à l'écran (components/placeholder-measure.tsx), qui décide quand elle est connue ; sinon l'estimation
 * (large). Largeur du champ inconnue : le court (placeholderFor décide alors seul, comme avant). */
export function shortestPlaceholderFor(short: string, shortest: string, fieldWidth: number, fontSize: number, fontScale: number, shortWidth?: number | null): string {
  if (!(fieldWidth > 0)) return short;
  if (shortWidth != null && shortWidth > 0) return shortWidth + PLACEHOLDER_AIR <= fieldWidth ? short : shortest;
  return fitsOnOneLine(short, fontSize, fontScale, fieldWidth) ? short : shortest;
}

// Recette du build 12 dans le simulateur (point 51, 17 décembre 2026 : très grand texte). Charte R20 : une mise en page
// qui passe à la ligne ou s'empile plutôt que d'écraser son texte. Décidé AVANT de dessiner, d'après la largeur de
// l'écran et la taille du texte (estimation large, comme ci-dessus) : rien ne saute, et sur l'iPhone la largeur est
// certaine dès le premier rendu (lib/cell-width.ts, point 41).

/** Spotter, les tuiles « Vidéo · Photo · Appareil photo » (components/spot-entry.tsx) : 8 points entre elles, 4 de
 * marge de chaque côté du libellé (13 points, demi-gras moyen). */
export const ENTRY_TILE = { gap: space.sm, padding: space.xs, labelSize: font.caption } as const;

/** Les tuiles passent l'une sous l'autre (une ligne chacune, pictogramme puis libellé) dès qu'un MOT d'un libellé ne
 * tient plus sur une ligne de sa tuile : l'iPhone le couperait au milieu (« Apparei / l »). Un libellé de deux mots
 * qui passe à la ligne entre eux (« Appareil / photo ») reste dans sa tuile, comme aujourd'hui.
 * Recette du build 12 (point 62, 18 décembre 2026 : « Vidé », « Pho ») : la largeur d'un MOT est estimée lettre par
 * lettre (wordWidthEm, plus bas) : la moyenne de 0,48 convient à une ligne de texte, pas à un mot court aux lettres
 * larges (« Photo » : 0,56 par lettre ; « Camera » ne tenait plus à la troisième taille d'accessibilité). */
export function entryTilesStacked(windowWidth: number, fontScale: number, labels: readonly string[]): boolean {
  const cells = Math.max(1, labels.length);
  const tile = (contentWidth(windowWidth) - ENTRY_TILE.gap * (cells - 1)) / cells - 2 * ENTRY_TILE.padding;
  return labels.some((label) => textWords(label).some((word) => !wordFits(word, ENTRY_TILE.labelSize, fontScale, tile)));
}

/** Réglages, une ligne avec sa valeur à droite (components/settings-rows.tsx, croquis 28) : 14 points de marge de
 * chaque côté de la ligne, 8 entre ses éléments, le « › » de 16 ; le titre en 16 points, la valeur en 15. */
export const SETTINGS_VALUE_ROW = { padding: 14, gap: space.sm, chevron: 16, titleSize: font.button, valueSize: font.secondary } as const;

/** La valeur passe SOUS le titre (comme les Réglages d'iOS aux tailles d'accessibilité) dès que le titre et la valeur
 * ne tiennent plus côte à côte sur une ligne : jamais un titre écrasé, écrit une lettre par ligne (« Nom
 * d'utilisateur » au très grand texte). Valeur vide : rien à empiler. */
export function settingsValueStacked(windowWidth: number, fontScale: number, title: string, value: string | undefined, chevron: boolean): boolean {
  if (!value) return false;
  const row = contentWidth(windowWidth) - 2 * SETTINGS_VALUE_ROW.padding - (chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0);
  const side = estimatedTextWidth(title, SETTINGS_VALUE_ROW.titleSize, fontScale) + SETTINGS_VALUE_ROW.gap + estimatedTextWidth(value, SETTINGS_VALUE_ROW.valueSize, fontScale);
  // Largeur inconnue : empilée (dans le doute, la mise en page « grand texte », comme ci-dessus).
  return !(side <= row);
}

/** Point 63 : la valeur empilée sous son titre (toute la ligne, moins ses marges et le « › ») ne grandit que tant que
 * son plus long morceau (entre deux espaces ou deux indices de coupure) tient sur une ligne. */
export function stackedValueMaxScale(windowWidth: number, value: string, chevron: boolean): number {
  const row = contentWidth(windowWidth) - 2 * SETTINGS_VALUE_ROW.padding - (chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0);
  return wordSafeMaxScale(value, SETTINGS_VALUE_ROW.valueSize, row, "system");
}

// ——— Un mot n'est jamais coupé en deux (recette du build 12 dans le simulateur, points 61 à 63, 18 décembre 2026) ———
// Aux tailles d'accessibilité d'iOS, un mot plus large que sa ligne est coupé au milieu (« conversatio / n »,
// « Aucun / e », « @iphone_l_ec9 / 31e »). Le texte passe à la ligne ENTRE ses mots ; un plafond de taille ne vient que
// là où un mot ne tiendrait plus, et jamais sous 1,4 (charte R20) : seul un mot plus large que sa ligne même à 1,4 (un
// iPhone de 320 points, zoom d'affichage, à la plus grande taille) pourrait encore passer à la ligne en son milieu.
// La largeur d'un mot est estimée lettre par lettre, par familles de lettres, chacune un peu plus large que la plus
// large de sa famille, mesurée dans les fichiers des polices (Bodoni Moda Medium de l'app ; pour la police système de
// l'iPhone, Inter Medium et SemiBold, de mêmes proportions) : une estimation large, jamais un mot coupé.

/** Familles de lettres et leur largeur (en fois la taille de la police) : étroites, mi-étroites, larges, capitales
 * (et guillemets), chiffres, les autres. */
export const WORD_WIDTH_EM = {
  system: { narrow: 0.34, semi: 0.42, wide: 1.05, capital: 0.78, digit: 0.68, other: 0.63 },
  serif: { narrow: 0.36, semi: 0.5, wide: 1.08, capital: 0.8, digit: 0.65, other: 0.64 },
} as const;
export type WordFont = keyof typeof WORD_WIDTH_EM;

// Les i accentués (î ï ì í) écrits en codes : aucun texte d'interface ici (tests/no-hardcoded-text.test.ts).
const NARROW = new Set([..."ijl\u00ee\u00ef\u00ec\u00ed'’.,;:!|", " ", "\u00a0", "\u202f"]);
const SEMI_SYSTEM = new Set([..."frt"]);
const SEMI_SERIF = new Set([..."frtsz"]);
const WIDE = new Set([..."mwMW@"]);
const QUOTES = new Set([..."«»"]);

/** Largeur estimée d'un mot (en fois la taille de la police). Les indices de coupure (\u200b) ne prennent aucune place. */
export function wordWidthEm(word: string, family: WordFont = "system"): number {
  const em = WORD_WIDTH_EM[family];
  let width = 0;
  for (const ch of word) {
    if (ch === "\u200b") continue;
    if (WIDE.has(ch)) width += em.wide;
    else if (family === "system" && ch === "I") width += em.narrow;
    else if (NARROW.has(ch)) width += em.narrow;
    else if ((family === "serif" ? SEMI_SERIF : SEMI_SYSTEM).has(ch)) width += em.semi;
    else if (ch >= "0" && ch <= "9") width += em.digit;
    else if (QUOTES.has(ch) || ch !== ch.toLowerCase()) width += em.capital;
    else width += em.other;
  }
  return width;
}

/** Les mots d'un texte, tels que l'iPhone peut les mettre à la ligne : coupés aux espaces (jamais aux espaces
 * insécables, qui collent « ? » ou « ⓘ » au mot d'avant), aux indices de coupure (\u200b) et après un trait d'union. */
export function textWords(text: string): string[] {
  return text
    .replace(/-/g, "-\u200b")
    .split(/[ \t\n\r\u2009\u200b]+/)
    .filter((word) => word.length > 0);
}

/** Le mot tient-il sur une ligne de `available` points, à la taille du texte de l'appareil ? */
export function wordFits(word: string, fontSize: number, fontScale: number, available: number, family: WordFont = "system"): boolean {
  return available > 0 && wordWidthEm(word, family) * fontSize * Math.max(1, fontScale || 1) <= available;
}

/** La plus grande taille du texte d'accessibilité d'iOS (React Native : 3,571). Au-delà, un plafond ne change rien. */
export const LARGEST_TEXT_SCALE = 3.571;

/** Charte R20 : un plafond du texte agrandi n'est jamais sous 1,4 fois. */
export const SMALLEST_TEXT_CAP = 1.4;

/** Le plafond de taille (maxFontSizeMultiplier) d'un texte qui passe à la ligne entre ses mots : son mot le plus large
 * tient toujours sur une ligne de `available` points. Jamais au-dessus de `cap` (le plafond propre au texte, sinon la
 * plus grande taille d'iOS : aucun effet), jamais au-dessous de 1,4 (R20). Largeur inconnue : `cap`. */
export function wordSafeMaxScale(text: string, fontSize: number, available: number, family: WordFont = "system", cap: number = LARGEST_TEXT_SCALE): number {
  const widest = Math.max(0, ...textWords(text).map((word) => wordWidthEm(word, family))) * fontSize;
  if (!(available > 0) || !(widest > 0)) return cap;
  return Math.max(Math.min(SMALLEST_TEXT_CAP, cap), Math.min(cap, Math.floor((available / widest) * 100) / 100));
}

/** Un identifiant ou une adresse sans espace (« @iphone_l_ec931e ») : des indices de coupure invisibles (\u200b) après
 * chaque « _ » et chaque « . » (point 63), pour que l'iPhone le passe à la ligne là plutôt qu'au milieu d'une suite de
 * lettres. Le texte lu par VoiceOver reste l'original (l'écran le donne en accessibilityLabel). */
export function withBreakHints(value: string): string {
  return value.replace(/([_.])(?=[^\u200b])/g, "$1\u200b");
}

/** L'écran vide commun (components/empty-state.tsx, croquis 26) : 40 pt de marge de chaque côté de la boîte, posée dans
 * un écran de 16 pt de marge (R19) ; le titre en police éditoriale de 23 pt, la phrase en 15, l'action en 16 (bouton
 * encadré : 24 pt de marge de chaque côté ; le texte seul : 8). */
export const EMPTY_STATE_BOX = {
  padding: space.xl + space.sm,
  titleSize: font.title,
  messageSize: font.secondary,
  actionSize: font.button,
  actionPadding: space.lg,
  textActionPadding: space.sm,
} as const;

/** Point 61 : les plafonds de taille du titre, de la phrase et de l'action d'un écran vide, pour qu'aucun de leurs mots
 * ne soit coupé en deux, à toutes les tailles du texte (le titre jamais au-dessus de `titleCap`). */
export function emptyStateCaps(
  windowWidth: number,
  texts: { title?: string; message?: string; action?: string; actionTextOnly?: boolean },
  titleCap: number
): { title: number; message: number; action: number } {
  const inner = contentWidth(windowWidth) - 2 * EMPTY_STATE_BOX.padding;
  const actionInner = inner - 2 * (texts.actionTextOnly ? EMPTY_STATE_BOX.textActionPadding : EMPTY_STATE_BOX.actionPadding);
  return {
    title: wordSafeMaxScale(texts.title ?? "", EMPTY_STATE_BOX.titleSize, inner, "serif", titleCap),
    message: wordSafeMaxScale(texts.message ?? "", EMPTY_STATE_BOX.messageSize, inner, "system"),
    action: wordSafeMaxScale(texts.action ?? "", EMPTY_STATE_BOX.actionSize, actionInner, "system"),
  };
}

/** Entre la plus grande taille ordinaire du texte d'iOS (React Native : 1,353) et la première taille d'accessibilité
 * (1,786) : à partir de là, l'appareil est à une taille d'accessibilité (Android compris, dont les tailles varient). */
export const ACCESSIBILITY_TEXT_SCALE_FROM = 1.5;

/** Point 59 (relecture finale de la recette du build 12, 18 décembre 2026) : la rangée collée du résultat. Jusqu'à la plus
 * grande taille ordinaire, « À propos ⓘ » reste posé à droite, hors de la partie qui défile (croquis 29 et 47 : la page de
 * la taille normale ne change pas, « À propos » toujours visible en entier). Aux tailles d'accessibilité seulement, il passe
 * au bout de la rangée qui défile : posé à droite, il y prenait tant de place qu'une pastille coupée s'y collait
 * (« Ave À propos ») et semblait chevaucher. */
export function sortRowAboutScrolls(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
}
