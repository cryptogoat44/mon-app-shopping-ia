import { Text, View, type StyleProp, type TextStyle } from "react-native";
import { themedStyles } from "@/theme/themed-styles";

// Recette du build 12 (17 décembre 2026 ; règle de livraison du fondateur du 16 décembre : « tout est bon, tout
// fonctionne ») : en grand texte, « Lien TikTok ou Instagram » et « Une pièce, une marque, une boutique » étaient
// coupés au milieu d'un mot dans leur champ. Le choix entre le texte d'attente long et le court
// (lib/text-fit.ts, placeholderFor) se faisait sur une largeur ESTIMÉE (nombre de lettres × taille de la police ×
// taille du texte de l'appareil) : une estimation qui se trompe dès que le rendu réel diffère (police, réglage du
// navigateur, Dynamic Type plafonné). Le texte long est donc MESURÉ tel qu'il s'affiche, avec la police du champ :
// une copie invisible, posée dans le bloc du champ, qui ne prend aucun toucher (le champ reste touchable dessous) et
// n'est jamais lue par VoiceOver. Sa largeur (au plus celle du bloc, plus large que le champ lui-même) dit s'il tient ;
// tant qu'elle n'est pas connue, l'estimation d'avant.

/** La largeur réelle d'un texte d'attente, à placer DANS le bloc du champ (son parent positionné), avec le style du
 * champ (même police, même taille). `onWidth` reçoit la largeur mesurée, en points entiers (arrondie au-dessus). */
export function PlaceholderMeasure({
  text,
  style,
  onWidth,
  maxFontSizeMultiplier,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  onWidth: (width: number) => void;
  /** Le plafond de taille du champ mesuré (recette AX5 : le champ « Lien » plafonné), pour mesurer le texte tel qu'il s'y affiche. */
  maxFontSizeMultiplier?: number;
}) {
  return (
    <View pointerEvents="none" style={styles.measure} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Text style={[style, styles.measureText]} numberOfLines={1} maxFontSizeMultiplier={maxFontSizeMultiplier} onLayout={(event) => onWidth(Math.ceil(event.nativeEvent.layout.width))}>
        {text}
      </Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Hors du flux (le champ ne bouge pas), invisible, sans toucher.
  measure: { position: "absolute", left: 0, top: 0, opacity: 0 },
  // Le texte à sa largeur naturelle sur une ligne (le `flex: 1` du style d'un champ n'a pas cours ici).
  measureText: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", alignSelf: "flex-start" },
}));
