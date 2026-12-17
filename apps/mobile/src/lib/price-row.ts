// Retours du build 4 (lot « résultats », capture 02) : sur la grande carte,
// la rangée des mentions (« Boutique officielle de la marque ⓘ », « En stock ⓘ »,
// « Le moins cher ») remonte sous la ligne du prix pour garder la rangée
// d'actions visible sans défiler (lot « finitions de l'œil »). Elle ne remonte
// que du vide réellement libre au-dessus de son texte : ce vide rétrécit quand
// le texte grossit (grand texte), et la rangée ne doit jamais mordre sur le
// prix ni sur « Ce n'est pas la bonne pièce ? ». Logique pure, testée.
// Import relatif : fichier lu par vitest.
import { space } from "../theme/tokens";

/** Hauteur de la zone touchable d'une mention (son texte y est centré). */
const MARK_ZONE = 32;
/** Hauteur naturelle d'un texte de 12 points au texte normal. */
const MARK_TEXT = 14;
/** « Le moins cher » : la pastille pleine ajoute 2 points en haut et en bas, et un peu d'arrondi. */
const BADGE_EXTRA = 5;
/** « Le moins cher » : le vide gardé, à toute taille du texte, entre la ligne du dessus (le prix et sa boutique) et le
 * haut de la pastille. Retours du build 12 dans le simulateur (point 45, 17 décembre 2026) : avec une boutique sur deux
 * lignes, la pastille (remontée de 6 points, à moins d'un point du texte) recouvrait la deuxième ligne. Point 57 (même
 * recette, build 12 lot 3) : le jeton du plus petit écart (space.xs) ; la rangée centre vraiment la pastille dans sa
 * zone (`alignContent: "center"` du style `marks` de spot/result.tsx), comme ce calcul le suppose. */
export const BADGE_CLEARANCE = space.xs;

/** De combien (en points, entier) la rangée des mentions remonte sous la ligne du prix : sans pastille, 8 au texte
 * normal, moins au grand texte, 0 quand le texte remplit sa zone (jamais négatif). Avec « Le moins cher » (ou la
 * rangée réservée pour lui), seulement le vide libre au-dessus de la pastille MOINS 4 points (BADGE_CLEARANCE) : 2 au
 * texte normal ; au grand texte, une valeur négative fait DESCENDRE la rangée, pour que la pastille reste toujours à
 * 4 points au moins sous la boutique, qu'elle tienne sur une ligne ou sur deux. */
export function marksPullUp(fontScale: number, withBadge: boolean): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const content = MARK_TEXT * scale + (withBadge ? BADGE_EXTRA : 0);
  const free = Math.floor((MARK_ZONE - content) / 2);
  if (withBadge) return Math.max(0, free) - BADGE_CLEARANCE;
  return Math.max(0, Math.min(8, free));
}
