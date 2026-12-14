import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { authErrorKey, translateAuthError } from "@/lib/auth-errors";
import { forgetEmail, rememberEmail } from "@/lib/remembered-email";
import { forgetSignupConsents, rememberSignupConsents } from "@/lib/signup-consents";
import { missingFieldsText, missingSignUpFields, signUpOutcome } from "@/lib/signup-help";
import { supabase } from "@/lib/supabase";
import { getActiveLocale, t } from "@/i18n";
import { color, font, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { ErrorMessage } from "@/components/error-message";
import { CHECKBOX_SIZE, CheckboxRow } from "@/components/checkbox-row";
import { ExistingAccountNotice, ResendEmailButton } from "@/components/signup-help";
import { useRobotCheck } from "@/components/robot-check";
import { AUTH_BUTTON_HEIGHT, AuthField, AuthScreen } from "@/components/auth-form";
import { withCaptchaOption } from "@/lib/robot-check";
import { themedStyles } from "@/theme/themed-styles";

// Build 11 (croquis 9 et 13 « Connexion », validés par le fondateur le 14 décembre 2026) : la même page que la
// connexion (components/auth-form.tsx) — contenu en haut qui ne bouge pas quand le clavier s'ouvre, champs pleins,
// l'œil sur le mot de passe, et en bas « Déjà un compte ? » avec « Se connecter ».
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
  const [submitting, setSubmitting] = useState(false);
  // Heure d'envoi de l'e-mail de confirmation : l'attente avant « Renvoyer » part de là.
  const [confirmationSentAt, setConfirmationSentAt] = useState<number | null>(null);
  // L'adresse a déjà un compte (lot « premier essai ») : se connecter plutôt qu'attendre un e-mail.
  const [existingAccount, setExistingAccount] = useState(false);
  // Anti-robots (point 17) : l'inscription, puis « Renvoyer l'e-mail ».
  const robot = useRobotCheck();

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
    setExistingAccount(false);

    if (password.length < 8) {
      setError(t.auth.reset.tooShort);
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

  if (confirmationSentAt !== null) {
    return (
      <AuthScreen>
        <Text style={styles.title} accessibilityRole="header">{t.auth.signUp.confirmTitle}</Text>
        <Text style={styles.subtitle}>{t.auth.signUp.confirmBody(email.trim())}</Text>
        <Text style={styles.hint}>{t.firstTry.signUp.notReceived}</Text>
        {robot.widget}
        <ResendEmailButton email={email} sentAt={confirmationSentAt} robot={robot} style={styles.resend} />
        <Link href="/sign-in" asChild>
          <Pressable accessibilityRole="button" hitSlop={12}>
            <Text style={styles.link}>{t.auth.signUp.backToSignIn}</Text>
          </Pressable>
        </Link>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/bienvenue"))}
      footer={
        <>
          <Text style={styles.footerQuestion}>{t.auth.signUp.hasAccount}</Text>
          <Link href="/sign-in" asChild>
            <Pressable accessibilityRole="button" style={styles.secondary}>
              <Text style={styles.secondaryLabel}>{t.auth.signIn.cta}</Text>
            </Pressable>
          </Link>
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header">{t.auth.signUp.title}</Text>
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
        value={password}
        onChangeText={setPassword}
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
          <Pressable accessibilityRole="link" hitSlop={12} style={styles.legalLinkPress}>
            <Text style={styles.legalLink}>{t.legal.readTerms}</Text>
          </Pressable>
        </Link>
        <Link href="/confidentialite" asChild>
          <Pressable accessibilityRole="link" hitSlop={12} style={styles.legalLinkPress}>
            <Text style={styles.legalLink}>{t.legal.readPrivacy}</Text>
          </Pressable>
        </Link>
      </View>

      {robot.widget}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: ctaDisabled, busy: submitting }}
        accessibilityHint={missingText ?? undefined}
        style={[styles.cta, ctaDisabled ? styles.ctaDisabled : null]}
        onPress={handleSignUp}
        disabled={ctaDisabled}
      >
        <Text style={[styles.ctaLabel, ctaDisabled ? styles.ctaLabelDisabled : null]}>{submitting ? t.auth.signUp.ctaLoading : t.auth.signUp.cta}</Text>
      </Pressable>
      {missingText && !submitting ? (
        <Text style={styles.missing} accessibilityLiveRegion="polite">
          {missingText}
        </Text>
      ) : null}
      {existingAccount ? (
        <ExistingAccountNotice style={styles.existing} onSignIn={() => router.push("/sign-in")} onForgot={() => router.push("/mot-de-passe-oublie")} />
      ) : null}
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: 21 },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: 18 },
  resend: { marginTop: space.md },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  gap: { height: 12 },
  fieldHint: { fontSize: font.caption, color: color.acier, marginTop: space.sm, marginBottom: space.xs },
  consentRow: { marginTop: space.sm },
  legalLinks: { marginLeft: CHECKBOX_SIZE + space.sm, marginTop: space.xs, gap: space.sm },
  // La hauteur de 20 points est portée par la zone de toucher : le trait reste sous les mots.
  legalLinkPress: { minHeight: 20 },
  legalLink: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  cta: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: AUTH_BUTTON_HEIGHT, paddingVertical: space.sm, alignItems: "center", justifyContent: "center", marginTop: space.lg },
  ctaDisabled: { backgroundColor: color.inactif, borderColor: color.inactif },
  ctaLabelDisabled: { color: color.surInactif },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
  missing: { fontSize: font.caption, color: color.acier, lineHeight: 18, marginTop: space.sm, textAlign: "center" },
  existing: { marginTop: space.md },
  link: { fontSize: font.secondary, color: color.acier, fontWeight: "600", textAlign: "center", marginTop: space.lg },
  footerQuestion: { fontSize: font.caption, color: color.acier, textAlign: "center", marginBottom: 10 },
  // Bouton encadré (filet) : le libellé à l'encre, jamais souligné.
  secondary: { borderRadius: radius.md, minHeight: AUTH_BUTTON_HEIGHT, paddingVertical: space.sm, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  secondaryLabel: { color: color.encre, fontSize: font.body, fontWeight: "600" },
}));
