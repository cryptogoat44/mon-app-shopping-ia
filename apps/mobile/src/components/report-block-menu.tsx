import { useEffect, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { REPORT_REASONS, type ReportReason } from "@monapp/shared-types";
import { ApiError, blockUser, reportContent } from "@/lib/api";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { useToast } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { forgetBlockedProfile } from "@/lib/recent-profiles-store";
import { reportReasonLabel } from "@/lib/moderation-labels";
import { isContentReport, reportMenuLabel, reportRequest } from "@/lib/report-target";
import { themedStyles } from "@/theme/themed-styles";

type Step = "root" | "report" | "confirmBlock";

interface ReportBlockMenuProps {
  visible: boolean;
  onClose: () => void;
  userId: string;
  postId?: string;
  /** Signaler un commentaire précis (Lot F) plutôt que la publication. */
  commentId?: string;
  /** Signaler une pièce reçue (lot 5) ; `userId` est alors la personne qui l'a envoyée. */
  pieceId?: string;
  /** Signaler un message reçu (lot messages) ; `userId` est la personne qui l'a envoyé. */
  messageId?: string;
  /** Signaler la collection d'un ami (lot modération des collections) ; `userId` est son auteur. */
  collectionId?: string;
  onBlocked?: (userId: string) => void;
  /** Chantier 3 (règle 1.2 d'Apple) : le contenu signalé (publication,
   * commentaire, pièce reçue) disparaît aussitôt de ce que voit la personne
   * qui l'a signalé ; le serveur ne le lui renvoie plus. */
  onReported?: () => void;
  /** Une action de plus, en tête du menu (migration 0046 : « Retirer ma
   * mention » sur un commentaire qui mentionne le lecteur). Le menu se ferme
   * avant de l'exécuter. */
  extraAction?: { label: string; onPress: () => void };
  /** Lot « messages, plus de confort » : la feuille des actions d'un message
   * a déjà fait choisir « Signaler » ou « Bloquer » ; le menu s'ouvre alors
   * sur la liste des motifs, ou sur la confirmation du blocage. */
  initialStep?: Step;
}

export function ReportBlockMenu({
  visible,
  onClose,
  userId,
  postId,
  commentId,
  pieceId,
  messageId,
  collectionId,
  onBlocked,
  onReported,
  extraAction,
  initialStep,
}: ReportBlockMenuProps) {
  const [step, setStep] = useState<Step>("root");
  useEffect(() => {
    if (visible && initialStep) setStep(initialStep);
  }, [visible, initialStep]);
  const { showToast } = useToast();
  const owner = useAuth().session?.user.id;
  const target = { userId, postId, commentId, pieceId, messageId, collectionId };
  const reportLabel = reportMenuLabel(target);

  function close() {
    onClose();
    setTimeout(() => setStep("root"), 300);
  }

  async function handleReport(reason: ReportReason) {
    close();
    try {
      await reportContent(reportRequest(target, reason));
      // Un contenu (pas un profil) signalé ne vous est plus montré.
      const content = isContentReport(target);
      showToast(content && onReported ? t.accountSafety.reportedHidden : t.moderation.reportSuccess);
      if (content) onReported?.();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.moderation.reportError);
    }
  }

  async function handleBlock() {
    close();
    try {
      await blockUser(userId);
      // Build 11 : le compte bloqué quitte « Récents » de la recherche de profils (avant le retour à l'écran d'avant).
      forgetBlockedProfile(owner, userId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.moderation.blockSuccess);
      onBlocked?.(userId);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.moderation.blockError);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityRole="button" accessibilityLabel={t.moderation.cancel} />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        {step === "root" ? (
          <>
            {extraAction ? (
              <Pressable
                style={[styles.item, styles.itemBorder]}
                onPress={() => {
                  close();
                  extraAction.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={extraAction.label}
                testID="menu-action-en-plus"
              >
                <Text style={styles.itemLabel}>{extraAction.label}</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={[styles.item, styles.itemBorder]}
              onPress={() => setStep("report")}
              accessibilityRole="button"
              accessibilityLabel={reportLabel}
            >
              <Text style={styles.itemLabel}>{reportLabel}</Text>
            </Pressable>
            <Pressable
              style={styles.item}
              onPress={() => setStep("confirmBlock")}
              accessibilityRole="button"
              accessibilityLabel={t.moderation.block}
            >
              <Text style={[styles.itemLabel, styles.itemLabelDestructive]}>{t.moderation.block}</Text>
            </Pressable>
          </>
        ) : step === "report" ? (
          // Libellés lus à l'affichage : avant, calculés au chargement du
          // module, ils restaient en français après le passage à l'anglais.
          REPORT_REASONS.map((reason, index) => (
            <Pressable
              key={reason}
              style={[styles.item, index < REPORT_REASONS.length - 1 ? styles.itemBorder : null]}
              onPress={() => handleReport(reason)}
              accessibilityRole="button"
              accessibilityLabel={reportReasonLabel(reason)}
            >
              <Text style={styles.itemLabel}>{reportReasonLabel(reason)}</Text>
            </Pressable>
          ))
        ) : (
          <>
            <Text style={styles.confirmText}>{t.moderation.blockConfirm}</Text>
            <Pressable
              style={[styles.item, styles.itemBorder]}
              onPress={handleBlock}
              accessibilityRole="button"
              accessibilityLabel={t.moderation.blockConfirmCta}
            >
              <Text style={[styles.itemLabel, styles.itemLabelDestructive]}>{t.moderation.blockConfirmCta}</Text>
            </Pressable>
          </>
        )}
        <Pressable style={styles.cancel} onPress={close} accessibilityRole="button" accessibilityLabel={t.moderation.cancel}>
          <Text style={styles.cancelLabel}>{t.moderation.cancel}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  backdrop: { flex: 1, backgroundColor: color.voile },
  sheet: { backgroundColor: color.porcelaine, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingBottom: space.xl },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: color.filet, alignSelf: "center", marginTop: 9, marginBottom: space.sm },
  item: { paddingVertical: space.md, paddingHorizontal: space.lg, alignItems: "center" },
  itemBorder: { borderBottomWidth: 1, borderBottomColor: color.filet },
  itemLabel: { fontSize: font.body, color: color.encre, fontWeight: "500" },
  itemLabelDestructive: { color: color.danger },
  confirmText: { fontSize: font.secondary, color: color.acier, textAlign: "center", paddingHorizontal: space.lg, paddingBottom: space.md, lineHeight: 19 },
  cancel: {
    marginTop: space.sm,
    marginHorizontal: space.lg,
    paddingVertical: space.md,
    alignItems: "center",
    backgroundColor: color.plinthe,
    borderRadius: radius.md,
  },
  cancelLabel: { fontSize: font.body, color: color.encre, fontWeight: "600" },
}));
