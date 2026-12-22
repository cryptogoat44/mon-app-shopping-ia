// Build 11 (croquis « Taper dans une recherche », validé par le fondateur le
// 14 décembre 2026) : le trajet du champ de l'accueil de Spotter jusqu'à
// l'en-tête de la recherche ouverte (components/history-search-mode.tsx).
// Logique pure, testée ; imports relatifs : fichier lu par vitest.
import { size, space } from "../theme/tokens";

/** L'en-tête de la recherche : le champ (44 de haut, le même que celui de l'accueil : version 6) 8 pt sous la barre d'état, 8 pt dessous. */
export const SEARCH_HEADER = { top: space.sm, field: size.touchTarget, bottom: space.sm } as const;
/** Hauteur du champ de l'accueil (zone tactile) : les deux champs se croisent centre sur centre. */
const HOME_FIELD = size.touchTarget;

/** Haut du champ de l'accueil sous la barre d'état : sa ligne, collante en haut de la liste (`rowY` : sa place dans
 * la liste ; inconnue : null), moins le défilement, plus les 4 pt du haut de la ligne. */
export function homeFieldTop(rowY: number | null, scrollY: number): number | null {
  if (rowY === null || !Number.isFinite(rowY) || !Number.isFinite(scrollY)) return null;
  return Math.max(rowY - scrollY, 0) + space.xs;
}

/** Le trajet du champ, du haut de l'accueil (`fieldTop`, sous la barre d'état ; inconnu : null) jusqu'à l'en-tête.
 * « Réduire les animations », ou position inconnue : aucun (fondu sur place). */
export function searchTravel(fieldTop: number | null, reduceMotion: boolean): number {
  if (reduceMotion || fieldTop === null || !Number.isFinite(fieldTop)) return 0;
  return Math.round(fieldTop + HOME_FIELD / 2 - (SEARCH_HEADER.top + SEARCH_HEADER.field / 2));
}
