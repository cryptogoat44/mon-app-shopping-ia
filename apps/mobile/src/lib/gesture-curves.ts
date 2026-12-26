import { bellSwing, keepEcho, keepFill } from "../theme/motion";

// Les courbes des petits gestes (theme/motion.ts, `keepFill`, `bellSwing`, `keepEcho`) : une seule horloge, de 0 à 1, sur le fil de
// l'affichage ; chaque mouvement en est une suite de points. Logique pure, testée (tests/petits-gestes.test.ts).

/** Une image toutes les 30 ms environ : entre deux points, l'iPhone relie. */
const STEP_MS = 30;

export interface Curve {
  inputRange: number[];
  outputRange: number[];
}

/** `value(ms)` tout au long de `total` millisecondes, pour `interpolate`. */
export function curve(total: number, value: (ms: number) => number): Curve {
  const steps = Math.ceil(total / STEP_MS);
  const inputRange = Array.from({ length: steps + 1 }, (_, index) => index / steps);
  return { inputRange, outputRange: inputRange.map((at) => Math.round(value(at * total) * 1000) / 1000) };
}

/** De 0 à 1 entre `from` et `to`, départ et arrivée doux. */
export function smooth(from: number, to: number, at: number): number {
  const part = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return part * part * (3 - 2 * part);
}

/** L'eau du signet penche d'un bord, de l'autre, puis se pose (degrés). */
export function waterTilt(ms: number): number {
  const part = ms / keepFill.fill;
  return keepFill.tilt * Math.sin(part * Math.PI * 3) * (1 - part) * smooth(0, 0.15, part);
}

/** La cloche : elle balance de moins en moins (degrés), immobile à la fin. */
export function bellAngle(ms: number): number {
  return bellSwing.angle * Math.exp(-ms / bellSwing.fade) * Math.sin((ms / 1000) * Math.PI * 2 * bellSwing.turns) * rest(ms);
}

/** Son battant, un peu en retard sur elle (part de sa taille, à gauche ou à droite). */
export function clapperShift(ms: number): number {
  const late = Math.sin((ms / 1000) * Math.PI * 2 * bellSwing.turns - 1.1);
  return -0.045 * Math.exp((-ms / bellSwing.fade) * 0.9) * late * smooth(0, 120, ms) * rest(ms);
}

/** L'écho de « Garder » : le bronze vient, reste un instant et s'en va (0 à 1). */
export function echoGlow(ms: number): number {
  const leaves = keepEcho.up + keepEcho.hold;
  return smooth(0, keepEcho.up, ms) * (1 - smooth(leaves, leaves + keepEcho.down, ms));
}

/** Et l'icône saute à peine, de moins en moins (part de sa hauteur). */
export function echoBounce(ms: number): number {
  const { turns, fade } = keepEcho.bounce;
  return Math.exp(-ms / fade) * Math.sin((ms / 1000) * Math.PI * 2 * turns);
}

/** Les deux cents dernières millisecondes ramènent tout à zéro. */
function rest(ms: number): number {
  return 1 - smooth(bellSwing.swing - 200, bellSwing.swing, ms);
}
