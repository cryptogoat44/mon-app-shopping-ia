// « Entourez la pièce » : quelle lumière peut-on poser sans se tromper ? (croquis n° 3, validé le 29 décembre 2026.)
// Trois réponses, de la plus précise à la plus prudente :
// 1. « piece » : l'objet entier que le tracé entoure (un sac posé, un manteau sur son cintre), si le téléphone le connaît
//    (iPhone, iOS 17 : `subject`) ; sinon le contour trouvé par lib/find-piece.ts, cherché trois fois avec le tracé à peine
//    déplacé ; s'il ne change pas, il est juste. S'il change, l'image est ambiguë (vêtement porté, matières proches) : il
//    n'est pas montré ;
// 2. « subject » : le bord de la personne ou de l'objet, là où le tracé l'entoure (`subject` encore) ;
// 3. « soft » : un halo diffus autour de l'endroit entouré, sans bord.
// Jamais un contour faux affirmé. Le site et l'iPhone suivent les mêmes règles (modules/piece-outline/ios) : les deux
// fichiers changent ensemble. Dessin seulement : la zone cherchée reste le rectangle autour du tracé.
import { components, distanceTo, fillPolygon, findPiece, heart, type PieceInput, type Pt } from "./find-piece";
import { softBlur } from "./piece-light-layers";

export type ContourLevel = "piece" | "subject" | "soft";
export interface PieceContour {
  level: ContourLevel;
  /** 0 à 255, à la taille de l'image : la pièce, le sujet, ou l'intérieur du tracé. */
  mask: Uint8Array;
  /** Où la lumière se montre (0 à 255) ; null : partout. */
  window: Uint8Array | null;
  /** Où poser la pastille, en proportions. */
  center: Pt;
}

export const CONTOUR = {
  /** Les trois tracés : largeur, hauteur, décalage (en proportions de l'image). */
  nudges: [
    [1, 1, 0, 0],
    [0.96, 0.97, 0.004, -0.004],
    [1.05, 1.04, -0.004, 0.005],
  ],
  /** Part commune des trois formes à partir de laquelle le contour est montré. Mesuré sur 104 tracés de vêtements portés
   * et 174 de pièces seules : à 0,94, un contour faux sur trente ; sans ce contrôle, un sur cinq. */
  agree: 0.94,
  /** Sujet : part du tracé qu'il doit remplir ; longueur de vrai bord, rapportée à la taille du tracé. */
  subjectShare: 0.12,
  subjectEdge: 2,
  /** Objet entier : part de lui-même que le tracé doit tenir ; part du tracé qu'il doit remplir ; part de ce que le tracé
   * tient qu'il doit représenter. */
  wholeInside: 0.9,
  wholeShare: 0.2,
  wholeMain: 0.7,
  /** Un morceau de sujet bien plus petit que le principal (la main d'un passant) n'est pas éclairé. */
  subjectPiece: 0.15,
} as const;

function overlap(a: Uint8Array, b: Uint8Array): number {
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i += 1) {
    const p = a[i] > 127;
    const q = b[i] > 127;
    if (p && q) both += 1;
    if (p || q) either += 1;
  }
  return either > 0 ? both / either : 0;
}

/** Le tracé autour de son milieu, à peine plus petit ou plus grand, à peine déplacé. */
function nudged(loop: readonly Pt[], [sx, sy, dx, dy]: readonly number[]): Pt[] {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of loop) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const inside = (v: number) => Math.min(1, Math.max(0, v));
  return loop.map((p) => ({ x: inside(mx + (p.x - mx) * sx + dx), y: inside(my + (p.y - my) * sy + dy) }));
}

/** null : un tracé qui n'entoure rien. */
export function pieceContour(input: PieceInput): PieceContour | null {
  const steps = contourSteps(input);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Le même calcul, par étapes : le site rend la main à la page entre deux recherches. */
export function* contourSteps(input: PieceInput): Generator<undefined, PieceContour | null> {
  const { width: w, height: h, loop } = input;
  if (loop.length < 3) return null;
  const inside = fillPolygon(loop.map((p) => ({ x: p.x * w, y: p.y * h })), w, h);
  let area = 0;
  for (let i = 0; i < inside.length; i += 1) area += inside[i];
  if (area < 4) return null;
  const around = aroundSubject(input, inside, area);
  if (around?.level === "piece") return around;

  const shapes: Uint8Array[] = [];
  let center: Pt | null = null;
  for (const nudge of CONTOUR.nudges) {
    const found = findPiece({ ...input, loop: shapes.length === 0 ? loop : nudged(loop, nudge) });
    if (!found) return null;
    if (!found.confident || shapes.some((shape) => overlap(shape, found.mask) < CONTOUR.agree)) break;
    center ??= found.center;
    shapes.push(found.mask);
    yield;
  }
  if (center && shapes.length === CONTOUR.nudges.length) return { level: "piece", mask: shapes[0], window: null, center };
  return around ?? softly(inside, area, w, h);
}

const toShare = (p: Pt, w: number, h: number): Pt => ({ x: (p.x + 0.5) / w, y: (p.y + 0.5) / h });

/** L'intérieur du tracé, entier. */
function softly(inside: Uint8Array, area: number, w: number, h: number): PieceContour {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i += 1) mask[i] = inside[i] ? 255 : 0;
  return { level: "soft", mask, window: null, center: toShare(heart(inside, w, h, Math.sqrt(area / Math.PI) * 0.45), w, h) };
}

/** L'objet entier que le tracé entoure, ou le bord du sujet dans le tracé ; null : sujet inconnu, trop peu présent, ou sans
 * bord à cet endroit (des lunettes sur un visage). */
function aroundSubject(input: PieceInput, inside: Uint8Array, area: number): PieceContour | null {
  const { subject, width: w, height: h } = input;
  if (!subject || subject.length < w * h) return null;
  const radius = Math.sqrt(area / Math.PI);
  const grid = new Uint8Array(w * h);
  for (let i = 0; i < grid.length; i += 1) grid[i] = subject[i] > 127 ? 1 : 0;

  // Les morceaux du sujet que le tracé entoure vraiment
  const { label, sizes } = components(grid, 1, w, h);
  const held = new Float64Array(sizes.length);
  for (let i = 0; i < grid.length; i += 1) if (inside[i] && grid[i]) held[label[i]] += 1;
  let most = 0;
  for (const size of held) most = Math.max(most, size);
  if (most < area * CONTOUR.subjectShare) return null;

  // Un objet que le tracé tient tout entier : son contour est connu, rien à deviner.
  let whole = 0;
  let all = 0;
  const isWhole = held.map((size, id) => (size >= most * CONTOUR.subjectPiece && size >= sizes[id] * CONTOUR.wholeInside ? 1 : 0));
  for (let id = 1; id < held.length; id += 1) {
    all += held[id];
    if (isWhole[id]) whole += held[id];
  }
  if (whole >= area * CONTOUR.wholeShare && whole >= all * CONTOUR.wholeMain) {
    const mask = new Uint8Array(w * h);
    const shape = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i += 1) {
      if (!grid[i] || !isWhole[label[i]]) continue;
      mask[i] = subject[i];
      shape[i] = 1;
    }
    return { level: "piece", mask, window: null, center: toShare(heart(shape, w, h, radius * 0.45), w, h) };
  }

  // La lumière s'éteint en douceur au bord du tracé
  const out = distanceTo(inside, 1, w, h);
  const near = new Float32Array(w * h);
  for (let i = 0; i < near.length; i += 1) near[i] = out[i] <= radius * 0.06 ? 1 : 0;
  const soft = softBlur(near, w, h, Math.max(1, radius * 0.08));

  const mask = new Uint8Array(w * h);
  const window = new Uint8Array(w * h);
  const core = new Uint8Array(w * h);
  let edge = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      window[i] = Math.round(255 * Math.min(1, Math.max(0, soft[i])));
      if (!grid[i] || held[label[i]] < most * CONTOUR.subjectPiece) continue;
      mask[i] = subject[i];
      if (!inside[i]) continue;
      core[i] = 1;
      if ((x > 0 && !grid[i - 1]) || (x < w - 1 && !grid[i + 1]) || (y > 0 && !grid[i - w]) || (y < h - 1 && !grid[i + w])) edge += 1;
    }
  }
  if (edge < radius * CONTOUR.subjectEdge) return null;
  return { level: "subject", mask, window, center: toShare(heart(core, w, h, radius * 0.45), w, h) };
}
