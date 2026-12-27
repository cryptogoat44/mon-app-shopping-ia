import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { WaterFilm } from "@/components/welcome-film";
import { OpeningWordmark } from "@/components/wordmark";
import { openingEnded, openingStarted } from "@/lib/opening";
import { isShareReading, peekSharedItem, subscribeSharedItem, subscribeShareReading } from "@/lib/shared-item";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { openingPlace } from "@/lib/welcome-water";
import { color } from "@/theme/tokens";
import { easing, OPENING_FADE_MS, OPENING_MS, OPENING_NAME_MS } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";

// L'ouverture d'un membre connecté (« B », choisie par le fondateur le 27 décembre 2026 : « j'ai l'impression que le logo et l'entrée
// ne correspondent pas au travail qu'on a fait avec les nouvelles animations ») : le film de l'accueil, en plein écran. Le « S »
// sort de l'eau à sa place, les grandes vagues gagnent l'écran, SPOTTO sort de sa ligne dessous, puis l'app paraît en fondu.
// L'app charge dessous pendant ce temps : rien n'attend l'ouverture. Un toucher la passe.
// Elle ne peut jamais retenir l'app : film illisible, « Réduire les animations » ou VoiceOver, elle s'efface aussitôt.
// Déconnecté, l'accueil ouvre lui-même, avec le même film (app/bienvenue.tsx).

const useNativeDriver = Platform.OS !== "web";
/** Le film, dans l'app elle-même, arrive en quelques images ; illisible, l'app paraît aussitôt (`onFailed`). Ce délai
 * n'est qu'un dernier recours : assez long pour un iPhone lent qui monte l'app en même temps. */
const GIVE_UP_MS = 2000;

export function Opening({ onShown, onEnd }: { onShown: () => void; onEnd: () => void }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const { width } = useWindowDimensions();
  /** Le film est parti : son temps se compte de là, pas de son chargement. */
  const [started, setStarted] = useState(false);
  const [named, setNamed] = useState(false);
  const leaving = useRef(false);
  const skip = [useReduceMotion(), useScreenReader()].includes(true);

  function leave() {
    if (leaving.current) return;
    leaving.current = true;
    openingEnded();
    Animated.timing(opacity, { toValue: 0, duration: OPENING_FADE_MS, easing: easing.standard, useNativeDriver }).start(onEnd);
  }
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  });

  // Avant les effets du premier écran (`useLayoutEffect`) : ses photos et SPOTTO savent ainsi qu'ils doivent attendre.
  // Quitté sans être allé au bout (l'app remplacée par « Mettez à jour ») : ce qui attendait commence quand même.
  useLayoutEffect(() => {
    openingStarted(() => leaveRef.current());
    return openingEnded;
  }, []);

  // L'écran de démarrage s'efface aussitôt, sur cette page nue de la même couleur, comme à l'accueil : le film n'y joue jamais caché.
  useEffect(() => onShown(), []);

  // Un partage ou une capture attendait Spotto, ouvert à la main (lib/share-intake.ts, repli) : on y va tout droit.
  useEffect(() => {
    const check = () => {
      if (isShareReading() || peekSharedItem()) leaveRef.current();
    };
    check();
    const stops = [subscribeShareReading(check), subscribeSharedItem(check)];
    return () => stops.forEach((stop) => stop());
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => leaveRef.current(), skip ? 0 : started ? OPENING_MS : GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [skip, started]);
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setNamed(true), OPENING_NAME_MS);
    return () => clearTimeout(timer);
  }, [started]);

  const place = openingPlace(width);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.page, { opacity }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="ouverture">
      <Pressable style={styles.touch} onPress={() => leaveRef.current()} accessible={false}>
        {/* « Réduire les animations » ou VoiceOver : le fond seul, qui s'efface aussitôt. */}
        {skip ? null : (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <View style={[styles.film, { height: place.height }]}>
              <WaterFilm still={null} fromStart focused onStarted={() => setStarted(true)} onFailed={() => leaveRef.current()} />
            </View>
            <View style={[styles.name, { top: place.nameTop }]}>
              <OpeningWordmark play={named} />
            </View>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  page: { backgroundColor: color.eau },
  touch: { flex: 1, overflow: "hidden" },
  film: { position: "absolute", top: 0, left: 0, right: 0 },
  name: { position: "absolute", left: 0, right: 0, alignItems: "center" },
}));
