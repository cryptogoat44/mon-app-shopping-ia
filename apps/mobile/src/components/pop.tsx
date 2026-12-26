import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Platform, type StyleProp, type ViewStyle } from "react-native";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { beat, easing, spring } from "@/theme/motion";

// Analyse « expérience » du 16 décembre 2026 (n° 10 et n° 23, dans les règles R13 et R17) : les petites choses qui
// s'allument ou paraissent le font avec un peu de vie — le signet de « Garder » quand la pièce est gardée (croquis 29 et
// 30), la pastille d'un onglet de la barre du bas quand elle paraît (croquis 30). Le petit ressort commun (`spring.pop`,
// celui du menu des messages et du cœur du double toucher : vif, à peine un rebond), sur le fil de l'affichage. Avec
// « Réduire les animations », rien ne grandit : l'état s'affiche tel quel. Aucune vibration de plus (R17).
// Version 6 : ce qui s'allume sur place (le signet, le cœur) BAT une fois, 1 → 1,15 → 1 en 250 ms (theme/motion.ts,
// `beat`) ; ce qui paraît (une pastille de la barre, avec `from`) garde le petit ressort. `delay` : le battement attend ce qui
// joue avant lui (l'eau qui remplit le signet, components/living-icons.tsx).

/** Quand `active` passe à vrai (ou dès l'apparition avec `atMount`) : un battement ; avec `from`, un ressort d'échelle,
 * de `from` à 1. */
export function Pop({ active, from, atMount = false, delay = 0, style, children }: { active: boolean; from?: number; atMount?: boolean; delay?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const reduceMotion = useReduceMotion();
  const scale = useRef(new Animated.Value(atMount && active && !reduceMotion ? (from ?? 1) : 1)).current;
  const wasActive = useRef(atMount ? false : active);
  useEffect(() => {
    const turnedOn = active && !wasActive.current;
    wasActive.current = active;
    if (!turnedOn || reduceMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(from ?? 1);
    const useNativeDriver = Platform.OS !== "web";
    const animation =
      from === undefined
        ? Animated.sequence([
            Animated.delay(delay),
            Animated.timing(scale, { toValue: beat.scale, duration: beat.up, easing: easing.standard, useNativeDriver }),
            Animated.timing(scale, { toValue: 1, duration: beat.down, easing: easing.standard, useNativeDriver }),
          ])
        : Animated.spring(scale, { toValue: 1, ...spring.pop, useNativeDriver: Platform.OS !== "web" });
    animation.start();
    return () => animation.stop();
  }, [active, reduceMotion, from, delay, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}
