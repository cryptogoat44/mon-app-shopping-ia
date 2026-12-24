import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { color } from "@/theme/tokens";

// Version 6 : le trait très fin posé PAR-DESSUS une photo, à ses coins. La photo remplit toute sa case ; sans ce trait,
// une photo blanche perdrait ses coins sur la page. Jamais une bordure de la case elle-même : le fond gris s'y verrait
// tout autour de la photo, comme un cadre. À poser après la photo, dans la vue qui la coupe.
export function PhotoEdge({ corner, style }: { /** L'arrondi de la photo (radius.tile, radius.photo…). */ corner: number; /** Sa place, si ce n'est pas toute la case. */ style?: StyleProp<ViewStyle> }) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { borderRadius: corner, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.lisere }, style]}
    />
  );
}
