import { Platform } from "react-native";

/** Menu d'iOS : une feuille monte une fois le menu replié (son mouvement dure environ 0,3 s ; le même délai que
 * components/avatar-photo-flow.tsx). Sur iPhone, une fenêtre demandée pendant qu'un menu se referme n'est pas montrée. */
export const NATIVE_MENU_CLOSE_MS = 400;

/** Ouvrir une feuille depuis l'action d'un menu : sur iPhone, après le repli du menu d'iOS ; ailleurs (la feuille de
 * repli de components/action-menu.tsx a déjà fini de descendre quand l'action part), tout de suite. */
export function afterMenuCloses(run: () => void): void {
  if (Platform.OS === "ios") setTimeout(run, NATIVE_MENU_CLOSE_MS);
  else run();
}
