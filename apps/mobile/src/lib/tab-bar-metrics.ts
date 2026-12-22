// Barre du bas flottante (retours du build 3, point 5 : « quelque chose comme
// Instagram… légèrement transparent mais très très légèrement et pas collé
// aux bords de l'iPhone ») : les mesures de la pilule, en logique pure, lues
// par components/tab-bar.tsx, par l'espace laissé sous les listes des quatre
// onglets (lib/use-tab-bar-space.ts), par le bandeau d'annonces et par les
// tests. Maquettes « Écrin » (1-accueil, 7-reglages) : pilule de 60 pt, environ
// 26 pt du bas sur un iPhone à Face ID. Version 6 : à 20 pt des côtés, la
// marge de toutes les pages (avant, 16) : elle tombe sur le bord des photos.

export const FLOATING_BAR = {
  /** Hauteur de la pilule sur le téléphone. */
  height: 60,
  /** Sur le site : 62, comme la barre d'avant (libellés jamais coupés). */
  webHeight: 62,
  /** Écart à gauche et à droite (en plus de la zone sûre des côtés). */
  side: 20,
  /** Site large : la pilule ne s'étire pas (même largeur que les contenus). */
  maxWidth: 480,
  /** La pilule reste au-dessus du trait d'accueil d'iOS : elle descend dans
   * la zone sûre du bas, mais s'arrête à 8 pt au-dessus de son haut. */
  aboveHomeIndicator: 8,
  /** Jamais à moins de 12 pt du bord (iPhone à bouton, site). */
  minBottom: 12,
  /** Air entre un message posé au-dessus de la pilule et son haut (bandeau, petit message). Sous une liste, c'est toute
   * la hauteur du fondu : listBottomSpace, plus bas. */
  contentGap: 16,
} as const;

/** Distance entre le bas de l'écran et le bas de la pilule : iPhone à Face ID
 * (zone du bas de 34 pt) → 26 ; sans zone du bas → 12 ; jamais sous 12. */
export function barBottom(insetBottom: number): number {
  const inset = Number.isFinite(insetBottom) && insetBottom > 0 ? insetBottom : 0;
  return Math.max(FLOATING_BAR.minBottom, inset - FLOATING_BAR.aboveHomeIndicator);
}

/** La place d'un message posé au-dessus de la pilule (lib/toast-placement.ts). */
export function tabBarSpace(insetBottom: number, height: number = FLOATING_BAR.height): number {
  return barBottom(insetBottom) + height + FLOATING_BAR.contentGap;
}

/** Position de la pilule : 20 pt de chaque côté (plus la zone sûre des côtés,
 * iPhone couché), 480 de large au plus, toujours centrée. */
export function barFrame(windowWidth: number, insetSide: number): { left: number; width: number } {
  const window = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 0;
  const inset = Number.isFinite(insetSide) && insetSide > 0 ? insetSide : 0;
  const width = Math.max(0, Math.min(window - 2 * (FLOATING_BAR.side + inset), FLOATING_BAR.maxWidth));
  return { left: (window - width) / 2, width };
}

/** Le fondu derrière la barre (version 6, components/bar-fade.tsx), en points comptés depuis le haut de la pilule :
 * il commence `rise` au-dessus et il est plein `fall` au-dessous (0 : pile au bord de la barre, rien ne se devine
 * derrière). À 25 pt au-dessus de la barre, le voile reste sous 13 %. */
export const BAR_FADE = { rise: 32, fall: 0, steps: 12 } as const;

/** La hauteur du fondu, du bas de l'écran, et ses étapes (`offset` de 0, en haut, à 1, en bas) : une courbe en S,
 * douce aux deux bouts, pour qu'aucun bord ne se voie ni en haut ni contre la barre, puis la couleur pleine. */
export function barFade(insetBottom: number, barHeight: number = FLOATING_BAR.height): { height: number; stops: { offset: number; opacity: number }[] } {
  const height = barBottom(insetBottom) + barHeight + BAR_FADE.rise;
  const reach = (BAR_FADE.rise + BAR_FADE.fall) / height;
  const stops = Array.from({ length: BAR_FADE.steps + 1 }, (_, step) => {
    const t = step / BAR_FADE.steps;
    return { offset: t * reach, opacity: t * t * (3 - 2 * t) };
  });
  return { height, stops: [...stops, { offset: 1, opacity: 1 }] };
}

/** Espace à laisser sous le contenu d'un onglet : sa dernière ligne remonte au-dessus de la pilule ET de son fondu, elle
 * n'est jamais pâlie. */
export function listBottomSpace(insetBottom: number, height: number = FLOATING_BAR.height): number {
  return barBottom(insetBottom) + height + BAR_FADE.rise;
}
