import { useCallback, useState, useSyncExternalStore } from "react";
import { useFocusEffect } from "expo-router";
import type { MembershipStatus } from "@monapp/shared-types";
import { useAuth } from "@/lib/auth-context";
import { formulasForSale } from "@/lib/formulas-for-sale";
import { memberSees } from "@/lib/formulas";
import { refreshMembership } from "@/lib/membership";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { onPurchaseWaiting, purchaseWaiting, retryPurchases } from "@/lib/store-purchase";
import { ensureTryonStatus } from "@/lib/tryon-status";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { useMembership } from "@/lib/use-membership";
import { useTryonStatus } from "@/lib/use-tryon-status";

/** La formule du membre, pour un écran qui la montre : relue à son ouverture et au retour dans l'app (un abonnement se change aussi
 * dans les réglages d'Apple). `asked` : la question a eu sa réponse, « rien » veut dire rien. `forSale` : les formules se vendent à
 * ce membre (l'essayage lui est ouvert : son état est donc lu aussi). `waiting` : un achat attend encore d'être enregistré ; il est
 * renvoyé à chaque relecture. */
export function useFreshMembership(): { status: MembershipStatus | null; forSale: boolean; asked: boolean; waiting: boolean; refresh: () => Promise<RefreshOutcome> } {
  const userId = useAuth().session?.user.id ?? null;
  const member = useMembership();
  const tryon = useTryonStatus();
  const waiting = useSyncExternalStore(onPurchaseWaiting, purchaseWaiting, purchaseWaiting);
  const [asked, setAsked] = useState(false);
  const refresh = useCallback(async (): Promise<RefreshOutcome> => {
    void retryPurchases();
    try {
      const [read] = await Promise.all([refreshMembership(), ensureTryonStatus(userId)]);
      return read ? "done" : "failed";
    } catch {
      return "failed";
    } finally {
      setAsked(true);
    }
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );
  useForegroundReturn(() => void refresh());
  return { status: memberSees(member, tryon), forSale: formulasForSale(member, tryon), asked, waiting, refresh };
}
