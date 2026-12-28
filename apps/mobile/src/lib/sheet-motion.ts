// Build 11, troisième vague (retours du fondateur du 15 décembre 2026 : « barre sombre… très moche… quelque chose de
// très fluide… plus moderne », « inspire-toi d'Instagram ») : la logique pure de la feuille partagée
// (components/sheet.tsx), lue par elle et par les tests (pas de rendu ici).
// - Avant, chaque feuille était une `Modal` « slide » avec le voile DEDANS : le fond sombre montait avec la feuille,
//   comme une barre. Désormais le voile apparaît en fondu, sur place, et seule la feuille monte, avec un ressort.
// - Glisser la feuille vers le bas la ferme (assez loin, ou d'un geste vif) ; sinon elle revient en place.
// - « Réduire les animations » : ni montée ni glissé de fermeture, un fondu (la feuille et le voile).
// - Grammaire commune du mouvement (theme/motion.ts, analyse « mouvement » du 16 décembre 2026) : le voile et les
//   fondus sont le fondu court de toute l'app (180 ms au lieu de 200, 150 pour le retour en place), la descente le
//   mouvement standard (240 ms), le ressort celui des panneaux (`spring.sheet`, mêmes valeurs qu'avant).
import { duration, spring } from "../theme/motion";

/** Durées, en millisecondes. Le voile : un fondu court, à l'aller comme au retour. La feuille qui se ferme : une
 * descente un peu plus longue que le fondu (elle part de plus loin). `fade` : tout, avec « Réduire les animations ». */
export const SHEET_TIMING = {
  backdropIn: duration.quick,
  backdropOut: duration.quick,
  panelOut: duration.standard,
  fade: duration.quick,
  snapBack: duration.quick,
} as const;

/** Le ressort de la montée et du retour en place : vif, presque sans rebond (environ 0,3 s), et jamais au-dessus de
 * sa place (`overshootClamping`) : la feuille ne décolle jamais du bas de l'écran. Les seuils d'arrêt en points
 * (ceux par défaut, au millième, faisaient durer la fin du ressort pour rien). */
export const SHEET_SPRING = spring.sheet;

/** Le glissé vers le bas : il ne commence qu'après `start` points, vers le bas et franchement plus vertical
 * qu'horizontal (un défilement de côté ou un toucher restent à la feuille). Il ferme la feuille au-delà de
 * `distance` points (ou de `fraction` de sa hauteur, si elle est petite), ou lâché vite vers le bas (`velocity`
 * points par milliseconde). */
export const SHEET_DRAG = { start: 8, distance: 120, fraction: 0.35, velocity: 0.9 } as const;

/** Le doigt bouge de `dx`, `dy` points depuis qu'il s'est posé : est-ce le début d'un glissé de la feuille ? */
export function startsSheetDrag(dx: number, dy: number): boolean {
  return dy > SHEET_DRAG.start && Math.abs(dy) > Math.abs(dx) * 1.2;
}

/** Ce qu'on lit d'une vue sous le doigt : React Native et le site ont les mêmes noms (`event.target`). */
export interface TouchedView {
  readonly scrollTop?: number;
  readonly tagName?: string;
  readonly parentElement?: TouchedView | null;
}

/** Le doigt se pose sur `target`, dans la feuille `panel` : le geste est-il à la liste, et jamais à la feuille ? Décidé une
 * fois, quand le doigt se pose, et tenu jusqu'à ce qu'il se lève. Rapport du simulateur sur 81e8694 (27 décembre 2026) :
 * dans l'alerte de prix, défilée, un geste vif vers le bas pour remonter fermait la feuille, et le prix saisi était perdu.
 * - Une liste déjà défilée (`scrollTop`) garde le geste : on la remonte. Même arrivée en haut sous le doigt, elle ne rend
 *   pas la feuille ; il faut reposer le doigt.
 * - Dès qu'on est entré dans un champ de la feuille (`typing`), toute liste le garde, même en haut : un geste de trop ne
 *   perd pas ce qu'on écrit. Le clavier rangé n'y change rien (rapport sur 1a47958 : tirer la liste en haut rangeait le clavier, et le
 *   geste suivant fermait la feuille, prix perdu).
 * Tout le reste (la poignée, le titre, le bas de la feuille, une liste en haut) tire la feuille. */
export function listKeepsTouch(target: TouchedView | null | undefined, panel: TouchedView | null | undefined, typing: boolean): boolean {
  for (let view = target; view && view !== panel; view = view.parentElement) {
    // Un point de marge : une liste au repos peut être à une fraction de point du haut.
    if ((view.scrollTop ?? 0) > 1) return true;
    if (typing && view.tagName === "RN:ScrollView") return true;
  }
  return false;
}

/** Où suit la feuille quand le doigt est descendu de `dy` points : jamais plus haut que sa place. */
export function sheetDragOffset(dy: number): number {
  return Number.isFinite(dy) && dy > 0 ? dy : 0;
}

/** Le doigt se lève : la feuille, descendue de `offset` points sur `height`, lâchée à `velocity` points par
 * milliseconde (positif : vers le bas), se ferme-t-elle ? */
export function sheetDragCloses(offset: number, velocity: number, height: number): boolean {
  if (!(offset > 0)) return false;
  if (velocity > SHEET_DRAG.velocity) return true;
  const distance = height > 0 ? Math.min(SHEET_DRAG.distance, height * SHEET_DRAG.fraction) : SHEET_DRAG.distance;
  return offset >= distance;
}

/** Le voile pendant le glissé : il s'éclaircit à mesure que la feuille descend (1 en place, 0 tout en bas). */
export function sheetBackdropForOffset(offset: number, height: number): number {
  if (!(height > 0)) return 1;
  return Math.min(1, Math.max(0, 1 - offset / height));
}

/** La descente de fermeture : `SHEET_TIMING.panelOut` d'ordinaire ; lâchée vite, la feuille garde l'élan du doigt
 * (jamais moins de 120 ms) pour parcourir les `remaining` points qui restent. */
export function sheetCloseDuration(remaining: number, velocity: number): number {
  if (!(remaining > 0)) return 0;
  if (!(velocity > SHEET_DRAG.velocity)) return SHEET_TIMING.panelOut;
  return Math.round(Math.min(SHEET_TIMING.panelOut, Math.max(120, remaining / velocity)));
}

/** Ce que le clavier couvre en bas d'une fenêtre haute de `windowHeight` (0 : rien). `frame` : la place annoncée par iOS
 * (`endCoordinates`) ; une hauteur nulle, ou un haut à 0 (« Préférer les transitions par fondu »), n'est pas un clavier. */
export function sheetKeyboardSpace(windowHeight: number, frame: { screenY: number; height: number } | null | undefined): number {
  if (!frame || !(frame.height > 0) || !(frame.screenY > 0) || !(windowHeight > 0)) return 0;
  return Math.max(0, windowHeight - frame.screenY);
}
