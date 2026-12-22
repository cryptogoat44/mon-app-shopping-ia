import { Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { ChevronIcon, ExternalLinkIcon } from "@/components/icons";
import { TEXT_SIGN } from "@/lib/text-fit";
import { color, lineHeight } from "@/theme/tokens";

// Les deux signes au bout d'un lien de texte (version 6), toujours dessinés, jamais écrits (« › ») :
// - LeaveSign : le carré fléché de 12, à l'encre : on quitte l'app (boutique, Instagram) ;
// - NextSign : le chevron de 16, gris : la suite est dans l'app.
// À poser juste après le Text, dans une rangée `alignItems: "flex-end"` : 4 pt après le mot, au milieu de la dernière
// ligne, à toute taille du texte. Le Text porte `flexShrink: 1` ; le signe, jamais. Dessins seuls : muets pour VoiceOver.
// - SignedText : le lien entier, texte ET signe, quand le texte peut passer à la ligne : le signe reste collé au dernier
//   mot, jamais seul au bout de la rangée.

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

/** Un texte et son signe, sur autant de lignes qu'il faut : les mots passent à la ligne un par un, le dernier emporte le
 * signe. À poser dans un Pressable qui porte le libellé de VoiceOver (ici, chaque mot est un texte à part). Le style
 * donne la taille, la graisse et la couleur ; `maxFontSizeMultiplier` : le plafond qui garde le plus long mot entier. */
export function SignedText({ text, sign, style, line, maxFontSizeMultiplier, tint }: SignProps & { text: string; sign: "leave" | "next"; style?: StyleProp<TextStyle> }) {
  const words = text.split(/ +/).filter(Boolean);
  const last = words.pop() ?? "";
  const Sign = sign === "leave" ? LeaveSign : NextSign;
  return (
    <View style={wrap}>
      {words.map((word, index) => (
        // L'espace insécable compte dans la largeur du mot : l'écart d'une vraie phrase.
        <Text key={index} style={style} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {`${word}\u00a0`}
        </Text>
      ))}
      <View style={together}>
        <Text style={[style, shrink]} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {last}
        </Text>
        <Sign line={line} maxFontSizeMultiplier={maxFontSizeMultiplier} tint={tint} />
      </View>
    </View>
  );
}

const wrap = { flexDirection: "row", flexWrap: "wrap", maxWidth: "100%" } as const;
const together = { flexDirection: "row", alignItems: "flex-end", maxWidth: "100%" } as const;
const shrink = { flexShrink: 1 } as const;
