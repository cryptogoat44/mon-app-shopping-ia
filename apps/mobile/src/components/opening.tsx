import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet } from "react-native";
import { LogoWater } from "@/components/logo-water";
import { openingEnded, openingStarted } from "@/lib/opening";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { color } from "@/theme/tokens";
import { easing, OPENING_FADE_MS, OPENING_MS } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";

// L'ouverture (version 9) : le « S » de Spotto sort de l'eau, l'eau s'ouvre autour de lui, son sillage se pose à côté,
// puis l'app paraît en fondu. L'app charge dessous pendant ce temps : rien n'attend l'ouverture. Un toucher la passe.
// Elle ne peut jamais retenir l'app : film illisible, « Réduire les animations » ou VoiceOver, elle s'efface aussitôt.

const useNativeDriver = Platform.OS !== "web";
/** Même largeur que le logo de l'écran de démarrage : le « S » y fait 110 points de haut (640 sur 1536). */
const FILM_WIDTH = 264;
/** Le film, dans l'app elle-même, arrive en quelques images ; illisible, l'app paraît aussitôt (`onFailed`). Ce délai
 * n'est qu'un dernier recours : assez long pour un iPhone lent qui monte l'app en même temps. */
const GIVE_UP_MS = 2000;

export function Opening({ onShown, onEnd }: { onShown: () => void; onEnd: () => void }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [shown, setShown] = useState(false);
  const leaving = useRef(false);
  const skip = [useReduceMotion(), useScreenReader()].includes(true);

  function leave() {
    if (leaving.current) return;
    leaving.current = true;
    onShown();
    openingEnded();
    Animated.timing(opacity, { toValue: 0, duration: OPENING_FADE_MS, easing: easing.standard, useNativeDriver }).start(onEnd);
  }
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  });

  // Quitté sans être allé au bout (l'app remplacée par « Mettez à jour ») : ce qui attendait commence quand même.
  useEffect(() => {
    openingStarted(() => leaveRef.current());
    return openingEnded;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => leaveRef.current(), skip ? 0 : shown ? OPENING_MS : GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [skip, shown]);

  /** Le film est là : son temps se compte de sa première image vraiment peinte, pas de son chargement (l'app se monte en
   * même temps dessous et peut retarder l'affichage). */
  function onFilm() {
    onShown();
    requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
  }

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.page, { opacity }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="ouverture">
      <Pressable style={styles.touch} onPress={() => leaveRef.current()} accessible={false}>
        <LogoWater
          film="rise"
          width={FILM_WIDTH}
          onShown={onFilm}
          onFailed={() => leaveRef.current()}
        />
      </Pressable>
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  page: { backgroundColor: color.porcelaine },
  touch: { flex: 1, alignItems: "center", justifyContent: "center" },
}));
