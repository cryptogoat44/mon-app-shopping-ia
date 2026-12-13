// Build 10 (décision du fondateur du 10 décembre 2026 : « Points seuls, la personne n'a pas besoin de savoir le nombre
// de photo pour retrouver la photo ») : la rangée de points sous les photos d'une publication (TikTok et Instagram),
// à la place de « ‹ 3 / 8 › ». On glisse le doigt le long des points, ou l'on touche un point. Logique pure, testée
// (components/photo-strip.tsx la dessine). Imports relatifs : fichier testé par vitest.

/** Les mesures de la rangée, en points. */
export const PHOTO_DOTS = {
  /** Points montrés au plus : au-delà, la rangée est une fenêtre qui suit la photo montrée. */
  max: 9,
  /** La place d'un point (le doigt choisit le point de cette largeur sous lui). */
  pitch: 18,
  /** Diamètres : le point de la photo montrée, les autres, et les petits (d'autres photos au-delà du bord ; la
   * photo suivante quand leur nombre n'est pas connu). */
  current: 9,
  normal: 7,
  small: 5,
} as const;

export type PhotoDotSize = "current" | "normal" | "small";

export interface PhotoDot {
  /** La photo que ce point ouvre. */
  index: number;
  size: PhotoDotSize;
}

/** Les points à dessiner. Nombre connu : un point par photo, par fenêtre de `max` autour de la photo montrée (un petit
 * point au bord dit qu'il y en a d'autres). Nombre inconnu (TikTok ne l'a pas dit) : les photos déjà passées, la photo
 * montrée et, si l'on peut avancer, un petit point pour la suivante. */
export function photoDots(input: { index: number; count: number | null; canForward: boolean; max?: number }): PhotoDot[] {
  const max = Math.max(3, Math.floor(input.max ?? PHOTO_DOTS.max));
  const asked = Number.isFinite(input.index) ? Math.max(0, Math.floor(input.index)) : 0;
  const known = input.count !== null && Number.isFinite(input.count) && input.count >= 1;
  const total = known ? Math.floor(input.count as number) : asked + 1 + (input.canForward ? 1 : 0);
  const shown = Math.min(asked, total - 1);
  const size = Math.min(total, max);
  const start = Math.min(Math.max(0, shown - Math.floor(size / 2)), total - size);
  const dots: PhotoDot[] = [];
  for (let slot = 0; slot < size; slot += 1) {
    const index = start + slot;
    const more = (slot === 0 && start > 0) || (slot === size - 1 && start + size < total);
    const next = !known && index > shown;
    dots.push({ index, size: index === shown ? "current" : more || next ? "small" : "normal" });
  }
  return dots;
}

/** La photo du point sous le doigt : `x` dans la rangée large de `width`, les points centrés, chacun large de `pitch`.
 * Hors des points : le premier ou le dernier. */
export function photoDotAt(x: number, width: number, dots: readonly PhotoDot[], pitch: number = PHOTO_DOTS.pitch): number | null {
  if (dots.length === 0 || !(pitch > 0)) return null;
  const left = (width - dots.length * pitch) / 2;
  const slot = Math.min(dots.length - 1, Math.max(0, Math.floor((x - left) / pitch)));
  return dots[slot]?.index ?? null;
}
