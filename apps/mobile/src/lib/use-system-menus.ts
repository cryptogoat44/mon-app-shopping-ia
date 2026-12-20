import { Platform, useWindowDimensions } from "react-native";
import { systemMenusUsable } from "./native-menus";

/** Point 72 des retours du build 12 : vrai quand le menu d'iOS peut porter le bouton dessiné par l'app (iOS 26 à toutes
 * les tailles du texte ; iOS 18 jusqu'à la plus grande taille ordinaire), faux sinon (site, Android, iOS 18 aux tailles
 * d'accessibilité) : l'écran montre alors la feuille de repli de l'app. Suit la taille du texte EN DIRECT
 * (useWindowDimensions, comme les autres calculs de taille ; lib/use-font-scale.ts). Logique : lib/native-menus.ts. */
export function useSystemMenus(): boolean {
  const { fontScale } = useWindowDimensions();
  return systemMenusUsable(Platform.OS, Platform.Version, fontScale);
}
