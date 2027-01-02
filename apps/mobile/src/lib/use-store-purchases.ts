// Les achats de l'App Store, suivis tant que le membre est connecté (monté une fois, app/(app)/_layout.tsx) : un achat fait app
// fermée, « Demander à acheter » accordé plus tard, un renouvellement. Rien ne part (ni connexion à l'App Store, ni module chargé)
// si le serveur ne vend aucune formule ou si ce build n'a pas la boutique.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth-context";
import { connectivity } from "@/lib/connectivity";
import { ensureMembership, membership, onMembership } from "@/lib/membership";
import { retryPurchases, startPurchases, storeAvailable } from "@/lib/store-purchase";
import { useForegroundReturn } from "@/lib/use-foreground-return";

// Un oui ou un non : l'app ne se redessine pas à chaque recherche comptée.
const sells = () => (membership()?.offers.length ?? 0) > 0;

export function useStorePurchases(): void {
  const userId = useAuth().session?.user.id ?? null;
  const open = useSyncExternalStore(onMembership, sells, sells) && storeAvailable();
  useEffect(() => {
    void ensureMembership(userId);
  }, [userId]);
  useEffect(() => (open && userId !== null ? startPurchases(userId) : undefined), [open, userId]);
  // Un achat qui n'a pas pu être enregistré repart au retour dans l'app et au retour de la connexion. La formule d'abord : app
  // ouverte hors ligne ou serveur en panne, elle n'est pas encore lue, et rien ne serait suivi (redemandée seulement dans ce cas).
  const wake = useCallback(() => void ensureMembership(userId).then(retryPurchases), [userId]);
  useForegroundReturn(wake);
  useEffect(() => connectivity.onRecovered(wake), [wake]);
}
