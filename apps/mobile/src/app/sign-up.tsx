import { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import { authErrorKey, translateAuthError } from "@/lib/auth-errors";
import { forgetEmail, rememberEmail } from "@/lib/remembered-email";
import { forgetSignupConsents, rememberSignupConsents } from "@/lib/signup-consents";
import { missingFieldsText, missingSignUpFields, signUpOutcome } from "@/lib/signup-help";
import { supabase } from "@/lib/supabase";
import { getActiveLocale, t } from "@/i18n";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { CHECKBOX_SIZE, CheckboxRow } from "@/components/checkbox-row";
import { ExistingAccountNotice, ResendEmailButton } from "@/components/signup-help";
import { useRobotCheck } from "@/components/robot-check";
import { AuthField, AuthScreen } from "@/components/auth-form";
import { MailWait } from "@/components/mail-wait";
import { SignupCodeScreen } from "@/components/signup-code";
import { AppleSignInButton } from "@/components/apple-sign-in-button";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { optInFeatures } from "@/lib/features";
import { withCaptchaOption } from "@/lib/robot-check";
import { useAccessibilityFocus } from "@/lib/accessibility";
import { themedStyles } from "@/theme/themed-styles";

// Build 11 (croquis 9 et 13 « Connexion », validés par le fondateur le 14 décembre 2026) : la même page que la
// connexion (components/auth-form.tsx) — contenu en haut qui ne bouge pas quand le clavier s'ouvre, champs pleins,
// l'œil sur le mot de passe, et en bas « Déjà un compte ? » avec « Se connecter ».
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») : les
// boutons communs (R9 : « Créer mon compte » plein, « Se connecter » encadré, « Retour à la connexion » le texte seul) ;
// un mot de passe trop court se dit sous son champ (R28) ; les deux liens des documents, chacun 44 pt sous le doigt,
// côte à côte, sans déborder l'un sur l'autre (R13).
export default function SignUpScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Lot « simplicité » : un seul champ de mot de passe ; l'œil pour le relire est dans le champ (AuthField secure).
  // « Suivant » du clavier de l'e-mail : passe au mot de passe.
  const passwordRef = useRef<TextInput>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [ageChecked, setAgeChecked] = useState(false);
  // Facultatif, décoché par défaut (lot 2).
  const [analyticsChecked, setAnalyticsChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // L'erreur du mot de passe, sous son champ (R28) ; le texte tapé reste.
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Heure d'envoi de l'e-mail de confirmation : l'attente avant « Renvoyer » part de là.
  const [confirmationSentAt, setConfirmationSentAt] = useState<number | null>(null);
  // L'adresse a déjà un compte (lot « premier essai ») : se connecter plutôt qu'attendre un e-mail.
  const [existingAccount, setExistingAccount] = useState(false);
  // Anti-robots (point 17) : l'inscription, puis « Renvoyer l'e-mail ».
  const robot = useRobotCheck();
  // « Vérifiez votre boîte mail » remplace le formulaire sur place : le bouton où était VoiceOver disparaît ; son
  // curseur va sur ce titre, sinon il tombait n'importe où et rien ne disait que l'e-mail était parti (analyse
  // VoiceOver du 16 décembre 2026).
  const confirmTitleRef = useRef<Text>(null);
  useAccessibilityFocus(confirmTitleRef, confirmationSentAt !== null);

  // Ce qui manque encore, dit sous le bouton tant qu'il est grisé (lot « premier essai »).
  const missingText = missingFieldsText(missingSignUpFields({ email, password, ageChecked, consentChecked }));
  const ctaDisabled = submitting || missingText !== null || !robot.ready;

  function handleEmail(value: string) {
    setEmail(value);
    // Repris à la connexion et dans « Mot de passe oublié », sans le retaper.
    rememberEmail(value);
    setExistingAccount(false);
  }

  async function handleSignUp() {
    setError(null);
    setPasswordError(null);
    setExistingAccount(false);

    if (password.length < 8) {
      setPasswordError(t.auth.reset.tooShort);
      passwordRef.current?.focus();
      return;
    }
    if (!ageChecked) {
      setError(t.auth.signUp.ageRequired);
      return;
    }
    if (!consentChecked) {
      setError(t.auth.signUp.consentRequired);
      return;
    }

    // Jeton anti-robots pris juste avant l'appel (après les contrôles ci-dessus).
    const check = robot.take();
    if (!check) return;
    setSubmitting(true);
    // Mémorisé AVANT l'appel : la session peut s'ouvrir (et la « Dernière
    // étape » s'afficher) avant la fin de l'appel. Effacé en cas d'échec.
    rememberSignupConsents(email, analyticsChecked);
    const { data, error: signUpError } = await supabase.auth.signUp(
      withCaptchaOption(
        {
          email: email.trim(),
          password,
          // Langue des e-mails d'authentification (modèles Supabase, lot 3).
          options: { data: { locale: getActiveLocale() } },
        },
        check.token
      )
    );
    setSubmitting(false);

    if (signUpError) {
      forgetSignupConsents();
      // Confirmation par e-mail coupée : un compte existant arrive en erreur.
      if (authErrorKey(signUpError.message) === "alreadyRegistered") setExistingAccount(true);
      else setError(translateAuthError(signUpError.message));
      return;
    }

    switch (signUpOutcome(data)) {
      // Confirmation par e-mail coupée : onAuthStateChange ouvre la session,
      // le layout racine redirige vers la « Dernière étape ».
      case "signed_in":
        forgetEmail();
        return;
      // Aucune session tant que le lien reçu n'est pas cliqué.
      case "confirmation_sent":
        setConfirmationSentAt(Date.now());
        return;
      // Compte déjà confirmé : aucun e-mail ne partira (voir signUpOutcome).
      // Rien n'a été créé : les cases cochées ne valent pas inscription.
      case "already_registered":
        forgetSignupConsents();
        setExistingAccount(true);
        return;
    }
  }

  // Croquis 31 (validé par le fondateur le 16 décembre 2026) : « Entrez le code », sans quitter l'app — seulement si
  // l'option est allumée (lib/features.ts : APRÈS que le modèle d'e-mail de Supabase envoie le code). Éteinte (le
  // défaut), « Vérifiez votre boîte mail » et le lien de l'e-mail, comme avant.
  if (confirmationSentAt !== null && optInFeatures.signupCode) {
    return (
      <SignupCodeScreen
        email={email}
        sentAt={confirmationSentAt}
        robot={robot}
        onBack={() => setConfirmationSentAt(null)}
        onSignIn={() => router.replace("/sign-in")}
      />
    );
  }

  if (confirmationSentAt !== null) {
    return (
      // Analyse « parcours » (16 décembre 2026) : plus une impasse ; « ‹ » rouvre le formulaire rempli, pour corriger
      // l'adresse (rien n'est perdu ; un nouvel envoi part de là).
      <AuthScreen onBack={() => setConfirmationSentAt(null)}>
        <MailWait />
        <Text ref={confirmTitleRef} style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
          {t.auth.signUp.confirmTitle}
        </Text>
        <Text style={styles.subtitle}>{t.auth.signUp.confirmBody(email.trim())}</Text>
        <Text style={styles.hint}>{t.firstTry.signUp.notReceived}</Text>
        {robot.widget}
        <ResendEmailButton email={email} sentAt={confirmationSentAt} robot={robot} style={styles.resend} />
        <Button variant="tertiary" label={t.auth.signUp.backToSignIn} onPress={() => router.replace("/sign-in")} style={styles.link} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/bienvenue"))}
      footer={
        <>
          <Text style={styles.footerQuestion}>{t.auth.signUp.hasAccount}</Text>
          {/* Analyse « parcours » (16 décembre 2026) : remplace l'écran, la pile reste « Bienvenue → un écran ». */}
          <Button variant="secondary" fullWidth label={t.auth.signIn.cta} onPress={() => router.replace("/sign-in")} />
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>{t.auth.signUp.title}</Text>
      <Text style={styles.subtitle}>{t.auth.signUp.subtitle}</Text>

      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}

      <AuthField
        label={t.auth.email}
        keyboardType="email-address"
        textContentType="username"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        value={email}
        onChangeText={handleEmail}
      />
      <View style={styles.gap} />
      <AuthField
        label={t.auth.password}
        secure
        inputRef={passwordRef}
        textContentType="newPassword"
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => {
          if (!ctaDisabled) void handleSignUp();
        }}
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setPasswordError(null);
        }}
        error={passwordError}
        accessibilityHint={t.firstTry.signUp.passwordHint}
      />
      {/* La règle dès le départ, plutôt qu'après un échec (lot « premier essai »). */}
      <Text style={styles.fieldHint}>{t.firstTry.signUp.passwordHint}</Text>
      <CheckboxRow
        style={styles.consentRow}
        label={t.auth.signUp.ageDeclaration}
        checked={ageChecked}
        onToggle={() => setAgeChecked((c) => !c)}
      />
      <CheckboxRow
        style={styles.consentRow}
        label={t.auth.signUp.consent}
        checked={consentChecked}
        onToggle={() => setConsentChecked((c) => !c)}
      />
      <CheckboxRow
        style={styles.consentRow}
        label={t.auth.signUp.analyticsConsent}
        checked={analyticsChecked}
        onToggle={() => setAnalyticsChecked((c) => !c)}
      />
      <View style={styles.legalLinks}>
        <Link href="/conditions" asChild>
          <LinkPressable accessibilityRole="link" style={styles.legalLinkPress}>
            <Text style={styles.legalLink}>{t.legal.readTerms}</Text>
          </LinkPressable>
        </Link>
        <Link href="/confidentialite" asChild>
          <LinkPressable accessibilityRole="link" style={styles.legalLinkPress}>
            <Text style={styles.legalLink}>{t.legal.readPrivacy}</Text>
          </LinkPressable>
        </Link>
      </View>

      {robot.widget}

      {/* Grisé tant qu'il manque quelque chose (dit dessous, et à VoiceOver) ; occupé, la roue dans le bouton. */}
      <Button
        fullWidth
        label={t.auth.signUp.cta}
        accessibilityLabel={submitting ? t.auth.signUp.ctaLoading : undefined}
        accessibilityHint={missingText ?? undefined}
        loading={submitting}
        disabled={missingText !== null || !robot.ready}
        onPress={handleSignUp}
        style={styles.cta}
      />
      {missingText && !submitting ? (
        <Text style={styles.missing} accessibilityLiveRegion="polite">
          {missingText}
        </Text>
      ) : null}
      {existingAccount ? (
        <ExistingAccountNotice style={styles.existing} onSignIn={() => router.replace("/sign-in")} onForgot={() => router.push("/mot-de-passe-oublie")} />
      ) : null}
      {/* « Continuer avec Apple » (décision du fondateur du 16 décembre 2026) : rien tant que l'option est éteinte. Les
          cases d'âge et des conditions sont alors demandées à la « Dernière étape ». */}
      <AppleSignInButton style={styles.apple} />
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: lineHeight.secondary },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  resend: { marginTop: space.md },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  gap: { height: space.sm + space.xs },
  fieldHint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.sm, marginBottom: space.xs },
  consentRow: { marginTop: space.xs },
  // Les deux liens côte à côte, chacun dans sa zone de 44 pt (plus de zones agrandies qui se chevauchaient).
  legalLinks: { marginLeft: CHECKBOX_SIZE + space.cell, flexDirection: "row", flexWrap: "wrap", columnGap: space.md },
  legalLinkPress: { minHeight: size.touchTarget, justifyContent: "center" },
  legalLink: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
  cta: { marginTop: space.lg },
  apple: { marginTop: space.md },
  missing: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.sm, textAlign: "center" },
  existing: { marginTop: space.md },
  link: { alignSelf: "center", marginTop: space.lg },
  footerQuestion: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", marginBottom: space.sm },
}));
