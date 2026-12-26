import { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { SmallWaterFilm } from "@/components/small-water-film";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { holdSea } from "@/lib/waiting-sea";
import { duration, easing } from "@/theme/motion";
import { getActiveScheme, radius } from "@/theme/tokens";

// L'attente d'une recherche (animation validée par le fondateur, 26 décembre 2026) : les vagues de l'accueil autour du « S »,
// dans la place de la grande image. L'image fixe, et par-dessus le film, qui commence par elle ; avant d'ouvrir les résultats,
// il s'y fond (lib/waiting-sea.ts). `still`, « Réduire les animations » et le site : l'image fixe. Décoratives : VoiceOver les
// saute, le doigt passe au travers.

const useNativeDriver = Platform.OS !== "web";
const STILLS = {
  light: require("../../assets/marque/eau/attente-fixe-jour.webp") as number,
  dark: require("../../assets/marque/eau/attente-fixe-nuit.webp") as number,
} as const;

export function WaitingSea({ still }: { still: boolean }) {
  const reduceMotion = useReduceMotion();
  return (
    <View style={styles.sea} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="attente-vagues">
      <Image source={STILLS[getActiveScheme()]} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory" allowDownscaling={false} accessible={false} />
      {still || reduceMotion ? null : <Moving />}
    </View>
  );
}

function Moving() {
  const [shown] = useState(() => new Animated.Value(1));
  useEffect(
    () =>
      holdSea(
        () =>
          new Promise((resolve) => {
            Animated.timing(shown, { toValue: 0, duration: duration.standard, easing: easing.standard, useNativeDriver }).start(() => resolve());
          })
      ),
    [shown]
  );
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown }]}>
      <SmallWaterFilm place="attente" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sea: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderRadius: radius.piece, borderCurve: "continuous", overflow: "hidden" },
});
