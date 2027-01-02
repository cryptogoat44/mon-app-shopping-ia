import { AccessibilityInfo, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import type { WishAlertState } from "@monapp/shared-types";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { updateWishAlert } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { alertChoiceTurnsOn, alertLineRequest, type AlertLineChoice } from "@/lib/keep-alert";
import { syncPushDevice } from "@/lib/push";
import { wishAlertsStatus } from "@/lib/wish-alerts";

/** L'alerte choisie dans la page (components/price-alert-card.tsx), enregistrée comme depuis la cloche
 * (components/wish-alert-sheet.tsx) : la première allume aussi « Alertes prix et stock », la réussite se sent sous le
 * doigt, VoiceOver l'entend. `offerPush` : l'explication des notifications, une seule fois, après l'enregistrement
 * (« Plus tard » n'enlève pas l'alerte). `quiet` : « Garder » vient déjà de vibrer.
 * Lève une erreur en cas d'échec : la ligne la dit, et rien n'a changé. */
export function useAlertLine(offerPush: () => void) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  return async function saveAlertLine(wishId: string, choice: AlertLineChoice, before: WishAlertState | null, { quiet = false }: { quiet?: boolean } = {}): Promise<WishAlertState> {
    const request = alertLineRequest(choice, before, wishAlertsStatus());
    const saved = await updateWishAlert(wishId, request);
    if (!saved) throw new Error("alert_state_unreadable");
    if (request.enableAlerts && userId) syncPushDevice(userId).catch(() => {});
    const on = alertChoiceTurnsOn(choice);
    if (choice !== "restock" && choice !== "noRestock") track("price_watch_changed", { origin: on ? "page" : "undo" });
    if (on && !quiet) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    else if (!on) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(on ? t.wishAlerts.saved : t.wishAlerts.cellCut);
    if (on) offerPush();
    return saved;
  };
}
