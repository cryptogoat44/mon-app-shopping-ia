import { useRef } from "react";
import { Text } from "react-native";
import type { MatchFeedbackReason } from "@monapp/shared-types";
import { color, font, lineHeight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { reportInconsistentResult, withdrawInconsistentReport } from "@/lib/api";
import type { MenuAction } from "@/lib/native-menus";
import { feedbackErrorMessage, feedbackReasonChoices, feedbackReasonLabel } from "@/lib/result-feedback";
import { useToast } from "@/lib/toast-context";
import { ActionMenu } from "@/components/action-menu";
import { themedStyles } from "@/theme/themed-styles";

// « Résultat incohérent » (fiabilité des résultats, 2026-10-15) : un motif parmi cinq. Seuls l'identifiant de la
// proposition et le motif partent (ni texte libre, ni image) ; le motif peut être changé ou retiré.
// Charte d'homogénéité (règle R2 ; croquis 17 « Trier, menu d'iOS » et 24 « Publication », décision du fondateur du
// 16 décembre 2026 : « une application homogène, élégante… ») : plus de feuille avec cinq boutons radio, « Annuler »
// et « Envoyer », mais le menu commun (components/action-menu.tsx) accroché à « Plus » de la rangée d'actions :
// sur l'iPhone, le menu déroulant d'iOS, « Signaler un résultat incohérent › » et ses cinq motifs (la coche sur le
// motif envoyé), puis « Retirer mon signalement » quand un motif est envoyé ; ailleurs, la feuille commune et ses
// lignes. Choisir un motif l'envoie aussitôt ; le message court dit l'issue (« Merci, c'est noté », ou l'erreur).
// La ligne « Signalé : motif » ouvre le même menu.

/** Ce que reçoit le menu d'une proposition : son identifiant, le motif déjà envoyé (null : aucun), et quoi faire du
 * nouveau motif (null : retiré). */
export type ResultFeedbackMenu = (matchId: string, current: MatchFeedbackReason | null, onChanged: (reason: MatchFeedbackReason | null) => void) => MenuAction[];

/** Les actions du signalement, pour « Plus » de la grande carte, la ligne « Signalé : … » et l'appui long sur une
 * carte (R4) : « Signaler un résultat incohérent › » et ses motifs, puis « Retirer mon signalement » s'il y en a un. */
export function useResultFeedback(): ResultFeedbackMenu {
  const { showToast } = useToast();
  // Jamais deux envois à la fois (un menu rouvert pendant l'envoi).
  const busy = useRef(false);

  async function act(call: () => Promise<void>, onDone: () => void, done: string, fallback: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      await call();
      onDone();
      showToast(done);
    } catch (e) {
      showToast(feedbackErrorMessage(e, fallback));
    } finally {
      busy.current = false;
    }
  }

  return (matchId, current, onChanged) => {
    const send = (reason: MatchFeedbackReason) => {
      if (reason === current) return;
      void act(() => reportInconsistentResult(matchId, reason), () => onChanged(reason), t.result.reportThanks, t.result.reportError);
    };
    const withdraw = () => void act(() => withdrawInconsistentReport(matchId), () => onChanged(null), t.result.reportWithdrawn, t.result.reportWithdrawError);
    return [
      {
        key: "report",
        label: t.result.reportMenuLabel,
        systemImage: "flag",
        submenu: feedbackReasonChoices().map(({ reason, label }) => ({ key: reason, label, checked: current === reason, onPress: () => send(reason) })),
      },
      ...(current ? [{ key: "withdraw", label: t.result.reportWithdraw, systemImage: "minus.circle" as const, onPress: withdraw }] : []),
    ];
  };
}

/** « Signalé : motif » : ouvre le menu du signalement, pour changer de motif ou le retirer. */
export function ReportedLine({ reason, actions }: { reason: MatchFeedbackReason; actions: readonly MenuAction[] }) {
  const label = t.result.reportedLine(feedbackReasonLabel(reason));
  return (
    <ActionMenu label={`${label}, ${t.result.reportedHint}`} title={t.result.reportMenuLabel} actions={actions} style={styles.reported}>
      <Text style={styles.reportedLabel}>{label}</Text>
    </ActionMenu>
  );
}

const styles = themedStyles(() => ({
  reported: { alignSelf: "flex-start", alignItems: "flex-start" },
  reportedLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, borderBottomColor: color.acier },
}));
