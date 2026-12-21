import { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import { authErrorKey, translateAuthError } from "@/lib/auth-errors";
import { forgetEmail, rememberEmail, rememberedEmail } from "@/lib/remembered-email";
import { takeSessionEndedNotice } from "@/lib/session-expiry";
import { supabase } from "@/lib/supabase";
import { t } from "@/i18n";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { ErrorMessage } from "@/components/error-message";
import { ResendEmailButton } from "@/components/signup-help";
import { useRobotCheck } from "@/components/robot-check";
import { AuthField, AuthScreen } from "@/components/auth-form";
import { Button } from "@/components/button";
import { AppleSignInButton } from "@/components/apple-sign-in-button";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { withCaptchaOption } from "@/lib/robot-check";
import { themedStyles } from "@/theme/themed-styles";

// Connexion (build 11, croquis 9 « clavier ouvert » et 13 « clavier fermé », validés par le fondateur le 14 décembre
// 2026) : le contenu reste en haut quand le clavier s'ouvre, champs pleins, l'œil sur le mot de passe, « Mot de passe
// oublié ? » à droite, « Se connecter » sur toute la largeur ; en bas, « Pas encore de compte ? » et « Créer un
// compte », que le clavier recouvre quand il est ouvert (components/auth-form.tsx).
// Charte d'homogénéité (R9, 16 décembre 2026) : ses deux boutons sont LE bouton commun (components/button.tsx), la
// référence de toute l'app : « Se connecter » plein, « Créer un compte » encadré ; occupé, la roue dans le bouton.
export default function SignInScreen() {
  const router = useRouter();
  // E-mail tapé à l'inscription, repris ici (lot « premier essai »).
  const [email, setEmail] = useState(rememberedEmail);
  // Build 11 (erreurs, lib/session-expiry.ts) : session finie sans que le membre l'ait choisi (refusée, fermée
  // ailleurs) : une ligne le dit, l'e-mail est déjà rempli. Lue une fois, à l'ouverture.
  const [sessionEnded] = useState(takeSessionEndedNotice);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Adresse pas encore confirmée : on propose de renvoyer l'e-mail.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Anti-robots (point 17) : aussi pour « Renvoyer l'e-mail » ci-dessous.
  const robot = useRobotCheck();
  // Rien à envoyer encore (champ vide, anti-robots pas prêt) : le bouton est désactivé ; pendant l'envoi, il est occupé.
  const missing = !email || !password || !robot.ready;
  const ctaDisabled = submitting || missing;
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
          {/* Analyse « parcours » (16 décembre 2026) : l'un REMPLACE l'autre ; la pile reste « Bienvenue → un écran »
              (avant, chaque passage s'empilait : bienvenue → inscription → connexion → inscription…). */}
          <Button variant="secondary" fullWidth label={t.auth.signIn.createAccount} onPress={() => router.replace("/sign-up")} />
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>{t.auth.signIn.title}</Text>
      <Text style={styles.subtitle}>{t.auth.signIn.subtitle}</Text>

      {sessionEnded && !error ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {t.common.sessionEnded}
        </Text>
      ) : null}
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
        <LinkPressable accessibilityRole="link" style={styles.forgot}>
          <Text style={styles.forgotLabel}>{t.auth.signIn.forgot}</Text>
        </LinkPressable>
      </Link>

      {robot.widget}

      {/* Occupé : la roue à la place du libellé ; VoiceOver lit « Connexion… ». */}
      <Button
        variant="primary"
        fullWidth
        label={t.auth.signIn.cta}
        accessibilityLabel={submitting ? t.auth.signIn.ctaLoading : undefined}
        loading={submitting}
        disabled={missing}
        onPress={handleSignIn}
        style={styles.cta}
      />
      {/* « Continuer avec Apple » (décision du fondateur du 16 décembre 2026) : rien tant que l'option est éteinte. */}
      <AppleSignInButton style={styles.apple} />
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: lineHeight.secondary },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  // La fin de session : une information, pas une erreur (même place, même taille, texte de la marque).
  notice: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginBottom: space.md },
  resend: { marginBottom: space.lg },
  gap: { height: space.sm + space.xs },
  // Le trait (iPhone) se pose sous le texte, de la couleur du lien ; 44 pt sous le doigt (R13), sans zone agrandie.
  forgot: { alignSelf: "flex-end", minHeight: size.touchTarget, justifyContent: "center", marginTop: space.xs },
  forgotLabel: { ...lienSouligne, fontSize: font.caption, color: color.acier, borderBottomColor: color.acier },
  cta: { marginTop: space.md },
  apple: { marginTop: space.sm },
  footerQuestion: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", marginBottom: space.sm },
}));
