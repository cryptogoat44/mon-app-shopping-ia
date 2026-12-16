// Barre d'onglets maison (retours du build 2, point 8 : « comme sur
// Instagram, on laisse son doigt et ça glisse d'un onglet à l'autre ») : la
// logique pure du glissé, lue par components/tab-bar.tsx et par les tests.
// Le doigt posé sur la barre puis déplacé de moins de TAP_SLOP points reste
// un toucher ordinaire ; au-delà, c'est un glissé : la pastille suit le
// doigt et lever le doigt ouvre l'onglet sous lui. Croquis 53 (validé par le
// fondateur le 16 décembre 2026) : plus de « + » au milieu, Messages est un
// onglet comme les autres ; le glissé passe donc par les cinq places.

/** En dessous de ce déplacement horizontal (en points), c'est un toucher. */
export const TAP_SLOP = 10;

/** Au-delà de cette hauteur (en points) au-dessus de la rangée, lever le
 * doigt n'ouvre rien : le doigt est parti dans le contenu. */
export const LIFT_MARGIN = 24;

/** Le doigt a-t-il assez bougé de côté (et plus de côté que vers le haut ou
 * le bas) pour commencer un glissé ? Un pouce qui part faire défiler le
 * contenu en dérivant un peu de côté n'est pas un glissé. */
export function isSlide(dx: number, dy: number): boolean {
  return Math.abs(dx) >= TAP_SLOP && Math.abs(dx) > Math.abs(dy);
}

/** Le doigt est-il levé bien au-dessus de la rangée (dont le haut est à
 * `rowTop`, même repère que `y`) ? Alors le glissé n'ouvre rien. */
export function liftedAbove(y: number, rowTop: number): boolean {
  return y < rowTop - LIFT_MARGIN;
}

/** L'onglet sous le doigt : `x` est compté depuis le bord gauche de la rangée
 * d'onglets, de largeur `width`, partagée en `count` places égales. Hors de la
 * rangée, la place du bord le plus proche. */
export function tabIndexAt(x: number, width: number, count: number): number {
  if (count <= 0 || width <= 0) return 0;
  const index = Math.floor((x / width) * count);
  return Math.min(count - 1, Math.max(0, index));
}

/** Les places de la barre : les onglets montrés, dans leur ordre. `hidden[i]` : l'onglet i est caché (Messages, quand
 * le serveur a dit que la messagerie n'est pas disponible, croquis 53) ; il n'a pas de place, la barre se partage
 * entre les autres. Renvoie l'index (dans les onglets) de chaque place. */
export function shownTabs(hidden: readonly boolean[]): number[] {
  return hidden.flatMap((isHidden, index) => (isHidden ? [] : [index]));
}
