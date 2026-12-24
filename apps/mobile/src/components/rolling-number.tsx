import { useLayoutEffect, useState } from "react";
import { Animated, Platform, StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";

// Un nombre qui change (version 9) : l'ancien sort par le haut, le nouveau monte dessous (et l'inverse quand il baisse),
// dans la hauteur de sa ligne : rien autour ne bouge. « Réduire les animations » : il change sur place. Le nombre lu par
// VoiceOver est celui du bouton qui le porte.

const useNativeDriver = Platform.OS !== "web";

export function RollingNumber({ value, text, style }: { value: number; text: string; style?: StyleProp<TextStyle> }) {
  const reduceMotion = useReduceMotion();
  const [now, setNow] = useState<{ value: number; text: string; before: { text: string; up: boolean } | null }>({ value, text, before: null });
  if (now.value !== value || now.text !== text) setNow({ value, text, before: now.value === value || reduceMotion ? null : { text: now.text, up: value > now.value } });
  const [progress] = useState(() => new Animated.Value(1));
  // Avant l'affichage : sinon le nouveau nombre se verrait une image à sa place, puis repartirait.
  useLayoutEffect(() => {
    if (!now.before) return;
    progress.setValue(0);
    const roll = Animated.timing(progress, { toValue: 1, duration: duration.large, easing: easing.standard, useNativeDriver });
    roll.start();
    return () => {
      roll.stop();
      progress.setValue(1);
    };
  }, [now, progress]);
  const { before } = now;
  const from = before?.up === false ? -1 : 1;
  const move = (start: number, end: number) => ({ transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [start * TRAVEL, end * TRAVEL] }) }] });
  return (
    <View style={styles.line}>
      <Animated.Text style={[style, before ? { opacity: progress, ...move(from, 0) } : null]}>{text}</Animated.Text>
      {before ? (
        <Animated.Text style={[style, styles.before, { opacity: progress.interpolate({ inputRange: [0, 0.7], outputRange: [1, 0], extrapolate: "clamp" }), ...move(0, -from) }]} numberOfLines={1} accessible={false} accessibilityElementsHidden importantForAccessibility="no">
          {before.text}
        </Animated.Text>
      ) : null}
    </View>
  );
}

/** Le chemin d'un nombre (points) : à peu près sa ligne. */
const TRAVEL = 16;

const styles = StyleSheet.create({
  line: { overflow: "hidden" },
  before: { position: "absolute", left: 0, top: 0 },
});
