import { Image } from "expo-image";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { getActiveScheme } from "@/theme/tokens";
import { useReduceMotion } from "@/lib/use-reduce-motion";

// Le « S » de Spotto et son sillage, dans l'eau (version 9). Deux films dessinés en trois dimensions à partir du logo
// « Le sillage », un pour le jour et un pour la nuit (assets/marque/eau) :
// - « rise » : le « S » sort de l'eau, une fois (l'ouverture de l'app, components/opening.tsx) ; peint sur le fond de
//   la page (`porcelaine`), ses bords s'effacent : à refaire si cette couleur change ;
// - « flow » : le « S » posé, son sillage qui file doucement, en boucle (l'attente des résultats), sur fond transparent.
// « Réduire les animations », ou `still` : la première image du sillage, fixe. Toujours décoratif, muet pour VoiceOver.

const FILMS = {
  light: {
    rise: require("../../assets/marque/eau/sortie-jour.webp") as number,
    flow: require("../../assets/marque/eau/sillage-jour.webp") as number,
    still: require("../../assets/marque/eau/fixe-jour.webp") as number,
  },
  dark: {
    rise: require("../../assets/marque/eau/sortie-nuit.webp") as number,
    flow: require("../../assets/marque/eau/sillage-nuit.webp") as number,
    still: require("../../assets/marque/eau/fixe-nuit.webp") as number,
  },
} as const;

export function LogoWater({ film, width, still = false, onShown, onFailed, style }: { film: "rise" | "flow"; width: number; still?: boolean; onShown?: () => void; onFailed?: () => void; style?: StyleProp<ViewStyle> }) {
  const reduceMotion = useReduceMotion();
  const films = FILMS[getActiveScheme() === "dark" ? "dark" : "light"];
  return (
    <View style={[{ width, height: width }, style]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={still || reduceMotion ? films.still : films[film]} style={{ width, height: width }} contentFit="contain" transition={0} cachePolicy="memory" onLoad={onShown} onError={onFailed} accessible={false} />
    </View>
  );
}
