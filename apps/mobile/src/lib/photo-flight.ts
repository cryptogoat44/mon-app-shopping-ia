import type { ImageRef } from "expo-image";
import { HERO_UNFILLED_PHOTO, heroFraming, heroPhotoBox, twoStepSources } from "./piece-image";

// « La photo s'ouvre » (animation validée par le fondateur, 26 décembre 2026) : touchée dans « Récemment spottées », la photo
// part de sa case et grandit jusqu'à la grande image des résultats, pendant que la page paraît en fondu. Une seule copie de la
// photo, au-dessus de l'écran (components/photo-flight.tsx) : ni l'effet d'iOS 18 (coupé après le build 11 : lenteur, bugs), ni
// geste en plus, ni écran retenu. Ici, la logique sans écran, testée (tests/photo-qui-s-ouvre.test.ts). Le moindre imprévu
// retire la copie : la page, dessous, est toujours la vraie.

/** Paramètre de l'adresse des résultats quand la photo s'ouvre (la page paraît alors en fondu, sans glisser). */
export const PHOTO_ENTRY = "photo";

/** Une place dans la fenêtre, en points. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** La photo touchée : son image déjà lue, sa case, et ce qu'il faut pour savoir comment la grande image la montrera. */
export interface FlyingPhoto {
  image: ImageRef;
  tile: Place;
  hdUri?: string | null;
  fallbackUri: string;
  edgeColor?: string | null;
}

/** Le trajet, vu depuis l'arrivée : la photo a déjà sa taille et sa place finales, et tout part de `scale`, `shift` et `crop`
 * (ce que la case coupe de chaque côté, sur un seul axe) pour finir à zéro. */
export interface FlightPath {
  photo: Place;
  scale: number;
  shift: { x: number; y: number };
  crop: { x: number; y: number };
  /** La photo remplit le cadre de la grande image (ses coins), ou s'y pose entière (les siens). */
  fills: boolean;
}

/** De la case (photo coupée par elle, centrée) à la photo entière. */
export function flightPath(tile: Place, photo: Place, fills = false): FlightPath {
  const scale = Math.max(tile.width / photo.width, tile.height / photo.height);
  return {
    photo,
    scale,
    shift: { x: tile.x + tile.width / 2 - (photo.x + photo.width / 2), y: tile.y + tile.height / 2 - (photo.y + photo.height / 2) },
    crop: { x: Math.max(0, (photo.width - tile.width / scale) / 2), y: Math.max(0, (photo.height - tile.height / scale) / 2) },
    fills,
  };
}

/** Le trajet jusqu'au cadre de la grande image : la photo s'y pose exactement comme elle (lib/piece-image.ts, les mêmes règles).
 * null : on ne sait pas comment elle s'y poserait. */
export function flightTo(frame: Place, flying: FlyingPhoto, pixelRatio: number): FlightPath | null {
  const natural = { width: flying.image.width * flying.image.scale, height: flying.image.height * flying.image.scale };
  const sharperComing = twoStepSources("large", flying.hdUri, flying.fallbackUri) !== null;
  const framing = heroFraming(natural, frame, flying.edgeColor, HERO_UNFILLED_PHOTO, sharperComing);
  if (!framing || !(flying.tile.width > 0) || !(flying.tile.height > 0)) return null;
  // Remplie : la photo couvre le cadre, qui coupe ce qui dépasse ; elle arrive donc coupée comme lui.
  if (framing.kind === "fill") return flightPath(flying.tile, frame, true);
  const box = heroPhotoBox(natural, frame, framing, pixelRatio, sharperComing);
  if (!(box.width > 0) || !(box.height > 0)) return null;
  return flightPath(flying.tile, { x: frame.x + box.left, y: frame.y + box.top, width: box.width, height: box.height });
}

/** `place`, vue depuis le coin haut gauche d'`origin`, `top` points plus bas. */
export function fromPlace(place: Place, origin: Place, top = 0): Place {
  return { ...place, x: place.x - origin.x, y: place.y - origin.y - top };
}

/** La même place, à un point près. */
export function samePlace(a: Place, b: Place): boolean {
  return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
}

/** Les moments : posée sur sa case, en vol, posée à sa place, puis qui s'efface sur la vraie grande image. */
export type FlightStage = "tile" | "flying" | "landed" | "leaving";

export interface Flight {
  id: number;
  photo: FlyingPhoto;
  frame: Place | null;
  stage: FlightStage;
}

let flight: Flight | null = null;
let count = 0;
const listeners = new Set<() => void>();
let waiting: (() => void)[] = [];

function set(next: Flight | null): void {
  flight = next;
  if (next === null || next.stage === "landed" || next.stage === "leaving") {
    const done = waiting;
    waiting = [];
    for (const one of done) one();
  }
  for (const listener of [...listeners]) listener();
}

export function currentFlight(): Flight | null {
  return flight;
}

export function subscribeFlight(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** La copie se pose sur la case touchée, juste avant d'ouvrir la page. */
export function takeOff(photo: FlyingPhoto): void {
  count += 1;
  set({ id: count, photo, frame: null, stage: "tile" });
}

/** La page donne la place de sa grande image : la photo part. */
export function aimFlight(frame: Place): void {
  if (flight?.stage === "tile") set({ ...flight, frame, stage: "flying" });
}

/** Le vol `id` est fini. */
export function landFlight(id: number): void {
  if (flight?.id === id && flight.stage === "flying") set({ ...flight, stage: "landed" });
}

/** La vraie grande image est là, dessous : la copie s'efface. */
export function photoArrived(): void {
  if (flight?.stage === "landed") set({ ...flight, stage: "leaving" });
}

/** La copie `id` s'est effacée. */
export function endFlight(id: number): void {
  if (flight?.id === id) set(null);
}

/** La grande image des résultats, enfin à l'écran, n'est pas là où la photo s'est posée (une ligne de plus au-dessus d'elle) :
 * la photo posée la suit d'un coup, jusqu'à ce que la vraie soit prête dessous (simulateur du fondateur sur 2e5b8be, 26 décembre
 * 2026 : retirée, elle laissait le cadre vide, puis revenait en fondu). Encore en route : elle s'en va. */
export function checkLanding(frame: Place): void {
  if (!flight?.frame || samePlace(flight.frame, frame)) return;
  if (flight.stage === "landed" || flight.stage === "leaving") set({ ...flight, frame });
  else dropFlight();
}

/** Plus de copie, tout de suite : la page défile ou se ferme, la recherche ne se relit pas. */
export function dropFlight(): void {
  if (flight) set(null);
}

/** Les résultats attendent la fin du vol pour s'écrire (le fil reste libre pendant le mouvement) ; aucun vol : tout de suite. */
export function flightLanded(): Promise<void> {
  if (!flight || flight.stage === "landed" || flight.stage === "leaving") return Promise.resolve();
  return new Promise((resolve) => waiting.push(resolve));
}
