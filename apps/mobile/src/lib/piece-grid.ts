// Version 6 : les mesures des grilles de pièces, les mêmes partout (Spotter, Résultat, Enregistrements, achats, envies d'un
// ami ; components/piece-grid.tsx). La largeur d'une case est CALCULÉE d'après la fenêtre, jamais mesurée : le menu d'appui
// long d'iOS la veut dès le premier rendu (point 41, lib/cell-width.ts), et rien n'est recalculé pendant le défilement.
// Logique pure ; imports relatifs : fichier lu par vitest.
import { frameInnerWidth, gridCellWidth } from "./cell-width";
import { space } from "../theme/tokens";

/** Deux colonnes : 16 entre elles, 28 entre deux rangées, la marge des pages de chaque côté. */
export const PIECE_GRID = { columns: 2, gap: 16, rowGap: space.section, margin: space.page } as const;

/** Trois colonnes (le profil), sans légende : 6 d'écart dans les deux sens ; arrondi `radius.tileSmall`. */
export const PIECE_GRID_SMALL = { columns: 3, gap: 6, rowGap: 6, margin: space.page } as const;

/** Une case de la grille à deux colonnes. `maxWidth` : la largeur maximale du contenu, marges comprises (480 par défaut ;
 * 640 pour le profil et les Enregistrements). */
export function pieceCellWidth(windowWidth: number, maxWidth?: number): number {
  return gridCellWidth(windowWidth, { columns: PIECE_GRID.columns, gap: PIECE_GRID.gap, sideMargin: PIECE_GRID.margin, ...(maxWidth ? { maxWidth } : null) });
}

/** Une case de la grille à trois colonnes. */
export function pieceSmallCellWidth(windowWidth: number, maxWidth?: number): number {
  return gridCellWidth(windowWidth, { columns: PIECE_GRID_SMALL.columns, gap: PIECE_GRID_SMALL.gap, sideMargin: PIECE_GRID_SMALL.margin, ...(maxWidth ? { maxWidth } : null) });
}

/** L'écart vrai entre trois colonnes : 6, plus ce que l'arrondi des cases a laissé (la dernière finit au ras de la marge).
 * Le même entre deux rangées de photos sans légende : l'œil voit tout de suite 7 contre 6. */
export function pieceSmallGap(windowWidth: number, maxWidth?: number): number {
  const inner = frameInnerWidth(windowWidth, { sideMargin: PIECE_GRID_SMALL.margin, ...(maxWidth ? { maxWidth } : null) });
  return Math.max(0, (inner - PIECE_GRID_SMALL.columns * pieceSmallCellWidth(windowWidth, maxWidth)) / (PIECE_GRID_SMALL.columns - 1));
}

/** Les pièces rangées par rangées de `columns` ; la dernière peut être incomplète. */
export function pieceRows<T>(items: readonly T[], columns: number = PIECE_GRID.columns): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return rows;
}
