// Les récompenses d'achat, pour un écran : l'état partagé (lib/rewards.ts),
// demandé une fois par compte. null : inconnu, ou serveur sans affiliation.
import { useEffect, useSyncExternalStore } from "react";
import type { AffiliationStatus } from "@monapp/shared-types";
import { useAuth } from "./auth-context";
import { affiliateNow, ensureRewards, onRewardedShops, onRewards, rewardedShops, rewards } from "./rewards";

export function useRewards(): AffiliationStatus | null {
  const userId = useAuth().session?.user.id ?? null;
  const status = useSyncExternalStore(onRewards, rewards, rewards);
  useEffect(() => {
    void ensureRewards(userId);
  }, [userId]);
  return userId ? status : null;
}

/** La mention d'un lien : celle que dit la pièce, ou celle du lien que le membre vient d'ouvrir après « Activer ». */
export function useAffiliateNow(isAffiliate: boolean | undefined, url: string | null | undefined): boolean {
  return affiliateNow(useRewardedShops(), isAffiliate, url);
}

/** Pour une liste : l'écran lit une fois, puis applique la règle à chaque ligne. */
export function useRewardedShops(): ReadonlySet<string> {
  return useSyncExternalStore(onRewardedShops, rewardedShops, rewardedShops);
}
