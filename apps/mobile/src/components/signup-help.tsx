import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { ErrorMessage } from "@/components/error-message";
import { Button } from "@/components/button";
import { useResendConfirmation } from "@/lib/use-resend-confirmation";
import type { RobotCheck } from "@/components/robot-check";
import { themedStyles } from "@/theme/themed-styles";

// Inscription et connexion (lot « premier essai ») : renvoyer l'e-mail de
// confirmation, et que faire quand l'adresse a déjà un compte.
// Charte d'homogénéité (R9, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») : les
// boutons encadrés communs (components/button.tsx), pleine largeur ; occupé, la roue dans le bouton.

/** Confirmation discrète, annoncée aussi sur iPhone (VoiceOver ignore les zones annoncées). */
function StatusLine({ message }: { message: string }) {
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <Text style={styles.status} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

/** « Renvoyer l'e-mail », avec une minute d'attente entre deux envois. Le
 * décompte reste visuel : le libellé lu par VoiceOver ne change pas chaque
 * seconde, l'attente est dite dans l'indication. */
export function ResendEmailButton({ email, sentAt = null, robot, style }: { email: string; sentAt?: number | null; robot: RobotCheck; style?: StyleProp<ViewStyle> }) {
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
      {sent ? <StatusLine message={t.firstTry.signUp.resent} /> : null}
      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
    </View>
  );
}

/** L'adresse a déjà un compte : se connecter, ou choisir un nouveau mot de passe. */
export function ExistingAccountNotice({ onSignIn, onForgot, style }: { onSignIn: () => void; onForgot: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.box, style]}>
      <ErrorMessage style={styles.message}>{t.auth.errors.alreadyRegistered}</ErrorMessage>
      <View style={styles.actions}>
        <Button variant="secondary" fullWidth label={t.auth.signIn.cta} onPress={onSignIn} />
        <Button variant="secondary" fullWidth label={t.auth.signIn.forgot} onPress={onForgot} />
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Un encadré : le rayon des cartes de toute l'app (R27).
  box: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md },
  message: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
  actions: { gap: space.sm, marginTop: space.md },
  status: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.sm },
  error: { fontSize: font.caption, marginTop: space.sm },
}));
