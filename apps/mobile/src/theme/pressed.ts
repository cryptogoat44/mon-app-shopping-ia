import type { PressableStateCallbackType, StyleProp, ViewStyle } from "react-native";

// L'appui visible, le même partout (charte d'homogénéité, règle R23 ; décision du fondateur du 16 décembre 2026 :
// « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant, chaque écran avait son
// opacité (0,5 pour l'icône des messages, 0,7 pour les recherches récentes, rien ailleurs). Tout ce qui se touche
// montre qu'il est touché, de cette façon ; le bouton commun (components/button.tsx) a la sienne, plus douce sur un
// fond plein. Aucune couleur ici : une opacité ne dépend pas du thème.

/** L'opacité d'un élément touché (ligne, icône, vignette, lien). */
export const PRESSED_OPACITY = 0.6;

/** Le style d'un élément touché : `style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}`. */
export const pressedStyle: ViewStyle = { opacity: PRESSED_OPACITY };

/** Le style d'un Pressable avec son appui : `style={withPressed(styles.row)}`. */
export function withPressed(base?: StyleProp<ViewStyle>): (state: PressableStateCallbackType) => StyleProp<ViewStyle> {
  return ({ pressed }) => [base, pressed ? pressedStyle : null];
}
