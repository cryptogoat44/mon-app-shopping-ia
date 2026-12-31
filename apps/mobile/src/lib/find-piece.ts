// « Entourez la pièce » : du tracé du doigt au contour réel de la pièce (croquis n° 3, validé par le fondateur le
// 29 décembre 2026). Calcul pur, aucune bibliothèque, tout se passe sur l'appareil ; il ne sert qu'au dessin de la
// lumière : la zone cherchée reste le rectangle autour du tracé (lib/piece-trace.ts).
// Le site se sert de ce fichier (lib/piece-outline.web.ts). L'iPhone se sert du même calcul écrit en Swift, dix fois
// plus rapide que le JavaScript de l'app (modules/piece-outline/ios/PieceFinder.swift) : les deux changent ensemble.
//
// Principe (GrabCut allégé) :
//   1. on découpe autour du tracé et on réduit (TUNE.work px de grand côté) ;
//   2. loin dehors = fond certain ; dedans = pièce probable ;
//   3. deux palettes (mélanges gaussiens) apprises sur les couleurs groupées ;
//   4. coupe minimale (Boykov-Kolmogorov) sur une grille à 8 voisins, quelques passes ; deux ou trois
//      lectures de l'image, et une de plus si le trait passe sur la pièce : la mieux notée gagne ;
//   5. ménage (morceaux, trous), même coupe à une taille plus fine dans une bande autour du bord,
//      masque à la taille reçue ;
//   6. contrôle (taille, étendue, netteté du contour) : si c'est douteux, une forme douce qui suit le tracé.
//
// Entrée conseillée : la photo telle qu'affichée, environ 360 px de large (au-delà, plus lent sans gain).

export interface Pt {
  x: number;
  y: number;
}
export interface PieceInput {
  /** Pixels RGBA (ou RGB), ligne par ligne. */
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  /** Le tracé, en proportions de l'image (0 à 1). */
  loop: readonly Pt[];
  /** Le sujet de la photo (la personne, l'objet), s'il est connu : 0 à 255, même taille que l'image. La pièce y est
   * cherchée, jamais dehors. L'iPhone le donne à partir d'iOS 17 (Vision) ; le site ne l'a pas. */
  subject?: Uint8Array | null;
}
export interface PieceResult {
  /** 0 à 255, même taille que l'image reçue. */
  mask: Uint8Array;
  /** Faux : forme douce suivant le tracé (règle de secours). */
  confident: boolean;
  /** Où poser la pastille : toujours DANS la pièce, en proportions. */
  center: Pt;
}

/** Une façon de lire l'image. Aucune ne gagne partout : on en essaie deux ou trois et on garde celle dont le
 * contour tombe le mieux sur de vraies arêtes. */
export type Reading = {
  /** Poids du chemin le plus lisse depuis le dehors (voir heights). */
  path: number;
  /** La palette du dehors certain est gardée à toutes les passes, une couleur rare y pesant presque
   * autant qu'une couleur fréquente : la peau d'un bras vue dehors dit que la peau vue dedans n'est
   * pas la pièce. 1 : part normale ; sans valeur : pas de mémoire. */
  outShare?: number;
  /** Pareil pour la palette du fond, à chaque passe. */
  bgShare?: number;
};

/** Réglages. Distances en part du « rayon » du tracé (racine de surface / pi). */
export const TUNE = {
  /** Grand côté de la petite image où l'on cherche la pièce… */
  work: 128,
  /** … puis de celle où l'on pose le bord, dans une bande étroite (en petits pixels) autour de lui. */
  fine: 176,
  band: 2,
  /** Tracé normal : fond regardé autour, et de combien la pièce peut dépasser. */
  usual: { margin: 0.45, spill: 0.22 },
  /** Tracé trop serré (il passe SUR la pièce) : on regarde plus loin, la pièce peut dépasser davantage. */
  tight: { margin: 0.95, spill: 0.6 },
  /** Part du tracé posée sur la pièce à partir de laquelle on essaie aussi « serré ». */
  tightShare: 0.2,
  readings: [{ path: 0 }, { path: 3, outShare: 0.3 }, { path: 3 }] as Reading[],
  /** Accord entre deux lectures : au-delà, la forme est sûre ; et ce qu'un accord ajoute à la note. */
  sameShape: 0.95,
  agreeGain: 0.1,
  passes: 2,
  fgComps: 5,
  bgComps: 6,
  /** Force du lissage du bord, et ce qu'il en reste sur une arête franche. */
  smooth: 14,
  floor: 0.02,
  /** Variance ajoutée aux palettes (unités Lab au carré). */
  reg: 10,
  /** Au-delà, un pixel ne peut pas « crier » plus fort. */
  maxVote: 7,
  /** Chemin : écart de couleur sous lequel une marche ne coûte rien, et coût d'un pas. */
  wayNoise: 1.5,
  wayBase: 0.25,
  /** Part du cœur qui sert de hauteur de référence ; hauteur où le vote change de camp, et sa douceur. */
  wayTop: 0.6,
  wayMid: 0.4,
  waySoft: 0.35,
  /** Un dehors à motifs monte tout seul : sa hauteur ne prouve plus rien. */
  wayDoubt: 0.6,
  /** Ce que coûte, à la note, une pièce restée loin d'une partie du tracé. */
  farCost: 0.05,
  /** Netteté du contour (0 à 1) sous laquelle la forme n'est pas crue : secours. */
  clearRim: 0.87,
  /** Plus le contour est tortueux (longueur / racine de l'aire au-delà de `rimLong`), plus il doit être net. */
  rimLong: 6,
  rimTwist: 0.045,
  farFrom: 0.2,
  /** Et la part de la forme qu'on rejoint du dehors sans franchir d'arête (une épaule, un cou). */
  leakCost: 0.5,
  /** Avantage du milieu du tracé, et retenue près du trait. */
  placeIn: 0.8,
  placeEdge: 1.2,
};

const LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i += 1) {
  const v = i / 255;
  LINEAR[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const LAB_STEPS = 2048;
const LAB_F = new Float32Array(LAB_STEPS + 2);
for (let i = 0; i < LAB_STEPS + 2; i += 1) {
  const v = i / LAB_STEPS;
  LAB_F[i] = v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
}

// ---------------------------------------------------------------- palettes

/** Un mélange gaussien : par composante, log(poids) - 0,5 log|S|, moyenne (3), inverse de S (6). */
type Palette = { count: number; p: Float64Array };
const STRIDE = 10;
const LOG_NORM = -0.5 * 3 * Math.log(2 * Math.PI);
/** Couleur jamais vue : densité plancher (une petite part uniforme sur tout l'espace). */
const FLOOR = 0.02 / 1.2e6;

/** Couleurs groupées : n groupes, moyenne Lab de chacun. */
type Bins = { n: number; lab: Float32Array };

function fitPalette(bins: Bins, weight: Float32Array, wanted: number, reg: number, sharePower = 1): Palette {
  const { n, lab } = bins;
  const K = wanted;
  const mean = new Float64Array(K * 3);
  let total = 0;
  let m0 = 0;
  let m1 = 0;
  let m2 = 0;
  for (let i = 0; i < n; i += 1) {
    const w = weight[i];
    total += w;
    m0 += w * lab[i * 3];
    m1 += w * lab[i * 3 + 1];
    m2 += w * lab[i * 3 + 2];
  }
  if (total <= 0) return { count: 0, p: new Float64Array(0) };
  // Départ : du groupe le plus proche de la moyenne, puis à chaque fois le plus « mal servi ».
  const gap = new Float64Array(n).fill(Infinity);
  mean[0] = m0 / total;
  mean[1] = m1 / total;
  mean[2] = m2 / total;
  const owner = new Uint8Array(n);
  let count = 1;
  for (let k = 0; k < K; k += 1) {
    let best = -1;
    let bestScore = 1e-9;
    for (let i = 0; i < n; i += 1) {
      const w = weight[i];
      if (w <= 0) continue;
      const a = lab[i * 3] - mean[k * 3];
      const b = lab[i * 3 + 1] - mean[k * 3 + 1];
      const c = lab[i * 3 + 2] - mean[k * 3 + 2];
      const d = a * a + b * b + c * c;
      if (d < gap[i]) {
        gap[i] = d;
        owner[i] = k;
      }
      const score = w * gap[i];
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (k + 1 >= K || best < 0) break;
    count = k + 2;
    mean[(k + 1) * 3] = lab[best * 3];
    mean[(k + 1) * 3 + 1] = lab[best * 3 + 1];
    mean[(k + 1) * 3 + 2] = lab[best * 3 + 2];
  }
  const acc = new Float64Array(count * 4);
  for (let round = 0; round < 5; round += 1) {
    acc.fill(0);
    for (let i = 0; i < n; i += 1) {
      const w = weight[i];
      if (w <= 0) continue;
      const x = lab[i * 3];
      const y = lab[i * 3 + 1];
      const z = lab[i * 3 + 2];
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < count; k += 1) {
        const a = x - mean[k * 3];
        const b = y - mean[k * 3 + 1];
        const c = z - mean[k * 3 + 2];
        const d = a * a + b * b + c * c;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      owner[i] = best;
      const o = best * 4;
      acc[o] += w;
      acc[o + 1] += w * x;
      acc[o + 2] += w * y;
      acc[o + 3] += w * z;
    }
    for (let k = 0; k < count; k += 1) {
      const w = acc[k * 4];
      if (w <= 0) continue;
      mean[k * 3] = acc[k * 4 + 1] / w;
      mean[k * 3 + 1] = acc[k * 4 + 2] / w;
      mean[k * 3 + 2] = acc[k * 4 + 3] / w;
    }
  }
  const cov = new Float64Array(count * 6);
  for (let i = 0; i < n; i += 1) {
    const w = weight[i];
    if (w <= 0) continue;
    const k = owner[i];
    const a = lab[i * 3] - mean[k * 3];
    const b = lab[i * 3 + 1] - mean[k * 3 + 1];
    const c = lab[i * 3 + 2] - mean[k * 3 + 2];
    const o = k * 6;
    cov[o] += w * a * a;
    cov[o + 1] += w * a * b;
    cov[o + 2] += w * a * c;
    cov[o + 3] += w * b * b;
    cov[o + 4] += w * b * c;
    cov[o + 5] += w * c * c;
  }
  const p = new Float64Array(count * STRIDE);
  let kept = 0;
  for (let k = 0; k < count; k += 1) {
    const w = acc[k * 4];
    if (w <= total * 0.002) continue;
    const o = k * 6;
    const a = cov[o] / w + reg;
    const b = cov[o + 1] / w;
    const c = cov[o + 2] / w;
    const d = cov[o + 3] / w + reg;
    const e = cov[o + 4] / w;
    const f = cov[o + 5] / w + reg;
    const A = d * f - e * e;
    const B = c * e - b * f;
    const C = b * e - c * d;
    const det = a * A + b * B + c * C;
    if (!(det > 0)) continue;
    const q = kept * STRIDE;
    p[q] = sharePower * Math.log(w / total) - 0.5 * Math.log(det) + LOG_NORM;
    p[q + 1] = mean[k * 3];
    p[q + 2] = mean[k * 3 + 1];
    p[q + 3] = mean[k * 3 + 2];
    p[q + 4] = A / det;
    p[q + 5] = B / det;
    p[q + 6] = C / det;
    p[q + 7] = (a * f - c * c) / det;
    p[q + 8] = (b * c - a * e) / det;
    p[q + 9] = (a * d - b * b) / det;
    kept += 1;
  }
  return { count: kept, p };
}

/** log densité de chaque groupe de couleurs. */
function scorePalette(bins: Bins, palette: Palette, out: Float32Array): void {
  const { n, lab } = bins;
  const { count, p } = palette;
  for (let i = 0; i < n; i += 1) {
    const x = lab[i * 3];
    const y = lab[i * 3 + 1];
    const z = lab[i * 3 + 2];
    let sum = FLOOR;
    for (let k = 0; k < count; k += 1) {
      const q = k * STRIDE;
      const a = x - p[q + 1];
      const b = y - p[q + 2];
      const c = z - p[q + 3];
      const m = a * a * p[q + 4] + b * b * p[q + 7] + c * c * p[q + 9] + 2 * (a * b * p[q + 5] + a * c * p[q + 6] + b * c * p[q + 8]);
      const v = p[q] - 0.5 * m;
      if (v > -20) sum += Math.exp(v);
    }
    out[i] = Math.log(sum);
  }
}

// ---------------------------------------------------------------- coupe minimale

/** Les votes deviennent des entiers. */
const SCALE = 64;
const NONE = -1;
const TERMINAL = 8;
const ORPHAN = 9;
const FAR = 1 << 29;

/** Boykov-Kolmogorov sur une grille à 8 voisins, bordée d'un pixel mort.
 * `tr` : capacité vers la source (> 0) ou le puits (< 0). `cap[i*8+d]` : arc i vers i+off[d].
 * Rend 1 du côté de la source (la pièce). `tr` et `cap` sont modifiés. */
function minCut(N: number, off: Int32Array, open: Uint8Array, tr: Int32Array, cap: Int32Array): Uint8Array {
  const parent = new Int8Array(N).fill(NONE);
  const sink = new Uint8Array(N);
  const stamp = new Int32Array(N);
  const dist = new Int32Array(N);
  const next = new Int32Array(N).fill(-1);
  let first = -1;
  let last = -1;
  let time = 0;
  let size = 1;
  while (size < N + 2) size <<= 1;
  const wrap = size - 1;
  const orphans = new Int32Array(size);
  let head = 0;
  let tail = 0;

  const wake = (i: number) => {
    if (next[i] >= 0) return;
    if (last >= 0) next[last] = i;
    else first = i;
    last = i;
    next[i] = i;
  };

  for (let i = 0; i < N; i += 1) {
    if (!open[i] || tr[i] === 0) continue;
    sink[i] = tr[i] < 0 ? 1 : 0;
    parent[i] = TERMINAL;
    dist[i] = 1;
    wake(i);
  }

  let current = -1;
  for (;;) {
    let i = current;
    if (i >= 0) {
      next[i] = -1;
      if (parent[i] === NONE) i = -1;
    }
    if (i < 0) {
      for (;;) {
        i = first;
        if (i < 0) break;
        if (next[i] === i) {
          first = -1;
          last = -1;
        } else first = next[i];
        next[i] = -1;
        if (parent[i] !== NONE) break;
      }
      if (i < 0) break;
    }
    // Croissance
    let from = -1;
    let way = 0;
    const row = i * 8;
    if (sink[i] === 0) {
      for (let d = 0; d < 8; d += 1) {
        if (cap[row + d] <= 0) continue;
        const j = i + off[d];
        if (parent[j] === NONE) {
          sink[j] = 0;
          parent[j] = d ^ 1;
          stamp[j] = stamp[i];
          dist[j] = dist[i] + 1;
          wake(j);
        } else if (sink[j] === 1) {
          from = i;
          way = d;
          break;
        } else if (stamp[j] <= stamp[i] && dist[j] > dist[i]) {
          parent[j] = d ^ 1;
          stamp[j] = stamp[i];
          dist[j] = dist[i] + 1;
        }
      }
    } else {
      for (let d = 0; d < 8; d += 1) {
        const j = i + off[d];
        if (cap[j * 8 + (d ^ 1)] <= 0) continue;
        if (parent[j] === NONE) {
          sink[j] = 1;
          parent[j] = d ^ 1;
          stamp[j] = stamp[i];
          dist[j] = dist[i] + 1;
          wake(j);
        } else if (sink[j] === 0) {
          from = j;
          way = d ^ 1;
          break;
        } else if (stamp[j] <= stamp[i] && dist[j] > dist[i]) {
          parent[j] = d ^ 1;
          stamp[j] = stamp[i];
          dist[j] = dist[i] + 1;
        }
      }
    }
    time += 1;
    if (from < 0) {
      current = -1;
      continue;
    }
    next[i] = i;
    current = i;

    // Augmentation
    const to = from + off[way];
    let push = cap[from * 8 + way];
    let k = from;
    while (parent[k] !== TERMINAL) {
      const d = parent[k];
      const j = k + off[d];
      const c = cap[j * 8 + (d ^ 1)];
      if (c < push) push = c;
      k = j;
    }
    if (tr[k] < push) push = tr[k];
    k = to;
    while (parent[k] !== TERMINAL) {
      const d = parent[k];
      const c = cap[k * 8 + d];
      if (c < push) push = c;
      k += off[d];
    }
    if (-tr[k] < push) push = -tr[k];
    cap[from * 8 + way] -= push;
    cap[to * 8 + (way ^ 1)] += push;
    k = from;
    while (parent[k] !== TERMINAL) {
      const d = parent[k];
      const j = k + off[d];
      cap[k * 8 + d] += push;
      cap[j * 8 + (d ^ 1)] -= push;
      if (cap[j * 8 + (d ^ 1)] === 0) {
        parent[k] = ORPHAN;
        head = (head - 1) & wrap;
        orphans[head] = k;
      }
      k = j;
    }
    tr[k] -= push;
    if (tr[k] === 0) {
      parent[k] = ORPHAN;
      head = (head - 1) & wrap;
      orphans[head] = k;
    }
    k = to;
    while (parent[k] !== TERMINAL) {
      const d = parent[k];
      const j = k + off[d];
      cap[j * 8 + (d ^ 1)] += push;
      cap[k * 8 + d] -= push;
      if (cap[k * 8 + d] === 0) {
        parent[k] = ORPHAN;
        head = (head - 1) & wrap;
        orphans[head] = k;
      }
      k = j;
    }
    tr[k] += push;
    if (tr[k] === 0) {
      parent[k] = ORPHAN;
      head = (head - 1) & wrap;
      orphans[head] = k;
    }

    // Adoption
    while (head !== tail) {
      const o = orphans[head];
      head = (head + 1) & wrap;
      const side = sink[o];
      let bestDir = NONE;
      let bestDist = FAR;
      for (let d = 0; d < 8; d += 1) {
        const j0 = o + off[d];
        const c = side === 0 ? cap[j0 * 8 + (d ^ 1)] : cap[o * 8 + d];
        if (c <= 0 || sink[j0] !== side || parent[j0] === NONE) continue;
        let steps = 0;
        let j = j0;
        for (;;) {
          if (stamp[j] === time) {
            steps += dist[j];
            break;
          }
          const a = parent[j];
          steps += 1;
          if (a === TERMINAL) {
            stamp[j] = time;
            dist[j] = 1;
            break;
          }
          if (a === ORPHAN || a === NONE) {
            steps = FAR;
            break;
          }
          j += off[a];
        }
        if (steps >= FAR) continue;
        if (steps < bestDist) {
          bestDir = d;
          bestDist = steps;
        }
        j = j0;
        while (stamp[j] !== time) {
          stamp[j] = time;
          dist[j] = steps;
          steps -= 1;
          j += off[parent[j]];
        }
      }
      parent[o] = bestDir;
      if (bestDir !== NONE) {
        stamp[o] = time;
        dist[o] = bestDist + 1;
        continue;
      }
      for (let d = 0; d < 8; d += 1) {
        const j = o + off[d];
        const a = parent[j];
        if (a === NONE || sink[j] !== side) continue;
        const c = side === 0 ? cap[j * 8 + (d ^ 1)] : cap[o * 8 + d];
        if (c > 0) wake(j);
        if (a !== TERMINAL && a !== ORPHAN && j + off[a] === o) {
          parent[j] = ORPHAN;
          orphans[tail] = j;
          tail = (tail + 1) & wrap;
        }
      }
    }
  }
  const out = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) if (open[i] && parent[i] !== NONE && sink[i] === 0) out[i] = 1;
  return out;
}

// ---------------------------------------------------------------- formes

/** Remplit le polygone dans une grille ; points en pixels de la grille. Règle du nombre de tours : un
 * tour et demi, ou une boucle qui se recroise, reste plein (jamais de trou). */
export function fillPolygon(points: readonly Pt[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const n = points.length;
  const hits: { x: number; turn: number }[] = [];
  for (let y = 0; y < h; y += 1) {
    const cy = y + 0.5;
    hits.length = 0;
    for (let i = 0; i < n; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % n];
      if (a.y <= cy !== b.y <= cy) hits.push({ x: a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x), turn: b.y > a.y ? 1 : -1 });
    }
    hits.sort((p, q) => p.x - q.x);
    let turns = 0;
    for (let k = 0; k + 1 < hits.length; k += 1) {
      turns += hits[k].turn;
      if (turns === 0) continue;
      const from = Math.max(0, Math.ceil(hits[k].x - 0.5));
      const to = Math.min(w - 1, Math.floor(hits[k + 1].x - 0.5));
      for (let x = from; x <= to; x += 1) out[y * w + x] = 1;
    }
  }
  return out;
}

/** Distance (en pixels) au pixel le plus proche où `seed` vaut `value`. Le bord de l'image ne compte pas. */
export function distanceTo(seed: Uint8Array, value: number, w: number, h: number): Float32Array {
  const D = new Float32Array(w * h);
  const S = Math.SQRT2;
  for (let i = 0; i < D.length; i += 1) D[i] = seed[i] === value ? 0 : 1e6;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      let v = D[i];
      if (v === 0) continue;
      if (x > 0 && D[i - 1] + 1 < v) v = D[i - 1] + 1;
      if (y > 0) {
        if (D[i - w] + 1 < v) v = D[i - w] + 1;
        if (x > 0 && D[i - w - 1] + S < v) v = D[i - w - 1] + S;
        if (x < w - 1 && D[i - w + 1] + S < v) v = D[i - w + 1] + S;
      }
      D[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y -= 1) {
    for (let x = w - 1; x >= 0; x -= 1) {
      const i = y * w + x;
      let v = D[i];
      if (v === 0) continue;
      if (x < w - 1 && D[i + 1] + 1 < v) v = D[i + 1] + 1;
      if (y < h - 1) {
        if (D[i + w] + 1 < v) v = D[i + w] + 1;
        if (x < w - 1 && D[i + w + 1] + S < v) v = D[i + w + 1] + S;
        if (x > 0 && D[i + w - 1] + S < v) v = D[i + w - 1] + S;
      }
      D[i] = v;
    }
  }
  return D;
}

/** Morceaux d'un seul tenant (4 voisins) où `grid` vaut `value`. */
export function components(grid: Uint8Array, value: number, w: number, h: number): { label: Int32Array; sizes: number[] } {
  const label = new Int32Array(w * h);
  const sizes = [0];
  const stack = new Int32Array(w * h);
  for (let s = 0; s < grid.length; s += 1) {
    if (grid[s] !== value || label[s]) continue;
    const id = sizes.length;
    let top = 0;
    let size = 0;
    stack[top++] = s;
    label[s] = id;
    while (top > 0) {
      const i = stack[--top];
      size += 1;
      const x = i % w;
      if (x > 0 && !label[i - 1] && grid[i - 1] === value) {
        label[i - 1] = id;
        stack[top++] = i - 1;
      }
      if (x < w - 1 && !label[i + 1] && grid[i + 1] === value) {
        label[i + 1] = id;
        stack[top++] = i + 1;
      }
      if (i >= w && !label[i - w] && grid[i - w] === value) {
        label[i - w] = id;
        stack[top++] = i - w;
      }
      if (i + w < grid.length && !label[i + w] && grid[i + w] === value) {
        label[i + w] = id;
        stack[top++] = i + w;
      }
    }
    sizes.push(size);
  }
  return { label, sizes };
}

/** Moyenne glissante (carré de côté 2r+1), bords compris, en place via un tampon. */
function boxBlur(src: Float32Array, w: number, h: number, r: number, tmp: Float32Array): void {
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let sum = 0;
    let n = 0;
    for (let x = 0; x < Math.min(r, w); x += 1) {
      sum += src[row + x];
      n += 1;
    }
    for (let x = 0; x < w; x += 1) {
      if (x + r < w) {
        sum += src[row + x + r];
        n += 1;
      }
      if (x - r - 1 >= 0) {
        sum -= src[row + x - r - 1];
        n -= 1;
      }
      tmp[row + x] = sum / n;
    }
  }
  for (let x = 0; x < w; x += 1) {
    let sum = 0;
    let n = 0;
    for (let y = 0; y < Math.min(r, h); y += 1) {
      sum += tmp[y * w + x];
      n += 1;
    }
    for (let y = 0; y < h; y += 1) {
      if (y + r < h) {
        sum += tmp[(y + r) * w + x];
        n += 1;
      }
      if (y - r - 1 >= 0) {
        sum -= tmp[(y - r - 1) * w + x];
        n -= 1;
      }
      src[y * w + x] = sum / n;
    }
  }
}

/** Lissage léger (1 2 1 dans les deux sens) : arrondit les marches sans effacer une anse. */
function softened(cut: Uint8Array, w: number, h: number): Float32Array {
  const N = w * h;
  const tmp = new Float32Array(N);
  const out = new Float32Array(N);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      tmp[i] = (cut[i] * 2 + cut[x > 0 ? i - 1 : i] + cut[x < w - 1 ? i + 1 : i]) / 4;
    }
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      out[i] = (tmp[i] * 2 + tmp[y > 0 ? i - w : i] + tmp[y < h - 1 ? i + w : i]) / 4;
    }
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- contour


/** Une image de travail : la découpe réduite autour du tracé. */
type Frame = { w: number; h: number; sx: number; sy: number; cx0: number; cy0: number; cw: number; ch: number };
type Sides = { near: Float32Array; fg: Float32Array[]; bg: Float32Array[] };
/** Tout ce qui ne dépend pas de la façon de lire. */
type Scene = {
  f: Frame;
  isTight: boolean;
  spill: number;
  bins: Bins;
  binOf: Int32Array;
  rgb: Uint8Array;
  lab: Float32Array;
  inside: Uint8Array;
  inD: Float32Array;
  depth: Float32Array;
  radius: number;
  loopArea: number;
  loopW: number;
  loopH: number;
  /** Pixel franc (1) ou mélange de deux matières (vers 0). */
  pure: Float32Array;
  high: Float32Array;
  open: Uint8Array;
  links8: Int32Array;
  toBg: Int32Array;
  cap: Int32Array;
  tr: Int32Array;
  /** Part du tracé posée sur la pièce. */
  onPiece: number;
  fiable: number;
  /** Le sujet, à la taille de la petite image ; null : inconnu. */
  subject: Uint8Array | null;
};
type Found = { scene: Scene; cut: Uint8Array; fg: Palette; bg: Palette; out: Palette | null; lean: Float32Array; sure: boolean; score: number };

/** null : un tracé qui n'entoure rien (l'app le refuse avant). */
export function findPiece(input: PieceInput): PieceResult | null {
  if (input.loop.length < 3) return null;
  const usual = prepare(input, false);
  let best = pick(usual);
  // Tracé (en partie) posé sur la pièce : un second essai regarde plus loin que le trait.
  if (usual.onPiece > TUNE.tightShare) {
    const wider = pick(prepare(input, true));
    if (wider.sure && (!best.sure || wider.score > best.score + 0.02)) best = wider;
    else if (usual.onPiece > 0.55 && best.sure) best = { ...best, sure: false };
  }
  if (best.scene.loopArea < 4) return null;
  return finish(input, best);
}

/** Les lectures, et la meilleure : celle qui passe le contrôle, au contour net, proche du tracé, et
 * d'accord avec les autres. Deux premières lectures d'accord : inutile d'en essayer d'autres. */
function pick(scene: Scene): Found {
  const found: Found[] = [];
  const agree: number[][] = [];
  for (const reading of TUNE.readings) {
    if (found.length === 2 && agree[0][1] > TUNE.sameShape && (found[0].sure || found[1].sure)) break;
    const one = solve(scene, reading);
    found.push(one);
    agree.push(found.map((other) => overlap(one.cut, other.cut)));
    agree.forEach((row, k) => (row[found.length - 1] = agree[found.length - 1][k]));
  }
  let best = found[0];
  let bestScore = -Infinity;
  found.forEach((one, k) => {
    let common = 0;
    for (let m = 0; m < found.length; m += 1) if (m !== k) common += agree[k][m];
    const score = one.score + (found.length > 1 ? (TUNE.agreeGain * common) / (found.length - 1) : 0) + (one.sure ? 10 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = one;
    }
  });
  return best;
}

/** Part commune de deux formes (1 : identiques). */
function overlap(a: Uint8Array, b: Uint8Array): number {
  let both = 0;
  let any = 0;
  for (let i = 0; i < a.length; i += 1) {
    both += a[i] & b[i];
    any += a[i] | b[i];
  }
  return any ? both / any : 1;
}

/** Pixel pris entre deux matières : sa couleur est un mélange, elle ne prouve rien (0,15 à 1). */
function pureness(lab: Float32Array, w: number, h: number, band?: Uint8Array): Float32Array {
  const N = w * h;
  const pure = new Float32Array(N).fill(1);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      if (band && !band[i]) continue;
      let worst = 0;
      for (let d = 0; d < 2; d += 1) {
        const jump = d === 0 ? 1 : w;
        const p = (i - jump) * 3;
        const q = (i + jump) * 3;
        const a = lab[p] - lab[q];
        const b = lab[p + 1] - lab[q + 1];
        const c = lab[p + 2] - lab[q + 2];
        const whole = a * a + b * b + c * c;
        // Vraiment entre les deux : ni plus près de l'un que de l'autre
        if (whole <= 300 || whole <= worst) continue;
        const o = i * 3;
        const less = Math.min(square(lab, p, o), square(lab, q, o));
        if (less > whole * 0.04) worst = whole;
      }
      if (worst > 0) pure[i] = Math.max(0.15, Math.exp(-(worst - 300) / 900));
    }
  }
  return pure;
}

const square = (lab: Float32Array, p: number, q: number) => {
  const a = lab[p] - lab[q];
  const b = lab[p + 1] - lab[q + 1];
  const c = lab[p + 2] - lab[q + 2];
  return a * a + b * b + c * c;
};

type Shrunk = { rgb: Uint8Array; lab: Float32Array; binOf: Int32Array; bins: Bins };

/** Le sujet, à la taille du cadre de travail. */
function subjectAt(input: PieceInput, f: Frame): Uint8Array | null {
  const { subject, width, height } = input;
  if (!subject || subject.length < width * height) return null;
  const small = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y += 1) {
    const row = Math.min(height - 1, (f.cy0 + (y + 0.5) * f.sy) | 0) * width;
    for (let x = 0; x < f.w; x += 1) small[y * f.w + x] = subject[row + Math.min(width - 1, (f.cx0 + (x + 0.5) * f.sx) | 0)] > 127 ? 1 : 0;
  }
  return small;
}

/** La découpe, réduite à la taille du cadre de travail. */
function shrink(input: PieceInput, f: Frame): Shrunk {
  const { data, width, height } = input;
  const { w, h, sx, sy, cx0, cy0 } = f;
  const channels = Math.round(data.length / (width * height)) === 3 ? 3 : 4;
  const N = w * h;
  // Réduction par moyenne, puis Lab et groupes de couleurs (5 bits par canal)
  const rgb = new Uint8Array(N * 3);
  const lab = new Float32Array(N * 3);
  const binOf = new Int32Array(N);
  const slot = new Int32Array(32768).fill(-1);
  const binLab: number[] = [];
  const binSize: number[] = [];
  for (let y = 0; y < h; y += 1) {
    const ya = cy0 + Math.floor(y * sy);
    const yb = Math.max(ya + 1, cy0 + Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x += 1) {
      const xa = cx0 + Math.floor(x * sx);
      const xb = Math.max(xa + 1, cx0 + Math.floor((x + 1) * sx));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let v = ya; v < yb; v += 1) {
        let o = (v * width + xa) * channels;
        for (let u = xa; u < xb; u += 1) {
          r += data[o];
          g += data[o + 1];
          b += data[o + 2];
          n += 1;
          o += channels;
        }
      }
      r = (r / n) | 0;
      g = (g / n) | 0;
      b = (b / n) | 0;
      const lr = LINEAR[r];
      const lg = LINEAR[g];
      const lb = LINEAR[b];
      const fx = LAB_F[((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) * (LAB_STEPS / 0.95047)) | 0];
      const fy = LAB_F[((0.2126 * lr + 0.7152 * lg + 0.0722 * lb) * LAB_STEPS) | 0];
      const fz = LAB_F[((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) * (LAB_STEPS / 1.08883)) | 0];
      const i = y * w + x;
      const L = 116 * fy - 16;
      const A = 500 * (fx - fy);
      const B = 200 * (fy - fz);
      rgb[i * 3] = r;
      rgb[i * 3 + 1] = g;
      rgb[i * 3 + 2] = b;
      lab[i * 3] = L;
      lab[i * 3 + 1] = A;
      lab[i * 3 + 2] = B;
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let s = slot[key];
      if (s < 0) {
        s = binSize.length;
        slot[key] = s;
        binSize.push(0);
        binLab.push(0, 0, 0);
      }
      binSize[s] += 1;
      binLab[s * 3] += L;
      binLab[s * 3 + 1] += A;
      binLab[s * 3 + 2] += B;
      binOf[i] = s;
    }
  }
  const nb = binSize.length;
  const bins: Bins = { n: nb, lab: new Float32Array(nb * 3) };
  for (let s = 0; s < nb; s += 1) for (let c = 0; c < 3; c += 1) bins.lab[s * 3 + c] = binLab[s * 3 + c] / binSize[s];
  return { rgb, lab, binOf, bins };
}

function prepare(input: PieceInput, isTight: boolean): Scene {
  const { width, height, loop } = input;
  const { margin, spill } = isTight ? TUNE.tight : TUNE.usual;

  // Cadre de travail
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  for (const p of loop) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const loopW = Math.max(1, (x1 - x0) * width);
  const loopH = Math.max(1, (y1 - y0) * height);
  const pad = Math.max(4, (margin * Math.sqrt(loopW * loopH)) / 2 + 2);
  const cx0 = clamp(Math.floor(x0 * width - pad), 0, width - 1);
  const cy0 = clamp(Math.floor(y0 * height - pad), 0, height - 1);
  const cx1 = clamp(Math.ceil(x1 * width + pad), cx0 + 1, width);
  const cy1 = clamp(Math.ceil(y1 * height + pad), cy0 + 1, height);
  const cw = cx1 - cx0;
  const ch = cy1 - cy0;
  const scale = Math.min(1, TUNE.work / Math.max(cw, ch));
  const w = Math.max(8, Math.round(cw * scale));
  const h = Math.max(8, Math.round(ch * scale));
  const N = w * h;
  const sx = cw / w;
  const sy = ch / h;
  const f: Frame = { w, h, sx, sy, cx0, cy0, cw, ch };

  const { rgb, lab, binOf, bins } = shrink(input, f);
  const nb = bins.n;

  // Le tracé dans la petite image, et la distance signée (> 0 dedans), en « rayons »
  const poly = loop.map((p) => ({ x: (p.x * width - cx0) / sx, y: (p.y * height - cy0) / sy }));
  const inside = fillPolygon(poly, w, h);
  let loopArea = 0;
  for (let i = 0; i < N; i += 1) loopArea += inside[i];
  const radius = Math.max(3, Math.sqrt(loopArea / Math.PI));
  const inD = distanceTo(inside, 0, w, h);
  const outD = distanceTo(inside, 1, w, h);
  const depth = new Float32Array(N);
  for (let i = 0; i < N; i += 1) depth[i] = (inside[i] ? Math.min(inD[i], radius * 2) : -outD[i]) / radius;

  // Écarts de couleur entre voisins : à droite, en bas, et les deux diagonales du bas
  const gap = [new Float32Array(N), new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  const stepX = [1, 0, 1, -1];
  const stepY = [0, 1, 1, 1];
  let sum = 0;
  let links = 0;
  for (let d = 0; d < 4; d += 1) {
    const G = gap[d];
    const jump = stepY[d] * w + stepX[d];
    for (let y = 0; y < h - stepY[d]; y += 1) {
      const from = stepX[d] < 0 ? 1 : 0;
      const to = stepX[d] > 0 ? w - 1 : w;
      for (let x = from; x < to; x += 1) {
        const i = y * w + x;
        const p = i * 3;
        const q = (i + jump) * 3;
        const a = lab[p] - lab[q];
        const b = lab[p + 1] - lab[q + 1];
        const c = lab[p + 2] - lab[q + 2];
        const e = a * a + b * b + c * c;
        G[i] = e;
        if (d < 2) {
          sum += e < 400 ? e : 400;
          links += 1;
        }
      }
    }
  }
  const beta = 1 / (2 * Math.max(3, sum / links));

  // Le tracé passe-t-il sur la pièce ? On compare le bord du tracé au cœur et au lointain.
  let onPiece = 0;
  if (!isTight) {
    const core = new Float32Array(nb);
    const far = new Float32Array(nb);
    for (let i = 0; i < N; i += 1) {
      if (depth[i] > 0.4) core[binOf[i]] += 1;
      else if (depth[i] < -0.3) far[binOf[i]] += 1;
    }
    const inCore = new Float32Array(nb);
    const inFar = new Float32Array(nb);
    scorePalette(bins, fitPalette(bins, core, 4, TUNE.reg), inCore);
    scorePalette(bins, fitPalette(bins, far, 4, TUNE.reg), inFar);
    let ring = 0;
    let on = 0;
    for (let i = 0; i < N; i += 1) {
      if (depth[i] < -0.16 || depth[i] > 0) continue;
      ring += 1;
      if (inCore[binOf[i]] - inFar[binOf[i]] > 2) on += 1;
    }
    onPiece = ring > 0 ? on / ring : 0;
  }

  const pure = pureness(lab, w, h);
  const { high, fiable } = heights(depth, spill, gap, w, h);

  // Arcs entre voisins : forts où l'image est lisse, faibles sur une vraie arête
  const W = w + 2;
  const M = W * (h + 2);
  const off = Int32Array.from([1, -1, W, -W, W + 1, -W - 1, W - 1, -W + 1]);
  const open = new Uint8Array(M);
  const subject = subjectAt(input, f);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (depth[i] > -spill && (!subject || subject[i])) open[(y + 1) * W + x + 1] = 1;
    }
  }
  const links8 = new Int32Array(M * 8);
  const toBg = new Int32Array(M);
  for (let d = 0; d < 4; d += 1) {
    const G = gap[d];
    const force = SCALE * TUNE.smooth * (d < 2 ? 1 : 0.7071);
    for (let y = 0; y < h - stepY[d]; y += 1) {
      const from = stepX[d] < 0 ? 1 : 0;
      const to = stepX[d] > 0 ? w - 1 : w;
      for (let x = from; x < to; x += 1) {
        const k = (y + 1) * W + x + 1;
        const k2 = k + off[d * 2];
        if (!open[k] && !open[k2]) continue;
        const v = Math.round(force * (TUNE.floor + Math.exp(-beta * G[y * w + x])));
        if (open[k] && open[k2]) {
          links8[k * 8 + d * 2] = v;
          links8[k2 * 8 + d * 2 + 1] = v;
        } else if (open[k]) toBg[k] += v;
        else toBg[k2] += v;
      }
    }
  }

  return {
    f,
    isTight,
    spill,
    bins,
    binOf,
    rgb,
    lab,
    inside,
    inD,
    depth,
    radius,
    loopArea,
    loopW: loopW / sx,
    loopH: loopH / sy,
    pure,
    high,
    open,
    links8,
    toBg,
    cap: new Int32Array(M * 8),
    tr: new Int32Array(M),
    onPiece,
    fiable,
    subject,
  };
}

/** Une lecture : palettes, coupes, ménage, contrôle. */
function solve(scene: Scene, reading: Reading): Found {
  const { f, isTight, spill, bins, binOf, lab, inside, depth, radius, loopArea, loopW, loopH, pure, high, open, links8, toBg, cap, tr, subject } = scene;
  const { w, h } = f;
  const N = w * h;
  const W = w + 2;
  const M = W * (h + 2);
  const off = Int32Array.from([1, -1, W, -W, W + 1, -W - 1, W - 1, -W + 1]);
  const nb = bins.n;

  // Palettes de départ : le dehors, et ce qui, dedans, ne lui ressemble pas
  const bgW = new Float32Array(nb);
  const fgW = new Float32Array(nb);
  const outW = new Float32Array(nb);
  const logB = new Float32Array(nb);
  const logF = new Float32Array(nb);
  const logOut = new Float32Array(nb);
  for (let i = 0; i < N; i += 1) {
    const d = depth[i];
    if (d >= 0.12) continue;
    const s = binOf[i];
    if (isTight) {
      if (d < -0.45) bgW[s] += pure[i];
      else if (d < -0.2) bgW[s] += 0.15 * pure[i];
    } else if (d < 0) bgW[s] += (d < -spill * 0.5 ? 1 : 0.5) * pure[i];
    else bgW[s] += 0.25 * pure[i];
    if (d < (isTight ? -0.45 : 0)) outW[s] += pure[i];
  }
  const bgShare = reading.bgShare ?? 1;
  const out = reading.outShare === undefined ? null : fitPalette(bins, outW, TUNE.bgComps, TUNE.reg, reading.outShare);
  if (out) scorePalette(bins, out, logOut);
  let bg: Palette;
  const readBg = () => {
    bg = fitPalette(bins, bgW, TUNE.bgComps, TUNE.reg, bgShare);
    scorePalette(bins, bg, logB);
    if (out) for (let s = 0; s < nb; s += 1) if (logOut[s] > logB[s]) logB[s] = logOut[s];
  };
  readBg();
  for (let i = 0; i < N; i += 1) {
    const d = depth[i];
    if (d <= 0.06 || (subject && !subject[i])) continue;
    const strange = 1 / (1 + Math.exp((logB[binOf[i]] + 11.5) * 1.2));
    fgW[binOf[i]] += smoothstep(0.03, 0.45, d) * (0.04 + strange) * pure[i] * (reading.path > 0 ? 0.05 + smoothstep(-1, 0.6, high[i]) : 1);
  }
  let fg = fitPalette(bins, fgW, TUNE.fgComps, TUNE.reg);
  scorePalette(bins, fg, logF);

  // Passes
  const cut = new Uint8Array(N);
  const votes = new Float32Array(N);
  const lean = new Float32Array(N);
  for (let pass = 0; pass < TUNE.passes; pass += 1) {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const k = (y + 1) * W + x + 1;
        if (!open[k]) continue;
        const i = y * w + x;
        const s = binOf[i];
        const d = depth[i];
        let place: number;
        if (isTight) place = d < 0 ? 0.4 + (d / spill) * 2.4 : 0.4 + 1.4 * smoothstep(0, 0.3, d);
        else place = d < 0 ? -TUNE.placeEdge + (d / spill) * 4 : -TUNE.placeEdge + (TUNE.placeEdge + TUNE.placeIn) * smoothstep(0, 0.5, d);
        const vote = (clamp(logF[s] - logB[s], -TUNE.maxVote, TUNE.maxVote) + reading.path * high[i]) * pure[i] + (place > 0 ? place * pure[i] : place);
        votes[i] = vote;
        lean[i] = place + reading.path * high[i];
        tr[k] = Math.round(SCALE * vote) - toBg[k];
      }
    }
    cap.set(links8);
    const side = minCut(M, off, open, tr, cap);
    let count = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const v = side[(y + 1) * W + x + 1];
        cut[y * w + x] = v;
        count += v;
      }
    }
    if (count < 20 || pass + 1 === TUNE.passes) break;
    fgW.fill(0);
    bgW.fill(0);
    for (let i = 0; i < N; i += 1) {
      if (cut[i]) fgW[binOf[i]] += pure[i];
      else bgW[binOf[i]] += pure[i];
    }
    fg = fitPalette(bins, fgW, TUNE.fgComps, TUNE.reg);
    scorePalette(bins, fg, logF);
    readBg();
  }

  tidy(cut, votes, w, h);

  // Contrôle : taille, étendue, et netteté du contour (écart de couleur de part et d'autre)
  let area = 0;
  let kept = 0;
  let leak = 0;
  let bx0 = w;
  let by0 = h;
  let bx1 = -1;
  let by1 = -1;
  let rim = 0;
  let sharp = 0;
  let clear = 0;
  let limit = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!cut[i]) continue;
      area += 1;
      if (high[i] < -0.3 && depth[i] > 0) leak += 1;
      kept += inside[i];
      if (x < bx0) bx0 = x;
      if (x > bx1) bx1 = x;
      if (y < by0) by0 = y;
      if (y > by1) by1 = y;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      for (let d = 0; d < 4; d += 1) {
        const jump = d === 0 ? 1 : d === 1 ? -1 : d === 2 ? w : -w;
        if (cut[i + jump]) continue;
        const p = (i - jump) * 3;
        const q = (i + 2 * jump) * 3;
        const a = lab[p] - lab[q];
        const b = lab[p + 1] - lab[q + 1];
        const c = lab[p + 2] - lab[q + 2];
        const e = Math.sqrt(a * a + b * b + c * c);
        rim += 1;
        sharp += Math.min(1, e / 20);
        if (e > 9) clear += 1;
        if (depth[i] < -spill + 2.5 / radius) limit += 1;
      }
    }
  }
  const share = area / Math.max(1, loopArea);
  const spanX = (bx1 - bx0 + 1) / loopW;
  const spanY = (by1 - by0 + 1) / loopH;
  // La pièce doit approcher le tracé de partout : on n'entoure pas du vide d'un seul côté.
  const toPiece = distanceTo(cut, 1, w, h);
  const gaps: number[] = [];
  for (let i = 0; i < N; i += 1) if (inside[i] && depth[i] * radius < 1.5) gaps.push(Math.min(9, toPiece[i] / radius));
  gaps.sort((a, b) => a - b);
  const far = gaps.length ? gaps[Math.floor(gaps.length * 0.9)] : 0;
  const near = gaps.length ? gaps[Math.floor(gaps.length * 0.1)] : 0;
  const score = (rim ? sharp / rim : 0) - TUNE.farCost * Math.max(0, far - TUNE.farFrom) - TUNE.leakCost * (leak / Math.max(1, area));
  const net = rim ? clear / rim : 0;
  const stuck = rim ? limit / rim : 0;
  const cover = kept / Math.max(1, loopArea);
  // Ce qui rend le contour douteux, dans l'ordre : trop petit ou trop grand pour le tracé, il ne le remplit pas, son bord
  // ne suit aucune arête, il n'est que d'un côté, il déborde, ou un tracé serré est mal rempli.
  const sure =
    share >= 0.14 &&
    share <= (isTight ? 2.4 : 1.35) &&
    Math.min(spanX, spanY) >= 0.4 &&
    (share >= 0.25 || Math.min(spanX, spanY) >= 0.6) &&
    sharp / Math.max(1, rim) >= TUNE.clearRim + TUNE.rimTwist * Math.max(0, rim / Math.sqrt(area) - TUNE.rimLong) &&
    (far <= 0.6 || near >= 0.3) &&
    stuck <= 0.12 &&
    (!isTight || cover >= 0.85);
  return { scene, cut, fg, bg: bg!, out, lean, sure, score };
}

/** Ménage : la grande pièce (et sa jumelle : boucles d'oreilles, chaussures) ; un trou n'est bouché
 * que s'il est minuscule, ou petit et sans vraie couleur de fond. */
function tidy(cut: Uint8Array, votes: Float32Array | null, w: number, h: number): void {
  const N = w * h;
  const { label, sizes } = components(cut, 1, w, h);
  const big = Math.max(0, ...sizes);
  for (let i = 0; i < N; i += 1) if (cut[i] && sizes[label[i]] < big * 0.2) cut[i] = 0;
  const holes = components(cut, 0, w, h);
  const edge = new Uint8Array(holes.sizes.length);
  const mood = new Float32Array(holes.sizes.length);
  for (let x = 0; x < w; x += 1) {
    edge[holes.label[x]] = 1;
    edge[holes.label[(h - 1) * w + x]] = 1;
  }
  for (let y = 0; y < h; y += 1) {
    edge[holes.label[y * w]] = 1;
    edge[holes.label[y * w + w - 1]] = 1;
  }
  for (let i = 0; i < N; i += 1) if (votes && !cut[i]) mood[holes.label[i]] += votes[i];
  for (let i = 0; i < N; i += 1) {
    const id = holes.label[i];
    if (cut[i] || edge[id]) continue;
    const size = holes.sizes[id];
    if (size < Math.max(8, big * 0.004) || (votes && size < big * 0.03 && mood[id] / size > -2)) cut[i] = 1;
  }
}

/** Le bord, posé à une taille plus fine : même coupe, mais seulement dans une bande autour du
 * premier contour ; le reste est acquis. */
function sharpen(input: PieceInput, found: Found): { f: Frame; cut: Uint8Array } {
  const { scene, fg, bg, out, lean } = found;
  const c = scene.f;
  const scale = Math.min(1, TUNE.fine / Math.max(c.cw, c.ch));
  const w = Math.max(8, Math.round(c.cw * scale));
  const h = Math.max(8, Math.round(c.ch * scale));
  if (w <= c.w || h <= c.h) return { f: c, cut: found.cut };
  const f: Frame = { ...c, w, h, sx: c.cw / w, sy: c.ch / h };
  const N = w * h;
  const { lab, binOf, bins } = shrink(input, f);
  const toOut = distanceTo(found.cut, 0, c.w, c.h);
  const toIn = distanceTo(found.cut, 1, c.w, c.h);
  const cut = new Uint8Array(N);
  const band = new Uint8Array(N);
  const from = new Int32Array(N);
  const reach = TUNE.band + 0.5;
  const subject = subjectAt(input, f);
  for (let y = 0; y < h; y += 1) {
    const row = Math.min(c.h - 1, (((y + 0.5) * c.h) / h) | 0) * c.w;
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const k = row + Math.min(c.w - 1, (((x + 0.5) * c.w) / w) | 0);
      from[i] = k;
      if (subject && !subject[i]) continue;
      if (toOut[k] > reach) cut[i] = 1;
      else if (toIn[k] <= reach) band[i] = 1;
    }
  }
  // Seules les couleurs de la bande sont notées
  const nb = bins.n;
  const used = new Uint8Array(nb);
  for (let i = 0; i < N; i += 1) if (band[i]) used[binOf[i]] = 1;
  const slot = new Int32Array(nb);
  let count = 0;
  for (let s = 0; s < nb; s += 1) if (used[s]) slot[s] = count++;
  const few: Bins = { n: count, lab: new Float32Array(count * 3) };
  for (let s = 0; s < nb; s += 1) if (used[s]) few.lab.set(bins.lab.subarray(s * 3, s * 3 + 3), slot[s] * 3);
  const logF = new Float32Array(count);
  const logB = new Float32Array(count);
  scorePalette(few, fg, logF);
  scorePalette(few, bg, logB);
  if (out) {
    const logOut = new Float32Array(count);
    scorePalette(few, out, logOut);
    for (let s = 0; s < count; s += 1) if (logOut[s] > logB[s]) logB[s] = logOut[s];
  }
  const pure = pureness(lab, w, h, band);

  const W = w + 2;
  const M = W * (h + 2);
  const off = Int32Array.from([1, -1, W, -W, W + 1, -W - 1, W - 1, -W + 1]);
  const open = new Uint8Array(M);
  const tr = new Int32Array(M);
  const cap = new Int32Array(M * 8);
  let sum = 0;
  let links = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!band[i]) continue;
      open[(y + 1) * W + x + 1] = 1;
      if (x < w - 1) {
        sum += Math.min(400, square(lab, i * 3, i * 3 + 3));
        links += 1;
      }
      if (y < h - 1) {
        sum += Math.min(400, square(lab, i * 3, (i + w) * 3));
        links += 1;
      }
    }
  }
  const beta = 1 / (2 * Math.max(3, sum / Math.max(1, links)));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!band[i]) continue;
      const k = (y + 1) * W + x + 1;
      const s = slot[binOf[i]];
      const bias = lean[from[i]];
      const color = clamp(logF[s] - logB[s], -TUNE.maxVote, TUNE.maxVote) * pure[i];
      let t = SCALE * (color + (bias > 0 ? bias * pure[i] : bias));
      for (let d = 0; d < 8; d += 1) {
        const nx = x + (d === 0 || d === 4 || d === 7 ? 1 : d === 1 || d === 5 || d === 6 ? -1 : 0);
        const ny = y + (d === 2 || d === 4 || d === 6 ? 1 : d === 3 || d === 5 || d === 7 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        const both = band[j] === 1;
        if (both && (d & 1) === 1) continue;
        const v = Math.round(SCALE * TUNE.smooth * (d < 4 ? 1 : 0.7071) * (TUNE.floor + Math.exp(-beta * square(lab, i * 3, j * 3))));
        if (both) {
          cap[k * 8 + d] = v;
          cap[(k + off[d]) * 8 + d + 1] = v;
        } else t += cut[j] ? v : -v;
      }
      tr[k] = Math.round(t);
    }
  }
  const side = minCut(M, off, open, tr, cap);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (band[y * w + x]) cut[y * w + x] = side[(y + 1) * W + x + 1];
  tidy(cut, null, w, h);
  return { f, cut };
}

/** La « hauteur » de chaque point : ce qu'il faut franchir d'arêtes pour y venir du dehors, par le
 * chemin le plus lisse. Un bras, un cou qui sortent du tracé se rejoignent sans rien franchir :
 * hauteur presque nulle, même au milieu du tracé. 1 = la hauteur du cœur de la pièce. */
function heights(depth: Float32Array, spill: number, gap: Float32Array[], w: number, h: number): { high: Float32Array; fiable: number } {
  const N = w * h;
  const cost = gap.map((G, d) => {
    const C = new Float32Array(N);
    const base = TUNE.wayBase * (d < 2 ? 1 : 1.414);
    for (let i = 0; i < N; i += 1) C[i] = base + Math.max(0, Math.sqrt(G[i]) - TUNE.wayNoise);
    return C;
  });
  const climb = new Float32Array(N);
  for (let i = 0; i < N; i += 1) climb[i] = depth[i] < -spill * 0.5 ? 0 : 1e6;
  spread(climb, cost, w, h);
  const core: number[] = [];
  for (let i = 0; i < N; i += 1) if (depth[i] > 0.3) core.push(climb[i]);
  core.sort((a, b) => a - b);
  const top = core.length ? Math.max(6, core[Math.floor(core.length * TUNE.wayTop)]) : 6;
  // Un fond à motifs fait monter le chemin à lui seul : ce qui est monté entre le dehors et le
  // tracé dit de combien il monterait encore jusqu'au cœur.
  const rim: number[] = [];
  for (let i = 0; i < N; i += 1) if (depth[i] <= 0 && depth[i] > -0.05) rim.push(climb[i]);
  rim.sort((a, b) => a - b);
  const slope = rim.length ? rim[rim.length >> 1] / (spill * 0.5) : 0;
  const trust = clamp(1.25 - (TUNE.wayDoubt * slope) / top, 0, 1);
  for (let i = 0; i < N; i += 1) {
    const v = clamp((climb[i] / top - TUNE.wayMid) / TUNE.waySoft, -1, 1);
    climb[i] = v > 0 ? v * trust : v;
  }
  return { high: climb, fiable: trust };
}

/** Distance le long de l'image, en deux allers-retours. */
function spread(D: Float32Array, cost: Float32Array[], w: number, h: number): void {
  const [R, B, BR, BL] = cost;
  for (let round = 0; round < 2; round += 1) {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        let v = D[i];
        if (v === 0) continue;
        let t: number;
        if (x > 0 && (t = D[i - 1] + R[i - 1]) < v) v = t;
        if (y > 0) {
          if ((t = D[i - w] + B[i - w]) < v) v = t;
          if (x > 0 && (t = D[i - w - 1] + BR[i - w - 1]) < v) v = t;
          if (x < w - 1 && (t = D[i - w + 1] + BL[i - w + 1]) < v) v = t;
        }
        D[i] = v;
      }
    }
    for (let y = h - 1; y >= 0; y -= 1) {
      for (let x = w - 1; x >= 0; x -= 1) {
        const i = y * w + x;
        let v = D[i];
        if (v === 0) continue;
        let t: number;
        if (x < w - 1 && (t = D[i + 1] + R[i]) < v) v = t;
        if (y < h - 1) {
          if ((t = D[i + w] + B[i]) < v) v = t;
          if (x < w - 1 && (t = D[i + w + 1] + BR[i]) < v) v = t;
          if (x > 0 && (t = D[i + w - 1] + BL[i]) < v) v = t;
        }
        D[i] = v;
      }
    }
  }
}

/** Couleur moyenne de la pièce et du fond autour de chaque point (à diviser par near et 1 - near). */
function sideMeans(cut: Uint8Array, rgb: Uint8Array, w: number, h: number): Sides {
  const N = w * h;
  const tmp = new Float32Array(N);
  const near = Float32Array.from(cut);
  boxBlur(near, w, h, 2, tmp);
  const fg: Float32Array[] = [];
  const bg: Float32Array[] = [];
  for (let c = 0; c < 3; c += 1) {
    const F = new Float32Array(N);
    const B = new Float32Array(N);
    for (let i = 0; i < N; i += 1) {
      if (cut[i]) F[i] = rgb[i * 3 + c];
      else B[i] = rgb[i * 3 + c];
    }
    boxBlur(F, w, h, 2, tmp);
    boxBlur(B, w, h, 2, tmp);
    fg.push(F);
    bg.push(B);
  }
  return { near, fg, bg };
}

// ---------------------------------------------------------------- mise en forme

function finish(input: PieceInput, best: Found): PieceResult {
  const { data, width, height } = input;
  const { scene } = best;
  const c = scene.f;
  const { cx0, cy0, cw, ch } = c;
  const channels = Math.round(data.length / (width * height)) === 3 ? 3 : 4;
  const confident = best.sure;
  const mask = new Uint8Array(width * height);
  let f = c;
  let soft: Float32Array;
  let shape = best.cut;
  if (confident) {
    const sharp = sharpen(input, best);
    f = sharp.f;
    soft = softened(sharp.cut, f.w, f.h);
    refineEdge(mask, soft, f, sideMeans(best.cut, scene.rgb, c.w, c.h), c, data, channels, width);
  } else {
    soft = softLoop(scene.inside, scene.inD, c.w, c.h, scene.radius);
    shape = new Uint8Array(soft.length);
    for (let i = 0; i < soft.length; i += 1) shape[i] = soft[i] > 0.5 ? 1 : 0;
    for (let y = 0; y < ch; y += 1) {
      for (let x = 0; x < cw; x += 1) mask[(cy0 + y) * width + cx0 + x] = Math.round(255 * sample(soft, c.w, c.h, (x + 0.5) / c.sx - 0.5, (y + 0.5) / c.sy - 0.5));
    }
  }

  const { x: px, y: py } = heart(shape, c.w, c.h, scene.radius * 0.45);
  const center = { x: (cx0 + (px + 0.5) * c.sx) / width, y: (cy0 + (py + 0.5) * c.sy) / height };
  return { mask, confident, center };
}

/** Où poser la pastille : là où la forme est large (au plus `cap` pixels de bord), au plus près de son milieu. */
export function heart(shape: Uint8Array, w: number, h: number, cap: number): Pt {
  let mx = 0;
  let my = 0;
  let mass = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!shape[y * w + x]) continue;
      mx += x;
      my += y;
      mass += 1;
    }
  }
  mx /= Math.max(1, mass);
  my /= Math.max(1, mass);
  const inner = distanceTo(shape, 0, w, h);
  let bestScore = -Infinity;
  let best: Pt = { x: mx, y: my };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!shape[i]) continue;
      const room = Math.min(inner[i], x + 1, y + 1, w - x, h - y, cap);
      const score = room - 0.35 * Math.hypot(x - mx, y - my);
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

/** Lecture entre les pixels. */
function sample(src: Float32Array, w: number, h: number, x: number, y: number): number {
  const xa = clamp(x, 0, w - 1);
  const ya = clamp(y, 0, h - 1);
  const x0 = Math.min(w - 2, xa | 0);
  const y0 = Math.min(h - 2, ya | 0);
  const u = xa - x0;
  const v = ya - y0;
  const i = y0 * w + x0;
  return (src[i] * (1 - u) + src[i + 1] * u) * (1 - v) + (src[i + w] * (1 - u) + src[i + w + 1] * u) * v;
}

/** Règle de secours : le tracé, un peu resserré, arrondi, au bord doux. */
function softLoop(inside: Uint8Array, inD: Float32Array, w: number, h: number, radius: number): Float32Array {
  const level = new Float32Array(w * h);
  const tmp = new Float32Array(w * h);
  for (let i = 0; i < level.length; i += 1) level[i] = inside[i] && inD[i] > radius * 0.05 ? 1 : 0;
  const r = Math.max(1, Math.round(radius * 0.09));
  boxBlur(level, w, h, r, tmp);
  boxBlur(level, w, h, r, tmp);
  for (let i = 0; i < level.length; i += 1) level[i] = smoothstep(0.1, 0.9, level[i]);
  return level;
}

/** Le masque à la taille reçue. Sur le bord, la couleur du pixel, comparée à la moyenne locale de
 * la pièce et à celle du fond, dit de quel côté il est (et combien, sur un bord flou). */
function refineEdge(mask: Uint8Array, soft: Float32Array, f: Frame, sides: Sides, c: Frame, data: Uint8ClampedArray | Uint8Array, channels: number, width: number): void {
  const { w, h, sx, sy, cx0, cy0, cw, ch } = f;
  for (let y = 0; y < ch; y += 1) {
    const gy = (y + 0.5) / sy - 0.5;
    const row = clamp(Math.round(gy), 0, h - 1) * w;
    const small = Math.min(c.h - 1, ((y + 0.5) / c.sy) | 0) * c.w;
    for (let x = 0; x < cw; x += 1) {
      const gx = (x + 0.5) / sx - 0.5;
      const s = soft[row + clamp(Math.round(gx), 0, w - 1)];
      if (s <= 0.001) continue;
      const o = (cy0 + y) * width + cx0 + x;
      if (s >= 0.999) {
        mask[o] = 255;
        continue;
      }
      let mix = sample(soft, w, h, gx, gy);
      const i = small + Math.min(c.w - 1, ((x + 0.5) / c.sx) | 0);
      const q = sides.near[i];
      if (q > 0.05 && q < 0.95) {
        let dot = 0;
        let len = 0;
        const p = o * channels;
        for (let k = 0; k < 3; k += 1) {
          const F = sides.fg[k][i] / q;
          const B = sides.bg[k][i] / (1 - q);
          dot += (data[p + k] - B) * (F - B);
          len += (F - B) * (F - B);
        }
        if (len > 1) mix += (len / (len + 2500)) * 0.5 * (clamp(dot / len, 0, 1) - mix);
      }
      mask[o] = Math.round(255 * smoothstep(0.2, 0.8, mix));
    }
  }
}
