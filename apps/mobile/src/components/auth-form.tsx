import { useEffect, useState, type ReactNode, type Ref } from "react";
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { t } from "@/i18n";
import { ChevronIcon } from "@/components/icons";
import { color, font, getActiveScheme, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Écrans de connexion, d'inscription et de mot de passe (build 11, croquis 9 et 13 « Connexion », validés par le
// fondateur le 14 décembre 2026). Avant, le contenu était centré dans un KeyboardAvoidingView : à l'ouverture du
// clavier, tout l'écran remontait. Maintenant :
// - le contenu est posé en haut dès la première image et ne bouge plus quand le clavier s'ouvre (la liste ajuste
//   seulement sa marge basse, `automaticallyAdjustKeyboardInsets`, et ne défile que si le champ touché serait caché) ;
// - les champs sont pleins et arrondis, le libellé sert d'indication dans le champ et reste lu par VoiceOver ;
// - le pied (« Pas encore de compte ? » + « Créer un compte ») est posé en bas, au-dessus de la barre d'accueil ;
//   le clavier passe dessus quand il s'ouvre.

/** Le clavier est-il ouvert ? (iPhone : dès qu'il commence à monter.) */
function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () => setShown(true));
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

/** La page commune : retour en haut à gauche (ou sa place, pour que les titres tombent au même endroit), le
 * contenu accroché en haut, et le pied en bas de l'écran. */
export function AuthScreen({ onBack, footer, children }: { onBack?: () => void; footer?: ReactNode; children: ReactNode }) {
  const keyboardShown = useKeyboardShown();
  // Croquis 13 : le pied à 8 pt au-dessus de la barre d'accueil ; sans barre d'accueil (iPhone SE), à 16 pt du bord.
  const footerBottom = useSafeAreaInsets().bottom > 0 ? space.sm : space.md;
  return (
    <SafeAreaView style={styles.screen}>
      {onBack ? (
        <View style={styles.nav}>
          <Pressable onPress={onBack} hitSlop={4} style={styles.back} accessibilityRole="button" accessibilityLabel={t.common.back}>
            <ChevronIcon direction="left" />
          </Pressable>
        </View>
      ) : (
        <View style={styles.nav} />
      )}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.content}>{children}</View>
      </ScrollView>
      {footer ? (
        // Sous le clavier quand il est ouvert : VoiceOver ne s'y arrête plus. Android redimensionne l'écran au lieu
        // de passer dessus : le pied y est retiré tant que le clavier est ouvert.
        <View
          style={[styles.footer, { paddingBottom: footerBottom }, keyboardShown && Platform.OS === "android" ? styles.footerHidden : null]}
          accessibilityElementsHidden={keyboardShown}
          importantForAccessibility={keyboardShown ? "no-hide-descendants" : "auto"}
        >
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** L'œil : ouvert pour « Afficher », barré pour « Masquer ». */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" stroke={color.acier} strokeWidth={1.4} />
      <Circle cx={12} cy={12} r={3} stroke={color.acier} strokeWidth={1.4} />
      {crossed ? <Path d="M4 4l16 16" stroke={color.acier} strokeWidth={1.4} strokeLinecap="round" /> : null}
    </Svg>
  );
}

type AuthFieldProps = Omit<TextInputProps, "style" | "placeholder" | "placeholderTextColor" | "accessibilityLabel" | "secureTextEntry"> & {
  /** Le libellé : écrit dans le champ vide, et nom du champ pour VoiceOver. */
  label: string;
  /** Mot de passe : caché, avec l'œil pour le relire (« Afficher » / « Masquer », 44 pt). */
  secure?: boolean;
  inputRef?: Ref<TextInput>;
};

/** Un champ plein et arrondi (52 pt de haut au moins, coins de 12), sur la surface avec un filet fin ; touché, son bord passe
 * à l'encre. Les réglages de remplissage automatique (textContentType, autoComplete) viennent de l'écran. */
export function AuthField({ label, secure = false, inputRef, onFocus, onBlur, ...input }: AuthFieldProps) {
  const [focused, setFocused] = useState(false);
  // Lot « simplicité » : un seul champ de mot de passe, et l'œil pour le relire (caché par défaut).
  const [passwordShown, setPasswordShown] = useState(false);
  return (
    <View style={[styles.field, focused ? styles.fieldFocused : null]}>
      <TextInput
        {...input}
        ref={inputRef}
        style={[styles.input, secure ? styles.inputWithEye : null]}
        placeholder={label}
        placeholderTextColor={color.acier}
        accessibilityLabel={label}
        // Le clavier aux couleurs du thème de l'app, pas de celui du téléphone (croquis 9 : clavier sombre).
        keyboardAppearance={getActiveScheme()}
        secureTextEntry={secure && !passwordShown}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
      />
      {secure ? (
        <Pressable
          onPress={() => setPasswordShown((shown) => !shown)}
          style={styles.eye}
          accessibilityRole="button"
          accessibilityLabel={passwordShown ? t.auth.hidePassword : t.auth.showPassword}
          testID="oeil-mot-de-passe"
        >
          <EyeIcon crossed={passwordShown} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Hauteur d'un champ et des boutons de ces écrans (croquis : 52 et 50 pt). */
export const AUTH_FIELD_HEIGHT = 52;
export const AUTH_BUTTON_HEIGHT = 50;

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  nav: { height: size.touchTarget, justifyContent: "center", paddingHorizontal: space.sm },
  back: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  footer: { paddingHorizontal: space.lg, paddingTop: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  footerHidden: { display: "none" },
  // 52 pt au repos (le croquis), plus haut si le texte grandit (« Texte plus grand » d'iOS, relecture du build 11) :
  // une hauteur fixe rognait le texte tapé et le libellé.
  field: {
    minHeight: AUTH_FIELD_HEIGHT,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 14,
  },
  fieldFocused: { borderWidth: 1, borderColor: color.encre },
  // Site : le bord du champ montre déjà où l'on écrit ; pas d'anneau du navigateur en plus, dans la boîte.
  input: { flex: 1, minWidth: 0, alignSelf: "stretch", paddingRight: 14, fontSize: font.body, color: color.encre, outlineStyle: "solid", outlineWidth: 0 },
  inputWithEye: { paddingRight: 0 },
  eye: { minHeight: 44, minWidth: 44, marginRight: 4, alignItems: "center", justifyContent: "center" },
}));
