import { useEffect, useRef } from "react";
import { Image } from "expo-image";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { getActiveScheme } from "@/theme/tokens";
import { useReduceMotion } from "@/lib/use-reduce-motion";

// Le « S » de Spotto et son sillage, dans l'eau (version 9). Deux films dessinés en trois dimensions à partir du logo
// « Le sillage », un pour le jour et un pour la nuit (assets/marque/eau) :
// - « rise » : le « S » sort de l'eau, une fois (l'ouverture de l'app, components/opening.tsx) ; peint sur le fond de
//   la page (`eau`), à la nuance près, sans transparence : à refaire si cette couleur change ;
// - « flow » : le « S » posé, son sillage qui file doucement, en boucle (l'attente des résultats) ; peint sur le gris de la
//   place de l'image (`plinthe`), bords fondus : à refaire si cette couleur change.
// Fluidité (retour du fondateur, 24 décembre 2026) : 60 images par seconde, comme l'écran. Sur l'iPhone :
// - `useAppleWebpCodec={false}` : le décodeur d'Apple peut se tromper de vitesse et laisser des traînées (doc d'expo-image) ;
// - `allowDownscaling={false}` : chaque image est montrée telle quelle, jamais redimensionnée une à une ;
// - `play` : « rise » attend qu'on la voie pour partir, elle ne commence jamais cachée sous l'écran de démarrage.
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

export function LogoWater({ film, width, still = false, play = false, onShown, onFailed, style }: { film: "rise" | "flow"; width: number; still?: boolean; play?: boolean; onShown?: () => void; onFailed?: () => void; style?: StyleProp<ViewStyle> }) {
  const reduceMotion = useReduceMotion();
  const image = useRef<Image>(null);
  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  });
  useEffect(() => {
    // Le site joue l'image de lui-même.
    if (film !== "rise" || !play || Platform.OS === "web") return;
    image.current?.startAnimating().catch(() => failed.current?.());
  }, [film, play]);
  const films = FILMS[getActiveScheme() === "dark" ? "dark" : "light"];
  return (
    <View style={[{ width, height: width }, style]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image
        ref={image}
        source={still || reduceMotion ? films.still : films[film]}
        style={{ width, height: width }}
        contentFit="contain"
        transition={0}
        cachePolicy="memory"
        autoplay={film === "flow"}
        useAppleWebpCodec={false}
        allowDownscaling={false}
        onLoad={onShown}
        onError={onFailed}
        accessible={false}
      />
    </View>
  );
}
