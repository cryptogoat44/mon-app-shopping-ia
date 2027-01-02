import { StyleSheet } from "react-native";
import { getActiveScheme, readInScheme, type ColorScheme } from "./tokens";

// Feuilles de style calculées pour le thème actif (lot 3). Avant, chaque
// écran figeait ses couleurs au chargement (StyleSheet.create au niveau du
// fichier) : impossible de changer de thème. `themedStyles(() => ({ … }))`
// calcule la feuille une fois par thème, à la première utilisation, et
// `styles.xxx` renvoie toujours la version du thème en cours.

/** Pour chaque feuille : sa version dans un thème donné. */
const sheets = new WeakMap<object, (scheme: ColorScheme) => unknown>();

export function themedStyles<T extends StyleSheet.NamedStyles<T>>(factory: () => T): T {
  const cache: Partial<Record<ColorScheme, T>> = {};
  const inScheme = (scheme: ColorScheme): T => (cache[scheme] ??= readInScheme(scheme, () => StyleSheet.create(factory())));
  const themed = new Proxy({} as T, {
    get: (_target, key: string) => inScheme(getActiveScheme())[key as keyof T],
  });
  sheets.set(themed, inScheme);
  return themed;
}

/** La même feuille dans un thème choisi, quel que soit celui de l'app : une scène sombre le jour comme la nuit
 * (la cabine de l'essayage, lib/on-night.ts). */
export function stylesIn<T extends object>(styles: T, scheme: ColorScheme): T {
  return (sheets.get(styles)?.(scheme) as T | undefined) ?? styles;
}
