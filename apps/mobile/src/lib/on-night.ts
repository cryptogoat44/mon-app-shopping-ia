import { createContext, useContext } from "react";
import { color, darkPalette, getActiveScheme, type ColorScheme, type Palette } from "../theme/tokens";
import { stylesIn } from "../theme/themed-styles";

/** Sur une scène toujours sombre, le jour comme la nuit (la cabine de l'essayage, components/tryon-cabin.tsx) : les
 * composants communs qu'on y pose (bouton, rangée d'actions, soie, « Lien affilié ») prennent leurs couleurs de nuit.
 * Comme `OnWater` et `InSheet`, ils le lisent eux-mêmes ; partout ailleurs, rien ne change. */
export const OnNight = createContext(false);

/** Le thème dans lequel ce composant se dessine. */
export function useScheme(): ColorScheme {
  return useContext(OnNight) ? "dark" : getActiveScheme();
}

/** Les couleurs de ce composant, là où il est posé. */
export function usePaint(): Readonly<Palette> {
  return useContext(OnNight) ? darkPalette : color;
}

/** Les couleurs et la feuille de style de ce composant, là où il est posé. */
export function useLook<T extends object>(styles: T): { look: T; paint: Readonly<Palette> } {
  return useContext(OnNight) ? { look: stylesIn(styles, "dark"), paint: darkPalette } : { look: styles, paint: color };
}
