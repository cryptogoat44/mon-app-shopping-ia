import { useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { t } from "@/i18n";
import { MailWait } from "@/components/mail-wait";
import { AuthScreen } from "@/components/auth-form";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import type { RobotCheck } from "@/components/robot-check";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { translateAuthError } from "@/lib/auth-errors";
import { useAccessibilityFocus, useAnnounce } from "@/lib/accessibility";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { forgetEmail } from "@/lib/remembered-email";
import { SIGNUP_CODE_LENGTH, codeComplete, codeDigits, formatCodeWait, isCodeRejected } from "@/lib/signup-code";
import { supabase } from "@/lib/supabase";
import { useResendConfirmation } from "@/lib/use-resend-confirmation";
import { color, font, getActiveScheme, lineHeight, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 31 « Inscription sans quitter l'app » (validé par le fondateur le 16 décembre 2026) : après « Créer mon
// compte », « Entrez le code » remplace « Vérifiez votre boîte mail ». Le membre reste dans Spotto : l'iPhone propose
// le code de l'e-mail au-dessus du clavier (textContentType « oneTimeCode »), il part tout seul au sixième chiffre,
// supabase.auth.verifyOtp ouvre la session et le layout racine mène à la « Dernière étape », nom d'utilisateur déjà
// proposé. Plus de lien qui ouvre le site, plus de seconde connexion.
// Derrière l'option EXPO_PUBLIC_FEATURE_SIGNUP_CODE (lib/features.ts), éteinte tant que le modèle d'e-mail de
// Supabase n'envoie pas le code ; le lien de l'e-mail, lui, continue de confirmer l'adresse (s'il a servi, le code
// est caduc : on le dit, avec « Retour à la connexion »).
// - La page des écrans de connexion (components/auth-form.tsx) : « ‹ » rouvre le formulaire rempli (corriger
//   l'adresse), le titre à la même place. L'adresse est écrite en entier (le croquis la masquait) : une faute de
//   frappe se voit, et l'écran est celui du membre.
// - Six cases (le champ commun en plus petit : pleines, filet fin, bord à l'encre sur la case à remplir, rouge après
//   un refus) au-dessus d'UN champ caché qui reçoit la frappe, le collage et le code proposé par l'iPhone. VoiceOver
//   ne voit que ce champ (« Code à 6 chiffres reçu par e-mail ») ; les cases lui sont cachées.
// - « Renvoyer le code dans 0:42 », puis « Renvoyer le code » : le bouton texte commun (R9), grisé pendant l'attente
//   d'une minute (la même que « Renvoyer l'e-mail », lib/use-resend-confirmation.ts), le libellé lu ne change pas
//   chaque seconde. L'e-mail renvoyé est celui de l'inscription : il porte le nouveau code.
// - Un code refusé (faux, expiré, ou déjà caduc) : la phrase sous les cases, les cases vidées pour le code suivant ;
//   un échec du réseau : la phrase et « Réessayer », le code gardé.

type CodeState = { kind: "idle" } | { kind: "verifying" } | { kind: "rejected" } | { kind: "failed"; message: string };

export function SignupCodeScreen({ email, sentAt, robot, onBack, onSignIn }: { email: string; sentAt: number; robot: RobotCheck; onBack: () => void; onSignIn: () => void }) {
  const { width } = useWindowDimensions();
  const [code, setCode] = useState("");
  const [state, setState] = useState<CodeState>({ kind: "idle" });
  const [focused, setFocused] = useState(false);
  // Le formulaire est remplacé sur place : le curseur de VoiceOver va sur ce titre (comme « Vérifiez votre boîte mail »).
  const titleRef = useRef<Text>(null);
  useAccessibilityFocus(titleRef, true);
  const resend = useResendConfirmation(email, sentAt, robot);
  const verifying = state.kind === "verifying";
  const problem = state.kind === "rejected" ? t.auth.signUpCode.invalid : state.kind === "failed" ? state.message : null;
  // Sur l'iPhone, une phrase qui paraît n'est dite que si l'app l'annonce (lib/accessibility.ts) ; les erreurs
  // s'annoncent d'elles-mêmes (components/error-message.tsx).
  useAnnounce(verifying ? t.auth.signUpCode.verifying : null);
  useAnnounce(resend.sent ? t.auth.signUpCode.resent : null);

  async function verify(token: string) {
    setState({ kind: "verifying" });
    try {
      // Signature de @supabase/auth-js 2.114 : { email, token, type } ; « email » est le type des codes d'inscription
      // (« signup » est l'ancien nom). Réussi : la session s'ouvre (onAuthStateChange) et l'écran suivant vient seul.
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
      if (!error) {
        forgetEmail();
        return;
      }
      if (isCodeRejected(error)) {
        // Les cases se vident pour le code suivant (le clavier reste ouvert : le champ n'a jamais été quitté).
        setCode("");
        setState({ kind: "rejected" });
        return;
      }
      setState({ kind: "failed", message: translateAuthError(error.message) });
    } catch {
      setState({ kind: "failed", message: t.common.genericError });
    }
  }

  function handleChange(text: string) {
    // Pendant la vérification, le code envoyé reste affiché (le champ garde le clavier, sans rien accepter de plus).
    if (verifying) return;
    const digits = codeDigits(text);
    setCode(digits);
    setState({ kind: "idle" });
    if (codeComplete(digits)) void verify(digits);
  }

  function handleResend() {
    setCode("");
    setState({ kind: "idle" });
    resend.resend();
  }

  const waitLabel = resend.wait > 0 ? t.auth.signUpCode.resendIn(formatCodeWait(resend.wait)) : null;
  const activeBox = focused && !verifying ? Math.min(code.length, SIGNUP_CODE_LENGTH - 1) : -1;

  return (
    <AuthScreen onBack={onBack}>
      <MailWait />
      <Text ref={titleRef} style={[styles.title, styles.centered]} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
        {t.auth.signUpCode.title}
      </Text>
      <Text style={[styles.subtitle, styles.centered]} maxFontSizeMultiplier={wordSafeMaxScale(`${email.trim()}.`, font.secondary, contentWidth(width))}>
        {t.auth.signUpCode.body(email.trim())}
        {Platform.OS === "ios" ? ` ${t.auth.signUpCode.autofill}` : ""}
      </Text>

      <View style={styles.code}>
        <View style={styles.boxes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: SIGNUP_CODE_LENGTH }, (_, index) => (
            <View key={index} style={[styles.box, index === activeBox ? styles.boxActive : null, state.kind === "rejected" ? styles.boxInvalid : null]}>
              <Text style={styles.digit} maxFontSizeMultiplier={DIGIT_MAX_SCALE}>
                {code[index] ?? ""}
              </Text>
            </View>
          ))}
        </View>
        <TextInput
          value={code}
          onChangeText={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus
          keyboardType="number-pad"
          inputMode="numeric"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoCorrect={false}
          maxLength={SIGNUP_CODE_LENGTH}
          caretHidden
          selectionColor="transparent"
          keyboardAppearance={getActiveScheme()}
          accessibilityLabel={t.auth.signUpCode.field}
          accessibilityHint={problem ?? undefined}
          style={styles.input}
          testID="code-inscription"
        />
      </View>

      {verifying ? <ActivityIndicator color={color.encre} style={styles.verifying} accessibilityLabel={t.auth.signUpCode.verifying} /> : null}
      {problem ? <ErrorMessage style={styles.problem}>{problem}</ErrorMessage> : null}
      {state.kind === "failed" ? <Button variant="tertiary" label={t.common.retry} onPress={() => verify(code)} disabled={!codeComplete(code)} style={styles.inline} /> : null}
      {state.kind === "rejected" ? (
        <>
          {/* Le lien de l'e-mail a peut-être servi entre-temps : l'adresse est confirmée, il reste à se connecter. */}
          <Text style={styles.hint}>{t.auth.signUpCode.linkUsed}</Text>
          <Button variant="tertiary" label={t.auth.signUp.backToSignIn} onPress={onSignIn} style={styles.inline} />
        </>
      ) : null}

      {robot.widget}
      {/* Grisé pendant l'attente (le décompte dans le libellé) ; le nom lu reste « Renvoyer le code », l'attente est
          dite dans l'indication. */}
      <Button
        variant="tertiary"
        label={waitLabel ?? t.auth.signUpCode.resend}
        onPress={handleResend}
        loading={resend.sending}
        disabled={resend.wait > 0 || !resend.robotReady || verifying}
        accessibilityLabel={t.auth.signUpCode.resend}
        accessibilityHint={waitLabel ?? undefined}
        style={styles.resend}
      />
      {resend.sent ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          {t.auth.signUpCode.resent}
        </Text>
      ) : null}
      {resend.error ? <ErrorMessage style={styles.problem}>{resend.error}</ErrorMessage> : null}
    </AuthScreen>
  );
}

/** Un chiffre par case de largeur fixe : au-delà de 1,6 fois, il ne tiendrait plus dans sa case (R20 : au moins 1,4). */
const DIGIT_MAX_SCALE = 1.6;

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.section, lineHeight: lineHeight.secondary },
  // Les six cases, et le champ caché posé exactement dessus (un toucher n'importe où ouvre le clavier).
  code: { position: "relative" },
  boxes: { flexDirection: "row", gap: space.sm },
  // Une case : le champ commun (R8) en petit, plein ; presque carrée, elle prend l'arrondi des cases (jamais un rond) ; à
  // remplir : bord à l'encre.
  box: {
    flex: 1,
    minHeight: size.field,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    borderWidth: 1,
    borderColor: color.plinthe,
    alignItems: "center",
    justifyContent: "center",
  },
  boxActive: { borderWidth: 1, borderColor: color.encre },
  boxInvalid: { borderWidth: 1, borderColor: color.erreur },
  digit: { fontSize: font.title, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  // Invisible (texte et curseur transparents) mais touchable, et lu par VoiceOver ; sur le site, sans cadre de focus.
  input: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, color: "transparent", backgroundColor: "transparent", fontSize: font.body, outlineStyle: "solid", outlineWidth: 0 },
  verifying: { marginTop: space.md, minHeight: size.touchTarget },
  problem: { fontSize: font.caption, lineHeight: lineHeight.caption, marginTop: space.md, textAlign: "center" },
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.sm, textAlign: "center" },
  // Les boutons texte, centrés comme le reste de l'attente.
  inline: { alignSelf: "center" },
  resend: { alignSelf: "center", marginTop: space.md },
  centered: { textAlign: "center" },
}));
