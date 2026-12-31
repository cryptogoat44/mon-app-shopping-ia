import { useRef } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";
import { foldedLineTarget } from "./result-scroll";
import { reduceMotionNow } from "./use-reduce-motion";

/** La ligne de l'alerte (components/price-alert-card.tsx) se replie sur le choix enregistré : passée au-dessus de l'écran,
 * la page remonte jusqu'à elle (lib/result-scroll.ts, foldedLineTarget). Pour une page simple (la fiche d'une envie) ; les
 * résultats, eux, suivent déjà leur position (lib/use-hero-reveal.ts). `onScroll` : ce que la page fait déjà en défilant. */
export function useLineReveal(onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void) {
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  return {
    scrollRef,
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = event.nativeEvent.contentOffset.y;
      onScroll(event);
    },
    revealFoldedLine: (event: LayoutChangeEvent) => {
      const target = foldedLineTarget(scrollY.current, event.nativeEvent.layout.y);
      if (target !== null) scrollRef.current?.scrollTo({ y: target, animated: !reduceMotionNow() });
    },
  };
}
