import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { Link } from "expo-router";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { CHECKBOX_SIZE } from "@/components/checkbox-row";
import { LinkPressable } from "@/components/link-pressable";
import { ErrorMessage } from "@/components/error-message";
import { Button } from "@/components/button";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useResendConfirmation } from "@/lib/use-resend-confirmation";
import type { RobotCheck } from "@/components/robot-check";
import { themedStyles } from "@/theme/themed-styles";

// Inscription et connexion (lot « premier essai ») : renvoyer l'e-mail de
// confirmation, et que faire quand l'adresse a déjà un compte.
// Charte d'homogénéité (R9, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») : les
// boutons communs (components/button.tsx) ; occupé, la roue dans le bouton. Version 6 : plus aucun encadré.

/** Texte très grand : la case d'acceptation et ses deux documents gardent entier leur mot le plus long. */
export function consentMaxScale(windowWidth: number): number {
  return wordSafeMaxScale(`${t.auth.signUp.consent} ${t.settings.terms} ${t.welcome.privacy}`, font.caption, contentWidth(windowWidth) - CHECKBOX_SIZE - space.cell);
}

/** Les deux documents, sous la case qui les accepte (inscription, « Dernière étape ») : alignés sur son texte, côte à côte,
 * chacun 44 pt sous le doigt (R13) ; l'un sous l'autre si le texte agrandi ne tient plus. */
export function LegalLinks() {
  const { width } = useWindowDimensions();
  const maxScale = consentMaxScale(width);
  return (
    <View style={styles.legal}>
      <Link href="/conditions" asChild>
        <LinkPressable accessibilityRole="link" accessibilityLabel={t.legal.readTerms} style={styles.legalPress}>
          <Text style={styles.legalLabel} maxFontSizeMultiplier={maxScale}>{t.settings.terms}</Text>
        </LinkPressable>
      </Link>
      <Link href="/confidentialite" asChild>
        <LinkPressable accessibilityRole="link" accessibilityLabel={t.legal.readPrivacy} style={styles.legalPress}>
          <Text style={styles.legalLabel} maxFontSizeMultiplier={maxScale}>{t.welcome.privacy}</Text>
        </LinkPressable>
      </Link>
    </View>
  );
}

/** Confirmation discrète, annoncée aussi sur iPhone (VoiceOver ignore les zones annoncées). */
function StatusLine({ message, centered }: { message: string; centered: boolean }) {
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <Text style={[styles.status, centered ? styles.centered : null]} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

/** « Renvoyer l'e-mail », avec une minute d'attente entre deux envois. Le
 * décompte reste visuel : le libellé lu par VoiceOver ne change pas chaque
 * seconde, l'attente est dite dans l'indication. */
export function ResendEmailButton({ email, sentAt = null, robot, style }: { email: string; sentAt?: number | null; robot: RobotCheck; style?: StyleProp<ViewStyle> }) {
  // L'attente de l'e-mail est centrée ; à la connexion, le texte part de la marge.
  const centered = sentAt !== null;
  const { wait, robotReady, sending, sent, error, resend } = useResendConfirmation(email, sentAt, robot);
  // Anti-robots (point 17) : attend le jeton du widget affiché par l'écran.
  const disabled = wait > 0 || !email.trim() || !robotReady;
  const label = wait > 0 ? t.firstTry.signUp.resendIn(wait) : t.firstTry.signUp.resend;
  return (
    <View style={style}>
      <Button
        variant="secondary"
        fullWidth
        label={label}
        onPress={resend}
        loading={sending}
        disabled={disabled}
        accessibilityLabel={sending ? t.firstTry.signUp.resending : t.firstTry.signUp.resend}
        accessibilityHint={wait > 0 ? label : undefined}
      />
      {sent ? <StatusLine message={t.firstTry.signUp.resent} centered={centered} /> : null}
      {error ? <ErrorMessage style={[styles.error, centered ? styles.centered : null]}>{error}</ErrorMessage> : null}
    </View>
  );
}

/** L'adresse a déjà un compte : se connecter, ou choisir un nouveau mot de passe. */
export function ExistingAccountNotice({ onSignIn, onForgot, style }: { onSignIn: () => void; onForgot: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style}>
      <ErrorMessage style={styles.message}>{t.auth.errors.alreadyRegistered}</ErrorMessage>
      <View style={styles.actions}>
        <Button variant="tertiary" label={t.auth.signIn.cta} onPress={onSignIn} />
        <Button variant="tertiary" label={t.auth.signIn.forgot} onPress={onForgot} />
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  legal: { marginLeft: CHECKBOX_SIZE + space.cell, marginTop: -space.sm, flexDirection: "row", flexWrap: "wrap", columnGap: space.page },
  legalPress: { maxWidth: "100%", minHeight: size.touchTarget, justifyContent: "center" },
  legalLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  message: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
  // Les deux textes partent de la marge (leur marge intérieure de 8 est rendue au bord).
  actions: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm, marginLeft: -space.sm },
  centered: { textAlign: "center" },
  status: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.sm },
  error: { fontSize: font.caption, marginTop: space.sm },
}));
