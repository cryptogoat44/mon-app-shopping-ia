import { useState } from "react";
import { Pressable, Text } from "react-native";
import * as Haptics from "expo-haptics";
import type { MemberRow } from "@monapp/shared-types";
import { ApiError, blockUser, removeFollower } from "@/lib/api";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { useToast } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { forgetBlockedProfile } from "@/lib/recent-profiles-store";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, useSheetContent } from "@/components/sheet";

// Retirer un abonné (lot « vie sociale ») : une confirmation, jamais un seul
// geste. La personne n'est pas prévenue. Compte public : elle peut se
// réabonner aussitôt — la feuille le dit, et propose de la bloquer (avec sa
// propre confirmation).

type Step = "confirm" | "confirmBlock";

interface RemoveFollowerSheetProps {
  /** L'abonné à retirer ; null : feuille fermée. */
  member: MemberRow | null;
  /** Le compte du membre connecté est public (ou le serveur ne connaît pas le compte privé). */
  publicAccount: boolean;
  onClose: () => void;
  /** L'abonné est retiré, ou bloqué : sa ligne quitte la liste. */
  onGone: (userId: string) => void;
}

export function RemoveFollowerSheet({ member: opened, publicAccount, onClose, onGone }: RemoveFollowerSheetProps) {
  const [step, setStep] = useState<Step>("confirm");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const owner = useAuth().session?.user.id;
  // Le nom reste affiché pendant que la feuille redescend (components/sheet.tsx).
  const member = useSheetContent(opened);

  function close() {
    onClose();
    setTimeout(() => setStep("confirm"), 300);
  }

  async function run(action: "remove" | "block") {
    if (!member || busy) return;
    setBusy(true);
    try {
      if (action === "remove") await removeFollower(member.id);
      else {
        await blockUser(member.id);
        // Build 11 : le compte bloqué quitte « Récents » de la recherche de profils.
        forgetBlockedProfile(owner, member.id);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(action === "remove" ? t.memberLists.removed : t.moderation.blockSuccess);
      onGone(member.id);
      close();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : action === "remove" ? t.memberLists.removeError : t.moderation.blockError);
    } finally {
      setBusy(false);
    }
  }

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer.
  return (
    <Sheet visible={opened !== null} onClose={close} closeLabel={t.moderation.cancel} style={styles.sheet}>
      {step === "confirm" ? (
        <>
          <Text style={styles.confirmText}>{member ? t.memberLists.removeConfirm(member.displayName) : ""}</Text>
          {publicAccount ? <Text style={styles.note}>{t.memberLists.removeNotePublic}</Text> : null}
          <Pressable
            style={[styles.item, publicAccount ? styles.itemBorder : null, busy ? styles.busy : null]}
            onPress={() => void run("remove")}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={member ? t.memberLists.removeLabel(member.displayName) : t.memberLists.remove}
            accessibilityState={{ disabled: busy }}
            testID="confirmer-retrait"
          >
            <Text style={[styles.itemLabel, styles.itemLabelDestructive]}>{t.memberLists.remove}</Text>
          </Pressable>
          {publicAccount ? (
            <Pressable style={styles.item} onPress={() => setStep("confirmBlock")} disabled={busy} accessibilityRole="button" accessibilityLabel={t.moderation.block}>
              <Text style={styles.itemLabel}>{t.moderation.block}</Text>
            </Pressable>
          ) : null}
        </>
      ) : (
        <>
          <Text style={styles.confirmText}>{t.moderation.blockConfirm}</Text>
          <Pressable
            style={[styles.item, busy ? styles.busy : null]}
            onPress={() => void run("block")}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t.moderation.blockConfirmCta}
            accessibilityState={{ disabled: busy }}
          >
            <Text style={[styles.itemLabel, styles.itemLabelDestructive]}>{t.moderation.blockConfirmCta}</Text>
          </Pressable>
        </>
      )}
      <Pressable style={styles.cancel} onPress={close} accessibilityRole="button" accessibilityLabel={t.moderation.cancel}>
        <Text style={styles.cancelLabel}>{t.moderation.cancel}</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { paddingBottom: space.xl },
  confirmText: { fontSize: font.body, color: color.encre, textAlign: "center", paddingHorizontal: space.lg, paddingBottom: space.sm, lineHeight: 22 },
  note: { fontSize: font.secondary, color: color.acier, textAlign: "center", paddingHorizontal: space.lg, paddingBottom: space.md, lineHeight: 19 },
  item: { minHeight: 44, paddingVertical: space.md, paddingHorizontal: space.lg, alignItems: "center", justifyContent: "center" },
  itemBorder: { borderBottomWidth: 1, borderBottomColor: color.filet },
  itemLabel: { fontSize: font.body, color: color.encre, fontWeight: "500" },
  itemLabelDestructive: { color: color.danger },
  busy: { opacity: 0.6 },
  cancel: { marginTop: space.sm, marginHorizontal: space.lg, minHeight: 44, paddingVertical: space.md, alignItems: "center", backgroundColor: color.plinthe, borderRadius: radius.md },
  cancelLabel: { fontSize: font.body, color: color.encre, fontWeight: "600" },
}));
