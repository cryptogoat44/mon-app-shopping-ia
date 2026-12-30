// Les récompenses d'achat, pour un écran : l'état partagé (lib/rewards.ts),
// demandé une fois par compte. null : inconnu, ou serveur sans affiliation.
import { useEffect, useSyncExternalStore } from "react";
import type { AffiliationStatus } from "@monapp/shared-types";
import { useAuth } from "./auth-context";
import { ensureRewards, onRewards, rewards } from "./rewards";

export function useRewards(): AffiliationStatus | null {
  const userId = useAuth().session?.user.id ?? null;
  const status = useSyncExternalStore(onRewards, rewards, rewards);
  useEffect(() => {
    void ensureRewards(userId);
  }, [userId]);
  return userId ? status : null;
}
