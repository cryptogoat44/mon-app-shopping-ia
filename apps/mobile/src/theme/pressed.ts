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

/** Lignes et vignettes d'une liste qui défile (analyse « mouvement » du 16 décembre 2026) : l'appui ne s'allume qu'après
 * ce délai. Sans lui, le défilement de React Native ne retarde pas les touchers de son contenu : commencer à faire
 * défiler sur une ligne la faisait clignoter (0,6), dans toutes les listes (Fil, Envies, historique, conversations,
 * membres). Un défilement qui commence avant le délai annule l'appui, sans rien allumer ; un toucher bref ouvre
 * toujours la ligne (comme les listes d'iOS). Les boutons, eux, s'allument tout de suite. */
export const LIST_PRESS_DELAY_MS = 100;

/** À poser sur le Pressable d'une ligne ou d'une vignette de liste : `<Pressable {...listRowPress} …>`. */
export const listRowPress = { unstable_pressDelay: LIST_PRESS_DELAY_MS } as const;

/** Site, à la souris (revue « site web » du 16 décembre 2026) : rien ne bougeait avant le clic. Survolé, un élément
 * touchable pâlit un peu, moins que touché, de la même façon partout (les éléments de `withPressed`, le bouton commun,
 * le « ‹ » des barres). Seul react-native-web donne `hovered` au style d'un Pressable : rien ne change sur l'iPhone. */
export const HOVERED_OPACITY = 0.85;

/** Le style d'un élément survolé à la souris (site). */
export const hoveredStyle: ViewStyle = { opacity: HOVERED_OPACITY };

/** L'état d'un Pressable tel que le site le donne : `hovered` en plus (absent sur l'iPhone). */
export type PressableWebState = PressableStateCallbackType & { hovered?: boolean };

/** Le style d'un Pressable avec son appui (et son survol, sur le site) : `style={withPressed(styles.row)}`. */
export function withPressed(base?: StyleProp<ViewStyle>): (state: PressableWebState) => StyleProp<ViewStyle> {
  return ({ pressed, hovered }) => [base, pressed ? pressedStyle : hovered ? hoveredStyle : null];
}
