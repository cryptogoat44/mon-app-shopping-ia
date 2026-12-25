import { Animated, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { SmallWaterFilm } from "@/components/small-water-film";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import type { SmallWaterPlace } from "@/lib/small-water";
import { getActiveScheme } from "@/theme/tokens";

// « Le petit S » en haut de la connexion et de l'inscription (lib/small-water.ts) : peint sur le fond de la page (`eau`), où
// ses bords se fondent ; à refaire si cette couleur change. Le film commence par l'image fixe : rien ne saute de l'une à
// l'autre. « Réduire les animations », et le site : l'image fixe. Décoratif : VoiceOver le saute, le doigt passe au travers.

const STILLS = {
  light: require("../../assets/marque/eau/petit-fixe-jour.webp") as number,
  dark: require("../../assets/marque/eau/petit-fixe-nuit.webp") as number,
} as const;

/** `scrolled` : la page passe sous la barre (0 en haut, 1 dessous) ; le « S » s'efface, aucun mot ne se lit sur lui. */
export function SmallWater({ place, scrolled }: { place: SmallWaterPlace; scrolled: Animated.Value }) {
  const reduceMotion = useReduceMotion();
  const { left, top, width, height } = place;
  return (
    <Animated.View
      style={[layout.water, { left, top, width, height, opacity: scrolled.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      <Image source={STILLS[getActiveScheme()]} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} cachePolicy="memory" allowDownscaling={false} accessible={false} />
      {reduceMotion ? null : <SmallWaterFilm />}
    </Animated.View>
  );
}

const layout = StyleSheet.create({ water: { position: "absolute" } });
