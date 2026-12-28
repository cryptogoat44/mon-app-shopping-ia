// Comparer sans remonter (lot résultats lisibles) : choisir une autre
// proposition ne ramène plus la page en haut d'office. Elle ne remonte, en
// douceur, que si la grande image n'est plus assez visible pour voir le
// changement. Logique pure, testée.

/** Partie de la page à l'écran : décalage du défilement et hauteur visible. */
export interface Viewport {
  scrollY: number;
  height: number;
}

/** Place d'un bloc dans la page (haut et hauteur, en points). */
export interface Area {
  top: number;
  height: number;
}

/** Retours du build 4 (lot « résultats ») : la rangée « Pertinence / Avec
 * prix / En stock » reste collée en haut de la page quand on descend. Elle
 * cache alors le haut de la partie visible : `covered` (sa hauteur mesurée,
 * 0 tant qu'elle n'est pas connue) est retiré de ce que la personne voit. */
function visibleHeight(viewport: Viewport, area: Area, covered = 0): number {
  const top = Math.max(viewport.scrollY + covered, area.top);
  const bottom = Math.min(viewport.scrollY + viewport.height, area.top + area.height);
  return Math.max(0, bottom - top);
}

/** Vrai quand moins de la moitié de la grande image est à l'écran (moitié de
 * l'écran s'il est plus petit qu'elle), ou quand sa place n'est pas encore
 * connue : il faut alors remonter pour voir la proposition choisie. */
export function shouldRevealHero(viewport: Viewport, hero: Area, covered = 0): boolean {
  if (hero.height <= 0 || viewport.height <= 0) return true;
  return visibleHeight(viewport, hero, covered) < Math.min(hero.height, Math.max(0, viewport.height - covered)) / 2;
}

/** Vrai quand une section apparue d'elle-même commence au-dessus de la partie
 * visible de la page : elle est arrivée hors de l'écran, au-dessus de ce que
 * la personne regarde (prix d'abord, relecture E2 : « Résultats pour vos
 * mots » au-dessus de la section « Sans prix » dépliée, la personne en bas,
 * au champ « Que cherchez-vous ? »). Déjà à l'écran ou plus bas : la page ne
 * bouge pas, comme au choix d'une proposition — la personne a pu toucher une
 * carte pendant l'attente, passée en grand en haut de l'écran. */
export function sectionArrivedAbove(viewport: Viewport, sectionTop: number, covered = 0): boolean {
  return sectionTop < viewport.scrollY + covered;
}

/** « Garder » vient de répondre : son message (« Régler l'alerte ») arrive sous les actions, souvent derrière la barre du
 * bas (retour du fondateur sur le build 13 : « je peux pas régler l'alerte directement depuis mes résultats »). Où amener
 * la page pour le voir en entier, au-dessus de `below` (ce que la barre recouvre) ; null : il se voit déjà, ou la personne
 * est passée plus bas. Un message plus haut que l'écran garde son début visible, sous la rangée collée. */
export function noticeScrollTarget(viewport: Viewport, notice: Area, covered: number, below: number): number | null {
  if (viewport.height <= 0 || notice.height <= 0) return null;
  const target = Math.min(notice.top + notice.height + below - viewport.height, sectionScrollTarget(notice.top, covered));
  return target > viewport.scrollY ? target : null;
}

/** L'air laissé au-dessus de la ligne de l'alerte quand la page remonte jusqu'à elle. */
const FOLDED_LINE_AIR = 12;

/** « Me prévenir » touché : la réglette se replie en une ligne, qui dit l'alerte enregistrée. Au texte très agrandi, elle
 * se retrouvait au-dessus de l'écran, la confirmation hors de vue (essai dans le simulateur du 28 décembre 2026). Où
 * remonter la page pour la voir ; null : elle se voit déjà, rien ne bouge. */
export function foldedLineTarget(scrollY: number, lineTop: number, covered = 0): number | null {
  const target = sectionScrollTarget(lineTop - FOLDED_LINE_AIR, covered);
  return target < scrollY ? target : null;
}

// ---- Retours du build 4 (lot « résultats ») ----

/** Indices des premiers enfants de la page des résultats (spot/result.tsx),
 * toujours rendus, dans cet ordre, sur l'iPhone comme sur le site : le repère
 * du haut (0), la ligne « Triées selon vos mots » (1, une boîte vide quand
 * elle n'a rien à dire), la rangée de pastilles collée en haut (2), puis la
 * ligne grise du verdict ou des prix (3). Ils ne dépendent d'aucune ligne
 * facultative : l'iPhone (React.Children.toArray, qui saute les vides) et le
 * site (React.Children.map, qui les compte) désignent donc la même ligne. */
export const RESULT_ROWS = { top: 0, wordsLine: 1, sortChips: 2, infoLine: 3 } as const;

/** Trié par prix, sur iPhone, la ligne regardée reste à sa place quand une
 * boutique arrive au-dessus (maintainVisibleContentPosition). Le repère est
 * cherché dès le haut de la liste (0), comme au build 3 : en haut de page,
 * c'est le repère du haut (spot/result.tsx, « verdict-place »), qui ne bouge
 * pas quand la phrase du verdict grandit vers le bas, visible. Ce nombre
 * compte les vues NATIVES, rangées par zIndex (React Native 0.86, Fabric
 * seulement) : la rangée collée (zIndex 10) passe après toutes les lignes ;
 * elle n'est donc jamais choisie tant qu'une ligne est visible. Partir de la
 * ligne grise (3) sauterait le repère du haut et la ligne grise : le verdict
 * finirait à moitié caché sous la rangée collée. */
export const PRICE_SORT_ANCHOR_FROM = RESULT_ROWS.top;

/** Où amener la page pour poser une section juste sous la rangée collée
 * (et non dessous) ; jamais au-dessus du haut de la page. */
export function sectionScrollTarget(sectionTop: number, covered = 0): number {
  return Math.max(0, sectionTop - covered);
}

/** Changer un tri ou un filtre alors que la page est descendue (la rangée de
 * pastilles est alors collée en haut) : la page revient en douceur au début
 * de la liste, pour que la personne voie l'effet de son geste. En haut de
 * page, rien ne bouge. */
export function returnToTopOnViewChange(viewport: Viewport): boolean {
  return viewport.scrollY > 0;
}
