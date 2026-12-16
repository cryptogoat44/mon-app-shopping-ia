// Le site sur un écran d'ordinateur (revue « site web » du 16 décembre 2026 ; croquis 37 « Le site sur ordinateur »,
// validé par le fondateur le 16 décembre 2026 : « Croquis 34 à 38 validés »). Avant, chaque page publique était l'écran
// du téléphone posé au milieu d'une fenêtre vide : le pied de la connexion collé au bas de la fenêtre, 350 px sous le
// formulaire, « ‹ » au bord gauche, la page look sur une seule colonne. Ici, les seuils, une seule fois pour tout le
// site. Sur l'iPhone, rien ne change : ces largeurs ne sont jamais atteintes (pas d'iPad, app.json), et la plateforme
// est vérifiée en plus.
// Imports relatifs : ce fichier est testé par vitest, qui ne connaît pas l'alias « @/ ».
import { size } from "../theme/tokens";

/** Au-delà, une fenêtre d'ordinateur : le pied des écrans de connexion suit le formulaire (au lieu du bas de la
 * fenêtre, sous le pouce sur un téléphone). */
export const SITE_WIDE_MIN_WIDTH = 600;

/** Au-delà, la page look passe sur deux colonnes, sous la barre du mot-symbole (croquis 37 : « à partir d'environ
 * 900 px »). */
export const SITE_TWO_COLUMNS_MIN_WIDTH = 900;

/** Les deux colonnes de la page look : deux colonnes de téléphone côte à côte (croquis 37 : 460 et 452 px, 48 px
 * entre elles, centrées). */
export const SITE_TWO_COLUMNS_MAX_WIDTH = size.contentMaxWidth * 2;

/** « phone » : le dessin du téléphone (iPhone, ou fenêtre étroite) ; « wide » : une fenêtre d'ordinateur ;
 * « two-columns » : assez large pour les deux colonnes de la page look. */
export type SiteLayout = "phone" | "wide" | "two-columns";

export function siteLayout(platform: string, width: number): SiteLayout {
  if (platform !== "web") return "phone";
  if (width >= SITE_TWO_COLUMNS_MIN_WIDTH) return "two-columns";
  return width >= SITE_WIDE_MIN_WIDTH ? "wide" : "phone";
}

/** Site : le niveau d'un titre de section (revue « site web » du 16 décembre 2026). react-native-web fait de chaque
 * titre (`accessibilityRole="header"`) un <h1>, sauf avec `aria-level` : 14 <h1> sur les Conditions, et un lecteur
 * d'écran ne pouvait pas sauter de rubrique en rubrique. À poser à côté du rôle : `{...headingLevel(2)}` (<h2>) pour une
 * rubrique, 3 pour une question de l'aide. Le grand titre de la page reste le seul <h1>. L'iPhone ignore cette
 * propriété, que les types de React Native ne connaissent pas (d'où le type vide). */
export function headingLevel(level: 2 | 3): object {
  return { "aria-level": level };
}
