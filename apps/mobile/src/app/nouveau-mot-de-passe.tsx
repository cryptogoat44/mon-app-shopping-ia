import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { supabase } from "@/lib/supabase";
import { translateAuthError } from "@/lib/auth-errors";
import { INITIAL_WEB_URL } from "@/lib/initial-url";
import { isTestBackend, newPasswordProblem, parseRecoveryUrl, recoveryExchangeProblem } from "@/lib/password-recovery";
import { useToast } from "@/lib/toast-context";
import { t } from "@/i18n";
import { color, font, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { ErrorMessage } from "@/components/error-message";
import { AUTH_BUTTON_HEIGHT, AuthField, AuthScreen } from "@/components/auth-form";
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

  return (
    <AuthScreen>
      {phase === "checking" ? (
        <View style={styles.centered} accessibilityLabel={t.auth.reset.checking}>
          <ActivityIndicator color={color.encre} />
        </View>
      ) : phase === "ready" ? (
        <>
          <Text style={styles.title} accessibilityRole="header">{t.auth.reset.title}</Text>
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
            onSubmitEditing={handleSave}
          />
          <Pressable
            style={[styles.cta, submitting || !password || !confirmation ? styles.ctaDisabled : null]}
            onPress={handleSave}
            disabled={submitting || !password || !confirmation}
            accessibilityRole="button"
          >
            <Text style={[styles.ctaLabel, submitting || !password || !confirmation ? styles.ctaLabelDisabled : null]}>{submitting ? t.auth.reset.ctaLoading : t.auth.reset.cta}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.title} accessibilityRole="header">
            {phase === "expired" ? t.auth.reset.expiredTitle : phase === "other_device" ? t.accountSafety.resetOtherDeviceTitle : t.auth.reset.invalidTitle}
          </Text>
          <Text style={styles.subtitle}>
            {phase === "expired" ? t.auth.reset.expiredBody : phase === "other_device" ? t.accountSafety.resetOtherDeviceBody : t.auth.reset.invalidBody}
          </Text>
          <Pressable style={styles.cta} onPress={() => router.replace("/mot-de-passe-oublie")} accessibilityRole="button">
            <Text style={styles.ctaLabel}>{t.auth.reset.newLink}</Text>
          </Pressable>
        </>
      )}
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  centered: { alignItems: "center", paddingTop: space.xxl },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: 21 },
  error: { fontSize: font.caption, marginBottom: space.md },
  gap: { height: 12 },
  cta: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: AUTH_BUTTON_HEIGHT, paddingVertical: space.sm, alignItems: "center", justifyContent: "center", marginTop: space.lg },
  ctaDisabled: { backgroundColor: color.inactif, borderColor: color.inactif },
  ctaLabelDisabled: { color: color.surInactif },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
}));
