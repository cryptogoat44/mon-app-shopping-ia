import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View, type TextProps } from "react-native";
import { MODERATION_NOTE_MAX_LENGTH, REPORT_REASONS, type ReportReason } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { choiceActions, SettingsRow } from "@/components/settings-rows";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/button";
import { confirmDestructive } from "@/lib/confirm";
import { reportReasonLabel } from "@/lib/moderation-labels";
import { blockWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

// Charte d'homogénéité (16 décembre 2026) : le motif, une ligne et son menu coché (version 6 ; le plus signalé est
// choisi d'avance) ; la précision est le champ commun,
// sur plusieurs lignes, son libellé dans le champ (R8) ; « Annuler » et le bouton de la décision sont les boutons
// communs (R9) ; une décision qui ne s'annule pas (suspendre, retirer une bio, une photo, une image) passe d'abord par
// l'alerte au centre (R3) : la question courte (« Suspendre le compte ? »), une ligne, « Annuler » et le verbe en rouge.

export type DecisionKind = "hide" | "suspend";

/** Un texte du bloc : il grandit avec le réglage d'iOS tant que son mot le plus long tient sur une ligne. `beside` : la
 * place prise à côté de lui (une image et son écart). */
export function BlockText({ beside = 0, children, style, ...rest }: TextProps & { beside?: number }) {
  const { width } = useWindowDimensions();
  const words = (Array.isArray(children) ? children : [children]).filter((part) => typeof part === "string").join("");
  const fontSize = StyleSheet.flatten(style)?.fontSize ?? font.secondary;
  return (
    <Text {...rest} style={style} maxFontSizeMultiplier={wordSafeMaxScale(words, fontSize, blockWidth(width) - beside)}>
      {children}
    </Text>
  );
}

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

  const reasons = REPORT_REASONS.map((value) => ({ value, label: reportReasonLabel(value) }));
  return (
    <View>
      <SettingsRow
        title={t.moderationQueue.reasonRow}
        value={reportReasonLabel(reason)}
        menu={{ label: t.moderationQueue.reason, title: t.moderationQueue.reason, actions: choiceActions(reasons, reason, setReason) }}
      />
      <View style={styles.panel}>
        <TextField
          ground="block"
          label={t.moderationQueue.noteLabel}
          value={note}
          onChangeText={setNote}
          maxLength={MODERATION_NOTE_MAX_LENGTH}
          multiline
          autoCapitalize="sentences"
          textContentType="none"
          accessibilityHint={t.moderationQueue.noteHint}
        />
        <BlockText style={styles.hint}>{t.moderationQueue.noteHint}</BlockText>
        {warning ? <BlockText style={styles.warning}>{warning}</BlockText> : null}
        <Button variant={danger ? "destructive" : "primary"} fullWidth label={confirmLabel} onPress={confirm} loading={busy} />
        <Button variant="tertiary" fullWidth label={t.common.cancel} onPress={onCancel} disabled={busy} />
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
    <View style={[styles.panel, styles.panelAlone]}>
      {subject ? <BlockText style={styles.subject}>{subject}</BlockText> : null}
      <BlockText style={styles.warning}>{warning ?? t.moderationQueue.removeImageWarning}</BlockText>
      <TextField
        ground="block"
        label={t.moderationQueue.noteLabel}
        value={note}
        onChangeText={setNote}
        maxLength={MODERATION_NOTE_MAX_LENGTH}
        multiline
        autoCapitalize="sentences"
        textContentType="none"
        accessibilityHint={t.moderationQueue.noteHint}
      />
      <BlockText style={styles.hint}>{t.moderationQueue.noteHint}</BlockText>
      <Button
        variant="destructive"
        fullWidth
        label={t.moderationQueue.confirmRemoveImage}
        onPress={() => confirmDecision(t.moderationQueue.removeImage, t.moderationQueue.removeLine, t.moderationQueue.removeCta, () => onConfirm(note.trim()))}
        loading={busy}
      />
      <Button variant="tertiary" fullWidth label={t.common.cancel} onPress={onCancel} disabled={busy} />
    </View>
  );
}

const styles = themedStyles(() => ({
  // Dans le bloc du signalement, sous la ligne du motif : la marge des lignes.
  panel: { paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.sm, gap: space.sm },
  // Sans motif à choisir : un filet au-dessus, en retrait comme ceux des lignes.
  panelAlone: { marginLeft: space.md, paddingLeft: 0, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  warning: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  subject: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
}));
