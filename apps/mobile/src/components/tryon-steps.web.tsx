// Essayage virtuel photo (site) : les étapes d'accès du parcours — attente du
// statut, essayage indisponible, porte d'âge, message neutre pour une
// personne mineure, consentement, texte mis à jour (page à recharger). Les
// textes viennent du catalogue de l'essayage (src/i18n/tryon-*.ts).
// Version iPhone : components/tryon-access-sheet.tsx.
// Charte d'homogénéité (16 décembre 2026 ; croquis 27 « La feuille type », validé par le fondateur le même jour : « Pas
// de bouton « Fermer » : on tire vers le bas ou on touche le fond ») : le parcours est une feuille commune ; ses étapes
// n'ont plus de « Fermer » (la feuille se ferme par le fond, la poignée ou Échap). L'échec de lecture est l'état
// d'erreur commun (une phrase, « Réessayer », R16) ; le champ de la date a l'aspect du champ commun (R8 : plein,
// arrondi, 52 pt, bord à l'encre quand il est touché), son libellé reste visible au-dessus (un champ de date n'a pas
// d'indication dedans) ; l'action principale de chaque étape vient en premier, toute la largeur (R9).
import { useState, type CSSProperties } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { tryonText } from "@/i18n/tryon";
import { birthDateIssueMessage, parisDay } from "@/lib/tryon-flow";
import { OLDEST_BIRTH_DATE, checkBirthDate, type BirthDateIssue } from "@/lib/tryon-read";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { BulletList, ButtonRow, Paragraph, PrimaryButton, StepTitle, SubTitle, TextButton } from "./tryon-ui.web";

/** Identifiants du champ de date (libellé et aide lus par les lecteurs d'écran). */
const BIRTH_LABEL_ID = "essai-date-naissance-libelle";
const BIRTH_HINT_ID = "essai-date-naissance-aide";

export function LoadingStep() {
  return (
    <View style={styles.centered} accessibilityLiveRegion="polite">
      <ActivityIndicator color={color.encre} />
      <Text style={styles.muted}>{tryonText.sheet.loading}</Text>
    </View>
  );
}

/** Le statut n'a pas pu être lu : l'état d'erreur commun, « Réessayer ». */
export function LoadFailedStep({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <LoadFailure message={message} onRetry={onRetry} />;
}

/** Essayage indisponible : la phrase ; la feuille se ferme par le fond, la poignée ou Échap. */
export function UnavailableStep() {
  return (
    <View>
      <Paragraph strong>{tryonText.sheet.unavailable}</Paragraph>
    </View>
  );
}

/** Personne mineure : un message neutre, sans autre choix que fermer la feuille. */
export function MinorStep() {
  return (
    <View>
      <StepTitle>{tryonText.minor.title}</StepTitle>
      <Paragraph strong>{tryonText.minor.body}</Paragraph>
    </View>
  );
}

/** Champ de date du navigateur (son calendrier, accessible) à l'aspect du champ commun (components/text-field.tsx) :
 * plein, arrondi, 52 pt, un filet fin ; touché, son bord passe à l'encre ; en erreur, à la couleur d'erreur. */
function dateFieldStyle(focused: boolean, invalid: boolean): CSSProperties {
  return {
    boxSizing: "border-box",
    width: "100%",
    minHeight: size.field,
    padding: "0 14px",
    borderRadius: radius.field,
    border: invalid ? `1px solid ${color.erreur}` : focused ? `1px solid ${color.encre}` : `0.5px solid ${color.filet}`,
    outline: "none",
    backgroundColor: color.surface,
    color: color.encre,
    fontSize: font.body,
    fontFamily: "inherit",
    colorScheme: getActiveScheme(),
  };
}

/** Porte d'âge : la date part une seule fois au serveur, qui ne garde que
 * « majeur » ou « mineur » et l'heure. Contrôle immédiat avant l'envoi. */
export function AgeStep({ failure, busy, onSubmit }: { failure: string | null; busy: boolean; onSubmit: (birthDate: string) => void }) {
  const [value, setValue] = useState("");
  const [issue, setIssue] = useState<BirthDateIssue | null>(null);
  const [focused, setFocused] = useState(false);
  const today = parisDay(new Date());

  function submit() {
    if (busy) return;
    const problem = checkBirthDate(value, today);
    setIssue(problem);
    if (!problem) onSubmit(value);
  }

  const message = issue ? birthDateIssueMessage(issue) : failure;
  return (
    <View>
      <StepTitle>{tryonText.age.title}</StepTitle>
      <Paragraph>{tryonText.age.intro}</Paragraph>
      <Paragraph>{tryonText.age.final}</Paragraph>
      <Text nativeID={BIRTH_LABEL_ID} style={styles.label}>
        {tryonText.age.label}
      </Text>
      <input
        type="date"
        value={value}
        min={OLDEST_BIRTH_DATE}
        max={today}
        required
        autoComplete="bday"
        disabled={busy}
        aria-labelledby={BIRTH_LABEL_ID}
        aria-describedby={BIRTH_HINT_ID}
        aria-invalid={issue !== null}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          setIssue(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={dateFieldStyle(focused, issue !== null)}
      />
      <Text nativeID={BIRTH_HINT_ID} style={styles.hint}>
        {tryonText.age.hint}
      </Text>
      {message ? <ErrorMessage style={styles.error}>{message}</ErrorMessage> : null}
      <PrimaryButton label={busy ? tryonText.age.submitting : tryonText.age.submit} onPress={submit} busy={busy} />
    </View>
  );
}

/** Consentement : le texte, « En savoir plus » (ce qui part, combien de temps,
 * pas d'entraînement, données d'usage, retrait), les règles d'usage, puis
 * « J'accepte » / « Annuler ». Redemandé quand la version change. */
export function ConsentStep({
  renewed,
  failure,
  busy,
  onAccept,
  onCancel,
}: {
  renewed: boolean;
  failure: string | null;
  busy: boolean;
  onAccept: () => void;
  onCancel: () => void;
}) {
  const [details, setDetails] = useState(false);
  return (
    <View>
      <StepTitle>{renewed ? tryonText.consent.renewedTitle : tryonText.consent.title}</StepTitle>
      {renewed ? <Paragraph>{tryonText.consent.renewedIntro}</Paragraph> : null}
      <Paragraph strong>{tryonText.consent.body}</Paragraph>
      <Paragraph>{tryonText.consent.promise}</Paragraph>
      <Paragraph>{tryonText.consent.choice}</Paragraph>
      <TextButton label={details ? tryonText.consent.learnLess : tryonText.consent.learnMore} onPress={() => setDetails(!details)} expanded={details} />
      {details ? (
        <View style={styles.details}>
          <SubTitle>{tryonText.consent.sentTitle}</SubTitle>
          <Paragraph>{tryonText.consent.sent}</Paragraph>
          <SubTitle>{tryonText.consent.keptTitle}</SubTitle>
          <Paragraph>{tryonText.consent.kept}</Paragraph>
          <Paragraph>{tryonText.consent.training}</Paragraph>
          <Paragraph>{tryonText.consent.usage}</Paragraph>
          <Paragraph>{tryonText.consent.withdraw}</Paragraph>
        </View>
      ) : null}
      <SubTitle>{tryonText.consent.rulesTitle}</SubTitle>
      <BulletList items={tryonText.consent.rules} />
      {failure ? <ErrorMessage style={styles.error}>{failure}</ErrorMessage> : null}
      <ButtonRow>
        <PrimaryButton label={busy ? tryonText.consent.accepting : tryonText.consent.accept} onPress={onAccept} busy={busy} />
        <TextButton label={tryonText.consent.cancel} onPress={onCancel} disabled={busy} />
      </ButtonRow>
    </View>
  );
}

/** Le serveur demande une autre version du consentement que celle des
 * textes de cette page (ouverte avant une mise à jour) : rien à accepter
 * ici, jamais de bouton « J'accepte ». Recharger la page apporte le nouveau
 * texte. */
export function ConsentReloadStep({ onReload }: { onReload: () => void }) {
  return (
    <View>
      <StepTitle>{tryonText.consent.reloadTitle}</StepTitle>
      <Paragraph strong>{tryonText.consent.reloadBody}</Paragraph>
      <PrimaryButton label={tryonText.consent.reload} onPress={onReload} />
    </View>
  );
}

const styles = themedStyles(() => ({
  centered: { alignItems: "center", justifyContent: "center", gap: space.sm, paddingVertical: space.xl },
  muted: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  error: { fontSize: font.secondary, marginTop: space.sm, lineHeight: lineHeight.secondary },
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.acier, marginTop: space.md, marginBottom: space.xs },
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  details: { borderLeftWidth: 2, borderLeftColor: color.filet, paddingLeft: space.md, marginBottom: space.sm },
}));
