import { View, useWindowDimensions } from "react-native";
import { ChevronIcon, ExternalLinkIcon } from "@/components/icons";
import { TEXT_SIGN } from "@/lib/text-fit";
import { color, lineHeight } from "@/theme/tokens";

// Les deux signes au bout d'un lien de texte (version 6), toujours dessinés, jamais écrits (« › ») :
// - LeaveSign : le carré fléché de 12, à l'encre : on quitte l'app (boutique, Instagram) ;
// - NextSign : le chevron de 16, gris : la suite est dans l'app.
// À poser juste après le Text, dans une rangée `alignItems: "flex-end"` : 4 pt après le mot, au milieu de la dernière
// ligne, à toute taille du texte. Le Text porte `flexShrink: 1` ; le signe, jamais. Dessins seuls : muets pour VoiceOver.

type SignProps = {
  /** La hauteur de ligne du texte d'à côté (13 : lineHeight.caption, par défaut). */
  line?: number;
  /** Le plafond d'agrandissement du texte d'à côté, s'il en a un. */
  maxFontSizeMultiplier?: number;
  tint?: string;
};

function useLine({ line = lineHeight.caption, maxFontSizeMultiplier }: SignProps) {
  const { fontScale } = useWindowDimensions();
  return { flexShrink: 0, marginLeft: TEXT_SIGN.gap, height: line * Math.min(fontScale, maxFontSizeMultiplier ?? fontScale), justifyContent: "center" } as const;
}

export function LeaveSign(props: SignProps) {
  return (
    <View style={useLine(props)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ExternalLinkIcon size={TEXT_SIGN.leave} tint={props.tint ?? color.encre} />
    </View>
  );
}

export function NextSign(props: SignProps) {
  return (
    <View style={useLine(props)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ChevronIcon direction="right" size={TEXT_SIGN.next} tint={props.tint ?? color.acier} />
    </View>
  );
}
