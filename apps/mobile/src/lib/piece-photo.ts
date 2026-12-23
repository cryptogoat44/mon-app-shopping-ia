// La photo du haut de la fiche d'une envie et d'un achat (version 6) : toute la largeur, en 4:5, mais jamais plus que
// cette part de la hauteur de l'écran ; le prix et « Voir chez … » se lisent alors sans défiler. Le squelette prend la
// même mesure : rien ne bouge quand la fiche arrive.
import { contentWidth } from "./text-fit";

/** La part de la hauteur de l'écran que la photo prend au plus. */
export const PIECE_PHOTO_SHARE = 0.47;

/** La forme (largeur sur hauteur) du cadre de la photo, sur cet écran. */
export function piecePhotoRatio(windowWidth: number, windowHeight: number): number {
  const width = contentWidth(windowWidth);
  const tallest = Math.round(windowHeight * PIECE_PHOTO_SHARE);
  return tallest > 0 && width > 0 ? width / Math.min(width * 1.25, tallest) : 4 / 5;
}
