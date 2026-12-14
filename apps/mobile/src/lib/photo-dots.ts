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
  /** Diamètres, du point de la photo montrée (le plus gros) à ses voisins de plus en plus lointains (demande du
   * fondateur du 13 décembre 2026 : « au milieu un plus gros bouton et que les boutons derrière soient de taille
   * décroissante ») ; plus loin encore : `far`. */
  sizes: [10, 7.5, 6.5, 5.5, 4.5],
  far: 4,
  /** Le glissement de la rangée et le changement de taille des points, en millisecondes (« plus fluide ») : dans une
   * longue publication, le gros point reste au milieu et c'est la rangée qui glisse sous lui. */
  slideMs: 260,
} as const;

export interface PhotoDot {
  /** La photo que ce point ouvre. */
  index: number;
  /** Son diamètre : il décroît avec l'écart à la photo montrée. */
  size: number;
}

/** Le diamètre d'un point à `distance` photos de la photo montrée. */
export function photoDotSize(distance: number): number {
  const away = Number.isFinite(distance) ? Math.abs(Math.round(distance)) : PHOTO_DOTS.sizes.length;
  return PHOTO_DOTS.sizes[away] ?? PHOTO_DOTS.far;
}

export interface PhotoDotsWindow {
  /** Les points de toute la rangée (un par photo connue). */
  total: number;
  /** La photo montrée. */
  shown: number;
  /** Le premier point de la fenêtre, et le nombre de points qu'elle montre. */
  start: number;
  size: number;
}

/** La fenêtre de la rangée. Nombre connu : un point par photo, `max` au plus à la fois, la photo montrée au milieu
 * tant qu'il reste des photos des deux côtés. Nombre inconnu (TikTok ne l'a pas dit) : les photos déjà passées, la
 * photo montrée et, si l'on peut avancer, un point pour la suivante. */
export function photoDotsWindow(input: { index: number; count: number | null; canForward: boolean; max?: number }): PhotoDotsWindow {
  const max = Math.max(3, Math.floor(input.max ?? PHOTO_DOTS.max));
  const asked = Number.isFinite(input.index) ? Math.max(0, Math.floor(input.index)) : 0;
  const known = input.count !== null && Number.isFinite(input.count) && input.count >= 1;
  const total = known ? Math.floor(input.count as number) : asked + 1 + (input.canForward ? 1 : 0);
  const shown = Math.min(asked, total - 1);
  const size = Math.min(total, max);
  const start = Math.min(Math.max(0, shown - Math.floor(size / 2)), total - size);
  return { total, shown, start, size };
}

/** Les points de la fenêtre, chacun avec son diamètre. */
export function photoDots(input: { index: number; count: number | null; canForward: boolean; max?: number }): PhotoDot[] {
  const view = photoDotsWindow(input);
  const dots: PhotoDot[] = [];
  for (let slot = 0; slot < view.size; slot += 1) {
    const index = view.start + slot;
    dots.push({ index, size: photoDotSize(index - view.shown) });
  }
  return dots;
}

/** Le glissement de la rangée, en points, pour une fenêtre qui commence au point `start` (0 : rien n'est caché à
 * gauche). */
export function photoDotsShift(start: number, pitch: number = PHOTO_DOTS.pitch): number {
  return start > 0 ? -start * pitch : 0;
}

/** Le doigt tenu au bout de la rangée (demande du fondateur du 13 décembre 2026 : « quand on va au bout des
 * pointillés, on puisse continuer à défiler jusqu'à la fin des photos ») : après `holdMs` sur le premier ou le dernier
 * point (ou au-delà), la fenêtre avance d'un point tous les `stepMs`, jusqu'à la première ou la dernière photo. */
export const PHOTO_DOTS_EDGE = { holdMs: 350, stepMs: 200 } as const;

/** Le doigt est-il au bout d'une rangée de `count` points centrés ? -1 : sur le premier point ou avant ; 1 : sur le
 * dernier ou après ; 0 : entre les deux (ou rangée de moins de 3 points). */
export function photoDotsEdge(x: number, width: number, count: number, pitch: number = PHOTO_DOTS.pitch): -1 | 0 | 1 {
  if (count < 3 || !(pitch > 0)) return 0;
  const left = (width - count * pitch) / 2;
  if (x < left + pitch) return -1;
  if (x >= left + (count - 1) * pitch) return 1;
  return 0;
}

/** La fenêtre avancée d'un point vers `direction` dans une rangée de `total` points, la photo du bout montrée ; null :
 * elle est déjà à ce bout. */
export function photoDotsSlide(dots: readonly PhotoDot[], direction: -1 | 1, total: number): PhotoDot[] | null {
  const first = dots[0];
  const last = dots[dots.length - 1];
  if (!first || !last) return null;
  if (direction > 0 ? last.index + 1 >= total : first.index <= 0) return null;
  const shown = direction > 0 ? last.index + 1 : first.index - 1;
  return dots.map((dot) => ({ index: dot.index + direction, size: photoDotSize(dot.index + direction - shown) }));
}

/** La photo du point sous le doigt : `x` dans la rangée large de `width`, les points centrés, chacun large de `pitch`.
 * Hors des points : le premier ou le dernier. */
export function photoDotAt(x: number, width: number, dots: readonly PhotoDot[], pitch: number = PHOTO_DOTS.pitch): number | null {
  if (dots.length === 0 || !(pitch > 0)) return null;
  const left = (width - dots.length * pitch) / 2;
  const slot = Math.min(dots.length - 1, Math.max(0, Math.floor((x - left) / pitch)));
  return dots[slot]?.index ?? null;
}
