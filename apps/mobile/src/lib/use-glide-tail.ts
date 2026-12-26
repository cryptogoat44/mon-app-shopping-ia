// La toute fin de l'élan d'une page qui défile, branchée sur sa ScrollView (la règle, sans écran : lib/glide-tail.ts).
import { useState, type RefObject } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";
import { createGlideTail } from "./glide-tail";

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/** À poser sur la page : `begin` (onScrollBeginDrag), `release` (onScrollEndDrag), `sample` (onScroll), `end`
 * (onMomentumScrollEnd). Hors de l'iPhone, l'arrivée de l'élan n'est pas donnée : rien n'est suivi, rien ne change. */
export function useGlideTail(scrollRef: RefObject<ScrollView | null>) {
  const [tail] = useState(createGlideTail);
  return {
    begin: tail.stop,
    release: ({ nativeEvent }: ScrollEvent) => tail.release(nativeEvent.contentOffset.y, nativeEvent.targetContentOffset?.y),
    sample: ({ nativeEvent }: ScrollEvent) => {
      // `timestamp` : l'heure de l'iPhone à cette position (absente des types de React Native, donnée par sa ScrollView).
      const at = (nativeEvent as NativeScrollEvent & { timestamp?: number }).timestamp;
      const y = tail.sample({ y: nativeEvent.contentOffset.y, at, now: performance.now() });
      if (y !== null) scrollRef.current?.scrollTo({ y, animated: false });
    },
    end: tail.stop,
  };
}
