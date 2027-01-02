// Tailles d'une pièce sous son prix (demande du fondateur, 27 décembre 2026 ; présentation « B », les petites cases,
// validée le 30 décembre 2026) : ce qu'on montre et ce que VoiceOver dit. Le serveur les a lues sur la page de la
// boutique (apps/backend/src/lib/shopSizes.ts) ; rien ici n'invente une taille ni sa disponibilité.
// Logique pure, testée. Imports relatifs ou de paquets : fichier lu par vitest.
import type { ShopSize } from "@monapp/shared-types";

/** Cases montrées au plus : deux ou trois lignes sur un iPhone. Au-delà (jeans en largeur × longueur, tailles enfant),
 * les tailles en vente d'abord, dans l'ordre de la boutique, puis « + N autres ». */
export const SIZES_SHOWN_MAX = 12;

export interface ShownSizes {
  shown: ShopSize[];
  /** Tailles que la place ne permet pas de montrer (0 : toutes sont là). */
  more: number;
}

export function shownSizes(list: readonly ShopSize[]): ShownSizes {
  if (list.length <= SIZES_SHOWN_MAX) return { shown: [...list], more: 0 };
  const kept = new Set([...list.filter((size) => size.inStock === true), ...list.filter((size) => size.inStock !== true)].slice(0, SIZES_SHOWN_MAX));
  // L'ordre de la boutique, jamais celui du tri ci-dessus.
  return { shown: list.filter((size) => kept.has(size)), more: list.length - kept.size };
}

/** Les tailles écrites pour la lecture à voix haute (« 36, 37 ») : toutes, même celles que l'écran ne montre pas. */
export function sizesByStock(list: readonly ShopSize[]): { available: string; soldOut: string; unknown: string } {
  const labels = (keep: (size: ShopSize) => boolean) => list.filter(keep).map((size) => size.label).join(", ");
  return {
    available: labels((size) => size.inStock === true),
    soldOut: labels((size) => size.inStock === false),
    unknown: labels((size) => size.inStock === undefined),
  };
}
