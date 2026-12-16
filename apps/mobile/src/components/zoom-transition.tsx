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

/** Une case de grille (un Pressable) qui ouvre `href` en grandissant sur l'iPhone ; ailleurs, la case inchangée.
 * `href` est la page que le toucher de la case ouvre déjà ; `onBeforeOpen`, ce que ce toucher fait avant d'ouvrir. */
export function ZoomLink({ href, onBeforeOpen, children }: { href: Href; onBeforeOpen?: () => void; children: ReactElement<PressableProps> }) {
  const reduceMotion = useReduceMotion();
  if (Platform.OS !== "ios" || reduceMotion) return children;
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
  if (Platform.OS !== "ios") return children;
  return <Link.AppleZoomTarget>{children}</Link.AppleZoomTarget>;
}
