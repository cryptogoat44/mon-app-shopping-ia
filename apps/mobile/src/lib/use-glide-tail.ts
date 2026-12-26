// La toute fin de l'élan d'une page qui défile, branchée sur sa liste ou sa ScrollView (la règle, sans écran : lib/glide-tail.ts).
import { useState } from "react";
import { PixelRatio, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { createGlideTail } from "./glide-tail";

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/** À poser sur la page : `begin` (onScrollBeginDrag), `release` (onScrollEndDrag), `sample` (onScroll), `end`
 * (onMomentumScrollEnd). `place` : poser la page à cette hauteur, d'un coup (jamais animé). Hors de l'iPhone, l'arrivée de
 * l'élan n'est pas donnée : rien n'est suivi, rien ne change. */
export function useGlideTail(place: (y: number) => void) {
  const [tail] = useState(() => createGlideTail(1 / PixelRatio.get()));
  return {
    begin: tail.stop,
    release: ({ nativeEvent }: ScrollEvent) => {
      const { contentOffset, targetContentOffset, contentSize, contentInset, layoutMeasurement } = nativeEvent;
      const max = contentSize.height + (contentInset?.bottom ?? 0) - layoutMeasurement.height;
      tail.release(contentOffset.y, targetContentOffset?.y, max);
    },
    sample: ({ nativeEvent }: ScrollEvent) => {
      // `timestamp` : l'heure de l'iPhone à cette position (absente des types de React Native, donnée par sa ScrollView).
      const at = (nativeEvent as NativeScrollEvent & { timestamp?: number }).timestamp;
      const y = tail.sample({ y: nativeEvent.contentOffset.y, at, now: performance.now() });
      if (y !== null) place(y);
    },
    end: tail.stop,
  };
}
