import { messageMenu, type EasingCurve, type MotionSpring } from "../theme/motion";

// Le menu d'un message, joué comme un petit film (1er janvier 2027 ; les mesures : theme/motion.ts, messageMenu).
// Instagram enchaîne six mouvements à quelques images d'écart. Six animations lancées l'une après l'autre dépendraient du
// téléphone : occupé, il en retarderait une, et l'ensemble se décalerait. Ici, une seule aiguille avance de 0 à `OPEN_MS`, sur le
// fil de l'affichage ; chaque mouvement lit sa valeur à cet instant dans une table calculée une fois. Ils ne peuvent pas se décaler.
// Une seconde aiguille (0 à `CLOSE_MS`) referme tout ; le menu fermé pendant qu'il s'ouvre repart d'où il en est.
// Sans import de React Native : lu par vitest.

/** Une table : à l'instant `inputRange[i]` de l'aiguille, la valeur `outputRange[i]` (la forme attendue par `interpolate`). */
export interface Track {
  inputRange: number[];
  outputRange: number[];
  extrapolate: "clamp";
}

/** Une image d'un écran ordinaire. */
const FRAME_MS = 1000 / 60;

/** La course d'un ressort lâché depuis 0 vers 1, `ms` millisecondes après son départ (amorti, sous l'amortissement critique). */
export function springCourse(spring: Pick<MotionSpring, "stiffness" | "damping" | "mass">, ms: number): number {
  if (ms <= 0) return 0;
  const t = ms / 1000;
  const natural = Math.sqrt(spring.stiffness / spring.mass);
  const ratio = spring.damping / (2 * Math.sqrt(spring.stiffness * spring.mass));
  const damped = natural * Math.sqrt(1 - ratio * ratio);
  return 1 - Math.exp(-ratio * natural * t) * (Math.cos(damped * t) + ((ratio * natural) / damped) * Math.sin(damped * t));
}

/** La table d'un mouvement, une valeur par image. */
function track(length: number, valueAt: (ms: number) => number): Track {
  const count = Math.ceil(length / FRAME_MS);
  const inputRange = Array.from({ length: count + 1 }, (_, index) => (index === count ? length : index * FRAME_MS));
  return { inputRange, outputRange: inputRange.map(valueAt), extrapolate: "clamp" };
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Ce qui freine en arrivant, et ce qui part et arrive en douceur : les courbes « ease out » et « ease in out » d'iOS, à un centième
 * près. */
const easeOut: EasingCurve = (value) => 1 - (1 - value) ** 1.65;
const easeInOut: EasingCurve = (value) => (value < 0.5 ? 2 ** 0.9 * value ** 1.9 : 1 - 2 ** 0.9 * (1 - value) ** 1.9);

const { travel, menu, capsule, glyph } = messageMenu;
/** Les places de la capsule : six réactions et le « + ». */
export const GLYPHS = 7;

/** La course d'un émoji : il gonfle, reste un instant, se pose. */
function glyphAt(index: number, ms: number): number {
  const since = ms - glyph.at - index * glyph.step;
  if (since <= 0) return 0;
  if (since < glyph.up) return glyph.peak * (1 - (1 - since / glyph.up) ** 3);
  const settling = clamp01((since - glyph.up - glyph.hold) / glyph.down);
  return glyph.peak + (1 - glyph.peak) * easeInOut(settling);
}

/** La durée de l'ouverture : jusqu'au dernier émoji posé (les ressorts sont au repos avant). */
export const OPEN_MS = glyph.at + (GLYPHS - 1) * glyph.step + glyph.up + glyph.hold + glyph.down;
export const CLOSE_MS = messageMenu.close;

/** L'ouverture, lue sur la première aiguille. */
export const OPENING = {
  /** La bulle : 0, à sa place dans la conversation ; 1, à sa place au-dessus du menu (elle la dépasse à peine, puis s'y pose). */
  travel: track(OPEN_MS, (ms) => springCourse(travel.spring, ms - travel.at)),
  menuScale: track(OPEN_MS, (ms) => menu.from + (1 - menu.from) * springCourse(menu.spring, ms - menu.at)),
  menuOpacity: track(OPEN_MS, (ms) => clamp01((ms - menu.at) / menu.fade)),
  capsuleScale: track(OPEN_MS, (ms) => capsule.from + (1 - capsule.from) * springCourse(capsule.spring, ms - capsule.at)),
  capsuleOpacity: track(OPEN_MS, (ms) => clamp01((ms - capsule.at) / capsule.fade)),
  glyphs: Array.from({ length: GLYPHS }, (_, index) => track(OPEN_MS, (ms) => glyphAt(index, ms))),
};

/** La fermeture, lue sur la seconde : ce qui reste de chaque mouvement (1 : tout ; 0 : plus rien). */
export const CLOSING = {
  /** La bulle et le menu. */
  stay: track(CLOSE_MS, (ms) => 1 - easeOut(ms / CLOSE_MS)),
  /** La capsule part un peu après. */
  capsule: track(CLOSE_MS, (ms) => 1 - easeInOut(ms / CLOSE_MS)),
  menuOpacity: track(CLOSE_MS, (ms) => 1 - clamp01(ms / (0.85 * CLOSE_MS))),
  /** Le fond de la capsule s'efface avant ses émojis. */
  capsuleOpacity: track(CLOSE_MS, (ms) => 1 - clamp01((ms - 0.1 * CLOSE_MS) / (0.45 * CLOSE_MS))),
  glyphOpacity: track(CLOSE_MS, (ms) => 1 - clamp01((ms - 0.4 * CLOSE_MS) / (0.55 * CLOSE_MS))),
};
