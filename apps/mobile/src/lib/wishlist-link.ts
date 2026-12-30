// « Voir mes Envies » après « Garder » (lot « premier essai ») : le Profil
// s'ouvre directement sur l'onglet Envies. Sans ce paramètre, il s'ouvre sur
// son premier onglet, Lifestyle (retours du build 12, point 49, 17 décembre
// 2026). Imports relatifs : fichier testé par vitest.
import type { useRouter } from "expo-router";
import { clearDraft } from "./spot-draft";

type Router = ReturnType<typeof useRouter>;

export type ProfileSegment = "vault" | "lifestyle" | "wishlist";

/** Valeur du paramètre `segment` de l'écran Profil qui ouvre les Envies. */
export const WISHLIST_SEGMENT = "wishlist";
/** Et celle qui ouvre Mes achats (la notification d'un achat confirmé). */
export const PURCHASES_SEGMENT = "vault";

/** Onglet demandé dans l'adresse du Profil ; null : l'onglet habituel (le premier, Lifestyle). */
export function requestedProfileSegment(param: string | string[] | undefined): ProfileSegment | null {
  return param === WISHLIST_SEGMENT || param === PURCHASES_SEGMENT ? param : null;
}

/** Depuis un résultat du Spotter : comme « Fermer » (les étapes du Spotter
 * quittent l'historique), mais vers le Profil, onglet Envies. */
export function openWishlistFromSpotter(router: Router): void {
  clearDraft();
  router.dismissTo({ pathname: "/profile", params: { segment: WISHLIST_SEGMENT } });
}
