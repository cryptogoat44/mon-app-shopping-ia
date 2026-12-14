import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { authErrorKey, translateAuthError } from "@/lib/auth-errors";
import { forgetEmail, rememberEmail, rememberedEmail } from "@/lib/remembered-email";
import { supabase } from "@/lib/supabase";
import { t } from "@/i18n";
import { color, font, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { ErrorMessage } from "@/components/error-message";
import { ResendEmailButton } from "@/components/signup-help";
import { useRobotCheck } from "@/components/robot-check";
import { AUTH_BUTTON_HEIGHT, AuthField, AuthScreen } from "@/components/auth-form";
import { withCaptchaOption } from "@/lib/robot-check";
import { themedStyles } from "@/theme/themed-styles";

// Connexion (build 11, croquis 9 « clavier ouvert » et 13 « clavier fermé », validés par le fondateur le 14 décembre
// 2026) : le contenu reste en haut quand le clavier s'ouvre, champs pleins, l'œil sur le mot de passe, « Mot de passe
// oublié ? » à droite, « Se connecter » sur toute la largeur ; en bas, « Pas encore de compte ? » et « Créer un
// compte », que le clavier recouvre quand il est ouvert (components/auth-form.tsx).
export default function SignInScreen() {
  const router = useRouter();
  // E-mail tapé à l'inscription, repris ici (lot « premier essai »).
  const [email, setEmail] = useState(rememberedEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Adresse pas encore confirmée : on propose de renvoyer l'e-mail.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Anti-robots (point 17) : aussi pour « Renvoyer l'e-mail » ci-dessous.
  const robot = useRobotCheck();
  const ctaDisabled = submitting || !email || !password || !robot.ready;
  // « Suivant » du clavier de l'e-mail : passe au mot de passe (croquis 9).
  const passwordRef = useRef<TextInput>(null);

  function handleEmail(value: string) {
    setEmail(value);
    // Repris par « Mot de passe oublié ».
    rememberEmail(value);
  }

  async function handleSignIn() {
    const check = robot.take();
    if (!check) return;
    setError(null);
    setSubmitting(true);
    const { error: signInError } = await supabase.auth.signInWithPassword(withCaptchaOption({ email: email.trim(), password }, check.token));
    setSubmitting(false);

    if (signInError) {
      setError(translateAuthError(signInError.message));
      setUnconfirmed(authErrorKey(signInError.message) === "emailNotConfirmed");
      return;
    }
    // Si succès : onAuthStateChange met à jour la session, le layout racine redirige automatiquement.
    forgetEmail();
  }

  return (
    <AuthScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/bienvenue"))}
      footer={
        <>
          <Text style={styles.footerQuestion}>{t.auth.signIn.noAccount}</Text>
          <Link href="/sign-up" asChild>
            <Pressable accessibilityRole="button" style={styles.secondary}>
              <Text style={styles.secondaryLabel}>{t.auth.signIn.createAccount}</Text>
            </Pressable>
          </Link>
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header">{t.auth.signIn.title}</Text>
      <Text style={styles.subtitle}>{t.auth.signIn.subtitle}</Text>

      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
      {unconfirmed ? <ResendEmailButton email={email} robot={robot} style={styles.resend} /> : null}

      <AuthField
        label={t.auth.email}
        keyboardType="email-address"
        textContentType="username"
        autoComplete="username"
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
        textContentType="password"
        autoComplete="current-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={() => {
          if (!ctaDisabled) void handleSignIn();
        }}
        value={password}
        onChangeText={setPassword}
      />

      <Link href="/mot-de-passe-oublie" asChild>
        <Pressable accessibilityRole="link" hitSlop={8} style={styles.forgot}>
          <Text style={styles.forgotLabel}>{t.auth.signIn.forgot}</Text>
        </Pressable>
      </Link>

      {robot.widget}

      <Pressable accessibilityRole="button"
        accessibilityState={{ disabled: ctaDisabled, busy: submitting }}
        style={[styles.cta, ctaDisabled ? styles.ctaDisabled : null]}
        onPress={handleSignIn}
        disabled={ctaDisabled}
      >
        <Text style={[styles.ctaLabel, ctaDisabled ? styles.ctaLabelDisabled : null]}>{submitting ? t.auth.signIn.ctaLoading : t.auth.signIn.cta}</Text>
      </Pressable>
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: 21 },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  resend: { marginBottom: space.lg },
  gap: { height: 12 },
  // Le trait (iPhone) se pose sous le texte, de la couleur du lien.
  forgot: { alignSelf: "flex-end", minHeight: 32, justifyContent: "center", marginTop: space.sm },
  forgotLabel: { ...lienSouligne, fontSize: font.caption, color: color.acier, borderBottomColor: color.acier },
  cta: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: AUTH_BUTTON_HEIGHT, paddingVertical: space.sm, alignItems: "center", justifyContent: "center", marginTop: space.md },
  ctaDisabled: { backgroundColor: color.inactif, borderColor: color.inactif },
  ctaLabelDisabled: { color: color.surInactif },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
  footerQuestion: { fontSize: font.caption, color: color.acier, textAlign: "center", marginBottom: 10 },
  // Bouton encadré (filet) : le libellé à l'encre, jamais souligné.
  secondary: { borderRadius: radius.md, minHeight: AUTH_BUTTON_HEIGHT, paddingVertical: space.sm, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  secondaryLabel: { color: color.encre, fontSize: font.body, fontWeight: "600" },
}));
