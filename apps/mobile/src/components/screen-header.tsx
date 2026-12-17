import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type TextStyle } from "react-native";
import { t } from "@/i18n";
import { ChevronIcon } from "@/components/icons";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les barres du haut de toute l'app (charte d'homogénéité, règles R11, R18, R19 et R32 ; décision du fondateur du
// 16 décembre 2026 : « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant : six
// marges différentes (4 à 24 pt), un retour « ‹ Retour » en texte ici, une flèche de 24, 26 ou 28 pt là.
// - TabRootHeader : la racine d'un onglet (Spotter, Fil, Messages, Activité, Profil) : le grand titre en police
//   éditoriale à gauche, comme Spotter et le Fil, et à droite ce que l'écran y pose (le crayon de Messages ; le Fil, lui,
//   a sa propre barre : la loupe et le « + », croquis 54). 16 pt de marge (R19) ; la ligne garde la hauteur du titre.
// - PushedHeader : un écran poussé : « ‹ » (44 pt, nommé « Retour » pour VoiceOver), le titre de la barre en 16 pt
//   demi-gras (croquis 25 et 28, validés le 16 décembre 2026), à droite une action (« ••• ») ou rien. La flèche
//   tombe à 16 pt du bord, alignée sur le contenu (barre à 8 pt + zone de 44 pt).
// - ScreenTitle : le grand titre d'un écran poussé, posé dans son contenu (croquis 3 « Conversations »).
// - Un filet sous la barre SEULEMENT quand le contenu passe dessous (R32) : `useScrolledUnder` sur la liste ; la
//   place du filet est toujours là (de la couleur du fond au repos) : la barre ne saute jamais.
// Le geste de retour (bord gauche) est celui de la pile (R6) ; rien ici ne le coupe.
// Site (revue « site web » du 16 décembre 2026) : `maxWidth` aligne la barre d'un écran poussé sur la colonne de son
// contenu (connexion, inscription, documents, aide) : sur un ordinateur, « ‹ » tombe au-dessus du texte, plus au bord
// de la fenêtre, à 400 px de la colonne. Sur l'iPhone, plus étroit que la colonne, rien ne change.

/** La flèche de retour : celle de l'écran des messages (croquis 3), dessinée à 28 pt dans sa zone de 44. */
const BACK_ICON_SIZE = 28;

// Très grand texte (recette du build 12 dans le simulateur, point 51, 17 décembre 2026 : aux tailles d'accessibilité
// d'iOS, le titre de Spotter était tranché en haut, celui de Messages passait à la ligne au milieu du mot, « Message » /
// « s », et « N propositions » était coupé). Charte R20 : un titre de barre tient sur UNE ligne et rétrécit pour y
// tenir (jamais un mot coupé en deux), et ne grandit que jusqu'à un plafond, comme ceux d'iOS :
// - le grand titre (34 pt) suit celui d'iOS, qui passe de 34 à 60 points au plus grand texte d'accessibilité (60 / 34,
//   environ 1,76) pendant que le texte courant continue de grandir ;
// - le titre d'une barre de 44 pt et ses actions (« Fermer ») : 1,4 (le plancher de R20) ; la barre d'iOS, elle, ne
//   grandit pas du tout (sa loupe du grand texte montre le mot en grand).
// Le titre qui rétrécit garde sa hauteur de ligne (celle de la police éditoriale à la taille plafonnée) : rien ne bouge
// dessous, et la lettre la plus haute n'est jamais coupée (tokens.ts, serifLineHeight).
/** Plafond du grand titre en police éditoriale (racines d'onglet, haut d'un écran poussé). */
export const LARGE_TITLE_MAX_SCALE = 1.76;
/** Plafond des textes d'une barre du haut (titre d'un écran poussé, « Fermer »). */
export const BAR_TEXT_MAX_SCALE = 1.4;
/** Jusqu'où un titre rétrécit pour tenir sur sa ligne (au-delà, « … ») ; sur le site, la ligne se termine par « … ». */
export const TITLE_FIT_MIN_SCALE = 0.5;
/** Le grand titre d'une racine d'onglet écrit à la main (Spotter, Fil : leur ligne porte aussi la loupe et le « + ») :
 * les mêmes réglages que TabRootHeader, une ligne, rétrécit pour tenir, plafonné comme le grand titre d'iOS. */
export const ONE_LINE_LARGE_TITLE = {
  numberOfLines: 1,
  adjustsFontSizeToFit: true,
  minimumFontScale: TITLE_FIT_MIN_SCALE,
  maxFontSizeMultiplier: LARGE_TITLE_MAX_SCALE,
} as const;

/** Le contenu est-il passé sous la barre ? `scrollProps` se pose sur la ScrollView ou la FlatList. */
export function useScrolledUnder(): { scrolled: boolean; scrollProps: { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number } } {
  const [scrolled, setScrolled] = useState(false);
  return {
    scrolled,
    scrollProps: {
      // Même valeur d'une image à l'autre : React ne redessine rien.
      onScroll: (event) => setScrolled(event.nativeEvent.contentOffset.y > 0),
      scrollEventThrottle: 16,
    },
  };
}

/** Le grand titre (police éditoriale, 34 pt) : racine d'un onglet, ou haut du contenu d'un écran poussé.
 * Point 51 : `lines` lignes au plus (2 par défaut : « Politique de / confidentialité ») ; au très grand texte, il
 * rétrécit pour y tenir plutôt que de couper un mot ; une racine d'onglet en a UNE (un seul mot : « Messages »). */
export function ScreenTitle({ children, style, lines = 2 }: { children: string; style?: StyleProp<TextStyle>; lines?: 1 | 2 }) {
  return (
    <Text
      style={[styles.title, style]}
      accessibilityRole="header"
      numberOfLines={lines}
      adjustsFontSizeToFit
      minimumFontScale={TITLE_FIT_MIN_SCALE}
      maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}
    >
      {children}
    </Text>
  );
}

/** La barre d'une racine d'onglet : le grand titre à gauche, `right` à droite (le crayon de Messages…).
 * Retours du fondateur sur le build 11 (point 9, 17 décembre 2026 : la roue de chargement « au-dessus des écritures »,
 * exactement comme sur Spotter) : une racine d'onglet la pose EN TÊTE de sa liste (ListHeaderComponent, ou premier
 * enfant de sa ScrollView), pas au-dessus : la roue de « tirer pour rafraîchir » tourne alors au-dessus du titre, qui
 * défile avec le contenu, comme celui de Spotter. Rien de fixe au-dessus de la liste : `scrolled` n'est plus passé (pas
 * de filet), et la barre garde toute la largeur (une liste à marges l'en fait sortir). */
export function TabRootHeader({ title, right, scrolled = false }: { title: string; right?: ReactNode; scrolled?: boolean }) {
  return (
    <View style={[styles.rootBar, scrolled ? styles.hairlineShown : null]}>
      <ScreenTitle style={styles.rootTitle} lines={1}>
        {title}
      </ScreenTitle>
      {right ? <View style={styles.rootRight}>{right}</View> : null}
    </View>
  );
}

/** La barre d'un écran poussé : « ‹ » qui revient, le titre (facultatif), une action à droite (facultative).
 * `align` : « center » (croquis 25, le profil d'un membre ; par défaut) ou « leading » (croquis 28, Réglages : le titre
 * juste après la flèche). */
export function PushedHeader({
  onBack,
  title,
  right,
  scrolled = false,
  align = "center",
  backLabel,
  backTestID,
  maxWidth,
}: {
  onBack: () => void;
  title?: string;
  right?: ReactNode;
  scrolled?: boolean;
  align?: "center" | "leading";
  /** Le nom du retour pour VoiceOver (« Retour » par défaut). */
  backLabel?: string;
  backTestID?: string;
  /** Site : la largeur de la colonne du contenu de l'écran ; la barre s'y aligne, centrée. */
  maxWidth?: number;
}) {
  const centered = align === "center";
  return (
    <View style={[styles.pushedBar, maxWidth !== undefined ? [styles.column, { maxWidth }] : null, scrolled ? styles.hairlineShown : null]}>
      <Pressable
        onPress={onBack}
        style={withPressed(styles.side)}
        accessibilityRole="button"
        accessibilityLabel={backLabel ?? t.common.back}
        testID={backTestID}
      >
        <ChevronIcon direction="left" size={BACK_ICON_SIZE} tint={color.encre} />
      </Pressable>
      {title ? (
        <Text
          style={[styles.pushedTitle, centered ? styles.pushedTitleCentered : null]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={TITLE_FIT_MIN_SCALE}
          maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}
          accessibilityRole="header"
        >
          {title}
        </Text>
      ) : (
        <View style={styles.flex} />
      )}
      {/* Titre centré : une place de 44 pt à droite, même vide, pour qu'il tombe au milieu. */}
      {right ? <View style={styles.side}>{right}</View> : centered ? <View style={styles.side} /> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1 },
  // Le filet de R32 : toujours sa place, de la couleur du fond au repos (rien ne bouge quand il paraît).
  rootBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.sm,
    minHeight: space.md + serifLineHeight.display + space.sm,
    backgroundColor: color.porcelaine,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.porcelaine,
  },
  hairlineShown: { borderBottomColor: color.filet },
  // Site : la barre prend la largeur de la colonne du contenu, centrée comme elle.
  column: { width: "100%", alignSelf: "center" },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  // Point 51 : en très grand texte, le titre rétrécit sur sa ligne (ScreenTitle, lines={1}) ; ce qui est à droite reste.
  rootTitle: { flexShrink: 1, marginRight: "auto" },
  // L'icône de droite rejoint la marge du contenu (sa zone de 44 pt dépasse dans la marge, comme le crayon de Messages).
  rootRight: { flexDirection: "row", alignItems: "center" },
  pushedBar: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.sm,
    backgroundColor: color.porcelaine,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.porcelaine,
  },
  side: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  pushedTitle: { flex: 1, fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
  pushedTitleCentered: { textAlign: "center" },
}));
