// Version 6 : la légende d'une case de pièce, la même partout (components/piece-caption.tsx). Les prix de deux cases
// voisines sont à la même hauteur, sans ligne vide inutile et SANS rien mesurer : la mise en page est décidée d'avance,
// d'après la largeur estimée des textes, pour les DEUX cases à la fois (la case et sa voisine donnent le même résultat).
// - Nom : une ligne si les deux noms y tiennent, sinon deux lignes réservées dans les deux cases.
// - Détail (date, stock) : à droite du prix si les deux y tiennent, sinon sur sa ligne dans les deux cases.
// Une estimation un peu fausse ne décale jamais les prix : la hauteur du nom est la même des deux côtés quoi qu'il arrive.
// Logique pure ; imports relatifs : fichier lu par vitest.
import { font, lineHeight, space } from "../theme/tokens";
import { textWidthEm } from "./letter-widths";
import { SYSTEM_FONT_MARGIN, oneLineMaxScale, smallestCap, wordSafeMaxScale } from "./text-fit";

/** Ce que dit une légende. Tout est déjà écrit dans la langue de l'app. */
export interface PieceCaptionText {
  name: string;
  /** Le prix, jamais coupé ; absent : rien d'écrit. */
  price?: string | null;
  /** L'ancien prix, barré, après le prix. */
  oldPrice?: string | null;
  /** L'état, en un mot : « Achetée », « Nouveau », « −15 % ». */
  state?: string | null;
  /** La pièce est gardée : le signet bronze, seul, à la place du mot. */
  kept?: boolean;
  /** La date ou le stock, en gris à droite. */
  detail?: string | null;
  /** Une cloche est posée à droite de la ligne du prix : sa place est gardée. */
  action?: boolean;
}

/** Les écarts de la légende (points). `price` : au-dessus de la ligne du prix ; `beside` : entre le prix et ce qui le suit ; `action` : la place d'une cloche. */
export const PIECE_CAPTION = { top: 8, price: space.xs, beside: 6, detail: 8, kept: 12, action: 26 } as const;

/** Le demi-gras est un peu plus large. */
const SEMIBOLD = 1.04;

/** Largeur estimée (points) d'un texte sur une ligne, la marge de la police de l'iPhone comprise. */
export function captionTextWidth(text: string, fontSize: number, scale: number, semibold = false): number {
  return textWidthEm(text) * SYSTEM_FONT_MARGIN * fontSize * scale * (semibold ? SEMIBOLD : 1);
}

/** La mise en page commune à deux cases voisines. */
export interface PieceCaptionLayout {
  width: number;
  /** Lignes réservées au nom : 1 ou 2, les mêmes dans les deux cases (il peut toujours en prendre deux). */
  nameLines: number;
  /** Hauteur réservée au nom (points), la même dans les deux cases. */
  nameHeight: number;
  /** Plafond de taille du nom (chaque mot entier), le même dans les deux cases. */
  nameCap: number;
  /** Plafond de taille du prix (il tient toujours en entier sur sa ligne), le même dans les deux cases. */
  priceCap: number;
  /** Plafond de taille du détail (chaque mot entier), le même dans les deux cases. */
  detailCap: number;
  /** Hauteur de la ligne du prix (points). */
  priceHeight: number;
  /** Le détail est sur sa propre ligne, sous le prix, dans les deux cases. */
  detailBelow: boolean;
}

const grown = (fontScale: number, cap: number) => Math.min(Math.max(fontScale > 0 ? fontScale : 1, 0.5), cap);

/** La largeur de la ligne du prix, la place de la cloche ôtée. */
const priceRoom = (cell: PieceCaptionText, width: number) => width - (cell.action ? PIECE_CAPTION.action : 0);

function detailBesideFits(cell: PieceCaptionText, width: number, fontScale: number, priceCap: number): boolean {
  if (!cell.detail) return true;
  const parts = [
    cell.price ? captionTextWidth(cell.price, font.secondary, grown(fontScale, priceCap), true) : 0,
    cell.oldPrice ? captionTextWidth(cell.oldPrice, font.caption, fontScale) : 0,
    cell.kept ? PIECE_CAPTION.kept : cell.state ? captionTextWidth(cell.state, font.caption, fontScale) : 0,
  ].filter((part) => part > 0);
  const lead = parts.reduce((sum, part) => sum + part, 0) + PIECE_CAPTION.beside * Math.max(0, parts.length - 1);
  return lead + (lead > 0 ? PIECE_CAPTION.detail : 0) + captionTextWidth(cell.detail, font.caption, fontScale) <= priceRoom(cell, width);
}

/** La mise en page d'une case et de sa voisine (`neighbour` : l'autre case de la rangée ; absente : la case est seule). */
export function pieceCaptionLayout(cell: PieceCaptionText, neighbour: PieceCaptionText | null | undefined, width: number, fontScale: number): PieceCaptionLayout {
  const cells = neighbour ? [cell, neighbour] : [cell];
  const nameCap = smallestCap(...cells.map((one) => wordSafeMaxScale(one.name, font.secondary, width)));
  const nameScale = grown(fontScale, nameCap);
  const nameLines = cells.some((one) => captionTextWidth(one.name, font.secondary, nameScale) > width) ? 2 : 1;
  const priceCap = smallestCap(...cells.map((one) => (one.price ? oneLineMaxScale(one.price, font.secondary, priceRoom(one, width)) : Number.POSITIVE_INFINITY)));
  return {
    width,
    nameLines,
    nameHeight: nameLines * lineHeight.secondary * nameScale,
    nameCap,
    priceCap,
    detailCap: smallestCap(...cells.map((one) => (one.detail ? wordSafeMaxScale(one.detail, font.caption, width) : Number.POSITIVE_INFINITY))),
    priceHeight: lineHeight.secondary * grown(fontScale, priceCap),
    detailBelow: cells.some((one) => !detailBesideFits(one, width, fontScale, priceCap)),
  };
}
