// La place de la grande photo du Résultat, et de la photo d'une fiche (lib/piece-photo.ts). Géométrie pure.
import type { Box, Size } from "./crop-geometry";

/** La photo d'une pièce : 4:5. */
export const PIECE_RATIO = 4 / 5;
/** Écart de forme en dessous duquel la photo remplit sa place (12 %, comme lib/piece-image.ts). */
const FILLS_WITHIN = 0.12;

const usable = (value: number) => Number.isFinite(value) && value > 0;

const sameShape = (photo: Size, frame: Size) => Math.abs(photo.width / photo.height / (frame.width / frame.height) - 1) <= FILLS_WITHIN;
/** Une photo plus petite que sa place, sans image plus nette à venir. */
const tooSmall = (photo: Size, frame: Size, honest: boolean) => honest && Math.min(frame.width / photo.width, frame.height / photo.height) > 1;

/** Seule : la place prend la forme de la photo, calée à gauche, sans cadre autour. À peu près 4:5, ou encore inconnue : la
 * place habituelle ; presque aussi large que la page : toute la largeur ; en largeur : toute la largeur, moins haute. Une
 * vraie petite photo garde la place habituelle (son fond doux). Plus étroite que 4:5, la couleur de ses côtés connue
 * (`edgeKnown`) : toute la largeur, posée sur cette couleur. */
export function heroSingle(photo: Size | null, frame: Size, room: number, honest: boolean, edgeKnown = false): Size {
  if (!photo || !usable(photo.width) || !usable(photo.height) || tooSmall(photo, frame, honest) || sameShape(photo, frame)) return frame;
  const across = { width: room, height: frame.height };
  if (sameShape(photo, across) || (edgeKnown && photo.width / photo.height < PIECE_RATIO)) return across;
  const width = Math.min(room, Math.round((frame.height * photo.width) / photo.height));
  return { width, height: Math.round((width * photo.height) / photo.width) };
}

/** Où est posée la photo de la boutique : seule, dans une place à sa forme (heroSingle). C'est la seule façon donnée
 * aujourd'hui ; « half » (contre une autre image) et « peek » (la suivante qui dépasse) ne le sont plus. */
export type HeroPlace = "half" | "peek" | "single";

/** La photo de la boutique dans sa place. À peu près de la même forme : elle la remplit. Sinon elle est entière, sans marge :
 * contre le joint ou la marge, au milieu en hauteur ; sur la couleur de ses bords quand on la connaît. Trop petite et sans
 * image plus nette à venir (`honest`) : à sa vraie taille, au milieu d'un fond doux. */
export function heroPhotoPlace(photo: Size | null, frame: Size, place: HeroPlace, honest: boolean, edgeKnown: boolean): { box: Box; ground: "edge" | "soft" | null; small: boolean } {
  const whole = { box: { left: 0, top: 0, width: frame.width, height: frame.height }, ground: null, small: false } as const;
  if (!photo || !usable(photo.width) || !usable(photo.height)) return whole;
  const small = tooSmall(photo, frame, honest);
  const scale = small ? 1 : Math.min(frame.width / photo.width, frame.height / photo.height);
  const width = photo.width * scale;
  const height = photo.height * scale;
  const centred = { left: Math.round((frame.width - width) / 2), top: Math.round((frame.height - height) / 2), width, height };
  if (small) return { box: centred, ground: edgeKnown ? "edge" : "soft", small: true };
  if (sameShape(photo, frame)) return whole;
  if (place !== "half" && edgeKnown) return { box: centred, ground: "edge", small: false };
  return place === "single" ? whole : { box: { ...centred, left: 0 }, ground: null, small: false };
}
