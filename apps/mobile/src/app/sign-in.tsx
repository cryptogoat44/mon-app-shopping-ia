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
import { FormError, ResendEmailButton } from "@/components/signup-help";
import { useRobotCheck } from "@/components/robot-check";
import { AuthField, AuthScreen, AuthSwitch } from "@/components/auth-form";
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
// référence de toute l'app : « Se connecter » plein ; occupé, la roue dans le bouton. Version 6 : « Créer un compte »
// est un texte, sur la ligne du pied (AuthSwitch).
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

    if (signInError) {
      setSubmitting(false);
      setError(translateAuthError(signInError.message));
      setUnconfirmed(authErrorKey(signInError.message) === "emailNotConfirmed");
      return;
    }
    // Si succès : onAuthStateChange met à jour la session, le layout racine redirige automatiquement et retire cet écran.
    // La roue reste jusque-là (31 décembre 2026) : pendant un renouvellement du jeton au démarrage, Supabase garde ses
    // annonces, et l'app s'ouvre parfois plusieurs secondes après ; arrêtée, l'écran semblait n'avoir rien fait.
    forgetEmail();
  }

  return (
    <AuthScreen
      water
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/bienvenue"))}
      footer={
        // Analyse « parcours » (16 décembre 2026) : l'un REMPLACE l'autre ; la pile reste « Bienvenue → un écran » (avant,
        // chaque passage s'empilait : bienvenue → inscription → connexion → inscription…).
        <AuthSwitch question={t.auth.signIn.noAccount} action={t.auth.signIn.createAccount} onPress={() => router.replace("/sign-up")} />
      }
    >
      <Text style={[styles.title, styles.centered]} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>{t.auth.signIn.title}</Text>
      <Text style={[styles.subtitle, styles.centered]}>{t.auth.signIn.subtitle}</Text>

      {sessionEnded && !error ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {t.common.sessionEnded}
        </Text>
      ) : null}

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
      {/* Sous le bouton, comme à l'inscription : les champs ne bougent pas. */}
      {error ? <FormError>{unconfirmed ? t.auth.signIn.unconfirmed : error}</FormError> : null}
      {error && unconfirmed ? (
        <>
          <Text style={styles.unconfirmedHint}>{t.auth.signIn.unconfirmedHint}</Text>
          <ResendEmailButton email={email} robot={robot} />
        </>
      ) : null}
      {/* « Continuer avec Apple » (décision du fondateur du 16 décembre 2026) : rien tant que l'option est éteinte. */}
      <AppleSignInButton style={styles.apple} />
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.section, lineHeight: lineHeight.secondary },
  // La fin de session : une information, pas une erreur (même place, même taille, texte de la marque).
  notice: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginBottom: space.md },
  unconfirmedHint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  gap: { height: space.cell },
  // 44 pt sous le doigt (R13), sans zone agrandie ; ses lettres finissent sur la marge.
  forgot: { alignSelf: "flex-end", minHeight: size.touchTarget, justifyContent: "center", marginTop: space.xs },
  forgotLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  cta: { marginTop: space.cell },
  apple: { marginTop: space.sm },
  // Sous le petit « S » (components/auth-form.tsx).
  centered: { textAlign: "center" },
}));
