import { useEffect, useRef } from "react";
import { Image } from "expo-image";
import { Platform, View } from "react-native";
import { getActiveScheme } from "@/theme/tokens";
import { useReduceMotion } from "@/lib/use-reduce-motion";

// L'ouverture de l'app : le « S » de Spotto sort de l'eau, une fois (components/opening.tsx). Un film dessiné en trois
// dimensions à partir du logo « Le sillage », un pour le jour et un pour la nuit (assets/marque/eau), peint sur le fond de la
// page (`eau`), à la nuance près, sans transparence : à refaire si cette couleur change.
// Fluidité (retour du fondateur, 24 décembre 2026) : 60 images par seconde, comme l'écran. Sur l'iPhone :
// - `useAppleWebpCodec={false}` : le décodeur d'Apple peut se tromper de vitesse et laisser des traînées (doc d'expo-image) ;
// - `allowDownscaling={false}` : chaque image est montrée telle quelle, jamais redimensionnée une à une ;
// - `play` : le film attend qu'on le voie pour partir, il ne commence jamais caché sous l'écran de démarrage.
// « Réduire les animations » : le « S » posé, fixe. Toujours décoratif, muet pour VoiceOver.

const FILMS = {
  light: {
    rise: require("../../assets/marque/eau/sortie-jour.webp") as number,
    still: require("../../assets/marque/eau/fixe-jour.webp") as number,
  },
  dark: {
    rise: require("../../assets/marque/eau/sortie-nuit.webp") as number,
    still: require("../../assets/marque/eau/fixe-nuit.webp") as number,
  },
} as const;

export function LogoWater({ width, play, onShown, onFailed }: { width: number; play: boolean; onShown?: () => void; onFailed?: () => void }) {
  const reduceMotion = useReduceMotion();
  const image = useRef<Image>(null);
  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  });
  useEffect(() => {
    // Le site joue l'image de lui-même.
    if (!play || Platform.OS === "web") return;
    image.current?.startAnimating().catch(() => failed.current?.());
  }, [play]);
  const films = FILMS[getActiveScheme() === "dark" ? "dark" : "light"];
  return (
    <View style={{ width, height: width }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image
        ref={image}
        source={reduceMotion ? films.still : films.rise}
        style={{ width, height: width }}
        contentFit="contain"
        transition={0}
        cachePolicy="memory"
        autoplay={false}
        useAppleWebpCodec={false}
        allowDownscaling={false}
        onLoad={onShown}
        onError={onFailed}
        accessible={false}
      />
    </View>
  );
}
