// La lumière posée sur le contour réel de la pièce entourée (croquis n° 3, validé le 29 décembre 2026 : « l'entourage me
// convient très bien »). Logique pure, testée : d'un masque (lib/find-piece.ts) à quatre images transparentes que l'écran
// superpose à la photo et fond par leur seule opacité (components/piece-light.tsx ; leurs courbes : lib/trace-light.ts).
// Le site se sert de ce fichier ; l'iPhone, du même calcul en Swift (modules/piece-outline/ios/PieceLayers.swift) : les
// deux changent ensemble. Imports relatifs : fichier testé par vitest.
import { LIGHT_PEAK } from "./trace-light";

/** Réglages du croquis validé. Distances en points de l'écran ; couleurs posées sur une photo, les mêmes de jour et de
 * nuit : ivoire, champagne, bronze, cuivre. */
export const LIGHT = {
  ivory: [255, 252, 244],
  champagne: [244, 224, 195],
  bronze: [220, 165, 118],
  /** Près d'une image claire, le bronze se fonce : lui seul y porte la lumière. */
  bronzeDay: [176, 125, 88],
  bronzeDayHigh: [208, 160, 122],
  /** Flou du masque : la grande clarté, le halo, la lueur du bord, le fil. */
  wide: 36,
  near: 15,
  rim: 5,
  thread: 2,
  /** Contour douteux : le halo diffus autour de l'endroit entouré. Sa largeur, en part de la taille du tracé (jamais plus
   * de `softMost` points), et son éclat. */
  soft: 0.25,
  softMost: 26,
  softPeak: 0.5,
  /** La lumière tourne autour de la pièce : plus claire en haut à gauche. */
  turn: 4.363,
} as const;

/** Une image RGBA (non prémultipliée). */
export interface Layer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export interface PieceLayers {
  /** Une grande clarté autour de la pièce. */
  wide: Layer;
  /** Le halo de bronze, plus serré. */
  near: Layer;
  /** Le fil ivoire sur le contour ; null : contour douteux, aucun bord n'est affirmé. */
  edge: Layer | null;
  /** La pièce qui s'éclaire un instant. */
  flash: Layer;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Une ligne moyennée sur 2r+1 points, les bords prolongés. */
function blurLine(src: Float32Array, dst: Float32Array, start: number, step: number, n: number, r: number): void {
  const last = start + (n - 1) * step;
  let sum = src[start] * (r + 1);
  for (let i = 1; i <= r; i += 1) sum += src[start + Math.min(n - 1, i) * step];
  const share = 1 / (2 * r + 1);
  for (let i = 0, at = start; i < n; i += 1, at += step) {
    dst[at] = sum * share;
    sum += (i + r + 1 < n ? src[at + (r + 1) * step] : src[last]) - (i - r > 0 ? src[at - r * step] : src[start]);
  }
}

/** Flou doux (trois moyennes glissantes, la courbe de Gauss au centième près) ; `sigma` en pixels. */
export function softBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  let from = Float32Array.from(src);
  let to = new Float32Array(src.length);
  const size = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let low = Math.floor(size);
  if (low % 2 === 0) low -= 1;
  const small = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  for (let pass = 0; pass < 3; pass += 1) {
    const r = ((pass < small ? low : low + 2) - 1) / 2;
    if (r < 1) continue;
    for (let y = 0; y < h; y += 1) blurLine(from, to, y * w, 1, w, r);
    for (let x = 0; x < w; x += 1) blurLine(to, from, x, w, h, r);
  }
  return from;
}

/** Image réduite `k` fois (moyenne des carrés k × k). */
function reduce(src: Float32Array, w: number, h: number, k: number): { level: Float32Array; w: number; h: number } {
  if (k <= 1) return { level: src, w, h };
  const W = Math.ceil(w / k);
  const H = Math.ceil(h / k);
  const level = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      let sum = 0;
      let n = 0;
      for (let b = y * k; b < Math.min(h, y * k + k); b += 1) for (let a = x * k; a < Math.min(w, x * k + k); a += 1) (sum += src[b * w + a]), (n += 1);
      level[y * W + x] = sum / n;
    }
  }
  return { level, w: W, h: H };
}

/** Un grain d'un demi-niveau, toujours le même : les dégradés très pâles ne font pas de marches. */
function grain(x: number, y: number): number {
  let n = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 24) / 256 - 0.5;
}

function put(layer: Layer, i: number, x: number, y: number, r: number, g: number, b: number, alpha: number): void {
  const a = clamp01(alpha) * 255;
  if (a <= 0.25) return;
  layer.data[i * 4] = Math.round(r);
  layer.data[i * 4 + 1] = Math.round(g);
  layer.data[i * 4 + 2] = Math.round(b);
  layer.data[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(a + grain(x, y))));
}

const layer = (width: number, height: number): Layer => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** À quel point ce qui entoure la pièce est clair (0 : sombre, 1 : très clair). `pixels` : RGBA ou RGB, à la taille du
 * masque. */
export function aroundLight(pixels: ArrayLike<number>, mask: ArrayLike<number>, w: number, h: number, pointsWide: number): number {
  const channels = pixels.length >= w * h * 4 ? 4 : 3;
  const level = new Float32Array(w * h);
  for (let i = 0; i < level.length; i += 1) level[i] = mask[i] / 255;
  const near = softBlur(level, w, h, (LIGHT.near * w) / pointsWide);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < level.length; i += 1) {
    if (near[i] <= 0.08 || level[i] >= 0.2) continue;
    const p = i * channels;
    sum += (0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]) / 255;
    n += 1;
  }
  return n ? clamp01((sum / n - 0.42) / 0.3) : 0;
}

/** La part claire de la lumière au point (x, y) d'une image W × H (0 à 1) : elle tourne autour du centre. */
function turnAt(x: number, y: number, W: number, H: number, w: number, h: number, center: { x: number; y: number }): number {
  const a = Math.atan2(((y + 0.5) / H - center.y) * h, ((x + 0.5) / W - center.x) * w);
  return 0.5 + 0.375 * Math.sin(a + LIGHT.turn * 0.9) + 0.125 * Math.sin(2 * a - LIGHT.turn * 0.6);
}

/** Les quatre images. `center` : le centre de la pièce, en proportions ; `pointsWide` : largeur affichée, en points ;
 * `day` : aroundLight ; `window` (0 à 255, comme le masque) : la lumière ne se montre que là ; null : partout. */
export function pieceLayers(mask: ArrayLike<number>, w: number, h: number, center: { x: number; y: number }, pointsWide: number, day: number, window: ArrayLike<number> | null = null): PieceLayers {
  const perPoint = w / pointsWide;
  const level = new Float32Array(w * h);
  for (let i = 0; i < level.length; i += 1) level[i] = mask[i] / 255;
  const { ivory: I, champagne: C, bronze: B, bronzeDay: D, bronzeDayHigh: E } = LIGHT;
  let view: Float32Array | null = null;
  if (window) {
    view = new Float32Array(w * h);
    for (let i = 0; i < view.length; i += 1) view[i] = window[i] / 255;
  }
  const turnOf = (x: number, y: number, W: number, H: number) => turnAt(x, y, W, H, w, h, center);

  // La grande clarté : très floue, donc petite.
  const kWide = Math.max(1, Math.floor((LIGHT.wide * perPoint) / 6));
  const s = reduce(level, w, h, kWide);
  const far = softBlur(s.level, s.w, s.h, (LIGHT.wide * perPoint) / kWide);
  const seenFar = view && reduce(view, w, h, kWide).level;
  const wide = layer(s.w, s.h);
  for (let y = 0; y < s.h; y += 1) {
    for (let x = 0; x < s.w; x += 1) {
      const i = y * s.w + x;
      const t = turnOf(x, y, s.w, s.h) * 0.55;
      const a = Math.pow(clamp01(far[i] * 1.7), 1.25) * (1 - s.level[i]) * (seenFar ? seenFar[i] : 1);
      put(wide, i, x, y, mix(B[0], C[0], t), mix(B[1], C[1], t), mix(B[2], C[2], t), a);
    }
  }

  // Le halo : deux fois plus petit que l'image, sinon sa limite intérieure mordrait sur la pièce.
  const kNear = Math.max(1, Math.floor((LIGHT.near * perPoint) / 8));
  const q = reduce(level, w, h, kNear);
  const mid = softBlur(q.level, q.w, q.h, (LIGHT.near * perPoint) / kNear);
  const seenNear = view && reduce(view, w, h, kNear).level;
  const near = layer(q.w, q.h);
  for (let y = 0; y < q.h; y += 1) {
    for (let x = 0; x < q.w; x += 1) {
      const i = y * q.w + x;
      const t = turnOf(x, y, q.w, q.h);
      const u = 0.35 + 0.5 * t;
      const c = (k: number) => mix(mix(B[k], C[k], u), mix(D[k], E[k], t), day);
      const a = Math.pow(clamp01(mid[i] * 1.75), 1.1) * (1 - q.level[i]) * (seenNear ? seenNear[i] : 1);
      put(near, i, x, y, c(0), c(1), c(2), a);
    }
  }

  // Le fil : une lueur, une ligne d'ivoire, et le bord de la pièce qui prend la lumière.
  const rim = softBlur(level, w, h, LIGHT.rim * perPoint);
  const thread = softBlur(level, w, h, LIGHT.thread * perPoint);
  const edge = layer(w, h);
  const flash = layer(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const m = level[i];
      const out = 1 - m;
      const t = 0.45 + 0.55 * turnOf(x, y, w, h);
      const glow = clamp01(Math.pow(clamp01(rim[i] * 1.9), 1.05) * (0.92 - 0.24 * day) * LIGHT_PEAK * out);
      const line = clamp01(clamp01(thread[i] * 2) * 0.85 * LIGHT_PEAK * out * out);
      const lit = clamp01((1 - rim[i]) * 1.5) * m * 0.34 * LIGHT_PEAK;
      const over = 1 - (1 - line) * (1 - clamp01(lit));
      const a = 1 - (1 - glow) * (1 - over);
      if (a > 0.001) {
        const share = over / a;
        put(edge, i, x, y, mix(mix(C[0], I[0], t), I[0], share), mix(mix(C[1], I[1], t), I[1], share), mix(mix(C[2], I[2], t), I[2], share), view ? a * view[i] : a);
      }
      if (m > 0.002) put(flash, i, x, y, I[0], I[1], I[2], view ? m * view[i] : m);
    }
  }
  return { wide, near, edge, flash };
}

/** Contour douteux : un halo diffus autour de l'endroit entouré, dont le milieu reste net ; ni fil, ni bord : il ne
 * prétend pas suivre la pièce. `zone` : l'intérieur du tracé (0 à 255) ; le reste comme pieceLayers. */
export function softLayers(zone: ArrayLike<number>, w: number, h: number, center: { x: number; y: number }, pointsWide: number, day: number): PieceLayers {
  const level = new Float32Array(w * h);
  let area = 0;
  for (let i = 0; i < level.length; i += 1) {
    level[i] = zone[i] / 255;
    area += level[i];
  }
  const { ivory: I, champagne: C, bronze: B, bronzeDay: D, bronzeDayHigh: E } = LIGHT;
  const radius = Math.sqrt(area / Math.PI);
  const base = Math.max(1.5, Math.min(radius * LIGHT.soft, (LIGHT.softMost * w) / pointsWide));
  /** La zone floutée : 1 au milieu, 0 dehors, 0,5 sur le tracé. */
  const blurred = (sigma: number) => {
    const k = Math.max(1, Math.floor(sigma / 5));
    const r = reduce(level, w, h, k);
    return { ...r, level: softBlur(r.level, r.w, r.h, sigma / k) };
  };
  const halo = (sigma: number, power: number, most: number): Layer => {
    const s = blurred(sigma);
    const out = layer(s.w, s.h);
    for (let y = 0; y < s.h; y += 1) {
      for (let x = 0; x < s.w; x += 1) {
        const i = y * s.w + x;
        const t = turnAt(x, y, s.w, s.h, w, h, center);
        const v = clamp01(s.level[i]);
        const c = (n: number) => mix(mix(B[n], C[n], 0.35 + 0.5 * t), mix(D[n], E[n], t), day);
        put(out, i, x, y, c(0), c(1), c(2), Math.pow(4 * v * (1 - v), power) * most);
      }
    }
    return out;
  };
  const inside = blurred(base * 1.8);
  const flash = layer(inside.w, inside.h);
  for (let i = 0; i < inside.level.length; i += 1) put(flash, i, i % inside.w, Math.floor(i / inside.w), I[0], I[1], I[2], inside.level[i]);
  return { wide: halo(base * 2, 1, LIGHT.softPeak * 0.7), near: halo(base, 1.2, LIGHT.softPeak), edge: null, flash };
}
