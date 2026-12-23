import { useRef, useState } from "react";
import { Platform, Text, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { supabase } from "@/lib/supabase";
import { translateAuthError } from "@/lib/auth-errors";
import { RECOVERY_PATH } from "@/lib/password-recovery";
import { rememberedEmail } from "@/lib/remembered-email";
import { t } from "@/i18n";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { FormError } from "@/components/signup-help";
import { useRobotCheck } from "@/components/robot-check";
import { MailWait } from "@/components/mail-wait";
import { AuthField, AuthScreen } from "@/components/auth-form";
import { Button } from "@/components/button";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { withCaptcha } from "@/lib/robot-check";
import { useAccessibilityFocus } from "@/lib/accessibility";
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
// Charte d'homogénéité (R9, R25, 16 décembre 2026) : le bouton plein commun ; occupé, la roue dans le bouton, et
// « Envoyer » du clavier ne part pas une seconde fois pendant l'envoi.
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // E-mail déjà tapé à la connexion ou à l'inscription (lot « premier essai »).
  const [email, setEmail] = useState(rememberedEmail);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Anti-robots (point 17).
  const robot = useRobotCheck();
  const ctaDisabled = submitting || !email.trim() || !robot.ready;
  // « E-mail envoyé » remplace le formulaire sur place : le curseur de VoiceOver va sur ce titre (le bouton touché a
  // disparu ; analyse VoiceOver du 16 décembre 2026).
  const sentTitleRef = useRef<Text>(null);
  useAccessibilityFocus(sentTitleRef, sentTo !== null);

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
          <MailWait />
          <Text ref={sentTitleRef} style={[styles.title, styles.centered]} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
            {t.auth.forgot.sentTitle}
          </Text>
          <Text style={[styles.subtitle, styles.sentBody, styles.centered]} accessibilityLiveRegion="polite" maxFontSizeMultiplier={wordSafeMaxScale(`${sentTo},`, font.secondary, contentWidth(width))}>
            {t.auth.forgot.sentBody(sentTo)}
          </Text>
          <Text style={[styles.hint, styles.centered]}>{t.auth.forgot.sentHint}</Text>
          {/* Analyse « parcours » (16 décembre 2026) : retour à la connexion déjà ouverte dessous (plus un second
              exemplaire empilé) ; ouvert seul (lien, autre chemin), la connexion le remplace. */}
          <Button fullWidth label={t.auth.forgot.back} onPress={() => router.dismissTo("/sign-in")} />
        </>
      ) : (
        <>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>{t.auth.forgot.title}</Text>
          <Text style={styles.subtitle}>{t.auth.forgot.subtitle}</Text>
          <AuthField
            label={t.auth.email}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
            onSubmitEditing={() => {
              if (!ctaDisabled) void handleSend();
            }}
            returnKeyType="send"
          />
          {robot.widget}
          {/* Occupé : la roue à la place du libellé ; VoiceOver lit « Envoi… ». */}
          <Button
            fullWidth
            label={t.auth.forgot.cta}
            accessibilityLabel={submitting ? t.auth.forgot.ctaLoading : undefined}
            loading={submitting}
            disabled={!email.trim() || !robot.ready}
            onPress={handleSend}
            style={styles.cta}
          />
          {error ? <FormError>{error}</FormError> : null}
        </>
      )}
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.section, lineHeight: lineHeight.secondary },
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.section },
  sentBody: { marginBottom: space.cell },
  cta: { marginTop: space.page },
  centered: { textAlign: "center" },
}));
