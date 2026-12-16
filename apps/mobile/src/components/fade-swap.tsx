import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, type StyleProp, type ViewStyle } from "react-native";
import { easing } from "@/theme/motion";

/** Les fondus sur le fil de l'affichage ; le site (qui montre aussi l'attente des résultats) n'en a pas. La courbe
 * commune de l'app (theme/motion.ts). */
const FADE = { easing: easing.standard, useNativeDriver: Platform.OS !== "web" } as const;

/** Un contenu qui en remplace un autre (build 8, l'attente qui se remplit) : quand `swapKey` change, l'ancien contenu
 * s'efface puis le nouveau paraît, en `durationMs` au total (la moitié chacun) — un fondu, jamais un saut ni un
 * mouvement (il reste sous « Réduire les animations », raccourci par l'appelant : lib/waiting-timeline.ts, fadeMs).
 * Tant que la clé ne change pas, le contenu suit ses propres changements sans fondu. Au premier affichage, rien ne
 * joue : le contenu est là tout de suite. */
export function FadeSwap({ swapKey, durationMs, children, style }: { swapKey: string; durationMs: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [shownKey, setShownKey] = useState(swapKey);
  const opacity = useRef(new Animated.Value(1)).current;
  // Le contenu de la clé montrée, gardé pendant qu'il s'efface.
  const leaving = useRef<ReactNode>(children);
  if (swapKey === shownKey) leaving.current = children;

  useEffect(() => {
    const half = Math.max(0, durationMs / 2);
    if (swapKey === shownKey) {
      // Revenu à la clé montrée avant la fin de l'effacement : le contenu reparaît (sans effet au premier affichage).
      const back = Animated.timing(opacity, { toValue: 1, duration: half, ...FADE });
      back.start();
      return () => back.stop();
    }
    const out = Animated.timing(opacity, { toValue: 0, duration: half, ...FADE });
    out.start(({ finished }) => {
      if (!finished) return;
      setShownKey(swapKey);
      Animated.timing(opacity, { toValue: 1, duration: half, ...FADE }).start();
    });
    return () => out.stop();
  }, [swapKey]);

  return <Animated.View style={[style, { opacity }]}>{swapKey === shownKey ? children : leaving.current}</Animated.View>;
}
