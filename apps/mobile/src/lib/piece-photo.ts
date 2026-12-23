// La photo du haut de la fiche d'une envie et d'un achat (version 6), calée sur la marge gauche, jamais plus haute que
// cette part de l'écran : le prix et « Voir chez … » se lisent sans défiler. Le squelette prend la même place. Géométrie
// pure ; imports relatifs : fichier lu par vitest.
import type { Size } from "./crop-geometry";
import { FILL_TOLERANCE } from "./piece-image";
import { heroSingle, PIECE_RATIO } from "./seen-pair";
import { contentWidth } from "./text-fit";

/** La part de la hauteur de l'écran que la photo prend au plus. */
export const PIECE_PHOTO_SHARE = 0.47;

export interface PiecePhotoPlace {
  /** La place habituelle : une photo 4:5, ou encore inconnue (le squelette). */
  frame: Size;
  /** La largeur du contenu. */
  room: number;
}

/** La place habituelle sur cet écran : toute la largeur quand une photo 4:5 la remplit (rognée de 12 % au plus, comme
 * partout) ; sinon (écran court ou étroit) une place en 4:5. */
export function piecePhotoPlace(windowWidth: number, windowHeight: number): PiecePhotoPlace {
  const room = contentWidth(windowWidth);
  const tallest = windowHeight > 0 ? Math.round(windowHeight * PIECE_PHOTO_SHARE) : Number.POSITIVE_INFINITY;
  const height = Math.min(Math.round(room / PIECE_RATIO), tallest);
  const fills = Math.abs((PIECE_RATIO * height) / room - 1) <= FILL_TOLERANCE;
  return { frame: { width: fills ? room : Math.round(height * PIECE_RATIO), height }, room };
}

/** Deux images de la même forme, à 1 % près (la vignette et la grande photo d'une même pièce) : la place ne bouge pas. */
export function samePhotoShape(a: Size, b: Size): boolean {
  return Math.abs((a.width * b.height) / (a.height * b.width) - 1) < 0.01;
}

/** Sa vraie place, sa taille connue : la règle du Résultat (heroSingle), le cadre prend la forme de la photo. Aussi large
 * que la page (un carré, une photo en largeur) : toujours entière. Une vraie petite photo garde la place habituelle. */
export function piecePhotoFrame(photo: Size | null, place: PiecePhotoPlace, honest: boolean): Size {
  const frame = heroSingle(photo, place.frame, place.room, honest);
  if (!photo || frame === place.frame || frame.width < place.room) return frame;
  return { width: frame.width, height: Math.min(frame.height, Math.round((frame.width * photo.height) / photo.width)) };
}
