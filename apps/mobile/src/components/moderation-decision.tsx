import { useState } from "react";
import { Text, View } from "react-native";
import { MODERATION_NOTE_MAX_LENGTH, REPORT_REASONS, type ReportReason } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { SegmentedChoice } from "@/components/segmented-choice";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/button";
import { confirmDestructive } from "@/lib/confirm";
import { reportReasonLabel } from "@/lib/moderation-labels";
import { themedStyles } from "@/theme/themed-styles";

// Charte d'homogénéité (16 décembre 2026) : le motif en pastilles compactes (R14) ; la précision est le champ commun,
// sur plusieurs lignes, son libellé dans le champ (R8) ; « Annuler » et le bouton de la décision sont les boutons
// communs (R9) ; une décision qui ne s'annule pas (suspendre, retirer une bio, une photo, une image) passe d'abord par
// l'alerte au centre (R3) : la question courte (« Suspendre le compte ? »), une ligne, « Annuler » et le verbe en rouge.

export type DecisionKind = "hide" | "suspend";

/** La question au centre d'une décision définitive : `action` est son libellé (« Retirer la bio »), `line` la ligne
 * sous la question, `cta` le verbe du bouton rouge. */
function confirmDecision(action: string, line: string, cta: string, onConfirm: () => void) {
  confirmDestructive({ title: t.moderationQueue.question(action), message: line, confirmLabel: cta, onConfirm });
}

/** Masquer ou suspendre (lot 5) : motif obligatoire, précision facultative
 * montrée à la personne concernée ; la suspension s'annonce avant d'être
 * confirmée. Lot « conformité Apple » : `removal`, retirer la bio ou la
 * photo d'un profil — même panneau, avec son avertissement (définitif) et son
 * libellé (`label`, la question de l'alerte). */
export function DecisionPanel({
  kind,
  removal,
  initialReason,
  busy,
  onCancel,
  onConfirm,
}: {
  kind: DecisionKind;
  removal?: { warning: string; label?: string };
  initialReason: ReportReason;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: ReportReason, note: string) => void;
}) {
  const [reason, setReason] = useState<ReportReason>(initialReason);
  const [note, setNote] = useState("");
  const suspend = kind === "suspend";
  const danger = suspend || removal !== undefined;
  const warning = removal?.warning ?? (suspend ? t.moderationQueue.suspendWarning : null);
  const confirmLabel = removal ? t.moderationQueue.confirmRemoveImage : suspend ? t.moderationQueue.confirmSuspend : t.moderationQueue.confirmHide;

  function confirm() {
    const send = () => onConfirm(reason, note.trim());
    if (!danger) {
      send();
      return;
    }
    // Définitif (ou lourd) : la question au centre d'abord.
    if (removal) confirmDecision(removal.label ?? t.moderationQueue.removeImage, t.moderationQueue.removeLine, t.moderationQueue.removeCta, send);
    else confirmDecision(t.moderationQueue.suspend, t.moderationQueue.suspendLine, t.moderationQueue.suspendCta, send);
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>{t.moderationQueue.reason}</Text>
      <SegmentedChoice
        compact
        label={t.moderationQueue.reason}
        options={REPORT_REASONS.map((value) => ({ value, label: reportReasonLabel(value) }))}
        value={reason}
        onChange={setReason}
      />
      <TextField
        label={t.moderationQueue.noteLabel}
        containerStyle={styles.spaced}
        value={note}
        onChangeText={setNote}
        maxLength={MODERATION_NOTE_MAX_LENGTH}
        multiline
        autoCapitalize="sentences"
        textContentType="none"
        accessibilityHint={t.moderationQueue.noteHint}
      />
      <Text style={styles.hint}>{t.moderationQueue.noteHint}</Text>
      {warning ? <Text style={styles.warning}>{warning}</Text> : null}
      <View style={styles.row}>
        <Button variant="tertiary" label={t.common.cancel} onPress={onCancel} disabled={busy} />
        <Button variant={danger ? "destructive" : "primary"} label={confirmLabel} onPress={confirm} loading={busy} />
      </View>
    </View>
  );
}

/** Retirer l'image copiée (lot 5, partie B) : motif neutre fixé par le
 * serveur (« droits sur l'image ») ; précision facultative ; définitif, donc
 * toujours annoncé avant d'être confirmé. Lot modération des collections :
 * `subject`, le titre de l'envie visée, et son propre avertissement. */
export function RemoveImagePanel({
  busy,
  onCancel,
  onConfirm,
  warning,
  subject,
}: {
  busy: boolean;
  onCancel: () => void;
  onConfirm: (note: string) => void;
  warning?: string;
  subject?: string;
}) {
  const [note, setNote] = useState("");
  return (
    <View style={styles.panel}>
      {subject ? <Text style={styles.subject}>{subject}</Text> : null}
      <Text style={styles.warningFirst}>{warning ?? t.moderationQueue.removeImageWarning}</Text>
      <TextField
        label={t.moderationQueue.noteLabel}
        containerStyle={styles.spaced}
        value={note}
        onChangeText={setNote}
        maxLength={MODERATION_NOTE_MAX_LENGTH}
        multiline
        autoCapitalize="sentences"
        textContentType="none"
        accessibilityHint={t.moderationQueue.noteHint}
      />
      <Text style={styles.hint}>{t.moderationQueue.noteHint}</Text>
      <View style={styles.row}>
        <Button variant="tertiary" label={t.common.cancel} onPress={onCancel} disabled={busy} />
        <Button
          variant="destructive"
          label={t.moderationQueue.confirmRemoveImage}
          onPress={() => confirmDecision(t.moderationQueue.removeImage, t.moderationQueue.removeLine, t.moderationQueue.removeCta, () => onConfirm(note.trim()))}
          loading={busy}
        />
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  panel: { marginTop: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: color.filet },
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.acier, marginBottom: space.sm },
  spaced: { marginTop: space.md },
  hint: { fontSize: font.caption, color: color.acier, marginTop: space.xs, lineHeight: lineHeight.caption },
  warning: { fontSize: font.secondary, color: color.encre, marginTop: space.md, lineHeight: lineHeight.secondary },
  warningFirst: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  subject: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, marginBottom: space.xs },
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: space.sm, marginTop: space.md },
}));
