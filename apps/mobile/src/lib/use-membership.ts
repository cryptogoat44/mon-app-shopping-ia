// Les formules, pour un écran : l'état partagé (lib/membership.ts), demandé une
// fois par compte. null : inconnu, ou serveur sans formules ; ne rien montrer.
import { useEffect, useSyncExternalStore } from "react";
import type { MembershipStatus } from "@monapp/shared-types";
import { useAuth } from "./auth-context";
import { ensureMembership, membership, membershipReading, membershipRecalled, onMembership } from "./membership";

export function useMembership(): MembershipStatus | null {
  const userId = useAuth().session?.user.id ?? null;
  const status = useSyncExternalStore(onMembership, membership, membership);
  useEffect(() => {
    void ensureMembership(userId);
  }, [userId]);
  return userId ? status : null;
}

/** La toute première lecture est encore en route : ce qui dépend des formules attend, au lieu de s'afficher puis de disparaître. */
export function useMembershipReading(): boolean {
  return useSyncExternalStore(onMembership, membershipReading, membershipReading);
}

/** Ce qui est montré vient encore de la dernière ouverture : le serveur n'a pas (ou pas encore) répondu. */
export function useMembershipRecalled(): boolean {
  return useSyncExternalStore(onMembership, membershipRecalled, membershipRecalled);
}
