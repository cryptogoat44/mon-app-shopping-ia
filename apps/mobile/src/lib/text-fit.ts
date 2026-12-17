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
 * qui passe à la ligne entre eux (« Appareil / photo ») reste dans sa tuile, comme aujourd'hui. */
export function entryTilesStacked(windowWidth: number, fontScale: number, labels: readonly string[]): boolean {
  const cells = Math.max(1, labels.length);
  const tile = (contentWidth(windowWidth) - ENTRY_TILE.gap * (cells - 1)) / cells - 2 * ENTRY_TILE.padding;
  return labels.some((label) => label.split(/\s+/).some((word) => word.length > 0 && !fitsOnOneLine(word, ENTRY_TILE.labelSize, fontScale, tile)));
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
