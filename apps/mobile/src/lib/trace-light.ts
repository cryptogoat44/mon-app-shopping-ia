// « Entourez la pièce », comme le geste d'iOS mais en ivoire et bronze (croquis n° 3, validé par le fondateur le
// 29 décembre 2026 : « l'entourage me convient très bien »). Il remplace la poudre de lumière du 26 novembre.
// - Pendant le geste : un trait rond et plein, blanc sous le doigt, qui prend derrière lui les couleurs de notre soie
//   (champagne, bronze, cuivre), puis se floute et s'éteint en une seconde.
// - Au lâcher : la lumière se resserre sur le vrai contour de la pièce, brille un instant, puis reste, plus douce ; une
//   pastille au « S » se pose au centre. Ni voile sombre, ni anneau.
// Le trait est fait d'empreintes rondes posées le long du chemin, montées d'avance et réutilisées en rond
// (components/trace-trail.tsx) : chacune vit sa vie dans le pilote natif, React ne redessine rien pendant le geste.
// Logique pure, testée : dessin seulement, rien de ce fichier ne part au serveur. Imports relatifs (lu par vitest).

export interface TrailPoint {
  x: number;
  y: number;
}

/** Couleurs posées sur une photo : les mêmes dans les deux thèmes (comme `surImage`). */
export const TRACE_COLORS = {
  /** Sous le doigt et dans le trait tout juste posé. */
  ivory: "#FFFCF4",
  /** La pastille du « S », et son ombre. */
  badge: "rgba(24,23,21,0.78)",
  badgeShadow: "0px 2px 14px rgba(0,0,0,0.28)",
} as const;
/** Filet de « Utiliser toute l'image », juste à l'intérieur des bords. */
export const WHOLE_LINE = { color: "#F4F2EE", width: 1 } as const;
/** Pastille de consigne, posée sur la photo : la même dans les deux thèmes. */
export const MESSAGE_PILL = { background: "rgba(10,10,9,0.72)", border: "rgba(244,242,238,0.18)", text: "#F4F2EE" } as const;

/** Le trait, en points et en millisecondes. */
export const TRAIL = {
  /** Écart entre deux empreintes : elles se recouvrent, on ne les distingue pas. */
  step: 6.5,
  /** Empreintes de couleur montées d'avance (deux tours de soie) : la plus ancienne est reprise. */
  slots: 160,
  /** Une période de la soie, en empreintes (520 points) : la couleur d'une empreinte ne change jamais. */
  period: 80,
  /** Empreintes blanches, plus brèves, par-dessus. */
  whiteSlots: 48,
  /** Blancs posés entre le bout du trait lissé et le doigt : un geste vif ne laisse pas de vide sous lui. */
  links: 5,
  /** Côté de l'image d'une empreinte de couleur ; diamètre du trait blanc, et côté de son image au bord fondu (à bord
   * net, on verrait les ronds se chevaucher quand il pâlit) ; côté de la clarté autour du doigt. */
  stamp: 44,
  white: 21,
  whiteStamp: 32,
  glow: 240,
  life: 1120,
  whiteLife: 270,
} as const;

/** Les neuf couleurs des empreintes, du champagne au cuivre (assets/images/trace). */
export const TRAIL_SHADES = 9;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** La couleur de l'empreinte n° `slot` (0 : champagne, 8 : cuivre) : les plis de la soie. */
export function shadeOf(slot: number): number {
  const k = (slot % TRAIL.period) / TRAIL.period;
  const u = k < 0.22 ? smooth(0, 0.22, k) / 2 : k < 0.5 ? 0.5 + smooth(0.22, 0.5, k) / 2 : k < 0.76 ? 1 - smooth(0.5, 0.76, k) / 2 : 0.5 - smooth(0.76, 1, k) / 2;
  return Math.round(u * (TRAIL_SHADES - 1));
}

/** Une vie, en étapes : `at` de 0 à 1, comme les attend `interpolate`. */
export interface Life {
  at: number[];
  opacity: number[];
  scale: number[];
}
/** La vie d'une empreinte de couleur : pleine, puis plus large, plus floue et plus pâle. Valeurs ajustées sur le
 * croquis validé, âge par âge (0,3 s ; 0,4 s…), pour des empreintes tous les 6,5 points. */
export const STAMP_LIFE: Life = {
  at: [0, 0.27, 0.36, 0.45, 0.54, 0.63, 0.71, 0.8, 0.89, 1],
  opacity: [0.78, 0.78, 0.66, 0.42, 0.24, 0.14, 0.07, 0.035, 0.015, 0],
  scale: [1, 1.05, 1.1, 1.25, 1.4, 1.58, 1.8, 1.95, 2.05, 2.1],
};
/** La vie d'une empreinte blanche : elle laisse la place à la couleur. */
export const WHITE_LIFE: Life = {
  at: [0, 0.11, 0.3, 0.5, 0.7, 0.85, 1],
  opacity: [1, 1, 0.62, 0.33, 0.14, 0.05, 0],
  scale: [1, 1, 1, 1, 1, 1, 1],
};

/** Le chemin du doigt, lissé, et les empreintes à y poser tous les `step` points. Le doigt n'envoie que quelques points
 * par geste vif : on passe par leurs milieux, en courbe, au lieu de les relier par des droites. */
export function trailPath(step: number, place: (x: number, y: number) => void) {
  let last: TrailPoint | null = null;
  let from: TrailPoint = { x: 0, y: 0 };
  let rest = 0;
  const run = (control: TrailPoint, to: TrailPoint) => {
    const start = from;
    const length = Math.hypot(control.x - start.x, control.y - start.y) + Math.hypot(to.x - control.x, to.y - control.y);
    const pieces = Math.max(1, Math.ceil(length / 2));
    let previous = start;
    for (let i = 1; i <= pieces; i += 1) {
      const t = i / pieces;
      const a = (1 - t) * (1 - t);
      const b = 2 * t * (1 - t);
      const point = { x: a * start.x + b * control.x + t * t * to.x, y: a * start.y + b * control.y + t * t * to.y };
      let gap = Math.hypot(point.x - previous.x, point.y - previous.y);
      while (gap > 0 && rest + gap >= step) {
        const share = (step - rest) / gap;
        previous = { x: previous.x + (point.x - previous.x) * share, y: previous.y + (point.y - previous.y) * share };
        place(previous.x, previous.y);
        gap = Math.hypot(point.x - previous.x, point.y - previous.y);
        rest = 0;
      }
      rest += gap;
      previous = point;
    }
    from = to;
  };
  return {
    begin(x: number, y: number) {
      last = { x, y };
      from = last;
      rest = 0;
      place(x, y);
    },
    /** Rend le bout du trait : il suit le doigt d'un demi-pas. */
    move(x: number, y: number): TrailPoint {
      if (last && (last.x !== x || last.y !== y)) {
        run(last, { x: (last.x + x) / 2, y: (last.y + y) / 2 });
        last = { x, y };
      }
      return from;
    },
    /** Le doigt se lève. `reach` : le trait est encore vif, il va jusqu'au doigt ; sinon (doigt arrêté un moment), une
     * dernière empreinte y ferait un point seul. */
    end(reach = true) {
      if (last && reach) run(last, last);
      last = null;
    },
  };
}

/** Éclat le plus fort de la lumière : ses images sont calculées à cet instant (lib/piece-light-layers.ts). */
export const LIGHT_PEAK = 1.28;
/** Durée de la lumière après le lâcher, en secondes ; ensuite, elle ne bouge plus. */
export const LIGHT_SECONDS = 4.4;

/** L'éclat de chaque image (lib/piece-light-layers.ts), `r` secondes après le lâcher : les courbes du croquis validé.
 * `day` : à quel point ce qui entoure la pièce est clair (0 à 1). */
export function lightAt(r: number, day: number): { wide: number; near: number; edge: number; flash: number } {
  const shine = smooth(0.06, 0.5, r) * (1 + 0.28 * smooth(0.35, 0.7, r) * (1 - smooth(0.7, 1.5, r))) * (1 - 0.58 * smooth(2.3, 4.4, r));
  const gather = smooth(0.18, 0.82, r);
  return {
    wide: clamp01((0.72 + (0.3 - 0.72) * gather) * shine),
    near: clamp01((0.3 + (0.4 + 0.14 * day) * gather) * shine),
    edge: clamp01((gather * shine) / LIGHT_PEAK),
    flash: 0.2 * smooth(0.22, 0.5, r) * (1 - smooth(0.5, 1.35, r)),
  };
}

/** La pastille du « S » : quand elle se pose, et son petit rebond (croquis validé). */
export const BADGE = { size: 46, letterWidth: 16, letterHeight: 25, from: 0.62, settle: 1.1 } as const;
export function badgeAt(r: number): { opacity: number; scale: number } {
  const t = r - BADGE.from;
  if (t <= 0) return { opacity: 0, scale: 0 };
  return { opacity: Math.min(1, t / 0.08), scale: t >= BADGE.settle ? 1 : 1 - Math.exp(-7.5 * t) * Math.cos(13 * t) };
}

/** Essai du build 16 (30 décembre 2026, iPhone SE) : dans l'exemple guidé, le « S » cachait presque tout le petit sac. Une
 * pastille à la mesure de la pièce : la moitié de sa largeur à l'écran (points), jamais plus grande que celle du croquis,
 * jamais sous 20 points (le « S » se lit encore). Rend l'échelle à lui donner. */
export function badgeScaleFor(pieceWidth: number): number {
  return Math.min(1, Math.max(20, pieceWidth / 2) / BADGE.size);
}

/** Une courbe (secondes → valeur) mise en étapes pour `interpolate`, sur toute la durée de la lumière. */
export function lightSteps(value: (seconds: number) => number): { inputRange: number[]; outputRange: number[] } {
  const seconds: number[] = [];
  for (let r = 0; r < 1.8 - 1e-9; r += 0.04) seconds.push(r);
  for (let r = 1.8; r < LIGHT_SECONDS - 1e-9; r += 0.2) seconds.push(r);
  seconds.push(LIGHT_SECONDS);
  return { inputRange: seconds.map((r) => r / LIGHT_SECONDS), outputRange: seconds.map(value) };
}
