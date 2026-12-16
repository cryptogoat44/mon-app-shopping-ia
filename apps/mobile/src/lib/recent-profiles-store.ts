// « Récents » de la recherche de profils (lib/recent-profiles.ts), rangés par
// AsyncStorage (localStorage sur le site), sur ce téléphone seulement. À part
// pour que la session (auth-context.tsx) puisse les effacer à la déconnexion
// sans charger le Fil.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createRecentProfilesStore } from "./recent-profiles";

export const recentProfiles = createRecentProfilesStore(AsyncStorage);

/** Un compte bloqué (menu « Signaler / Bloquer », retrait d'un abonné) quitte « Récents » : ni son nom ni sa photo ne
 * restent sur le téléphone (relecture du build 11). `owner` : le compte connecté. */
export function forgetBlockedProfile(owner: string | null | undefined, id: string): void {
  if (owner) void recentProfiles.forget(owner, id);
}
