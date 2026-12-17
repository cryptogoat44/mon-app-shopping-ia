// Build 11 (croquis 22 et 23 validés par le fondateur le 15 décembre 2026, « Croquis 22 23 validés ») : la logique pure
// de la rangée sous le cadre une fois la pièce entourée (components/official-spot.tsx), et des pas fins « ‹ » « › » de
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
//   relancer la vidéo, notre barre revient) ; la barre se glisse en pause, et les pas font des sauts précis.
// Retours du fondateur sur le build 11 (16 décembre 2026, point 16 : « les pas −1 s / +1 s ne vont pas. Voulu : pas de
// 0,05 s ; si la place manque, simplement ‹ › ») : les capsules d'une seconde deviennent « ‹ » « › » de part et d'autre
// de Lecture, au pas de 0,05 s (le temps montré au centième).

/** Le pas fin de « ‹ » et « › » sous une vidéo des lecteurs officiels (TikTok, Instagram), en secondes. Les deux lecteurs
 * reçoivent l'instant au millième (lib/player-state.ts, `stepSeconds` ; Instagram montre ensuite l'image entière la plus
 * proche, TikTok la fige après une courte lecture sous la vue figée : lib/tiktok-official.ts, `stepCycle`). */
export const FINE_STEP_SECONDS = 0.05;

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

/** Écart au-delà duquel l'instant montré n'est plus l'image du dernier pas (une image de vidéo dure bien moins). */
export const STEP_FROM_TOLERANCE_S = 0.25;

/** D'où part un pas : de l'instant demandé par le pas d'avant (`stepFrom`, null après une lecture, un glissé ou un
 * réglage VoiceOver) tant que le lecteur montre une image à moins de STEP_FROM_TOLERANCE_S de lui ; sinon de l'instant
 * montré (`shown`).
 * Retours du build 11 (point 16) : Instagram montre l'image entière la plus proche de l'instant demandé, et dit son
 * instant à elle (le début de l'image, jusqu'à une image plus tôt). Repartir de cet instant-là, à 0,05 s par pas,
 * laissait une vidéo de moins de 20 images par seconde sur la même image, pas après pas : en repartant de l'instant
 * demandé, chaque pas avance (d'une image au moins tous les deux pas). */
export function stepBase(shown: number, stepFrom: number | null): number {
  const at = Number.isFinite(shown) ? shown : 0;
  if (stepFrom === null || !Number.isFinite(stepFrom)) return at;
  return Math.abs(at - stepFrom) <= STEP_FROM_TOLERANCE_S ? stepFrom : at;
}

/** Recette du build 12 dans le simulateur (17 décembre 2026, point 47 : « reculer au même temps qu'à l'aller peut
 * montrer l'image voisine (écart de 0,05 s au plus) ») : la piste des pas faits en pause. Chaque pas retient d'où il est
 * parti et où il est arrivé. Un pas dans l'autre sens, depuis l'arrivée du dernier, revient EXACTEMENT à son départ : le
 * même instant envoyé au lecteur que celui d'où l'on était parti, au lieu d'un instant recalculé (« arrivée ± 0,05 »,
 * arrondi au millième). Recalculé, il pouvait tomber un rien avant le début de l'image de départ (un instant d'image
 * rendu par le lecteur, comme 3,2333…, revenait en 3,233) : le lecteur montrait l'image d'avant. « ‹ » puis « › » (ou
 * l'inverse), autant de fois qu'on veut, demandent ainsi au lecteur les mêmes instants qu'à l'aller. Une lecture, un
 * glissé ou VoiceOver effacent la piste (components/player-controls.tsx). */
export interface StepTrailEntry {
  from: number;
  to: number;
  direction: 1 | -1;
}

/** Au plus tant de pas retenus (un appui tenu en fait dix par seconde). */
export const STEP_TRAIL_MAX = 200;

/** L'instant du pas dans le sens `direction` depuis `base` quand il défait le dernier pas (son départ exact), sinon null
 * (le pas se calcule comme avant). */
export function trailBack(trail: readonly StepTrailEntry[], base: number, direction: 1 | -1): number | null {
  const last = trail[trail.length - 1];
  return last !== undefined && last.direction !== direction && last.to === base ? last.from : null;
}

/** La piste après un pas de `from` à `to` : le pas qui défait le dernier le retire ; sinon il s'ajoute (au plus
 * STEP_TRAIL_MAX). Une piste dont la fin n'est pas le départ de ce pas (le lecteur a montré un autre instant entre-temps)
 * repart de ce pas seul. */
export function trailAfter(trail: readonly StepTrailEntry[], from: number, to: number, direction: 1 | -1): StepTrailEntry[] {
  const last = trail[trail.length - 1];
  if (last !== undefined && last.direction !== direction && last.to === from && last.from === to) return trail.slice(0, -1);
  const kept = last !== undefined && last.to === from ? trail : [];
  return [...kept, { from, to, direction }].slice(-STEP_TRAIL_MAX);
}
