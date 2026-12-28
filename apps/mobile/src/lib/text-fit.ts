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
import { font, size, space } from "../theme/tokens";
import { surtitre } from "../theme/surtitre";
import { textWidthEm } from "./letter-widths";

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

/** Largeur du contenu des écrans (Résultat, fiche d'une envie, Réglages) : la marge commune de 16 points de chaque côté,
 * 480 au plus. */
export function contentWidth(windowWidth: number, maxWidth = 480, gutter: number = space.page): number {
  return Math.min(windowWidth, maxWidth) - 2 * gutter;
}

/** Rangée « Garder / Je l'ai achetée / Partager / Plus » (spot/result.tsx) : en deux rangées de deux dès qu'un MOT d'un
 * libellé ne tient plus sur une ligne dans sa case, sa marge intérieure ôtée (version 6 ; avant, dès qu'un libellé
 * entier ne tenait plus : quatre actions passaient sur deux rangées à la taille normale). « Je l'ai achetée » passe à la
 * ligne entre ses mots, dans sa case. Selon la largeur ET la taille du texte. `cells` : 4 (ou 3 sans « Plus »). Libellés
 * en 13 points, estimés lettre par lettre au plus juste (lib/letter-widths.ts). Pictogrammes en 24 points (version 6 : la
 * taille de toutes les icônes). */
export const ACTION_LABEL_SIZE = font.caption;
export const ACTION_ICON_SIZE = 24;
export function actionsInTwoRows(windowWidth: number, fontScale: number, labels: readonly string[], cells = 4): boolean {
  const cell = contentWidth(windowWidth) / cells - 2 * ACTION_CELL_PADDING;
  const scale = SYSTEM_FONT_MARGIN * ACTION_LABEL_SIZE * Math.max(1, fontScale || 1);
  return labels.some((label) => textWords(label).some((word) => textWidthEm(word) * scale > cell));
}

/** La marge intérieure d'une case de la rangée d'actions, de chaque côté (components/action-row.tsx). */
export const ACTION_CELL_PADDING = space.xs;
/** Recette du lot 9 (plus grande taille du texte : sur la fiche d'une envie, « Collections » débordait de sa case, sur
 * « Je l'ai achetée » et hors de l'écran) : le plafond COMMUN des libellés de la rangée d'actions (tous à la même
 * taille), pour que chaque mot de chacun tienne sur une ligne de sa case : la moitié de la rangée en deux cases par
 * rangée, sinon sa part, moins la marge intérieure de la case. Largeur de la rangée : celle des écrans de pièce (16 pt
 * de marge, 480 au plus), la même que pour décider de deux cases par rangée. Défini plus bas (wordSafeMaxScale) ;
 * jamais sous 1,4 : rien ne change à la taille normale (R20). */
export function actionLabelsMaxScale(windowWidth: number, labels: readonly string[], cells: number, twoPerRow: boolean): number {
  const cell = contentWidth(windowWidth) / (twoPerRow ? 2 : Math.max(1, cells)) - 2 * ACTION_CELL_PADDING;
  return smallestCap(...labels.map((label) => wordSafeMaxScale(label, ACTION_LABEL_SIZE, cell)));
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

/** Réglages, une ligne avec sa valeur à droite (components/settings-rows.tsx, croquis 28) : 16 points de marge de
 * chaque côté de la ligne, 8 entre ses éléments, le « › » de 16 ; le titre et la valeur en 16 points. */
export const SETTINGS_VALUE_ROW = { padding: space.md, gap: space.sm, chevron: 16, titleSize: font.button, valueSize: font.button } as const;

/** La valeur passe SOUS le titre (comme les Réglages d'iOS aux tailles d'accessibilité) dès que le titre et la valeur
 * ne tiennent plus côte à côte sur une ligne : jamais un titre écrasé, écrit une lettre par ligne (« Nom
 * d'utilisateur » au très grand texte). Valeur vide : rien à empiler. */
export function settingsValueStacked(windowWidth: number, fontScale: number, title: string, value: string | undefined, chevron: boolean): boolean {
  if (!value) return false;
  const row = contentWidth(windowWidth) - 2 * SETTINGS_VALUE_ROW.padding - (chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0);
  const side = estimatedTextWidth(title, SETTINGS_VALUE_ROW.titleSize, fontScale) + SETTINGS_VALUE_ROW.gap + estimatedTextWidth(value, SETTINGS_VALUE_ROW.valueSize, fontScale);
  // Largeur inconnue : empilée (dans le doute, la mise en page « grand texte », comme ci-dessus).
  if (!(side <= row)) return true;
  // Recette du lot 9 au simulateur (iPhone de 393 points, iOS 18, troisième taille d'accessibilité : « Apparen / ce » à
  // côté de « Sombre »). La moyenne de 0,48 par lettre convient à une ligne, pas à « Apparence » ni à « Sombre », aux
  // lettres larges : aux tailles d'accessibilité, la valeur entière (estimée lettre par lettre) et le plus large mot du
  // titre doivent aussi tenir côte à côte ; sinon, empilée. À la taille normale, rien ne change.
  if (!(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM)) return false;
  const titleWord = wordWidth(widestWord(title), SETTINGS_VALUE_ROW.titleSize, fontScale);
  const valueWhole = wordWidth(asOneWord(value), SETTINGS_VALUE_ROW.valueSize, fontScale);
  return !(titleWord + SETTINGS_VALUE_ROW.gap + valueWhole <= row);
}

/** Un interrupteur d'iOS (51 points de large) au bout d'une ligne des Réglages. */
export const SETTINGS_SWITCH_WIDTH = 51;

/** Le titre d'une ligne des Réglages (16 pt) : il ne grandit que tant que chacun de ses mots tient sur la ligne, moins ce
 * qui est posé à côté de lui (`beside` : un interrupteur, le « › », avec leur écart). Recette AX5 (iPhone de 375 points,
 * plus grande taille) : « d'utilisateur » coupé, la valeur passée dessous. */
export function settingsRowTitleMaxScale(windowWidth: number, title: string, beside = 0): number {
  return wordSafeMaxScale(title, SETTINGS_VALUE_ROW.titleSize, contentWidth(windowWidth) - 2 * SETTINGS_VALUE_ROW.padding - beside);
}

/** La largeur utile d'un bloc blanc des Réglages (l'écran, ses marges, puis celles du bloc). */
export function blockWidth(windowWidth: number): number {
  return contentWidth(windowWidth) - 2 * SETTINGS_VALUE_ROW.padding;
}
/** Un champ posé dans un bloc : son libellé passe au-dessus dès qu'il ne tient plus dedans. */
export function blockFieldLabelAbove(windowWidth: number, fontScale: number, label: string): boolean {
  const room = blockWidth(windowWidth) - TEXT_FIELD.paddingLeft - TEXT_FIELD.paddingRight - PLACEHOLDER_AIR;
  return wordWidthEm(label) * SYSTEM_FONT_MARGIN * TEXT_FIELD.size * Math.max(1, fontScale || 1) > room;
}

/** Une note ou une phrase d'aide des Réglages (13 pt, sous un bloc ou sous une ligne) : même règle que les titres. */
export function settingsNoteMaxScale(windowWidth: number, note: string): number {
  return wordSafeMaxScale(note, font.caption, contentWidth(windowWidth) - 2 * SETTINGS_VALUE_ROW.padding);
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

/** Recette du lot 8 au simulateur (point 75, 19 décembre 2026 : « Désactiver », « Afficher », « Statistiques d'usage »
 * coupés en deux sur l'iPhone ; les trois textes n'avaient aucun plafond, ils en ont un maintenant). La police
 * éditoriale est celle de l'app, la même partout (ses largeurs sont mesurées dans son fichier) ; la police SYSTÈME de
 * l'iPhone (San Francisco), elle, n'est ni celle qui a servi à mesurer (Inter, de mêmes proportions, chaque famille de
 * lettres comptée au plus large) ni celle du site. Marge raisonnée, faute de pouvoir mesurer SF ici (police d'Apple) :
 * dès 20 points, iOS prend la coupe « Display » de SF et lui ajoute un approche positif, au plus +0,38 point par lettre
 * à 20 points (table d'approche de SF publiée par Apple), soit +0,019 fois la taille, environ 3,5 % d'une lettre
 * moyenne (0,55 fois la taille) ; moins au-delà (+0,35 à +0,37 point de 22 à 34 points, une part de plus en plus
 * petite de la lettre), et un approche négatif sous 20 points. 3,5 % de plus sur chaque mot écrit en police système,
 * dans tous les plafonds « mot entier » et toutes les décisions « ce mot tient-il ? » ci-dessous. Un plafond n'est
 * jamais sous 1,4 : rien ne change à la taille normale ni jusqu'à la plus grande taille ordinaire (1,353). */
export const SYSTEM_FONT_MARGIN = 1.035;
/** La marge d'une famille de police : celle de la police système de l'appareil, aucune pour la police de l'app. */
export function fontMargin(family: WordFont = "system"): number {
  return family === "system" ? SYSTEM_FONT_MARGIN : 1;
}

// Les i accentués (î ï ì í) écrits en codes : aucun texte d'interface ici (tests/no-hardcoded-text.test.ts).
const NARROW = new Set([..."ijl\u00ee\u00ef\u00ec\u00ed'’.,;:!|", " ", "\u00a0", "\u202f"]);
const SEMI_SYSTEM = new Set([..."frt"]);
const SEMI_SERIF = new Set([..."frtsz"]);
// Recette du build 12 (plus grande taille du texte, 18 décembre 2026), mesuré dans les mêmes fichiers : œ Œ æ Æ (1,00 à
// 1,02 fois la taille), « % » (1,00), le tiret long (1,00) et « & » (0,82 en police éditoriale) sont aussi larges que
// « m » ; « € » (0,68 ; 0,71) compte comme une capitale. Écrits en codes, comme plus haut.
const WIDE = new Set([..."mwMW@%&", "\u0153", "\u0152", "\u00e6", "\u00c6", "\u2014"]);
const QUOTES = new Set([..."«»", "\u20ac"]);
// Les émojis (une pièce, un cœur dans un message) : plus larges qu'une capitale (1,3 fois la taille, large) ; ce qui
// les colle ou les nuance (sélecteur de variante, liant, teinte de peau) ne prend aucune place.
const EMOJI_EM = 1.3;
const ZERO_WIDTH = new Set(["\u200b", "\u200d", "\ufe0f", "\ufe0e"]);
function isEmoji(code: number): boolean {
  return (code >= 0x1f300 && code <= 0x1faff) || (code >= 0x2600 && code <= 0x27bf) || (code >= 0x1f000 && code <= 0x1f2ff);
}

/** Largeur estimée d'un mot (en fois la taille de la police). Les indices de coupure (\u200b) ne prennent aucune place.
 * `uppercase` : le mot est affiché en capitales (`textTransform: "uppercase"`, les surtitres) ; ses lettres sont
 * estimées en capitales (recette du build 12, « CONFIDENTIALIT / É » : l'estimation lettre par lettre des minuscules
 * était trop étroite pour le mot affiché). */
export function wordWidthEm(word: string, family: WordFont = "system", uppercase = false): number {
  const em = WORD_WIDTH_EM[family];
  let width = 0;
  for (const ch of uppercase ? word.toLocaleUpperCase("fr") : word) {
    const code = ch.codePointAt(0) ?? 0;
    if (ZERO_WIDTH.has(ch) || (code >= 0x1f3fb && code <= 0x1f3ff)) continue;
    if (isEmoji(code)) width += EMOJI_EM;
    else if (WIDE.has(ch)) width += em.wide;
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

/** Le mot le plus large d'un texte (estimation large), celui qui décide si le texte tient sans couper de mot. */
export function widestWord(text: string, family: WordFont = "system"): string {
  let widest = "";
  for (const word of textWords(text)) if (wordWidthEm(word, family) > wordWidthEm(widest, family)) widest = word;
  return widest;
}

/** Un texte qui ne passe jamais à la ligne (« il y a 5 h » : ses espaces comptent comme des lettres). */
export function asOneWord(text: string): string {
  return text.replace(/[ \t\n]/g, "\u00a0");
}

/** Ce qui change la largeur des mots d'un texte, au-delà de sa taille et de sa police : les capitales affichées
 * (`textTransform: "uppercase"`) et l'espacement des lettres (`letterSpacing`, en points). L'espacement ne grandit PAS
 * avec le texte de l'iPhone : React Native le donne tel quel à iOS (RCTAttributedTextUtils.mm, NSKernAttributeName,
 * sans le multiplicateur de taille), et le site l'écrit en pixels ; il s'ajoute après chaque lettre. */
export interface WordShape {
  uppercase?: boolean;
  letterSpacing?: number;
}

/** Le nombre de lettres d'un mot qui prennent l'espacement (les indices de coupure et les liants n'en prennent pas). */
function spacedLetters(word: string): number {
  let count = 0;
  for (const ch of word) if (!ZERO_WIDTH.has(ch)) count += 1;
  return count;
}

/** Largeur estimée (points) d'un mot à la taille du texte `fontScale`. */
export function wordWidth(word: string, fontSize: number, fontScale: number, family: WordFont = "system", shape: WordShape = {}): number {
  // Point 75 : la marge de la police système de l'iPhone (SYSTEM_FONT_MARGIN) sur les lettres, pas sur l'espacement.
  return wordWidthEm(word, family, shape.uppercase) * fontMargin(family) * fontSize * Math.max(1, fontScale || 1) + (shape.letterSpacing ?? 0) * spacedLetters(word);
}

/** Le mot tient-il sur une ligne de `available` points, à la taille du texte de l'appareil ? */
export function wordFits(word: string, fontSize: number, fontScale: number, available: number, family: WordFont = "system", shape: WordShape = {}): boolean {
  return available > 0 && wordWidth(word, fontSize, fontScale, family, shape) <= available;
}

/** La plus grande taille du texte d'accessibilité d'iOS (React Native : 3,571). Au-delà, un plafond ne change rien. */
export const LARGEST_TEXT_SCALE = 3.571;

/** Charte R20 : un plafond du texte agrandi n'est jamais sous 1,4 fois. */
export const SMALLEST_TEXT_CAP = 1.4;

/** Le plafond de taille (maxFontSizeMultiplier) d'un texte qui passe à la ligne entre ses mots : son mot le plus large
 * tient toujours sur une ligne de `available` points. Jamais au-dessus de `cap` (le plafond propre au texte, sinon la
 * plus grande taille d'iOS : aucun effet), jamais au-dessous de 1,4 (R20). Largeur inconnue : `cap`.
 * `shape` (recette du build 12) : capitales affichées et espacement des lettres, comptés dans la largeur de chaque mot
 * (l'espacement, fixe, réduit la place laissée aux lettres qui, elles, grandissent). */
export function wordSafeMaxScale(text: string, fontSize: number, available: number, family: WordFont = "system", cap: number = LARGEST_TEXT_SCALE, shape: WordShape = {}): number {
  if (!(available > 0)) return cap;
  let limit = Number.POSITIVE_INFINITY;
  for (const word of textWords(text)) {
    const em = wordWidthEm(word, family, shape.uppercase) * fontMargin(family) * fontSize;
    if (em > 0) limit = Math.min(limit, (available - (shape.letterSpacing ?? 0) * spacedLetters(word)) / em);
  }
  if (limit === Number.POSITIVE_INFINITY) return cap;
  return Math.max(Math.min(SMALLEST_TEXT_CAP, cap), Math.min(cap, Math.floor(limit * 100) / 100));
}

/** Le plus petit de plusieurs plafonds (des textes qui doivent rester à la même taille : les onglets d'une rangée). */
export function smallestCap(...caps: number[]): number {
  return Math.min(LARGEST_TEXT_SCALE, ...caps.filter((cap) => Number.isFinite(cap)));
}

/** Un identifiant ou une adresse sans espace (« @iphone_l_ec931e ») : des indices de coupure invisibles (\u200b) après
 * chaque « _ » et chaque « . » (point 63), pour que l'iPhone le passe à la ligne là plutôt qu'au milieu d'une suite de
 * lettres. Le texte lu par VoiceOver reste l'original (l'écran le donne en accessibilityLabel). */
export function withBreakHints(value: string): string {
  return value.replace(/([_.])(?=[^\u200b])/g, "$1\u200b");
}

/** L'écran vide commun (components/empty-state.tsx, croquis 26) : 40 pt de marge de chaque côté de la boîte, posée dans
 * un écran de 16 pt de marge (R19) ; le titre en police éditoriale de 20 pt, la phrase en 15, l'action en 16 (bouton
 * plein : 24 pt de marge de chaque côté ; le texte seul : 8). */
export const EMPTY_STATE_BOX = {
  padding: space.xl + space.sm,
  titleSize: font.part,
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
/** Plafond du titre d'une feuille (components/sheet.tsx) : celui du grand titre d'iOS (60 / 34). Au plus grand texte, il
 * prenait à lui seul la moitié d'un petit iPhone, et la liste des collections ne montrait plus qu'une ligne (essai dans
 * le simulateur du 28 décembre 2026) ; ce qu'on lit et touche dans la feuille, lui, grandit toujours en entier. */
export const SHEET_TITLE_MAX_SCALE = 1.76;

/** Point 59 (relecture finale de la recette du build 12, 18 décembre 2026) : la rangée collée du résultat. Jusqu'à la plus
 * grande taille ordinaire, « À propos ⓘ » reste posé à droite, hors de la partie qui défile (croquis 29 et 47 : la page de
 * la taille normale ne change pas, « À propos » toujours visible en entier). Aux tailles d'accessibilité seulement, il passe
 * au bout de la rangée qui défile : posé à droite, il y prenait tant de place qu'une pastille coupée s'y collait
 * (« Ave À propos ») et semblait chevaucher. */
export function sortRowAboutScrolls(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
}

// ——— Plus grande taille du texte d'iOS, partout (recette du build 12, point 69, et le simulateur du fondateur sur 1e300bf,
// 18 décembre 2026 : « Autres propositi / ons », « Escar / pins », « CONFIDENTIALIT / É », 22 constats de plus à la
// recette AX5) ———
// Les pièces communes ci-dessous donnent le plafond « mot entier » (wordSafeMaxScale) des textes qui reviennent dans toute
// l'app, d'après la largeur de l'écran (décidé AVANT de dessiner, rien ne saute ; aucun effet à la taille normale : un
// plafond n'agit qu'au-delà de lui-même, et il n'est jamais sous 1,4).

/** Le vide au-dessus (et au-dessous) d'une ligne de texte centrée dans une zone de `box` points (la zone touchable de 44
 * par défaut), au texte agrandi `fontScale` : ce qu'une marge négative peut reprendre sans qu'un texte en recouvre un
 * autre. Recette AX5 (point 69) : sous les mentions d'une carte de proposition, « Voir chez … » remonte de 8 points ; à la
 * taille normale (12 sur 16 dans 44), 14 points de vide ; à la plus grande taille, la ligne remplit la zone : 0, et
 * « Voir chez » recouvrait « En stock ». Jamais négatif ; le plafond d'un texte (plus petit que `fontScale`) ne fait
 * qu'agrandir le vide réel. */
export function centeredSlack(line: number, fontScale: number, box: number = size.touchTarget): number {
  return Math.max(0, (box - line * Math.max(1, fontScale || 1)) / 2);
}

/** Le petit titre gris d'un groupe (theme/surtitre.ts : « Meilleure proposition », la date du menu d'un message) : 13 pt,
 * sans capitales ni lettres espacées (version 6). */
export const OVERLINE = { size: surtitre.fontSize as number, shape: { uppercase: false, letterSpacing: 0 } } as const;

/** Le plafond d'un surtitre posé sur `available` points. */
export function overlineMaxScale(text: string, available: number): number {
  return wordSafeMaxScale(text, OVERLINE.size, available, "system", LARGEST_TEXT_SCALE, OVERLINE.shape);
}

/** Le titre d'une section en police éditoriale (23 pt : « Autres propositions », « Récemment spottées » ; 20 pt ailleurs,
 * `titleSize`, components/section-title.tsx) sur la largeur du contenu (16 pt de marge, 480 au plus), moins ce qui est posé à côté de lui sur sa ligne
 * et grandit sans plafond (`beside` : le nombre de propositions ; ses mots estimés à la plus grande taille, plus l'écart). */
export const SECTION_TITLE = { size: font.title, gap: space.sm } as const;
export function sectionTitleMaxScale(windowWidth: number, title: string, beside?: { text: string; size: number; gap?: number }, inset = 0, titleSize: number = SECTION_TITLE.size): number {
  const reserved = beside ? wordWidth(beside.text, beside.size, LARGEST_TEXT_SCALE) + (beside.gap ?? SECTION_TITLE.gap) : 0;
  return wordSafeMaxScale(title, titleSize, contentWidth(windowWidth) - inset - reserved, "serif");
}

/** Le titre d'un groupe des Réglages (components/settings-group.tsx et settings-rows.tsx, croquis 28) : 15 pt demi-gras,
 * sans capitales ni lettres espacées (version 6), 16 pt du bord du bloc de chaque côté. Simulateur du fondateur : « CONFIDENTIALIT
 * / É » sur l'iPhone de 440 points à la plus grande taille. */
export const SETTINGS_GROUP_LABEL = { size: font.secondary, padding: space.md, shape: { uppercase: false, letterSpacing: 0 } } as const;
export function settingsGroupLabelMaxScale(windowWidth: number, label: string): number {
  return groupLabelMaxScale(label, contentWidth(windowWidth) - 2 * SETTINGS_GROUP_LABEL.padding);
}

/** Le même titre des groupes ailleurs (« Les plus spottées », « Vos dernières captures » de Spotter : 15 pt demi-gras)
 * posé sur `available` points. */
export function groupLabelMaxScale(text: string, available: number): number {
  return wordSafeMaxScale(text, SETTINGS_GROUP_LABEL.size, available, "system", LARGEST_TEXT_SCALE, SETTINGS_GROUP_LABEL.shape);
}

/** Le bouton commun (components/button.tsx, R9) posé dans `width` points : le plafond de son libellé pour qu'aucun mot ne
 * se coupe (« Refuser », « Message » dans une rangée de deux boutons). Marges du bouton : 16 pt de chaque côté en
 * « compact », 24 en « regular », 8 pour le texte seul ; une icône (`icon`, en points) et 8 d'écart avant le libellé. */
export const BUTTON_LABEL = {
  regular: { size: font.button, padding: space.lg },
  compact: { size: font.secondary, padding: space.md },
  text: { size: font.button, padding: space.sm },
} as const;
export function buttonLabelMaxScale(label: string, width: number, kind: keyof typeof BUTTON_LABEL = "regular", icon = 0, cap: number = LARGEST_TEXT_SCALE): number {
  const { size: fontSize, padding } = BUTTON_LABEL[kind];
  return wordSafeMaxScale(label, fontSize, width - 2 * padding - 2 - (icon > 0 ? icon + space.sm : 0), "system", cap);
}

/** « Comptes à découvrir » (components/account-suggestions.tsx) : la carte d'une suggestion, 148 pt de large, 16 de marge.
 * Recette du lot 9 (plus grande taille du texte : « Suivre » débordait de son bouton, sur celui de la carte voisine) : la
 * carte s'élargit juste assez pour que le mot le plus large des libellés de son bouton (« Suivre », « Suivi »,
 * « Demandé » : tous, pour que la carte ne change pas de largeur d'un état à l'autre) tienne entier à la taille du
 * texte, sans dépasser les trois quarts de la page (la carte suivante reste en vue : la rangée défile). Aux tailles
 * d'accessibilité seulement (ACCESSIBILITY_TEXT_SCALE_FROM, plus bas) : jusqu'à la plus grande taille ordinaire, la
 * carte garde ses 148 pt, comme avant. Plus étroite que ce qu'il faudrait (page étroite, très grand texte) : le libellé
 * est plafonné (buttonLabelMaxScale) sur la largeur obtenue. */
export const SUGGESTION_CARD = { width: 148, padding: space.md, pageShare: 0.75, followPadding: space.sm } as const;
export function suggestionCardWidth(windowWidth: number, fontScale: number, labels: readonly string[]): number {
  if (!(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM)) return SUGGESTION_CARD.width;
  const { size: fontSize, padding } = BUTTON_LABEL.compact;
  let widest = 0;
  for (const label of labels) for (const word of textWords(label)) widest = Math.max(widest, wordWidth(word, fontSize, fontScale));
  const needed = Math.ceil(widest + 2 * padding + 2 + 2 * SUGGESTION_CARD.padding);
  const most = Math.floor(contentWidth(windowWidth) * SUGGESTION_CARD.pageShare);
  return Math.max(SUGGESTION_CARD.width, Math.min(needed, most));
}

/** Nouveau look (version 6), jusqu'à 1,1 fois la taille normale : plus de carte grise, trois personnes entières et la
 * quatrième qui dépasse à droite (100 de large sur un iPhone de 390, 90 sur 360). Le bouton n'a que 8 de marge de chaque
 * côté dans cette rangée étroite (`followPadding`), et la personne n'est jamais plus étroite que son mot le plus large. */
export function suggestionPersonWidth(windowWidth: number, fontScale: number, labels: readonly string[]): number {
  const visible = windowWidth - space.page - 3 * space.cell - 34;
  const word = Math.max(...labels.map((label) => wordWidth(label, BUTTON_LABEL.compact.size, fontScale)));
  return Math.max(Math.min(100, Math.max(88, Math.floor(visible / 3))), Math.ceil(word) + 2 * SUGGESTION_CARD.followPadding + 2);
}

/** Deux boutons côte à côte sur `width` points, séparés de `gap` (« Accepter · Refuser », « Suivi · Message ») : le
 * plafond COMMUN de leurs libellés (les deux à la même taille), pour qu'aucun mot ne se coupe dans sa moitié. */
export function buttonPairMaxScale(labels: readonly string[], width: number, kind: keyof typeof BUTTON_LABEL = "compact", gap: number = space.sm): number {
  const count = Math.max(1, labels.length);
  const each = (width - gap * (count - 1)) / count;
  return smallestCap(...labels.map((label) => buttonLabelMaxScale(label, each, kind)));
}

/** Le plafond d'un texte qui doit tenir sur UNE ligne de `available` points (le libellé écrit dans un champ vide : une
 * seule ligne, jamais à la ligne ; ses espaces comptés comme des lettres étroites). Jamais sous 1,4 (R20). */
export function oneLineMaxScale(text: string, fontSize: number, available: number, cap: number = LARGEST_TEXT_SCALE): number {
  const em = wordWidthEm(text) * SYSTEM_FONT_MARGIN * fontSize;
  if (!(available > 0) || !(em > 0)) return cap;
  return Math.max(Math.min(SMALLEST_TEXT_CAP, cap), Math.min(cap, Math.floor((available / em) * 100) / 100));
}

/** Le champ commun (components/text-field.tsx, R8) : 16 pt de marge à gauche du texte (une capsule) ; à droite, 20, ou l'œil
 * d'un mot de passe (44 pt et 8 de marge). */
export const TEXT_FIELD = { paddingLeft: space.page, paddingRight: space.page, eye: 44 + space.sm, size: font.button } as const;

/** Recette à la plus grande taille du texte (point 69) : « Mot de passe », écrit dans le champ vide, en sortait (389 points
 * pour 294). Le champ (son libellé et le texte tapé) ne grandit que tant que son libellé tient sur sa ligne, `fieldWidth`
 * étant la largeur du champ (son bord compris). */
export function textFieldMaxScale(label: string, fieldWidth: number, secure: boolean): number {
  return oneLineMaxScale(label, TEXT_FIELD.size, fieldWidth - TEXT_FIELD.paddingLeft - (secure ? TEXT_FIELD.eye : TEXT_FIELD.paddingRight) - PLACEHOLDER_AIR);
}

/** Des textes d'une ligne posés côte à côte sur `available` points (une barre, un champ et son bouton), séparés de `gap`,
 * chacun avec sa place fixe (`fixed` : marges, filets, icône, qui ne grandissent pas) : le plafond COMMUN pour qu'ils
 * tiennent tous sur la ligne, chacun en entier. Jamais sous 1,4 (R20). */
export function sideBySideMaxScale(available: number, parts: readonly { text: string; size: number; fixed?: number }[], gap = 0): number {
  const room = available - parts.reduce((sum, part) => sum + (part.fixed ?? 0), 0) - gap * Math.max(0, parts.length - 1);
  const perScale = parts.reduce((sum, part) => sum + wordWidthEm(part.text) * SYSTEM_FONT_MARGIN * part.size, 0);
  if (!(room > 0) || !(perScale > 0)) return SMALLEST_TEXT_CAP;
  return Math.max(SMALLEST_TEXT_CAP, Math.min(LARGEST_TEXT_SCALE, Math.floor((room / perScale) * 100) / 100));
}

/** Le champ de recherche commun (components/search-field.tsx) : 16 pt, la loupe de 18, 8 pt, le texte, 8 pt. */
const SEARCH_BOX = { paddingLeft: space.md, icon: 18, gap: space.sm, paddingRight: space.sm } as const;
export const SEARCH_FIELD = { ...SEARCH_BOX, fixed: SEARCH_BOX.paddingLeft + SEARCH_BOX.icon + SEARCH_BOX.gap + SEARCH_BOX.paddingRight } as const;

/** Les signes dessinés au bout d'un lien de texte (components/text-signs.tsx) : le carré fléché de 12, le chevron de 16,
 * 4 pt après le mot ; ils ne grandissent pas. */
export const TEXT_SIGN = { leave: 12, next: 16, gap: space.xs } as const;

/** Les deux titres du Fil (components/text-tabs.tsx, « titles » ; police éditoriale de 20) sur `room` points, `gap` entre
 * eux : leur plafond COMMUN, pour qu'ils tiennent tous les deux en entier à côté des icônes. Exception à la règle du 1,4
 * (R20) : ils font déjà 20 pt ; au-delà de leur place, le second sortirait de l'écran. Aux tailles d'accessibilité
 * (TITLES_BELOW_FROM), les icônes passent sur leur propre ligne et les titres ont toute la largeur. Jamais sous 1 : sur
 * un écran de 320, la rangée défile. */
export const TITLES_BELOW_FROM = ACCESSIBILITY_TEXT_SCALE_FROM;
export function titlesMaxScale(labels: readonly string[], room: number, gap: number, cap: number): number {
  const width = labels.reduce((sum, label) => sum + textWidthEm(label, "serif"), 0) * font.part;
  if (!(room > 0) || !(width > 0)) return cap;
  return Math.max(1, Math.min(cap, Math.floor(((room - gap * (labels.length - 1)) / width) * 100) / 100));
}

/** Une ligne d'action (components/action-line.tsx) et sa valeur en gris, sur `room` points : la valeur passe SOUS le mot
 * dès que les deux ne tiennent plus côte à côte (la règle des Réglages, settingsValueStacked). */
export function lineValueStacked(room: number, fontScale: number, label: string, value: string, gap: number): boolean {
  const side = estimatedTextWidth(label, font.secondary, fontScale) + gap + estimatedTextWidth(value, font.secondary, fontScale);
  if (!(side <= room)) return true;
  if (!(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM)) return false;
  return !(wordWidth(widestWord(label), font.secondary, fontScale) + gap + wordWidth(asOneWord(value), font.secondary, fontScale) <= room);
}

/** Le champ « Lien » de Spotter (components/link-entry.tsx), sur la largeur du contenu : 14 pt de marge à gauche, 6 à
 * droite, l'icône (18), deux écarts de 10 ; « Coller » à droite (le bouton de l'app : 14 pt de marge et 1 de filet de
 * chaque côté, l'icône de 15 et 6 d'écart ; celui d'Apple sur l'iPhone : 112 pt fixes, son texte ne dépend pas de nous). */
export const LINK_FIELD = { padding: 14 + 6, icon: 18, gap: 10, pasteFixed: 2 * 14 + 2 + 15 + 6, applePaste: 112, pasteSize: font.secondary } as const;

/** Recette à la plus grande taille du texte (point 69) : même « Lien », le plus court des textes d'attente, ne tenait plus
 * dans le champ, que « Coller » (qui grandit aussi) réduisait à 96 points. Le plafond COMMUN du champ et de « Coller » :
 * le plus court texte d'attente tient (2 points d'air), « Coller » à côté. */
export function linkFieldMaxScale(windowWidth: number, texts: { shortest: string; paste: string; applePaste: boolean; inputSize: number }): number {
  return sideBySideMaxScale(
    contentWidth(windowWidth) - LINK_FIELD.padding,
    [
      { text: "", size: 0, fixed: LINK_FIELD.icon },
      { text: texts.shortest, size: texts.inputSize, fixed: PLACEHOLDER_AIR },
      texts.applePaste ? { text: "", size: 0, fixed: LINK_FIELD.applePaste } : { text: texts.paste, size: LINK_FIELD.pasteSize, fixed: LINK_FIELD.pasteFixed },
    ],
    LINK_FIELD.gap
  );
}

/** Le premier écran (app/bienvenue.tsx) : en haut, les deux pastilles de langue (13 pt, 12 de marge et un filet fin de
 * chaque côté, 4 entre elles) puis « Aide » (15 pt), 8 d'écart, sur la largeur du contenu. Recette AX5 : « English »
 * sortait de l'écran. */
export const WELCOME_TOP = { pillSize: font.caption, pillFixed: 2 * 12 + 1, pillGap: space.xs, helpSize: font.secondary, gap: space.sm } as const;
export function welcomeTopMaxScale(windowWidth: number, languages: readonly string[], help: string): number {
  const pills = languages.map((text) => ({ text, size: WELCOME_TOP.pillSize, fixed: WELCOME_TOP.pillFixed }));
  // Les écarts entre pastilles (4) comptés à part : l'écart de la ligne (8) est celui entre les pastilles et « Aide ».
  const pillGaps = WELCOME_TOP.pillGap * Math.max(0, languages.length - 1);
  return sideBySideMaxScale(contentWidth(windowWidth) - pillGaps - WELCOME_TOP.gap, [...pills, { text: help, size: WELCOME_TOP.helpSize }]);
}

// ——— Un prix n'est jamais coupé (recette du lot 8 au simulateur, point 73, 19 décembre 2026 : « 245… » dans une case de
// « Récemment spottées » en AX3 sur l'iPhone de 390 points, « 24… » en AX5 sur les quatre iPhone) ———
// Un prix coupé trompe (« 24… » pour 245 €) : il est toujours écrit en entier. Là où il partage sa ligne, la décision
// (à côté, ou sur sa propre ligne) est prise AVANT de dessiner, d'après la largeur calculée et la taille du texte.

/** Largeur estimée (points) d'un texte écrit d'un seul tenant (un prix, un nom de boutique raccourci à part) : ses
 * espaces comptent comme des lettres étroites, la marge de la police système comprise. */
export function oneLineWidth(text: string, fontSize: number, fontScale: number): number {
  return wordWidth(asOneWord(text), fontSize, fontScale);
}

/** Le prix tient-il en entier sur une ligne de `available` points, à la taille du texte `fontScale` ? */
export function priceFits(price: string, fontSize: number, fontScale: number, available: number): boolean {
  return available > 0 && oneLineWidth(price, fontSize, fontScale) <= available;
}

/** Le nom d'une carte de proposition (components/proposal-card.tsx, 15 points) : chacun de ses mots tient sur la largeur
 * `width` de la carte (point 69 : « Escar / pins »). Retours du build 12, point 80 d (17e, plus grande taille du texte :
 * le nom d'une proposition à l'étranger plus gros que celui de sa voisine) : aux tailles d'accessibilité, le nom de la
 * carte voisine de la même rangée compte aussi (le plus petit des deux plafonds) ; un nom aux mots courts n'est plus écrit
 * plus gros que celui d'à côté, dont un mot long limite la taille. Jamais sous 1,4 ; jusqu'à la plus grande taille
 * ordinaire, le plafond du nom seul, comme avant (rien ne change). */
export const CARD_NAME_SIZE = font.secondary;
export function cardNameMaxScale(name: string, width: number, fontScale: number, neighbourName?: string | null): number {
  const own = wordSafeMaxScale(name, CARD_NAME_SIZE, width);
  if (!neighbourName || !(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM)) return own;
  return smallestCap(own, wordSafeMaxScale(neighbourName, CARD_NAME_SIZE, width));
}

/** « Récemment spottées » (components/recent-searches.tsx, croquis 44) : le prix à droite du nom prend au plus 60 % de
 * la case, en 15 points demi-gras. */
export const RECENT_TILE_PRICE = { share: 0.6, size: font.secondary } as const;

/** Le prix d'une case reste à droite du nom tant qu'il tient EN ENTIER dans sa part de la case ; sinon il passe sous le
 * nom, sur sa propre ligne (toute la largeur de la case). À la taille normale, un prix ordinaire tient toujours à côté
 * (rien ne change) ; un prix très long (« 12 345,67 $US » sur 320 points) passe dessous au lieu d'être coupé. Aux tailles
 * d'accessibilité (dès 1,5), la règle du point 76 aussi : le prix ne reste à côté que si le nom `name` y tient en entier
 * avec lui (sinon le nom, réduit à « Sac… » devant le prix, a toute sa ligne et le prix la sienne). */
export function recentTilePriceBeside(price: string, tileWidth: number, fontScale: number, name?: string | null): boolean {
  if (!priceFits(price, RECENT_TILE_PRICE.size, fontScale, tileWidth * RECENT_TILE_PRICE.share)) return false;
  if (!name || !(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM)) return true;
  return oneLineWidth(name, RECENT_TILE_PRICE.size, fontScale) + space.sm + oneLineWidth(price, RECENT_TILE_PRICE.size, fontScale) <= tileWidth;
}

/** Point 76 (limite AX5 : « M. · 129 € » dans la grille des autres propositions) : « boutique · prix » d'une carte
 * (components/proposal-card.tsx, ShopAndPrice) partagent une ligne tant qu'ils y tiennent tous les deux en entier, le
 * prix à son plafond `priceCap` ; sinon la boutique a sa propre ligne (raccourcie là si besoin), le prix la sienne,
 * entier. Seulement aux tailles d'accessibilité (dès 1,5) : jusqu'à la plus grande taille ordinaire, rien ne change (un
 * nom de boutique très long se raccourcit à côté du prix, comme avant). `priceText` : le prix tel qu'écrit à côté de la
 * boutique (« · 129 € »). */
export function shopPriceStacked(shop: string | null | undefined, priceText: string | null | undefined, width: number, fontScale: number, priceCap: number = LARGEST_TEXT_SCALE): boolean {
  if (!shop || !priceText || !(width > 0) || !(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM)) return false;
  // La boutique et le prix d'une carte s'écrivent en petit (12 points, font.caption).
  return oneLineWidth(shop, font.caption, fontScale) + oneLineWidth(priceText, font.caption, Math.min(fontScale, priceCap)) > width;
}

/** Recette du lot 9 (plus grande taille du texte, « Récemment spottées » : « Hier · M », la boutique réduite à une
 * lettre à côté de la date, comme « M. · 129 € » du point 76) : la boutique d'une case a sa propre ligne (raccourcie là
 * si besoin) quand « date · boutique » ne tient plus en entier sur la ligne de la case. Même règle que le point 76, aux
 * tailles d'accessibilité seulement (dès 1,5) : jusqu'à la plus grande taille ordinaire, la boutique se raccourcit à côté
 * de la date, comme avant (rien ne change). Date et boutique en petit (13 points, font.caption). */
export function recentTileShopStacked(day: string, shop: string | null | undefined, tileWidth: number, fontScale: number): boolean {
  return shopPriceStacked(shop, `${day} ·\u00a0`, tileWidth, fontScale);
}

// ——— Deux boutons côte à côte, ou l'un sous l'autre (point 75 : « Désactiver » de « Ce que vos amis peuvent voir »,
// « Afficher » de la question « Vos dernières captures, ici ? », coupés en deux au très grand texte) ———

/** Le libellé d'un bouton commun tient-il dans `width` points sans couper de mot, à la taille du texte `fontScale` ? */
export function buttonLabelFits(label: string, width: number, fontScale: number, kind: keyof typeof BUTTON_LABEL = "regular"): boolean {
  const { size: fontSize, padding } = BUTTON_LABEL[kind];
  const room = width - 2 * padding - 2;
  return textWords(label).every((word) => wordFits(word, fontSize, fontScale, room));
}

/** Des boutons à parts égales sur `width` points (`gap` entre eux) passent l'un sous l'autre, chacun sur toute la
 * largeur, dès qu'un mot d'un libellé ne tient plus dans sa part À LA TAILLE DU TEXTE de l'appareil (charte R20 : la mise
 * en page s'empile plutôt que de couper un mot). Un plafond seul n'y suffit pas : jamais sous 1,4, et à 1,4 « Désactiver »
 * ne tient déjà plus dans sa moitié sur un iPhone de 375 points. À la taille normale, ces paires restent côte à côte. */
export function buttonRowStacked(buttons: readonly { label: string; kind?: keyof typeof BUTTON_LABEL }[], width: number, fontScale: number, gap: number = space.sm): boolean {
  const count = Math.max(1, buttons.length);
  const each = (width - gap * (count - 1)) / count;
  return buttons.some(({ label, kind = "regular" }) => !buttonLabelFits(label, each, fontScale, kind));
}

/** Les lignes à interrupteur des Réglages faites avec `settingsGroupValues()` (components/settings-group.tsx : `row`,
 * `rowTitle`) : le titre en 16 points, 16 de marge de chaque côté du bloc, 16 entre le titre et l'interrupteur
 * d'iOS (51). Point 75 : « Statistiques d'usage », « Afficher mes dernières captures » coupés en deux. */
export const SWITCH_ROW = { size: font.button, padding: space.md, gap: space.md } as const;
export function switchRowTitleMaxScale(windowWidth: number, title: string): number {
  return wordSafeMaxScale(title, SWITCH_ROW.size, contentWidth(windowWidth) - 2 * SWITCH_ROW.padding - SWITCH_ROW.gap - SETTINGS_SWITCH_WIDTH);
}
