import { useEffect } from "react";
import { AccessibilityInfo, Keyboard, Platform, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { Link } from "expo-router";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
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

/** Ce que le bouton d'en dessous accepte (inscription, « Dernière étape ») : une phrase et ses deux documents, plus aucune case
 * à cocher (demande du fondateur du 1er janvier 2027). Les liens : chacun 44 pt sous le doigt (R13), côte à côte, ou l'un sous
 * l'autre si le texte agrandi ne tient plus. */
export function SignupAgreement({ text }: { text: string }) {
  const { width } = useWindowDimensions();
  // Texte très grand : la phrase et ses deux documents gardent entier leur mot le plus long.
  const maxScale = wordSafeMaxScale(`${text} ${t.firstTry.signUp.readTerms} ${t.firstTry.signUp.readPrivacy}`, font.caption, contentWidth(width));
  return (
    <View style={styles.agreement}>
      <Text style={styles.agreementText} maxFontSizeMultiplier={maxScale}>{text}</Text>
      <LegalLinks maxScale={maxScale} />
    </View>
  );
}

function LegalLinks({ maxScale }: { maxScale: number }) {
  return (
    <View style={styles.legal}>
      <Link href="/conditions" asChild>
        <LinkPressable accessibilityRole="link" accessibilityLabel={t.legal.readTerms} style={styles.legalPress}>
          <Text style={styles.legalLabel} maxFontSizeMultiplier={maxScale}>{t.firstTry.signUp.readTerms}</Text>
        </LinkPressable>
      </Link>
      <Link href="/confidentialite" asChild>
        <LinkPressable accessibilityRole="link" accessibilityLabel={t.legal.readPrivacy} style={styles.legalPress}>
          <Text style={styles.legalLabel} maxFontSizeMultiplier={maxScale}>{t.firstTry.signUp.readPrivacy}</Text>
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

/** Un refus sous le bouton du formulaire (connexion, inscription, mot de passe) : les champs ne bougent pas. Le clavier se
 * range : sur un petit iPhone, il cachait la phrase. */
export function FormError({ children }: { children: string }) {
  useEffect(() => Keyboard.dismiss(), [children]);
  return <ErrorMessage style={styles.formError}>{children}</ErrorMessage>;
}

/** « Renvoyer l'e-mail », avec une minute d'attente entre deux envois. Le
 * décompte reste visuel : le libellé lu par VoiceOver ne change pas chaque
 * seconde, l'attente est dite dans l'indication. */
export function ResendEmailButton({ email, sentAt = null, robot, style }: { email: string; sentAt?: number | null; robot: RobotCheck; style?: StyleProp<ViewStyle> }) {
  // L'attente de l'e-mail : le bouton gris, tout est centré ; à la connexion, le texte seul, à la marge.
  const centered = sentAt !== null;
  const { wait, robotReady, sending, sent, error, resend } = useResendConfirmation(email, sentAt, robot);
  // Anti-robots (point 17) : attend le jeton du widget affiché par l'écran.
  const disabled = wait > 0 || !email.trim() || !robotReady;
  const label = wait > 0 ? t.firstTry.signUp.resendIn(wait) : t.firstTry.signUp.resend;
  return (
    <View style={style}>
      <Button
        variant={centered ? "secondary" : "tertiary"}
        fullWidth={centered}
        label={label}
        onPress={resend}
        loading={sending}
        disabled={disabled}
        accessibilityLabel={sending ? t.firstTry.signUp.resending : t.firstTry.signUp.resend}
        accessibilityHint={wait > 0 ? label : undefined}
        style={centered ? undefined : styles.resendText}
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
      <FormError>{t.auth.errors.alreadyRegistered}</FormError>
      <View style={styles.actions}>
        <Button variant="tertiary" label={t.auth.signIn.cta} onPress={onSignIn} />
        <Button variant="tertiary" label={t.auth.signIn.forgot} onPress={onForgot} />
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  agreement: { marginTop: space.page },
  agreementText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  legal: { flexDirection: "row", flexWrap: "wrap", columnGap: space.page },
  legalPress: { maxWidth: "100%", minHeight: size.touchTarget, justifyContent: "center" },
  legalLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  formError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.cell },
  resendText: { alignSelf: "flex-start", marginLeft: -space.sm },
  // Les deux textes partent de la marge (leur marge intérieure de 8 est rendue au bord).
  actions: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm, marginLeft: -space.sm },
  centered: { textAlign: "center" },
  status: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.sm },
  error: { fontSize: font.caption, marginTop: space.sm },
}));
