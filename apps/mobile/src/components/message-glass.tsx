import type { ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { getActiveScheme } from "@/theme/tokens";
import { useReduceTransparency } from "@/lib/use-reduce-transparency";

// Build 11 (croquis « Conversation », « En écrivant » et « Menu en verre »,
// validés par le fondateur le 14 décembre 2026 ; « le menu en verre sur les
// messages seulement ») : le verre de la messagerie. Le haut et la zone
// d'écriture d'une conversation, et le menu des actions d'un message, sont
// en verre de l'iPhone (iOS 26, « Liquid Glass ») : la conversation défile
// dessous et se devine au travers.
// Sans verre, la même surface est pleine, comme avant : « Réduire la
// transparence » activé (Réglages › Accessibilité, croquis « Transparence et
// mouvements réduits »), iPhone plus ancien que iOS 26, site, Android
// (GlassView n'y est qu'une vue sans fond).
// Le verre suit le thème choisi dans l'app (`colorScheme`), pas celui du
// téléphone : sinon un verre sombre passerait sur l'app en clair.

/** Montrer le verre ? Suivi en direct de « Réduire la transparence ». */
export function useMessageGlass(): boolean {
  const reduceTransparency = useReduceTransparency();
  return Platform.OS === "ios" && !reduceTransparency && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
}

/** Une surface en verre, ou sa version pleine (`solid` : son fond, un jeton du thème). */
export function GlassSurface({ glass, solid, style, children, ...rest }: ViewProps & { glass: boolean; solid: StyleProp<ViewStyle>; children?: ReactNode }) {
  if (glass) {
    return (
      <GlassView {...rest} glassEffectStyle="regular" colorScheme={getActiveScheme()} style={style}>
        {children}
      </GlassView>
    );
  }
  return (
    <View {...rest} style={[style, solid]}>
      {children}
    </View>
  );
}
