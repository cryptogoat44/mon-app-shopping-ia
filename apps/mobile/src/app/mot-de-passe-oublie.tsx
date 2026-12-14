import { useState } from "react";
import { Platform, Pressable, Text } from "react-native";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { supabase } from "@/lib/supabase";
import { translateAuthError } from "@/lib/auth-errors";
import { RECOVERY_PATH } from "@/lib/password-recovery";
import { rememberedEmail } from "@/lib/remembered-email";
import { t } from "@/i18n";
import { color, font, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { ErrorMessage } from "@/components/error-message";
import { useRobotCheck } from "@/components/robot-check";
import { AUTH_BUTTON_HEIGHT, AuthField, AuthScreen } from "@/components/auth-form";
import { withCaptcha } from "@/lib/robot-check";
import { themedStyles } from "@/theme/themed-styles";

// Adresse où ramène le lien de l'e-mail : le site (web) ou l'app (iPhone).
// Elle doit figurer dans les « Redirect URLs » autorisées du projet Supabase.
function recoveryRedirectUrl(): string {
  if (Platform.OS === "web" && typeof window !== "undefined") return `${window.location.origin}${RECOVERY_PATH}`;
  return Linking.createURL(RECOVERY_PATH);
}

// « Mot de passe oublié » (Lot Q, bloc 3, UX-05). La réponse est toujours
// la même, qu'un compte existe ou non pour l'adresse : on ne révèle jamais
// qui est inscrit.
// Build 11 (croquis 9 et 13 « Connexion », 14 décembre 2026) : la même page que la connexion (components/auth-form.tsx).
export default function ForgotPasswordScreen() {
  const router = useRouter();
  // E-mail déjà tapé à la connexion ou à l'inscription (lot « premier essai »).
  const [email, setEmail] = useState(rememberedEmail);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Anti-robots (point 17).
  const robot = useRobotCheck();
  const ctaDisabled = submitting || !email.trim() || !robot.ready;

  async function handleSend() {
    const address = email.trim();
    if (!address) return;
    const check = robot.take();
    if (!check) return;
    setError(null);
    setSubmitting(true);
    const { error: sendError } = await supabase.auth.resetPasswordForEmail(address, withCaptcha({ redirectTo: recoveryRedirectUrl() }, check.token));
    setSubmitting(false);
    if (sendError) {
      setError(translateAuthError(sendError.message));
      return;
    }
    setSentTo(address);
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/sign-in");
  }

  return (
    <AuthScreen onBack={goBack}>
      {sentTo ? (
        <>
          <Text style={styles.title} accessibilityRole="header">{t.auth.forgot.sentTitle}</Text>
          <Text style={styles.subtitle} accessibilityLiveRegion="polite">{t.auth.forgot.sentBody(sentTo)}</Text>
          <Pressable style={styles.cta} onPress={() => router.replace("/sign-in")} accessibilityRole="button">
            <Text style={styles.ctaLabel}>{t.auth.forgot.back}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.title} accessibilityRole="header">{t.auth.forgot.title}</Text>
          <Text style={styles.subtitle}>{t.auth.forgot.subtitle}</Text>
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
          <AuthField
            label={t.auth.email}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
            onSubmitEditing={handleSend}
            returnKeyType="send"
          />
          {robot.widget}
          <Pressable
            style={[styles.cta, ctaDisabled ? styles.ctaDisabled : null]}
            onPress={handleSend}
            disabled={ctaDisabled}
            accessibilityRole="button"
          >
            <Text style={[styles.ctaLabel, ctaDisabled ? styles.ctaLabelDisabled : null]}>{submitting ? t.auth.forgot.ctaLoading : t.auth.forgot.cta}</Text>
          </Pressable>
        </>
      )}
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: 21 },
  error: { fontSize: font.caption, marginBottom: space.md },
  cta: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: AUTH_BUTTON_HEIGHT, paddingVertical: space.sm, alignItems: "center", justifyContent: "center", marginTop: space.lg },
  ctaDisabled: { backgroundColor: color.inactif, borderColor: color.inactif },
  ctaLabelDisabled: { color: color.surInactif },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
}));
