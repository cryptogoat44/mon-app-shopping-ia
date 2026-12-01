// Retours du build 4 (lot « résultats », capture 02) : sur la grande carte,
// la rangée des mentions (« Boutique officielle de la marque ⓘ », « En stock ⓘ »,
// « Le moins cher ») remonte sous la ligne du prix pour garder la rangée
// d'actions visible sans défiler (lot « finitions de l'œil »). Elle ne remonte
// que du vide réellement libre au-dessus de son texte : ce vide rétrécit quand
// le texte grossit (grand texte), et la rangée ne doit jamais mordre sur le
// prix ni sur « Ce n'est pas la bonne pièce ? ». Logique pure, testée.

/** Hauteur de la zone touchable d'une mention (son texte y est centré). */
const MARK_ZONE = 32;
/** Hauteur naturelle d'un texte de 12 points au texte normal. */
const MARK_TEXT = 14;
/** « Le moins cher » : la pastille pleine ajoute 2 points en haut et en bas, et un peu d'arrondi. */
const BADGE_EXTRA = 5;

/** De combien (en points, entier, jamais négatif) la rangée des mentions
 * remonte sous la ligne du prix : 8 au texte normal (6 avec « Le moins
 * cher »), moins au grand texte, 0 quand le texte remplit sa zone. */
export function marksPullUp(fontScale: number, withBadge: boolean): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const content = MARK_TEXT * scale + (withBadge ? BADGE_EXTRA : 0);
  const free = Math.floor((MARK_ZONE - content) / 2);
  return Math.max(0, Math.min(withBadge ? 6 : 8, free));
}
