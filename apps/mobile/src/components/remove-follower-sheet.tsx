import { useRef } from "react";
import * as Haptics from "expo-haptics";
import type { MemberRow } from "@monapp/shared-types";
import { ApiError, removeFollower } from "@/lib/api";
import { confirmDestructive } from "@/lib/confirm";
import { t } from "@/i18n";
import { useToast } from "@/lib/toast-context";

// Retirer un abonné (lot « vie sociale ») : une confirmation, jamais un seul
// geste. La personne n'est pas prévenue.
// Charte d'homogénéité (16 décembre 2026, règle R3 ; croquis 18 « Supprimer, alerte au centre ») : plus de feuille.
// L'alerte au centre pose la question courte (« Retirer Alice de vos abonnés ? »), une ligne (« Cette personne ne sera
// pas prévenue. »), « Annuler » et « Retirer » en rouge ; seul ce bouton retire. Bloquer la personne reste dans le
// « ••• » de son profil (et dans l'appui long de sa ligne), avec sa propre alerte.

/** Le geste « Retirer » d'une ligne d'abonné : `ask(member)` pose la question ; `onGone` : sa ligne quitte la liste. */
export function useRemoveFollower(onGone: (userId: string) => void): (member: MemberRow) => void {
  const { showToast } = useToast();
  // Un seul retrait à la fois (deux alertes de suite ne retirent pas deux fois).
  const busy = useRef(false);

  async function run(member: MemberRow) {
    if (busy.current) return;
    busy.current = true;
    try {
      await removeFollower(member.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.memberLists.removed);
      onGone(member.id);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.memberLists.removeError);
    } finally {
      busy.current = false;
    }
  }

  return (member: MemberRow) =>
    confirmDestructive({
      title: t.memberLists.removeConfirm(member.displayName),
      message: t.memberLists.removeConfirmLine,
      confirmLabel: t.memberLists.remove,
      onConfirm: () => void run(member),
    });
}
