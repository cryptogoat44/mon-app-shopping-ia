import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Platform, type StyleProp, type ViewStyle } from "react-native";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { spring } from "@/theme/motion";

// Analyse « expérience » du 16 décembre 2026 (n° 10 et n° 23, dans les règles R13 et R17) : les petites choses qui
// s'allument ou paraissent le font avec un peu de vie — le signet de « Garder » quand la pièce est gardée (croquis 29 et
// 30), la pastille d'un onglet de la barre du bas quand elle paraît (croquis 30). Le petit ressort commun (`spring.pop`,
// celui du menu des messages et du cœur du double toucher : vif, à peine un rebond), sur le fil de l'affichage. Avec
// « Réduire les animations », rien ne grandit : l'état s'affiche tel quel. Aucune vibration de plus (R17).

/** Un ressort d'échelle, de `from` à 1, quand `active` passe à vrai (ou dès l'apparition avec `atMount`). */
export function Pop({ active, from = 0.8, atMount = false, style, children }: { active: boolean; from?: number; atMount?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const reduceMotion = useReduceMotion();
  const scale = useRef(new Animated.Value(atMount && active && !reduceMotion ? from : 1)).current;
  const wasActive = useRef(atMount ? false : active);
  useEffect(() => {
    const turnedOn = active && !wasActive.current;
    wasActive.current = active;
    if (!turnedOn || reduceMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(from);
    const animation = Animated.spring(scale, { toValue: 1, ...spring.pop, useNativeDriver: Platform.OS !== "web" });
    animation.start();
    return () => animation.stop();
  }, [active, reduceMotion, from, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}
