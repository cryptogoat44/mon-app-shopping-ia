// Version 6 : la légende d'une case de pièce, la même partout (components/piece-caption.tsx). Les prix de deux cases
// voisines sont à la même hauteur, sans ligne vide inutile et SANS rien mesurer : la mise en page est décidée d'avance,
// d'après la largeur estimée des textes, pour les DEUX cases à la fois (la case et sa voisine donnent le même résultat).
// - Nom : une ligne si les deux noms y tiennent, sinon deux lignes réservées dans les deux cases.
// - Détail (date, stock) : à droite du prix si les deux y tiennent, sinon sur sa ligne dans les deux cases.
// Une estimation un peu fausse ne décale jamais les prix : la hauteur du nom est la même des deux côtés quoi qu'il arrive.
// Logique pure ; imports relatifs : fichier lu par vitest.
import { font, lineHeight } from "../theme/tokens";
import { oneLineMaxScale, smallestCap, wordSafeMaxScale } from "./text-fit";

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

/** Les écarts de la légende (points). `beside` : entre le prix et ce qui le suit ; `action` : la place d'une cloche. */
export const PIECE_CAPTION = { top: 8, beside: 6, detail: 8, kept: 12, action: 26 } as const;

/** Les largeurs des lettres de la police de l'app (Inter 400, mesurées ; celles du téléphone sont un peu plus étroites :
 * une estimation juste ou à peine large). Plus fin que lib/text-fit.ts, qui compte large pour ne couper aucun mot : ici,
 * compter large laisserait une ligne vide sous des noms qui tiennent. */
const LETTERS: readonly (readonly [number, string])[] = [
  [0.24, "ijl"],
  [0.28, "I\u2019'\u02bc .,:;!|\u00b7\u00a0\u202f"],
  [0.33, "t"],
  [0.37, "/()fr"],
  [0.41, "1"],
  [0.46, "-"],
  [0.53, "s"],
  [0.56, "kxzavy"],
  [0.58, "ceJL7?"],
  [0.6, "hnuoFE"],
  [0.62, "bdgpq2356890"],
  [0.64, "ZPRS&BT4"],
  [0.68, "\u2212+KXY\u20ac$\u00a3"],
  [0.7, "AV"],
  [0.74, "DCHUGN"],
  [0.77, "OQ"],
  [0.82, "w"],
  [0.89, "mM"],
  [1, "%W\u0153\u00e6"],
];
const LETTER_EM = new Map(LETTERS.flatMap(([em, letters]) => [...letters].map((letter) => [letter, em] as const)));
/** Une capitale inconnue, une autre lettre, un émoji. */
const OTHER_EM = { capital: 0.75, letter: 0.6, wide: 1.3 } as const;
/** Le demi-gras est un peu plus large. */
const SEMIBOLD = 1.04;

/** Largeur estimée (points) d'un texte sur une ligne. */
export function captionTextWidth(text: string, fontSize: number, scale: number, semibold = false): number {
  let em = 0;
  // Une lettre accentuée a la largeur de sa lettre : l'accent, à part, ne compte pas.
  for (const letter of text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) {
    const known = LETTER_EM.get(letter);
    em += known ?? ((letter.codePointAt(0) ?? 0) >= 0x2600 ? OTHER_EM.wide : letter !== letter.toLowerCase() ? OTHER_EM.capital : OTHER_EM.letter);
  }
  return em * fontSize * scale * (semibold ? SEMIBOLD : 1);
}

/** La mise en page commune à deux cases voisines. */
export interface PieceCaptionLayout {
  width: number;
  /** Lignes du nom : 1 ou 2, les mêmes dans les deux cases. */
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
