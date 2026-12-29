import type { ReactElement, ReactNode } from "react";
import { Platform, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { Link, type Href } from "expo-router";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { LinkPressable } from "@/components/link-pressable";

// Croquis 33 « Transitions comme Instagram » (validé par le fondateur le 16 décembre 2026, « Okay très bien ») : la
// case touchée d'une grille (Récemment spottées, Envies, Mes achats) grandit jusqu'à devenir la grande image de la page
// qu'elle ouvre, et y retourne quand on glisse pour revenir — l'effet natif d'iOS (UIKit, « zoom » de iOS 18), fourni
// par expo-router 57 (Link.AppleZoom et Link.AppleZoomTarget, déjà installé : aucune dépendance de plus). Mêmes écrans,
// seul le mouvement change.
// Repli, partout ailleurs, la case telle quelle (son toucher et le glissement habituel de la pile) : le site et Android
// (aucun effet natif), « Réduire les animations » (rien ne grandit, R13), et iOS avant 18 (expo-router ne pose alors
// aucun effet natif : la page s'ouvre par le glissement habituel).
// Sur l'iPhone, c'est Link qui ouvre la page (la même que le toucher de la case) : le toucher propre de la case est
// retiré. Link fusionne le style de son enfant comme un objet (Slot de Radix) : la case devient la zone commune des liens
// (components/link-pressable.tsx), son style aplati, l'appui pâlissant son contenu (R23) ; le rôle reste « bouton »
// pour VoiceOver (Link propose « lien »). Mêmes nom, actions et appui long (le menu d'iOS de la case, R4).
//
// Retours du fondateur sur le build 11 (16 décembre 2026, point 6 : l'agrandissement d'une case de l'historique jusqu'à
// la page résultat « plaît, MAIS ensuite énormément de bugs, de latence : l'app est devenue très lente ») : l'effet est
// COUPÉ, partout à la fois, par la seule constante ZOOM_TRANSITION_ENABLED. Chaque case s'ouvre par son propre toucher
// et le glissement habituel de la pile (le repli ci-dessus) ; chaque grande image reste telle quelle. Le code reste.
// Couper plutôt que corriger : la relecture du code (expo-router 57, ios/LinkPreview/LinkZoomTransition.swift ;
// react-native-screens 4.26) trouve deux défauts réels, mais aucun ne PROUVE à lui seul la lenteur :
// - la cible native n'accepte qu'UN enfant natif et laisse les suivants de côté sans les poser (son
//   mountChildComponentView rend la main avant de les monter) : l'enveloppe de la grande image des résultats, aplatie
//   au repos, lui en donnait plusieurs, et l'arbre natif n'était plus celui de React (corrigé à part, point 21 :
//   collapsable={false}) ;
// - l'effet d'iOS pose ses propres gestes de fermeture sur TOUTE la page ouverte (glisser, pincer), en concurrence avec
//   le défilement et le zoom à deux doigts (la page rétrécie sous le doigt, sur la capture du fondateur) ; la pile
//   (react-native-screens) ne connaît pas cet effet et suit chaque transition par une horloge d'images qu'elle n'arrête
//   qu'à la fin annoncée de la transition.
// La lenteur elle-même ne se mesure que sur l'iPhone (Instruments) : sans cette preuve, l'effet reste coupé. Le
// rallumer : passer la constante à true, puis essayer sur l'iPhone (ouvrir et refermer dix cases de suite depuis
// Récemment spottées, les Envies et Mes achats ; défiler et pincer la grande image ; revenir par le bord gauche).
// ATTENTION, depuis le 26 décembre 2026 : dans « Récemment spottées », le mouvement est fait par une copie de la photo
// (components/photo-flight.tsx, PHOTO_FLIGHT_ENABLED), qui part du toucher propre de la case. Rallumer le zoom retirerait
// ce toucher (`_opensItself` ci-dessous) et les deux mouvements se gêneraient : ne jamais allumer les deux ensemble.

/** Point 6 des retours sur le build 11 : faux, l'effet « zoom » est coupé partout (ZoomLink et ZoomTarget rendent la
 * case et la grande image telles quelles, sur l'iPhone comme ailleurs). */
export const ZOOM_TRANSITION_ENABLED: boolean = false;

/** Une case de grille (un Pressable) qui ouvre `href` en grandissant sur l'iPhone ; ailleurs, la case inchangée.
 * `href` est la page que le toucher de la case ouvre déjà ; `onBeforeOpen`, ce que ce toucher fait avant d'ouvrir. */
export function ZoomLink({ href, onBeforeOpen, children }: { href: Href; onBeforeOpen?: () => void; children: ReactElement<PressableProps> }) {
  const reduceMotion = useReduceMotion();
  if (!ZOOM_TRANSITION_ENABLED || Platform.OS !== "ios" || reduceMotion) return children;
  // Le toucher propre de la case est retiré (Link ouvre la même page) ; son style au repos, aplati.
  const { style, children: content, onPress: _opensItself, ...tile } = children.props;
  const rest: StyleProp<ViewStyle> = typeof style === "function" ? style({ pressed: false, hovered: false }) : style;
  return (
    <Link href={href} asChild onPress={onBeforeOpen}>
      <Link.AppleZoom>
        <LinkPressable {...tile} role="button" style={StyleSheet.flatten(rest) ?? {}}>
          {content as ReactNode}
        </LinkPressable>
      </Link.AppleZoom>
    </Link>
  );
}

/** La grande image de la page ouverte : là où la case grandit, et d'où elle revient. Ailleurs qu'un iPhone, ou ouverte
 * autrement (lien, notification, glissement habituel), rien ne change. Un seul enfant. */
export function ZoomTarget({ children }: { children: ReactElement }) {
  if (!ZOOM_TRANSITION_ENABLED || Platform.OS !== "ios") return children;
  return <Link.AppleZoomTarget>{children}</Link.AppleZoomTarget>;
}
