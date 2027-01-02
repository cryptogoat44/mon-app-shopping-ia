import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Animated, Platform, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { afterOpening } from "@/lib/opening";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { easing, water } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";
import { color } from "@/theme/tokens";

// « L'eau » (version 9, theme/motion.ts, `water`) : ce qui arrive monte et se pose, comme le « S » du logo.
// - `Rise` : une ligne, un bloc ou une bulle qui monte à sa place, une seule fois, à son apparition ;
// - `FirstWave` + `useEmerge` : les photos d'une grille montent DANS leur cadre, l'une après l'autre, quand l'écran
//   s'ouvre ; celles qu'on découvre ensuite en faisant défiler paraissent comme avant ;
// - toujours sur le fil de l'affichage (transform et opacité seulement) : rien n'est mesuré, rien ne saute ;
// - « Réduire les animations » : tout est à sa place d'emblée.

const useNativeDriver = Platform.OS !== "web";

/** Monte à sa place, une fois, à son apparition si `active` ; sinon une simple vue, qui le reste. `order` : son rang
 * dans la suite ; `shift` : d'où elle vient (points) ; `lasts` : en combien de temps (ms). */
export function Rise({
  active = true,
  order = 0,
  delay = 0,
  shift = water.shift,
  lasts = water.rise,
  style,
  onLayout,
  ref,
  children,
}: {
  active?: boolean;
  order?: number;
  delay?: number;
  shift?: number;
  lasts?: number;
  style?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
  ref?: Ref<View>;
  children?: ReactNode;
}) {
  const [shown] = useState(() => (active && !reduceMotionNow() ? new Animated.Value(0) : null));
  useEffect(() => {
    if (!shown) return;
    const rise = Animated.timing(shown, { toValue: 1, delay: delay + order * water.step, duration: lasts, easing: easing.standard, useNativeDriver });
    const cancel = afterOpening(() => rise.start());
    return () => {
      cancel();
      rise.stop();
    };
  }, []);
  return (
    <Animated.View ref={ref} onLayout={onLayout} style={[style, shown ? { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [shift, 0] }) }] } : null]}>
      {children}
    </Animated.View>
  );
}

/** Les photos de la première vague : au plus ce nombre, montées dans ce délai après la première. */
const WAVE_SIZE = 9;
const WAVE_MS = 600;
/** Une photo qui n'a rien dit de son arrivée : elle est à sa place au bout de ce délai. */
const EMERGE_GUARD_MS = 1500;

interface Wave {
  /** Le rang de la photo qui paraît, ou null : la vague est passée. */
  join: () => number | null;
}

function createWave(): Wave {
  let startedAt: number | null = null;
  let count = 0;
  return {
    join() {
      const now = Date.now();
      startedAt ??= now;
      if (count >= WAVE_SIZE || now - startedAt > WAVE_MS) return null;
      return count++;
    },
  };
}

const WaveContext = createContext<Wave | null>(null);

/** Autour d'une liste : ses premières photos montent dans leur cadre, l'une après l'autre. */
export function FirstWave({ children }: { children: ReactNode }) {
  const [wave] = useState(createWave);
  return <WaveContext value={wave}>{children}</WaveContext>;
}

/** Pour l'image d'une case : `layer` l'enveloppe (elle remplit le cadre) sur le gris d'attente, qui s'efface quand elle
 * monte ; `arrived` dit que la photo est là. Hors d'une
 * première vague : null, rien à envelopper. */
export function useEmerge(): { arrived: () => void; layer: (image: ReactNode) => ReactNode } | null {
  const wave = useContext(WaveContext);
  const [rise] = useState(() => {
    const rank = wave && !reduceMotionNow() ? wave.join() : null;
    return rank === null ? null : { rank, value: new Animated.Value(0) };
  });
  const started = useRef(false);
  const cancel = useRef<() => void>(() => {});
  const arrived = () => {
    if (!rise || started.current) return;
    started.current = true;
    cancel.current = afterOpening(() => {
      Animated.timing(rise.value, { toValue: 1, delay: rise.rank * water.step, duration: water.photo, easing: easing.standard, useNativeDriver }).start();
    });
  };
  const arrivedRef = useRef(arrived);
  useEffect(() => {
    arrivedRef.current = arrived;
  });
  useEffect(() => {
    if (!rise) return;
    const guard = setTimeout(() => arrivedRef.current(), EMERGE_GUARD_MS);
    return () => {
      clearTimeout(guard);
      cancel.current();
      rise.value.stopAnimation();
    };
  }, []);
  if (!rise) return null;
  const translateY = rise.value.interpolate({ inputRange: [0, 1], outputRange: [water.photoShift, 0] });
  const waiting = rise.value.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return {
    arrived: () => arrivedRef.current(),
    layer: (image) => (
      <>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.waiting, { opacity: waiting }]} />
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: rise.value, transform: [{ translateY }] }]}>{image}</Animated.View>
      </>
    ),
  };
}

const styles = themedStyles(() => ({
  waiting: { backgroundColor: color.plinthe },
}));
