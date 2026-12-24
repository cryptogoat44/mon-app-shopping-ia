// Essayage virtuel photo (site) : le résultat. L'image porte déjà, en bas, le
// bandeau « Image générée par IA » ajouté par le serveur ; elle est affichée
// depuis la mémoire (adresse blob:, libérée à la fermeture de la fenêtre).
// Actions : « Enregistrer l'image » (téléchargement direct), « Signaler »
// (motif et commentaire facultatif, jamais d'image), « Essayer une autre
// photo ». Aucun partage vers le fil ni vers une publication. Fichier .web :
// jamais dans l'app iPhone.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») : les
// boutons communs (R9) ; plus de « Fermer » (croquis 27 : la feuille se ferme par le fond, la poignée ou Échap) ; le
// motif du signalement, la liste à cocher commune des feuilles (une coche à droite, un filet entre les lignes ; R14,
// croquis 27) ; le commentaire, le champ commun (R8 : plein, arrondi, il grandit, le libellé dedans et lu par le
// lecteur d'écran). Le merci reste écrit sous l'image : un message court du site passerait sous la feuille.
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { Image } from "expo-image";
import type { TryonRemaining, TryonReportReason } from "@monapp/shared-types";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { getActiveLocale } from "@/i18n";
import { tryonText } from "@/i18n/tryon.web";
import { reportTryonResult } from "@/lib/tryon-api.web";
import { failureOf, remainingText, reportFailureMessage, type TryonFailure } from "@/lib/tryon-flow.web";
import { REPORT_COMMENT_MAX_LENGTH, REPORT_REASONS, buildReport } from "@/lib/tryon-read.web";
import { useTryonStatus } from "@/lib/use-tryon-status.web";
import { ErrorMessage } from "@/components/error-message";
import { SheetRow, SheetRows } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import { ButtonRow, Paragraph, PrimaryButton, SecondaryButton, StepTitle, SubTitle, TextButton } from "./tryon-ui.web";

export function ResultStep({
  itemId,
  imageUrl,
  remaining,
  onSave,
  onAnother,
}: {
  itemId: string;
  imageUrl: string;
  remaining: TryonRemaining;
  onSave: () => void;
  onAnother: () => void;
}) {
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <View>
      <StepTitle>{tryonText.result.title}</StepTitle>
      <View style={styles.frame}>
        {imageFailed ? (
          <ErrorMessage style={styles.imageError}>{tryonText.result.imageError}</ErrorMessage>
        ) : (
          <Image
            source={{ uri: imageUrl }}
            style={styles.image}
            contentFit="contain"
            // En mémoire seulement : aucune copie de l'image sur le disque.
            cachePolicy="memory"
            accessibilityLabel={tryonText.result.imageLabel}
            onError={() => setImageFailed(true)}
          />
        )}
      </View>
      <Paragraph>{tryonText.result.aiNotice}</Paragraph>
      {remainingText(remaining) ? <Text style={styles.counter}>{remainingText(remaining)}</Text> : null}
      <PrimaryButton label={tryonText.result.save} onPress={onSave} disabled={imageFailed} />
      {reporting ? (
        <ReportForm
          itemId={itemId}
          onSent={() => {
            setReporting(false);
            setReported(true);
          }}
          onCancel={() => setReporting(false)}
        />
      ) : reported ? (
        <Text style={styles.thanks} accessibilityLiveRegion="polite">
          {tryonText.report.thanks}
        </Text>
      ) : (
        <SecondaryButton label={tryonText.result.report} onPress={() => setReporting(true)} />
      )}
      <SecondaryButton label={tryonText.result.another} onPress={onAnother} />
    </View>
  );
}

/** Signalement d'un résultat : un motif parmi quatre, un commentaire
 * facultatif (500 caractères au plus). Seuls la pièce, le motif et le
 * commentaire partent ; jamais l'image. */
function ReportForm({ itemId, onSent, onCancel }: { itemId: string; onSent: () => void; onCancel: () => void }) {
  const status = useTryonStatus();
  const [reason, setReason] = useState<TryonReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<TryonFailure | null>(null);
  // Double appui avant le nouveau rendu : un seul signalement part.
  const sending = useRef(false);
  const report = buildReport(itemId, reason, comment);

  async function send() {
    if (!report || sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await reportTryonResult(report);
      onSent();
    } catch (e) {
      setFailure(failureOf(e));
      setBusy(false);
    } finally {
      sending.current = false;
    }
  }

  return (
    <View style={styles.report}>
      <SubTitle>{tryonText.report.title}</SubTitle>
      <Text style={styles.question}>{tryonText.report.question}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={tryonText.report.question} style={styles.reasons}>
        <SheetRows>
          {REPORT_REASONS.map((value) => (
            <SheetRow key={value} label={tryonText.report.reasons[value]} checked={reason === value} onPress={() => setReason(value)} disabled={busy} />
          ))}
        </SheetRows>
      </View>
      <TextField
        label={tryonText.report.commentLabel}
        value={comment}
        onChangeText={setComment}
        maxLength={REPORT_COMMENT_MAX_LENGTH}
        multiline
        editable={!busy}
        autoCapitalize="sentences"
        containerStyle={styles.comment}
      />
      <Text style={styles.count}>{tryonText.report.commentCount(comment.length, REPORT_COMMENT_MAX_LENGTH)}</Text>
      <Paragraph>{tryonText.report.noImage}</Paragraph>
      {failure ? <ErrorMessage style={styles.error}>{reportFailureMessage(failure, status, getActiveLocale())}</ErrorMessage> : null}
      <ButtonRow>
        <PrimaryButton label={busy ? tryonText.report.sending : tryonText.report.send} onPress={() => void send()} disabled={!report} busy={busy} />
        <TextButton label={tryonText.report.cancel} onPress={onCancel} disabled={busy} />
      </ButtonRow>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Une grande image : le rayon des grandes images de l'app (R27).
  frame: { width: "100%", aspectRatio: 3 / 4, borderRadius: radius.piece, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe, marginBottom: space.sm, justifyContent: "center" },
  image: { width: "100%", height: "100%" },
  imageError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", paddingHorizontal: space.lg },
  counter: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.xs },
  thanks: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, marginTop: space.md },
  report: { borderTopWidth: 1, borderTopColor: color.filet, marginTop: space.md, paddingTop: space.sm },
  question: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginBottom: space.xs },
  // Les lignes à cocher d'une feuille (croquis 27) vont d'un bord à l'autre : la marge de la feuille rattrapée.
  reasons: { marginHorizontal: -space.page },
  comment: { marginTop: space.md },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, alignSelf: "flex-end", marginTop: space.xs, marginBottom: space.sm },
  error: { fontSize: font.secondary, marginTop: space.sm, lineHeight: lineHeight.secondary },
}));
