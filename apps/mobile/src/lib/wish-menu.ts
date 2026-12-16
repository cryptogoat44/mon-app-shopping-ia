import { Platform } from "react-native";
import { t } from "@/i18n";
import type { MenuAction } from "@/lib/native-menus";

// « Partager » une envie, en actions de menu (charte d'homogénéité du 16 décembre 2026, règles R2 et R4) : la case
// « Partager » de la fiche d'une envie (app/(app)/envie.tsx) et le sous-menu « Partager › » de l'appui long sur une
// envie de la grille (components/wishlist-panel.tsx) ouvrent la MÊME liste, dans le même ordre : « Envoyer à quelqu'un
// sur Spotto », « Envoyer dans une conversation » (messagerie disponible), « Partager hors de Spotto » (avec un lien de
// boutique). Toujours un geste volontaire (lot 5) : rien ne part sans qu'on le choisisse.
// Le site ne propose pas « Partager hors de Spotto » dans un menu : sa feuille de repli lance l'action une fois
// redescendue, hors du geste, et le navigateur refuserait alors le partage ou la copie du lien ; la fiche garde pour lui
// son bouton, qui part dans le geste même.

export interface WishShareTargets {
  /** « Envoyer à quelqu'un sur Spotto » (écran /envoyer-envie). */
  sendToSomeone: () => void;
  /** « Envoyer dans une conversation » : null sans la messagerie. */
  sendToConversation: (() => void) | null;
  /** « Partager hors de Spotto » : null sans lien de boutique. */
  shareOutside: (() => void) | null;
}

/** Le menu peut-il porter « Partager hors de Spotto » ? (Pas sur le site : voir plus haut.) */
export function shareOutsideInMenu(platform: string = Platform.OS): boolean {
  return platform !== "web";
}

/** Les cibles du partage d'une envie, dans l'ordre. */
export function wishShareActions(targets: WishShareTargets, platform: string = Platform.OS): MenuAction[] {
  const actions: MenuAction[] = [{ key: "send", label: t.wishlistItem.sendToSomeone, systemImage: "paperplane", onPress: targets.sendToSomeone }];
  if (targets.sendToConversation) actions.push({ key: "conversation", label: t.messages.sendToConversation, systemImage: "person.crop.circle", onPress: targets.sendToConversation });
  if (targets.shareOutside && shareOutsideInMenu(platform)) actions.push({ key: "outside", label: t.wishlistItem.shareOutside, systemImage: "square.and.arrow.up", onPress: targets.shareOutside });
  return actions;
}
