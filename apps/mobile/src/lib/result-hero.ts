// Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026, « Okay très bien ») :
// sur un iPhone courant (390 × 844), le prix, la boutique et « Voir chez … » se voient sans faire défiler ; sur un
// iPhone SE (375 × 667), au moins le prix. Avant, la grande image était un carré de toute la largeur : le bouton
// commençait sous la barre du bas. Elle est maintenant plafonnée à une part de la hauteur de l'écran (270 points sur
// 844, la mesure du croquis), la photo posée entière dans ce cadre plus large que haut (components/piece-tile.tsx).
// Quand le bouton est passé sous la rangée collée, une pastille « 375 € · Voir chez … » paraît dans la barre du haut,
// comme « Obtenir » sur l'App Store.
// Analyse « expérience » du 16 décembre 2026 (n° 14) : une recherche rouverte un autre jour dit quand ses prix ont été
// vus (« Prix vus le 3 décembre »).
// Logique pure, testée (tests/resultats-haut.test.ts). Imports relatifs : fichier lu par vitest.

/** Part de la hauteur de l'écran que la grande image peut prendre (croquis 29 : 270 points sur 844). */
export const HERO_SCREEN_SHARE = 0.32;

/** Jamais plus de deux fois plus large que haute (petite fenêtre du site, iPhone couché) : la photo reste lisible. */
export const HERO_MAX_RATIO = 2;

/** Forme (largeur / hauteur) du cadre de la grande image, pour une largeur de cadre et une hauteur d'écran : un carré
 * quand l'écran est assez haut, sinon un cadre plus large que haut. Mesures inconnues : le carré d'avant.
 * Recette du build 12 dans le simulateur (point 51, 17 décembre 2026) : au très grand texte, la barre du bas recouvrait
 * « Voir chez … » (le nom, le prix et le bouton grandissent, l'image non). La part de l'écran prise par l'image
 * diminue donc avec la taille du texte (`fontScale`, celle de l'iPhone) : divisée par elle, jamais sous la forme la
 * plus large (deux fois plus large que haute). Au texte normal (et plus petit), rien ne change. */
export function heroAspectRatio(width: number, windowHeight: number, fontScale = 1): number {
  if (!(Number.isFinite(width) && width > 0) || !(Number.isFinite(windowHeight) && windowHeight > 0)) return 1;
  const textScale = Number.isFinite(fontScale) && fontScale > 1 ? fontScale : 1;
  const height = Math.max(width / HERO_MAX_RATIO, Math.min(width, Math.round((windowHeight * HERO_SCREEN_SHARE) / textScale)));
  return width / height;
}

/** Place d'un bloc dans la page (haut et hauteur, en points), comme lib/result-scroll.ts. */
export interface BlockPlace {
  top: number;
  height: number;
}

/** La pastille « prix · Voir chez … » de la barre du haut : seulement quand le bouton « Voir chez … » de la grande
 * carte est entièrement passé sous la rangée de pastilles collée (`covered`, sa hauteur ; 0 tant qu'elle n'est pas
 * mesurée). Bouton absent ou pas encore mesuré : jamais. */
export function buyPillShown(scrollY: number, button: BlockPlace | null, covered = 0): boolean {
  if (!button || !(button.height > 0) || !Number.isFinite(scrollY)) return false;
  return scrollY + Math.max(0, covered) >= button.top + button.height;
}

/** Le texte de la pastille : le prix affiché puis le libellé du bouton ; sans prix, le libellé seul. */
export function buyPillText(price: string | null, buttonLabel: string): string {
  return price ? `${price}\u2002${buttonLabel}` : buttonLabel;
}

/** « Prix vus le … » : le jour de la recherche (« AAAA-MM-JJ »), seulement quand elle est rouverte (jamais juste après
 * la recherche) et qu'elle n'est pas d'aujourd'hui. Jour illisible : rien. */
export function pricesSeenDay(searchDay: string | null, today: string, reopened: boolean): string | null {
  if (!reopened || !searchDay || !/^\d{4}-\d{2}-\d{2}$/.test(searchDay)) return null;
  return searchDay === today ? null : searchDay;
}
