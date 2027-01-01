import { Animated, Platform, type GestureResponderEvent } from "react-native";
import { easing, messageMenu } from "@/theme/motion";
import { reduceMotionNow } from "@/lib/use-reduce-motion";

// 1er janvier 2027 (Instagram filmé par le fondateur) : sous le doigt qui reste, la bulle se resserre juste avant que son menu
// s'ouvre. Toute la bulle, qu'on touche son texte, sa photo ou ses pièces ; un doigt qui bouge (défiler, glisser pour répondre) ou
// qui se lève la relâche. Un simple toucher est fini avant qu'elle ne bouge. « Réduire les animations » : elle ne bouge pas.

/** Le pilote natif ; le site n'en a pas. */
const useNativeDriver = Platform.OS !== "web";
/** Un doigt qui bouge de plus que cela (points) ne fait plus un appui long (la même distance que React Native). */
const SLOP = 10;

export function createPressSqueeze() {
  const press = new Animated.Value(0);
  let from: { x: number; y: number } | null = null;
  const up = () => {
    if (!from) return;
    from = null;
    Animated.spring(press, { toValue: 0, ...messageMenu.travel.spring, useNativeDriver }).start();
  };
  return {
    scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, messageMenu.press.scale] }),
    /** Le doigt est dessus, la bulle resserrée. */
    held: () => from !== null,
    down(event: GestureResponderEvent) {
      if (reduceMotionNow()) return;
      from = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
      Animated.timing(press, { toValue: 1, delay: messageMenu.press.at, duration: messageMenu.press.ms, easing: easing.standard, useNativeDriver }).start();
    },
    move(event: GestureResponderEvent) {
      if (from && Math.hypot(event.nativeEvent.pageX - from.x, event.nativeEvent.pageY - from.y) > SLOP) up();
    },
    up,
    /** Effacée sous sa copie, la bulle retrouve sa taille sans attendre que le doigt se lève (la fenêtre du menu peut le lui cacher). */
    settle() {
      from = null;
      press.stopAnimation();
      press.setValue(0);
    },
  };
}
