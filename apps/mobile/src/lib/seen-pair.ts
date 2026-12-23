// La paire du Résultat (version 6) : à gauche l'image que la personne a vue, à droite la photo de la boutique, d'un seul
// bloc. Géométrie pure. Au moindre doute (image trop petite, pièce coupée, très grand texte) : pas de paire, null.
import type { CropRect } from "@monapp/shared-types";
import type { Box, Size } from "./crop-geometry";
import { lineHeight, serifLineHeight } from "../theme/tokens";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "./text-fit";

/** La photo d'une pièce : 4:5. */
export const PIECE_RATIO = 4 / 5;
/** La grande photo prend au plus cette part de la hauteur de l'écran. */
export const HERO_HEIGHT_SHARE = 0.38;
/** Le vide entre les deux images de la paire. */
export const PAIR_JOINT = 4;
/** La part de l'image vue (le reste à la photo de la boutique). */
export const PAIR_SEEN_SHARE = 0.36;
/** La part de la largeur entourée qui doit rester visible. */
export const PAIR_ZONE_VISIBLE = 0.75;
/** Une pièce petite est agrandie au double au plus. */
export const PAIR_ZOOM_MAX = 2;
/** Site, fenêtre basse : la photo n'est jamais moins haute que cette part de la largeur. */
const HERO_LEAST = 0.5;
/** Au texte agrandi et sur un écran court, la photo cède de la hauteur, jamais sous cette part de la largeur de la page. */
const HERO_LEAST_WIDTH = 0.55;

/** Écart de forme en dessous duquel la photo remplit sa place (12 %, comme lib/piece-image.ts). */
const FILLS_WITHIN = 0.12;

const usable = (value: number) => Number.isFinite(value) && value > 0;

/** Un nom de pièce tient sur deux lignes au plus, à l'écran. */
export const NAME_LINES_MAX = 2;
/** Les faits, sous le prix : trois lignes au plus, dont la place est gardée quand des boutiques sont attendues. */
export const FACT_LINES_MAX = 3;

/** Écran court (iPhone SE) : la photo prend ce que laissent l'en-tête, la ligne sous la photo, un nom de deux lignes, le
 * prix, trois faits, « Voir chez … » et la barre du bas. Toujours comptés en entier, quels que soient les textes : l'image
 * vue garde la même taille de l'attente au Résultat. */
const TEXTS_HEIGHT = 430;
/** Leurs lignes, qui grandissent avec le texte. */
const TEXTS_LINES = serifLineHeight.part * NAME_LINES_MAX + lineHeight.caption * FACT_LINES_MAX + 46;
const SHORT_HERO_LEAST = 190;

const largeText = (fontScale: number) => Math.max(1, fontScale || 1);
/** La hauteur la plus grande d'une photo du haut du Résultat. */
const heroShare = (windowHeight: number) => (usable(windowHeight) ? Math.round(windowHeight * HERO_HEIGHT_SHARE) : Number.POSITIVE_INFINITY);

/** La même, une fois les textes comptés. `yields` : sans paire, elle cède aussi au texte agrandi. */
function heroMaxHeight(windowHeight: number, fontScale: number, yields: boolean): number {
  const scale = largeText(fontScale);
  const most = Math.round(heroShare(windowHeight) / (yields ? scale : 1));
  if (!usable(windowHeight)) return most;
  return Math.min(most, Math.max(SHORT_HERO_LEAST, Math.round(windowHeight - TEXTS_HEIGHT - TEXTS_LINES * (scale - 1))));
}

/** Sans paire : la photo 4:5 calée à gauche (la suivante dépasse à droite). La même pendant l'attente. */
export function heroFrame(contentWidth: number, windowHeight: number, fontScale: number): Size {
  const tall = (most: number) => Math.round(Math.min(contentWidth / PIECE_RATIO, most));
  const usual = Math.max(tall(heroShare(windowHeight)), Math.round(contentWidth * HERO_LEAST));
  const least = Math.min(usual, Math.round((contentWidth * HERO_LEAST_WIDTH) / PIECE_RATIO));
  const height = Math.max(tall(heroMaxHeight(windowHeight, fontScale, true)), least);
  return { width: Math.min(contentWidth, Math.round(height * PIECE_RATIO)), height };
}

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

export interface PairFrame {
  height: number;
  /** La largeur de l'image vue. */
  seen: number;
  /** La largeur de la photo de la boutique (4:5). */
  shop: number;
}

/** Les deux largeurs et la hauteur : 36 % et 64 % de la place ; trop haut, l'excédent va à l'image vue. */
export function pairFrame(contentWidth: number, windowHeight: number, fontScale = 1): PairFrame {
  const room = contentWidth - PAIR_JOINT;
  let shop = room - Math.round(room * PAIR_SEEN_SHARE);
  let height = Math.round(shop / PIECE_RATIO);
  const most = heroMaxHeight(windowHeight, fontScale, false);
  if (height > most) {
    height = most;
    shop = Math.round(height * PIECE_RATIO);
  }
  return { height, seen: room - shop, shop };
}

/** La place de l'image vue entière dans son cadre : elle le remplit, centrée sur la zone entourée ; une petite pièce est
 * agrandie (au double au plus, jamais plus d'un point par pixel). null : elle ne va pas à la paire. */
export function seenImageBox(image: Size | null, zone: CropRect | null, frame: Size): Box | null {
  if (!image || !usable(image.width) || !usable(image.height) || !usable(frame.width) || !usable(frame.height)) return null;
  const cover = Math.max(frame.width / image.width, frame.height / image.height);
  if (cover > 1) return null;
  const x = zone ? zone.x * image.width : 0;
  const y = zone ? zone.y * image.height : 0;
  const width = zone ? zone.width * image.width : image.width;
  const height = zone ? zone.height * image.height : image.height;
  if (!(width > 0) || !(height > 0)) return null;
  const wanted = Math.min(frame.width / width, frame.height / height);
  const scale = Math.min(Math.max(wanted, cover), Math.min(cover * PAIR_ZOOM_MAX, 1));
  const place = (frameSide: number, imageSide: number, centre: number) => Math.min(0, Math.max(frameSide - imageSide * scale, frameSide / 2 - centre * scale));
  const left = place(frame.width, image.width, x + width / 2);
  const top = place(frame.height, image.height, y + height / 2);
  const from = Math.max(0, x * scale + left);
  const to = Math.min(frame.width, (x + width) * scale + left);
  if (to - from < PAIR_ZONE_VISIBLE * width * scale - 0.01) return null;
  return { left, top, width: image.width * scale, height: image.height * scale };
}

export interface SeenPair {
  frame: PairFrame;
  /** L'image vue entière dans son cadre. */
  seen: Box;
}

/** La paire, ou null (le Résultat garde alors sa grande photo et la petite vignette carrée). */
export function seenPair(image: { size: Size | null; crop: CropRect | null } | null, contentWidth: number, windowHeight: number, fontScale: number): SeenPair | null {
  if (!image || !usable(contentWidth) || !usable(windowHeight) || fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM) return null;
  const frame = pairFrame(contentWidth, windowHeight, fontScale);
  const seen = seenImageBox(image.size, image.crop, { width: frame.seen, height: frame.height });
  return seen ? { frame, seen } : null;
}

/** Où est posée la photo de la boutique : dans la moitié droite de la paire, calée à gauche avec la suivante qui dépasse,
 * ou seule, dans une place à sa forme (heroSingle). */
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

/** Le moment d'une vidéo comme un lecteur l'écrit : « 0:08 ». */
export function momentClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
