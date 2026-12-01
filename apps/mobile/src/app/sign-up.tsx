import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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
import { withCaptchaOption } from "@/lib/robot-check";
import { themedStyles } from "@/theme/themed-styles";

export default function SignUpScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Lot « simplicité » : un seul champ de mot de passe, et l'œil pour le relire.
  const [passwordShown, setPasswordShown] = useState(false);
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
      <SafeAreaView style={styles.screen}>
        <View style={styles.content}>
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
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/bienvenue"))}
        hitSlop={12}
        style={styles.nav}
        accessibilityRole="button"
        accessibilityLabel={t.common.back}
      >
        <Text style={styles.back}>‹</Text>
      </Pressable>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <Text style={styles.title} accessibilityRole="header">{t.auth.signUp.title}</Text>
            <Text style={styles.subtitle}>{t.auth.signUp.subtitle}</Text>

            {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}

            <View style={styles.field}>
              <Text style={styles.label}>{t.auth.email}</Text>
              <TextInput
                style={styles.input}
                placeholderTextColor={color.acier}
                keyboardType="email-address"
                textContentType="username"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect={false}
                value={email}
                onChangeText={handleEmail}
                accessibilityLabel={t.auth.email}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>{t.auth.password}</Text>
              <View style={styles.passwordRow}>
                <TextInput
                  style={[styles.input, styles.passwordInput]}
                  placeholderTextColor={color.acier}
                  secureTextEntry={!passwordShown}
                  textContentType="newPassword"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={password}
                  onChangeText={setPassword}
                  accessibilityLabel={t.auth.password}
                  accessibilityHint={t.firstTry.signUp.passwordHint}
                />
                <Pressable
                  onPress={() => setPasswordShown((shown) => !shown)}
                  style={styles.eye}
                  accessibilityRole="button"
                  accessibilityLabel={passwordShown ? t.auth.signUp.hidePasswordLabel : t.auth.signUp.showPasswordLabel}
                  testID="oeil-mot-de-passe"
                >
                  <Text style={styles.eyeLabel}>{passwordShown ? t.auth.signUp.hidePassword : t.auth.signUp.showPassword}</Text>
                </Pressable>
              </View>
              {/* La règle dès le départ, plutôt qu'après un échec (lot « premier essai »). */}
              <Text style={styles.fieldHint}>{t.firstTry.signUp.passwordHint}</Text>
            </View>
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

            <Link href="/sign-in" asChild>
              <Pressable accessibilityRole="button" hitSlop={12}>
                <Text style={styles.link}>{t.auth.signUp.hasAccount}</Text>
              </Pressable>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  nav: { height: 47, justifyContent: "center", paddingHorizontal: 12 },
  back: { fontSize: 26, color: color.encre },
  content: { flex: 1, justifyContent: "center", paddingHorizontal: space.xl, maxWidth: 480, alignSelf: "center", width: "100%" },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.xs, marginBottom: space.xl, lineHeight: 20 },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: 18 },
  resend: { marginTop: space.md },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  field: { marginBottom: space.md },
  label: { fontSize: font.caption, color: color.acier, marginBottom: space.xs },
  input: { borderBottomWidth: 1, borderBottomColor: color.filet, paddingVertical: 10, fontSize: font.body, color: color.encre },
  // Le filet du champ passe sous la ligne entière : le champ et l'œil (cible de 44 pt).
  passwordRow: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: color.filet },
  passwordInput: { flex: 1, minWidth: 0, borderBottomWidth: 0 },
  eye: { minHeight: 44, minWidth: 44, paddingHorizontal: space.xs, alignItems: "center", justifyContent: "center" },
  eyeLabel: { fontSize: font.caption, color: color.acier, fontWeight: "600" },
  fieldHint: { fontSize: font.caption, color: color.acier, marginTop: space.xs },
  consentRow: { marginTop: space.sm },
  legalLinks: { marginLeft: CHECKBOX_SIZE + space.sm, marginTop: space.xs, gap: space.sm },
  // La hauteur de 20 points est portée par la zone de toucher : le trait reste sous les mots.
  legalLinkPress: { minHeight: 20 },
  legalLink: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  cta: { backgroundColor: color.vert, borderRadius: radius.md, paddingVertical: 16, alignItems: "center", marginTop: space.lg },
  ctaDisabled: { backgroundColor: color.inactif, borderColor: color.inactif },
  ctaLabelDisabled: { color: color.surInactif },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
  missing: { fontSize: font.caption, color: color.acier, lineHeight: 18, marginTop: space.sm, textAlign: "center" },
  existing: { marginTop: space.md },
  link: { fontSize: font.secondary, color: color.acier, fontWeight: "600", textAlign: "center", marginTop: space.lg },
}));
