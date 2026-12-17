import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { supabase } from "@/lib/supabase";
import { translateAuthError } from "@/lib/auth-errors";
import { INITIAL_WEB_URL } from "@/lib/initial-url";
import { isTestBackend, newPasswordProblem, parseRecoveryUrl, recoveryExchangeProblem } from "@/lib/password-recovery";
import { useToast } from "@/lib/toast-context";
import { t } from "@/i18n";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { ErrorMessage } from "@/components/error-message";
import { AuthField, AuthScreen } from "@/components/auth-form";
import { Button } from "@/components/button";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { themedStyles } from "@/theme/themed-styles";

type Phase = "checking" | "ready" | "expired" | "invalid" | "other_device";

/** Ancien format de lien (jetons dans la partie « # ») : seulement dans une
 * app construite pour la base d'essai, jamais en production (lib/password-recovery.ts). */
const TEST_LINKS = isTestBackend(process.env.EXPO_PUBLIC_SUPABASE_URL);

/** Site : retire de l'adresse affichée la partie « # » (jetons des anciens
 * liens) et la partie « ? » (code du flux PKCE, chantier 3). */
function clearAddressHash(): void {
  if (Platform.OS === "web" && typeof window !== "undefined" && (window.location.hash || window.location.search)) {
    window.history.replaceState(null, "", window.location.pathname);
  }
}

// Ouvert depuis le lien de l'e-mail « Mot de passe oublié ». Accessible
// avec ou sans session (hors des groupes protégés du layout racine) : le
// lien ouvre justement une session de réinitialisation.
// Build 11 (croquis 9 et 13 « Connexion », 14 décembre 2026) : la même page que la connexion (components/auth-form.tsx),
// sans retour (on arrive par le lien de l'e-mail) ; chaque mot de passe a son œil.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// - la vérification du lien : la roue ET sa phrase, écrite et lue par VoiceOver (avant, une roue seule, muette) ;
// - les boutons communs (R9) ; occupé, la roue dans le bouton, et la touche du clavier ne renvoie rien pendant l'envoi ;
// - un lien expiré ou invalide n'est plus une impasse (R18) : « ‹ » ramène à l'accueil (connexion, ou l'app).
export default function NewPasswordScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  // iPhone : dernier lien reçu par le système, même s'il est arrivé AVANT
  // l'ouverture de cet écran (app déjà ouverte quand on touche le lien de
  // l'e-mail : l'ancien Linking.useURL() le manquait, écran bloqué sur
  // « Vérification du lien… » — constaté sur simulateur, lot 3bis).
  const nativeUrl = Linking.useLinkingURL();
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // « Suivant » du clavier du premier champ : passe à la confirmation.
  const confirmationRef = useRef<TextInput>(null);

  const url = Platform.OS === "web" ? INITIAL_WEB_URL : nativeUrl;
  // Un code ne s'échange qu'une fois (l'effet peut être rejoué en développement).
  const exchangedCode = useRef<string | null>(null);

  useEffect(() => {
    if (phase !== "checking") return;
    const link = parseRecoveryUrl(url, { testLinks: TEST_LINKS });

    // Les jetons ne doivent pas rester dans l'adresse (historique, partage)
    // ni dans la mémoire du système (iPhone).
    clearAddressHash();
    if (Platform.OS !== "web" && link.kind !== "none") Linking.clearInitialURL();

    if (link.kind === "error") {
      setPhase("expired");
      return;
    }
    if (link.kind === "none") {
      setPhase("invalid");
      return;
    }
    // Flux PKCE (chantier 3) : le code contre une session de réinitialisation,
    // seulement sur l'appareil qui a fait la demande.
    if (link.kind === "code") {
      if (exchangedCode.current === link.code) return;
      exchangedCode.current = link.code;
      supabase.auth
        .exchangeCodeForSession(link.code)
        .then(({ error: exchangeError }) => setPhase(exchangeError ? recoveryExchangeProblem(exchangeError) : "ready"))
        .catch(() => setPhase("expired"));
      return;
    }
    // Ancien format (jetons dans la partie « # ») : base d'essai seulement (TEST_LINKS).
    supabase.auth
      .setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
      .then(({ error: sessionError }) => setPhase(sessionError ? "expired" : "ready"))
      .catch(() => setPhase("expired"));
  }, [phase, url, nativeUrl]);

  // Ni dans la navigation : Expo Router range la partie « # » de l'adresse
  // dans les paramètres de l'écran et la réécrivait dans l'adresse à chaque
  // mise à jour (constaté sur le site, lot 3bis). Vidée une fois le lien traité.
  useEffect(() => {
    if (phase === "checking") return;
    router.setParams({ "#": "", code: undefined });
    clearAddressHash();
  }, [phase, router]);

  async function handleSave() {
    const problem = newPasswordProblem(password, confirmation);
    if (problem) {
      setError(problem === "too_short" ? t.auth.reset.tooShort : t.auth.reset.mismatch);
      return;
    }
    setError(null);
    setSubmitting(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSubmitting(false);
    if (updateError) {
      setError(translateAuthError(updateError.message));
      return;
    }
    showToast(t.auth.reset.done);
    router.replace("/");
  }

  const ctaDisabled = submitting || !password || !confirmation;
  // Le lien n'a rien ouvert (expiré, invalide, autre appareil) : le retour mène à l'accueil. Analyse « parcours » (16
  // décembre 2026) : pendant la vérification aussi — une vérification qui ne répond pas n'est plus une impasse.
  const leave = phase === "ready" ? undefined : () => router.replace("/");

  return (
    <AuthScreen onBack={leave}>
      {phase === "checking" ? (
        <View style={styles.centered} accessible accessibilityRole="progressbar" accessibilityLabel={t.auth.reset.checking}>
          <ActivityIndicator color={color.encre} />
          <Text style={styles.checking}>{t.auth.reset.checking}</Text>
        </View>
      ) : phase === "ready" ? (
        <>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>{t.auth.reset.title}</Text>
          <Text style={styles.subtitle}>{t.auth.reset.subtitle}</Text>
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
          <AuthField
            label={t.auth.reset.password}
            secure
            textContentType="newPassword"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmationRef.current?.focus()}
            value={password}
            onChangeText={setPassword}
          />
          <View style={styles.gap} />
          <AuthField
            label={t.auth.reset.confirm}
            secure
            inputRef={confirmationRef}
            textContentType="newPassword"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            value={confirmation}
            onChangeText={setConfirmation}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (!ctaDisabled) void handleSave();
            }}
          />
          <Button
            fullWidth
            label={t.auth.reset.cta}
            accessibilityLabel={submitting ? t.auth.reset.ctaLoading : undefined}
            loading={submitting}
            disabled={!password || !confirmation}
            onPress={handleSave}
            style={styles.cta}
          />
        </>
      ) : (
        <>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
            {phase === "expired" ? t.auth.reset.expiredTitle : phase === "other_device" ? t.accountSafety.resetOtherDeviceTitle : t.auth.reset.invalidTitle}
          </Text>
          <Text style={styles.subtitle}>
            {phase === "expired" ? t.auth.reset.expiredBody : phase === "other_device" ? t.accountSafety.resetOtherDeviceBody : t.auth.reset.invalidBody}
          </Text>
          <Button fullWidth label={t.auth.reset.newLink} onPress={() => router.replace("/mot-de-passe-oublie")} style={styles.cta} />
        </>
      )}
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  centered: { alignItems: "center", paddingTop: space.xxl, gap: space.sm },
  checking: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "center" },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: lineHeight.secondary },
  error: { fontSize: font.caption, marginBottom: space.md },
  gap: { height: space.sm + space.xs },
  cta: { marginTop: space.lg },
}));
