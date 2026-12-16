// Build 11 (croquis 22 et 23 validés par le fondateur le 15 décembre 2026, « Croquis 22 23 validés ») : la logique pure
// de la rangée sous le cadre une fois la pièce entourée (components/official-spot.tsx), et des pas « −1 s » « +1 s » de
// notre barre (components/player-controls.tsx). Rien ici ne touche au lecteur ni à l'écran. Imports relatifs : fichier
// testé par vitest.
//
// La plainte du fondateur (ses mots) : « Changer de photo… je retourne exactement au même endroit… adapter cette
// fonctionnalité… photos seules, carrousels, Instagram ou TikTok, photos et vidéos emmêlées, vidéos ». « ‹ Changer de
// photo » n'effaçait que la zone, sur la MÊME photo. Sa décision :
// - croquis 22 (des photos : diaporama TikTok, carrousel Instagram, publication mêlée) : dans la même rangée, sans
//   hauteur de plus, « ‹ Photo 3/8 › » change VRAIMENT de photo (la zone s'efface, l'élément d'avant ou d'après est
//   montré ; dans une publication mêlée, les flèches passent aussi par les vidéos) ; « Effacer » à droite efface la zone
//   et garde la photo (l'ancien geste, sous un nom honnête). Une seule photo : ni flèches ni compteur ;
// - croquis 23 (une vidéo en pause) : « Reprendre la vidéo » reste, « Autre moment » s'ajoute (la zone s'efface SANS
//   relancer la vidéo, notre barre revient) ; la barre se glisse en pause, et « −1 s » « +1 s » font des pas précis.

/** Croquis 23 : le pas des capsules « −1 s » et « +1 s », en secondes (le texte des capsules le dit). */
export const MOMENT_STEP_SECONDS = 1;

/** Les flèches de la rangée « entourée » : montrées (plus d'un élément, ou un suivant possible quand le nombre n'est pas
 * connu), chacune active ou éteinte au bout, et la position (1 = la première) avec le nombre (null : inconnu, le lecteur
 * officiel de TikTok ne le donne pas toujours). */
export interface ItemArrows {
  shown: boolean;
  back: boolean;
  forward: boolean;
  position: number;
  count: number | null;
}

/** Les flèches d'une publication de plusieurs éléments, à partir de l'élément montré (`index`, 0 = le premier), du
 * nombre (null : inconnu) et de ce que le pilote permet vers l'avant (`canGoForward` : la photo suivante a répondu).
 * Une seule photo : rien (ni flèches, ni compteur). Rien ne boucle : au bout, la flèche est éteinte. */
export function itemArrows(input: { index: number; count: number | null; canGoForward: boolean }): ItemArrows {
  const count = input.count !== null && Number.isFinite(input.count) && input.count > 0 ? Math.floor(input.count) : null;
  const last = count !== null ? count - 1 : null;
  const raw = Number.isFinite(input.index) ? Math.max(0, Math.floor(input.index)) : 0;
  const index = last !== null ? Math.min(raw, last) : raw;
  const back = index > 0;
  const forward = input.canGoForward && (last === null || index < last);
  const shown = count !== null ? count > 1 : back || forward;
  return { shown, back: shown && back, forward: shown && forward, position: index + 1, count };
}

/** L'élément demandé par une flèche (−1 : d'avant, +1 : d'après) ; null quand la flèche est éteinte. */
export function arrowTarget(arrows: ItemArrows, direction: -1 | 1): number | null {
  if (direction < 0) return arrows.back ? arrows.position - 2 : null;
  return arrows.forward ? arrows.position : null;
}

/** Un pas de notre barre mène-t-il ailleurs ? Non au bout de la vidéo (le pas, borné à [0, durée − 0,1], retombe au même
 * instant) : aucun saut n'est alors demandé (une vidéo TikTok tenue rejouerait sinon un pas pour rien). */
export function stepMoves(from: number, next: number | null): next is number {
  return next !== null && Number.isFinite(next) && Math.abs(next - (Number.isFinite(from) ? from : 0)) >= 0.001;
}
