// Build 9, lot « TikTok officiel » (décision du fondateur du 8 décembre 2026, croquis v3 validés, sur tous les
// iPhone) : en pause, on entoure directement, ou l'on agrandit ×2 l'image posée (deux touchers, ou un pincement entre
// ×1 et ×2) et l'on entoure sur l'image agrandie. L'agrandissement n'est qu'un AFFICHAGE : la zone est toujours
// rapportée à l'image entière, et l'image envoyée n'est jamais agrandie (essai Lens 5 : image agrandie ×2, zéro
// résultat). Logique pure, testée (components/zoom-trace.tsx l'applique). Imports relatifs : fichier testé par vitest.
//
// Le repère : un point de l'image (à sa taille ×1, celle du cadre) se voit dans le cadre en
//   cadre = échelle × image + (x, y),
// l'image couvrant toujours tout le cadre (x entre largeur × (1 − échelle) et 0 ; de même pour y).
import { MIN_CROP, type Size } from "./crop-geometry";
import type { PieceZone, TracePoint } from "./piece-trace";

/** L'agrandissement le plus fort. */
export const ZOOM_MAX = 2;
/** Deux touchers à moins de 250 ms… */
export const DOUBLE_TAP_MS = 250;
/** … et à moins de 24 pt l'un de l'autre (sinon : deux touchers simples). */
export const DOUBLE_TAP_SLOP_PT = 24;
/** En dessous, un pincement relâché revient à ×1 (aucun « presque ×1 » qui garderait une marge invisible). */
export const ZOOM_SNAP_BACK = 1.05;

export interface ZoomPoint {
  x: number;
  y: number;
}

export interface ZoomTransform {
  scale: number;
  x: number;
  y: number;
}

export const ZOOM_IDENTITY: ZoomTransform = { scale: 1, x: 0, y: 0 };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

/** L'image est-elle agrandie ? */
export const isZoomed = (transform: ZoomTransform) => transform.scale > 1.001;

/** Bornes : échelle de 1 à ZOOM_MAX ; l'image couvre toujours le cadre (aucun bord vide). */
export function clampTransform(transform: ZoomTransform, frame: Size): ZoomTransform {
  const scale = clamp(finite(transform.scale, 1), 1, ZOOM_MAX);
  if (scale <= 1.001) return ZOOM_IDENTITY;
  return {
    scale,
    x: clamp(finite(transform.x, 0), frame.width * (1 - scale), 0),
    y: clamp(finite(transform.y, 0), frame.height * (1 - scale), 0),
  };
}

/** Un point du cadre → le point de l'image entière (à sa taille ×1) qu'il montre. */
export function toImage(point: ZoomPoint, transform: ZoomTransform): ZoomPoint {
  return { x: (point.x - transform.x) / transform.scale, y: (point.y - transform.y) / transform.scale };
}

/** Un point de l'image entière → où il se voit dans le cadre. */
export function fromImage(point: ZoomPoint, transform: ZoomTransform): ZoomPoint {
  return { x: point.x * transform.scale + transform.x, y: point.y * transform.scale + transform.y };
}

/** Deux touchers en `point` (cadre) : ×2, le point touché amené au centre du cadre, borné (l'image couvre le cadre). */
export function zoomAround(point: ZoomPoint, frame: Size, current: ZoomTransform = ZOOM_IDENTITY): ZoomTransform {
  const target = toImage(point, current);
  return clampTransform({ scale: ZOOM_MAX, x: frame.width / 2 - ZOOM_MAX * target.x, y: frame.height / 2 - ZOOM_MAX * target.y }, frame);
}

/** Deux touchers : ×1 ↔ ×2 au point touché. */
export function toggleZoom(current: ZoomTransform, point: ZoomPoint, frame: Size): ZoomTransform {
  return isZoomed(current) ? ZOOM_IDENTITY : zoomAround(point, frame, current);
}

/** Le début d'un pincement : l'agrandissement d'alors, le milieu des deux doigts (dans le cadre), leur écart. */
export interface PinchStart {
  transform: ZoomTransform;
  center: ZoomPoint;
  distance: number;
}

/** Le pincement en cours : l'échelle suit l'écart des doigts (bornée à [1, 2]) ; le point de l'image qui était sous
 * leur milieu reste sous leur milieu (déplacement à deux doigts compris), borné. */
export function pinchUpdate(start: PinchStart, current: { center: ZoomPoint; distance: number }, frame: Size): ZoomTransform {
  const ratio = start.distance > 0 && current.distance > 0 ? current.distance / start.distance : 1;
  const scale = clamp(start.transform.scale * ratio, 1, ZOOM_MAX);
  const anchor = toImage(start.center, start.transform);
  return clampTransform({ scale, x: current.center.x - scale * anchor.x, y: current.center.y - scale * anchor.y }, frame);
}

/** Le pincement relâché : presque ×1 revient à ×1. */
export function pinchEnd(transform: ZoomTransform): ZoomTransform {
  return transform.scale < ZOOM_SNAP_BACK ? ZOOM_IDENTITY : transform;
}

/** Les valeurs d'une transformation de React Native (dont l'origine est le CENTRE de la vue) qui rendent `transform`
 * (dont l'origine est le coin) : translateX = x + (échelle − 1) × largeur ÷ 2, de même pour y. */
export function viewTransform(transform: ZoomTransform, frame: Size): { translateX: number; translateY: number; scale: number } {
  return {
    translateX: transform.x + ((transform.scale - 1) * frame.width) / 2,
    translateY: transform.y + ((transform.scale - 1) * frame.height) / 2,
    scale: transform.scale,
  };
}

/** Un côté de la zone : borné à l'image, élargi autour de son milieu jusqu'à MIN_CROP (comme le tracé à ×1). */
function side(start: number, end: number): [number, number] {
  const from = clamp(start, 0, 1);
  const to = clamp(end, 0, 1);
  if (to - from >= MIN_CROP) return [from, to - from];
  return [clamp((from + to) / 2 - MIN_CROP / 2, 0, 1 - MIN_CROP), MIN_CROP];
}

/** La zone tracée sur l'image agrandie (proportions du CADRE, telle que la couche de tracé la rend) → la même zone en
 * proportions de l'IMAGE ENTIÈRE : le tracé point par point (pour le dessin), le rectangle par ses coins, borné à
 * l'image et jamais plus petit que MIN_CROP. À ×1, la zone ne change pas. */
export function zoneToImage(zone: PieceZone, transform: ZoomTransform, frame: Size): PieceZone {
  if (!isZoomed(transform) || frame.width <= 0 || frame.height <= 0) return zone;
  const fraction = (x: number, y: number): TracePoint => {
    const point = toImage({ x: x * frame.width, y: y * frame.height }, transform);
    return { x: clamp(point.x / frame.width, 0, 1), y: clamp(point.y / frame.height, 0, 1) };
  };
  const topLeft = fraction(zone.crop.x, zone.crop.y);
  const bottomRight = fraction(zone.crop.x + zone.crop.width, zone.crop.y + zone.crop.height);
  const [x, width] = side(topLeft.x, bottomRight.x);
  const [y, height] = side(topLeft.y, bottomRight.y);
  return { crop: { x, y, width, height }, trace: zone.trace ? zone.trace.map((point) => fraction(point.x, point.y)) : null };
}

/** Build 10, pause tenue d'une vidéo TikTok : une zone tracée à ×1 sur la vue figée (le lecteur tel qu'il JOUAIT)
 * rapportée à l'image posée (le lecteur EN PAUSE : TikTok y grossit l'image de la vidéo de `scale` autour du centre du
 * cadre). Chaque point s'écarte du centre d'autant, borné à l'image ; le rectangle n'est jamais plus petit que
 * MIN_CROP. `scale` 1 (ou invalide) : la zone ne change pas. */
export function zoneAboutCentre(zone: PieceZone, scale: number): PieceZone {
  if (!Number.isFinite(scale) || scale <= 0 || scale === 1) return zone;
  const move = (value: number) => clamp(0.5 + (value - 0.5) * scale, 0, 1);
  const [x, width] = side(move(zone.crop.x), move(zone.crop.x + zone.crop.width));
  const [y, height] = side(move(zone.crop.y), move(zone.crop.y + zone.crop.height));
  return { crop: { x, y, width, height }, trace: zone.trace ? zone.trace.map((point) => ({ x: move(point.x), y: move(point.y) })) : null };
}

// ---- Un toucher, ou deux touchers ----

/** Un toucher simple sur la couche de tracé : son heure (ms) et sa place dans le cadre. */
export interface ZoomTap {
  at: number;
  x: number;
  y: number;
}

/** Un toucher arrive. `double` : c'est le second de deux touchers (proches dans le temps et l'espace) ; `single` : un
 * toucher précédent reste seul (trop ancien, ou trop loin de celui-ci) et vaut toucher simple tout de suite ;
 * `pending` : le toucher qui attend DOUBLE_TAP_MS de voir s'il en vient un second. */
export function registerTap(pending: ZoomTap | null, tap: ZoomTap): { pending: ZoomTap | null; double: ZoomTap | null; single: ZoomTap | null } {
  if (pending && tap.at - pending.at <= DOUBLE_TAP_MS && Math.hypot(tap.x - pending.x, tap.y - pending.y) <= DOUBLE_TAP_SLOP_PT) {
    return { pending: null, double: tap, single: null };
  }
  return { pending: tap, double: null, single: pending };
}

/** Un toucher simple (resté seul DOUBLE_TAP_MS) : à ×1, il relance la vidéo ; à ×2, il ne fait rien. */
export function singleTapRelaunches(transform: ZoomTransform): boolean {
  return !isZoomed(transform);
}
