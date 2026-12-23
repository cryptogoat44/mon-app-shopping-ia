import { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";
import type { Box } from "@/lib/crop-geometry";
import { SHAPE_EDGE } from "@/lib/powder-trace";
import { easing, water } from "@/theme/motion";

// L'onde (version 9) : la pièce vient d'être entourée, deux anneaux quittent sa forme et s'éloignent sur la photo, comme
// une goutte dans l'eau. Une seule fois par tracé retenu ; dessin seulement, le doigt le traverse ; rien sous « Réduire
// les animations » (components/trace-layer.tsx ne la pose pas).

const useNativeDriver = Platform.OS !== "web";
const RINGS = [
  { opacity: 0.85, width: 1.5 },
  { opacity: 0.45, width: 1 },
] as const;

export function TraceRipple({ shape, box, width, height }: { shape: string; box: Box; width: number; height: number }) {
  const [rings] = useState(() => RINGS.map(() => new Animated.Value(0)));
  const [over, setOver] = useState(false);
  useEffect(() => {
    const spread = Animated.stagger(
      water.ringGap,
      rings.map((value) => Animated.timing(value, { toValue: 1, duration: water.ring, easing: easing.standard, useNativeDriver }))
    );
    spread.start(({ finished }) => finished && setOver(true));
    return () => spread.stop();
  }, []);
  if (over) return null;
  const origin = [box.left + box.width / 2, box.top + box.height / 2, 0];
  return RINGS.map((ring, index) => {
    const progress = rings[index]!;
    return (
      <Animated.View
        key={index}
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            transformOrigin: origin,
            opacity: progress.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, ring.opacity, 0] }),
            transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, water.ringScale] }) }],
          },
        ]}
      >
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Path d={shape} fill="none" stroke={SHAPE_EDGE.color} strokeWidth={ring.width} strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    );
  });
}
