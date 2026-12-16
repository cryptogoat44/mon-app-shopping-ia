// Premier écran (app/bienvenue.tsx, croquis 16 validé le 14 décembre 2026) : la hauteur de l'image centrale.
// Charte d'homogénéité (R18, R20 : « le premier écran défile quand le texte est très grand », 16 décembre 2026) :
// l'écran est maintenant une page qui défile. Dans une page qui défile, une vue ne cède plus sa hauteur d'elle-même
// (avant : `flexShrink`, sur un écran fixe) ; on mesure donc la place laissée par le reste (le haut, le texte, le bas)
// et l'image prend ce qui reste, entre la moitié et toute sa hauteur. Le texte encore trop grand : la page défile.
// Logique pure, lue par vitest.

/** La hauteur dessinée de l'image (components/welcome-visual.tsx) ; elle ne descend pas sous la moitié. */
export const WELCOME_VISUAL_HEIGHT = 244;
export const WELCOME_VISUAL_MIN_HEIGHT = WELCOME_VISUAL_HEIGHT / 2;

/** `viewport` : la hauteur de la page à l'écran (0 tant qu'elle n'est pas mesurée) ; `rest` : tout ce qui n'est pas
 * l'image (le haut, le texte, le bas, les marges du milieu). */
export function welcomeVisualHeight(viewport: number, rest: number): number {
  if (!(viewport > 0)) return WELCOME_VISUAL_HEIGHT;
  return Math.min(WELCOME_VISUAL_HEIGHT, Math.max(WELCOME_VISUAL_MIN_HEIGHT, Math.floor(viewport - rest)));
}
