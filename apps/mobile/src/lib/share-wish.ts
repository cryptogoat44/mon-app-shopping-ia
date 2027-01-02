import { Platform, Share } from "react-native";
import * as Clipboard from "expo-clipboard";
import type { WishlistItem } from "@monapp/shared-types";
import { track } from "./analytics";
import { t } from "../i18n";
import { linkToShare } from "./affiliate-link";
import { afterForeignScreen } from "./foreign-screen";

// Partager une envie hors de Spotto (lot 5, 5.C) : un geste volontaire, par
// la feuille de partage du téléphone. Les envies sont privées : aucune page
// publique n'est créée, on partage le lien de la boutique elle-même, jamais
// un lien affilié (30 décembre 2026, lib/affiliate-link.ts, linkToShare).
// Seul cas restant, une réponse d'un ancien serveur qui n'a que le lien
// affilié : la mention voyage alors avec lui, même quand il est copié.

type ShareableWish = Pick<WishlistItem, "title" | "merchantName" | "merchantUrl" | "affiliateUrl">;

/** Le lien partagé : celui de la boutique ; null sans marchand. */
export function wishShareLink(item: ShareableWish): string | null {
  return linkToShare(item).url;
}

/** true quand le lien partagé est un lien affilié (mention obligatoire). */
export function wishShareIsAffiliate(item: ShareableWish): boolean {
  return linkToShare(item).affiliate;
}

/** Le marchand à citer, sauf s'il figure déjà dans le titre : « Sac | ASOS »
 * ne devient pas « Sac | ASOS chez ASOS » (comparaison sans les majuscules). */
function merchantToMention(item: ShareableWish): string | null {
  const merchant = item.merchantName?.trim();
  if (!merchant) return null;
  return item.title.toLowerCase().includes(merchant.toLowerCase()) ? null : item.merchantName;
}

/** Le texte partagé : la pièce, le marchand, le lien et, s'il y a lieu, la mention. */
export function wishShareMessage(item: ShareableWish): string | null {
  const link = wishShareLink(item);
  if (!link) return null;
  const mention = wishShareIsAffiliate(item) ? ` ${t.wishlistItem.affiliateMention}` : "";
  return `${t.wishlistItem.shareMessage(item.title, merchantToMention(item))}\n${link}${mention}`;
}

/** « Copier le lien » de la feuille « Envoyer » (croquis 39, validé par le fondateur le 16 décembre 2026) : le même
 * texte que le partage, mention « lien affilié » comprise. true : copié (prévenir l'utilisateur). */
export async function copyWishLink(item: ShareableWish): Promise<boolean> {
  const message = wishShareMessage(item);
  if (!message) return false;
  // La copie de secours d'expo-clipboard rend false au lieu de lever : rien n'a été copié.
  const copied = await Clipboard.setStringAsync(message).catch(() => false);
  if (copied === false) return false;
  track("wish_shared_external", { method: "copy", affiliate: wishShareIsAffiliate(item) });
  return true;
}

/** Feuille de partage du système ; sur un navigateur sans partage, copie le
 * texte (mention comprise). "copied" : prévenir l'utilisateur. */
export async function shareWishOutside(item: ShareableWish): Promise<"shared" | "copied" | "cancelled"> {
  const message = wishShareMessage(item);
  if (!message) return "cancelled";
  const affiliate = wishShareIsAffiliate(item);
  try {
    if (Platform.OS === "web") {
      if (typeof navigator !== "undefined" && "share" in navigator) {
        await navigator.share({ text: message });
        track("wish_shared_external", { method: "native", affiliate });
        return "shared";
      }
      await Clipboard.setStringAsync(message);
      track("wish_shared_external", { method: "copy", affiliate });
      return "copied";
    }
    // Fermer la feuille de partage sans choisir d'app n'est pas un partage.
    const { action } = await afterForeignScreen(Share.share({ message }));
    if (action !== Share.sharedAction) return "cancelled";
    track("wish_shared_external", { method: "native", affiliate });
    return "shared";
  } catch {
    return "cancelled";
  }
}
