// Retours du build 12 dans le simulateur (point 41, IMPORTANT, 17 décembre 2026) : sur l'iPhone, dans les cases de
// « Récemment spottées », le nom long était tranché sans « … » et le PRIX disparaissait ; dans la recherche de
// l'historique, le titre et la date sortaient de l'écran et la flèche « › » disparaissait. Le correctif du build 12
// (largeur mesurée après coup autour du menu d'appui long) n'avait AUCUN effet.
// La cause, dans @expo/ui (ios/RNHostView.swift) et expo-modules-core (ExpoViewShadowNode.h) : une case posée dans le
// menu d'appui long d'iOS est mise en page une première fois SANS largeur donnée (le texte prend toute sa longueur) ;
// le cadre de SwiftUI autour d'elle (« maxWidth: .infinity ») n'est jamais plus étroit que ce premier contenu, et
// c'est la largeur qu'il renvoie ensuite, imposée à la case pour de bon (elle passe avant la largeur de son style) :
// une largeur donnée APRÈS cette première mise en page arrive trop tard.
// Le correctif : la largeur de la case est connue dès le PREMIER rendu, calculée à partir de valeurs certaines (la
// largeur de la fenêtre, les marges et les écarts des jetons, le nombre de colonnes), jamais mesurée. Calculée au point
// près, vers le bas : un peu moins large que la vraie case, SwiftUI renvoie la largeur de la case (rien ne déborde) ;
// plus large, elle resterait trop large. Les textes reçoivent aussi une largeur maximale calculée (en plus de
// flex: 1 et minWidth: 0), le prix et la flèche ne rétrécissent jamais.
// Logique pure, testée (tests/largeur-des-cases.test.ts) ; imports relatifs : fichier lu par vitest.
import { size, space } from "../theme/tokens";

/** Le cadre d'un écran : ses marges de côté et la largeur maximale de son contenu (le site sur grand écran). */
export interface ScreenFrame {
  /** Marge de chaque côté, dans le cadre (celle des pages par défaut : 20 pt, version 6). */
  sideMargin?: number;
  /** Largeur maximale du cadre, marges comprises (480 pt par défaut ; 640 pour les grilles du profil et des Envies). */
  maxWidth?: number;
}

/** La largeur entre les marges (sans arrondi). Une fenêtre inconnue compte pour 0. */
export function frameInnerWidth(windowWidth: number, frame: ScreenFrame = {}): number {
  const { sideMargin = space.page, maxWidth = size.contentMaxWidth } = frame;
  const window = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 0;
  return Math.max(0, Math.min(window, maxWidth) - 2 * sideMargin);
}

/** Au point près, vers le bas (jamais un demi-point de trop), jamais négatif. */
function down(value: number): number {
  return Math.max(0, Math.floor(value));
}

/** Une case d'une grille de `columns` colonnes séparées de `gap` points. */
export function gridCellWidth(windowWidth: number, { columns, gap, ...frame }: ScreenFrame & { columns: number; gap: number }): number {
  const count = Math.max(1, Math.floor(columns));
  return down((frameInnerWidth(windowWidth, frame) - gap * (count - 1)) / count);
}

/** Une case qui prend une part de la largeur (« 31% », « 32% » d'une rangée). */
export function fractionCellWidth(windowWidth: number, { fraction, ...frame }: ScreenFrame & { fraction: number }): number {
  return down(frameInnerWidth(windowWidth, frame) * fraction);
}

/** Une ligne de liste sur toute la largeur, moins ce qui est posé à côté d'elle (`beside` : un « ••• », un bouton). */
export function rowWidth(windowWidth: number, { beside = 0, ...frame }: ScreenFrame & { beside?: number } = {}): number {
  return down(frameInnerWidth(windowWidth, frame) - beside);
}

/** Un bouton dont la largeur suit son texte (« Suivre », « Débloquer ») : une borne HAUTE de sa largeur (ses marges, et
 * 0,7 fois la taille du texte par lettre, texte agrandi compris : plus large que les lettres de ces mots). Sert à donner
 * à la case voisine une largeur jamais trop grande : SwiftUI lui rend ensuite toute sa place (le premier passage seul
 * en dépend, components/native-menu.ios.tsx). */
export function textButtonMaxWidth(label: string, { fontSize, fontScale, padding }: { fontSize: number; fontScale: number; padding: number }): number {
  const scale = Number.isFinite(fontScale) && fontScale > 1 ? fontScale : 1;
  return Math.ceil(2 * padding + [...label].length * fontSize * scale * 0.7);
}

// ——— Les grilles et les listes du point 41 (leurs valeurs sont celles des styles des écrans, épinglées par le test) ———

/** Grille de deux colonnes à 8 pt (« Récemment spottées » de Spotter, propositions de l'écran Résultat) : chaque case
 * fait la moitié de la rangée, l'écart porté par les cases (4 pt de chaque côté). */
export const TWO_COLUMN_GAP = space.sm;

/** Une case de « Récemment spottées » ou une carte de proposition (marges de 20 pt, contenu de 480 pt au plus). */
export function twoColumnCellWidth(windowWidth: number): number {
  return gridCellWidth(windowWidth, { columns: 2, gap: TWO_COLUMN_GAP });
}

/** La ligne de la recherche dans l'historique (components/history-search-mode.tsx) : vignette de 52 pt, 12 pt
 * d'écart, le texte, 12 pt, la flèche de 14 pt. */
export const HISTORY_ROW = { thumb: 52, gap: 12, chevron: 14 } as const;

/** Toute la ligne de la recherche dans l'historique. */
export function historyRowWidth(windowWidth: number): number {
  return rowWidth(windowWidth);
}

/** Le texte (titre, puis boutique · date) de la ligne : la ligne moins la vignette, la flèche et leurs écarts. */
export function historyRowTextWidth(windowWidth: number): number {
  return Math.max(0, historyRowWidth(windowWidth) - HISTORY_ROW.thumb - HISTORY_ROW.chevron - 2 * HISTORY_ROW.gap);
}

/** Les grilles de trois cases du profil et des Envies (Mes achats, Lifestyle, Envies : « 31% » ; le profil d'un ami et
 * les publications enregistrées : « 32% ») : marges de 20 pt, contenu de 640 pt au plus. */
export const PROFILE_GRID_MAX_WIDTH = 640;

/** Une case d'une grille de trois du profil ou des Envies, `fraction` de la rangée. */
export function profileGridCellWidth(windowWidth: number, fraction: 0.31 | 0.32): number {
  return fractionCellWidth(windowWidth, { fraction, maxWidth: PROFILE_GRID_MAX_WIDTH });
}
