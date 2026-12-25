import { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Image } from "expo-image";
import { WelcomeFilm } from "@/components/welcome-film";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import type { WaterPlace } from "@/lib/welcome-water";
import { color, getActiveScheme } from "@/theme/tokens";
import { easing, welcomeWater } from "@/theme/motion";

// Le « S » dans l'eau du premier écran (choix du fondateur, 25 décembre 2026) : la soie ivoire le jour, le noir la nuit, les
// plis bronze du logo dans les deux. Le « S » et les vagues sont peints ensemble sur le fond de la page (`eau`),
// sans transparence : à refaire si cette couleur change. Purement décoratif : VoiceOver le saute, le doigt passe au travers.
// Un voile de la couleur de la page efface les vagues juste au-dessus du nom (`place`, lib/welcome-water.ts) ; pendant
// l'ouverture il attend : le « S » sort de l'eau là où le nom se posera.
// « Réduire les animations » : l'image fixe.

const STILLS = {
  light: require("../../assets/marque/eau/accueil-fixe-jour.webp") as number,
  dark: require("../../assets/marque/eau/accueil-fixe-nuit.webp") as number,
} as const;

const useNativeDriver = Platform.OS !== "web";
const VEIL_ID = "voile-eau-bienvenue";

/** `opening` : l'ouverture joue, le voile et les mots attendent ; `onStarted` : le film part. */
export function WelcomeWater({ place, opening, onStarted, onFailed }: { place: WaterPlace; opening: boolean; onStarted: () => void; onFailed: () => void }) {
  const reduceMotion = useReduceMotion();
  const [fromStart] = useState(opening);
  const [veil] = useState(() => new Animated.Value(opening ? 0 : 1));
  useEffect(() => {
    if (!opening) Animated.timing(veil, { toValue: 1, duration: welcomeWater.veil, easing: easing.standard, useNativeDriver }).start();
  }, [opening, veil]);
  const still = STILLS[getActiveScheme()];
  const { left, top, width, height, veilFrom, veilTo } = place;
  const veilHeight = Math.max(0, top + height - veilFrom);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <View style={[layout.film, { left, top, width, height }]}>
        {reduceMotion ? (
          <Image source={still} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} accessible={false} />
        ) : (
          <WelcomeFilm still={still} fromStart={fromStart} onStarted={onStarted} onFailed={onFailed} />
        )}
      </View>
      <Animated.View style={[layout.veil, { top: veilFrom, height: veilHeight, opacity: veil }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={VEIL_ID} x1="0" y1="0" x2="0" y2={veilHeight} gradientUnits="userSpaceOnUse">
              <Stop offset={0} stopColor={color.eau} stopOpacity={0} />
              <Stop offset={veilHeight > 0 ? (veilTo - veilFrom) / veilHeight : 0} stopColor={color.eau} stopOpacity={1} />
              <Stop offset={1} stopColor={color.eau} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${VEIL_ID})`} />
        </Svg>
      </Animated.View>
    </View>
  );
}

const layout = StyleSheet.create({
  film: { position: "absolute", overflow: "hidden" },
  veil: { position: "absolute", left: 0, right: 0 },
});
