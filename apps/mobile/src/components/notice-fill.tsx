import { useId } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { color, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La couleur de ce qui signale du nouveau : ivoire, qui tourne au bronze (demande du fondateur, 23 décembre 2026). Un seul
// dessin pour toute l'app : le nombre sur Messages, les points des onglets, « non lu », « du nouveau », la baisse de prix.
// Rien ne bouge ; caché à VoiceOver (le libellé de ce qui le porte dit déjà la nouvelle).

/** Le dégradé est dessiné une fois sur ce carré, puis étiré à la taille de la pastille. En « 100 % », il gardait sur iPhone sa
 * première largeur : la pastille qui passait de « 9 » à « 10 » montrait une bande plus foncée à droite (rapport du simulateur sur
 * d55147f ; react-native-svg ne recalcule pas un tracé déjà fait). */
const SIDE = 20;

/** Le fond en dégradé, posé derrière le contenu de la pastille qui le porte (elle donne la taille). `alone` : un point sans
 * rien d'écrit dessus ; tout petit, il prend un bronze plus soutenu, sinon son bout ivoire se perd sur le fond. */
export function NoticeFill({ alone = false }: { alone?: boolean }) {
  // Un nom par pastille : sur le site, deux dégradés du même nom se confondent.
  const id = `avis${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View style={styles.fill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox={`0 0 ${SIDE} ${SIDE}`} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={alone ? color.pointClair : color.avisIvoire} />
            <Stop offset="1" stopColor={alone ? color.pointFonce : color.signe} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width={SIDE} height={SIDE} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Le point « du nouveau » : 9 points de côté au plus petit. */
export function NoticeDot({ size = 9, style, testID }: { size?: number; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View style={[{ width: size, height: size }, style]} testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <NoticeFill alone />
    </View>
  );
}

const styles = themedStyles(() => ({
  fill: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.full, overflow: "hidden" },
}));
