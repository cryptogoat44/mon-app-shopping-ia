import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, Platform, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "@/components/safe-area";
import { Button } from "@/components/button";
import { HeaderHairline, PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { useSiteLayout } from "@/components/site-header";
import { SmallWater } from "@/components/small-water";
import { OnWater } from "@/lib/on-water";
import { smallWaterPlace } from "@/lib/small-water";
import { buttonLabelMaxScale, contentWidth } from "@/lib/text-fit";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Écrans de connexion, d'inscription et de mot de passe (build 11, croquis 9 et 13 « Connexion », validés par le
// fondateur le 14 décembre 2026). Avant, le contenu était centré dans un KeyboardAvoidingView : à l'ouverture du
// clavier, tout l'écran remontait. Maintenant :
// - le contenu est posé en haut dès la première image et ne bouge plus quand le clavier s'ouvre (la liste ajuste
//   seulement sa marge basse, `automaticallyAdjustKeyboardInsets`, et ne défile que si le champ touché serait caché) ;
// - les champs sont pleins et arrondis, le libellé sert d'indication dans le champ et reste lu par VoiceOver ;
// - le pied (« Pas encore de compte ? » + « Créer un compte ») est posé en bas, au-dessus de la barre d'accueil ;
//   le clavier passe dessus quand il s'ouvre. Version 6 : une seule ligne, calée sur les deux marges comme le pied de
//   l'accueil (`AuthSwitch`) ; un seul bouton noir par écran, tout le reste en texte ; rien n'est centré, sauf l'attente
//   d'un e-mail.
// Charte d'homogénéité (R11, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// le retour est celui de tous les écrans poussés (components/screen-header.tsx : « ‹ » de 24 pt dans 44 pt, « Retour »
// pour VoiceOver, l'appui commun) ; sans retour, la même hauteur reste, pour que les titres tombent au même endroit.
// Charte (R19, R24) : 16 pt de marge, comme tous les écrans (le contenu s'aligne sur la flèche de retour) ; glisser la
// page range le clavier.
// « Le petit S » (choix du fondateur, 25 décembre 2026) : la connexion et l'inscription (`water`) sont posées sur l'ivoire du
// logo, le noir la nuit, comme l'accueil ; le « S » et ses vagues en haut au milieu (components/small-water.tsx), la page
// descendue d'autant, sans bouger ensuite. Titre et phrase y sont centrés, sous lui.
// Site, sur un ordinateur (revue « site web » du 16 décembre 2026 ; un seul cadre pour les pages publiques, avec les
// documents et l'aide) : la barre s'aligne sur la colonne du contenu (« ‹ » au-dessus des champs, plus au bord de la
// fenêtre), et le pied suit le formulaire, 32 px sous le bouton, au lieu d'être posé au bas de la fenêtre, 350 px plus
// bas. Le dessin du téléphone (croquis 9 et 13) ne change pas.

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

/** La page commune : retour en haut à gauche s'il y en a un (sinon le titre commence en haut), le contenu accroché en haut,
 * et le pied en bas de l'écran. Le pied défile avec la page : il est en bas quand elle est courte, à la suite du bouton
 * (28 dessous) quand elle ne tient pas (petit iPhone, texte très grand) ; il ne passe jamais devant rien.
 * `water` : sur l'ivoire de l'accueil, avec le petit « S ». */
export function AuthScreen({ onBack, footer, water = false, children }: { onBack?: () => void; footer?: ReactNode; water?: boolean; children: ReactNode }) {
  const keyboardShown = useKeyboardShown();
  const { scrolled, scrollProps } = useScrolledUnder();
  // Fenêtre d'ordinateur (lib/site-layout.ts) : le pied sous le formulaire, dans la colonne.
  const footerUnderForm = useSiteLayout() !== "phone";
  // Croquis 13 : le pied à 8 pt au-dessus de la barre d'accueil ; sans barre d'accueil (iPhone SE), à 16 pt du bord.
  const insets = useSafeAreaInsets();
  const footerBottom = insets.bottom > 0 ? space.sm : space.md;
  const { width, height, fontScale } = useWindowDimensions();
  const place = water ? smallWaterPlace({ width, height, top: insets.top, fontScale }) : null;
  return (
    <OnWater.Provider value={water}>
      <SafeAreaView style={[styles.screen, water ? styles.screenWater : null]}>
        {/* Derrière la barre et la page. */}
        {place ? <SmallWater place={place} scrolled={scrolled} /> : null}
        {onBack ? (
          <PushedHeader onBack={onBack} maxWidth={size.contentMaxWidth} scrolled={scrolled} />
        ) : (
          <View style={styles.edge}>
            <HeaderHairline scrolled={scrolled} />
          </View>
        )}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          {...scrollProps}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          <View style={[styles.content, onBack ? null : styles.contentAlone, place ? { paddingTop: place.titleGap } : null, footer ? { paddingBottom: footerBottom } : null]}>
            {children}
            {footer && footerUnderForm ? <View style={styles.footerUnderForm}>{footer}</View> : null}
            {footer && !footerUnderForm ? (
              // Sous le clavier quand il est ouvert : VoiceOver ne s'y arrête plus. Android redimensionne l'écran au lieu
              // de passer dessus : le pied y est retiré tant que le clavier est ouvert.
              <View
                style={[styles.footer, water ? styles.footerOnWater : null, keyboardShown && Platform.OS === "android" ? styles.footerHidden : null]}
                accessibilityElementsHidden={keyboardShown}
                importantForAccessibility={keyboardShown ? "no-hide-descendants" : "auto"}
              >
                {footer}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    </OnWater.Provider>
  );
}

/** Le pied de la connexion et de l'inscription : la question à gauche, l'autre écran à droite, en texte. Texte très grand :
 * l'action passe sous la question. */
export function AuthSwitch({ question, action, onPress }: { question: string; action: string; onPress: () => void }) {
  const { width } = useWindowDimensions();
  return (
    <View style={styles.switch}>
      <Text style={styles.switchQuestion}>{question}</Text>
      <Button variant="tertiary" label={action} onPress={onPress} maxFontSizeMultiplier={buttonLabelMaxScale(action, contentWidth(width), "text")} style={styles.switchAction} />
    </View>
  );
}

// Le champ de ces écrans est devenu LE champ de l'app (charte d'homogénéité, R8, 16 décembre 2026) :
// components/text-field.tsx. `AuthField` reste son nom ici, pour les écrans de connexion.
export { TextField as AuthField } from "@/components/text-field";

/** Hauteur d'un champ et des boutons de ces écrans (croquis : 52 et 50 pt) : celles de toute l'app (theme/tokens.ts). */
export const AUTH_FIELD_HEIGHT = size.field;
export const AUTH_BUTTON_HEIGHT = size.button;

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  screenWater: { backgroundColor: color.eau },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  // Sans retour : rien que le filet commun, quand la page passe sous le bord du haut.
  edge: { height: 0, zIndex: 1 },
  contentAlone: { paddingTop: space.cell },
  content: { flexGrow: 1, paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.section, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  footer: { marginTop: "auto", paddingTop: space.section },
  // Sous le petit « S », la page est plus haute : l'inscription tient sans défiler dès 812 points de haut.
  footerOnWater: { paddingTop: space.sm },
  switch: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.cell },
  switchQuestion: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  // Le bouton texte a 8 de marge intérieure : rendue au bord, ses lettres tombent sur la marge.
  switchAction: { marginHorizontal: -space.sm, maxWidth: "100%" },
  footerHidden: { display: "none" },
  // Site, sur un ordinateur : le pied sous le bouton principal.
  footerUnderForm: { marginTop: space.xl },
}));
