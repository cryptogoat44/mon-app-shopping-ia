import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/button";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { breath, duration, easing } from "@/theme/motion";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les cartes qui apprennent un geste, une seule fois (croquis 50 « Apprendre à mettre Spotto en favori du partage »,
// validé par le fondateur le 16 décembre 2026 ; analyse « expérience », n° 16) : le partage depuis TikTok ou Instagram
// (components/share-gesture-card.tsx) et, sur iOS 26, « capture → entourer → Spotto » (components/visual-search-tip.tsx).
// Une carte posée sous les outils de Spotter, comme le guide de la première recherche (croquis 36) : un titre en
// police éditoriale, une phrase, un DESSIN animé (jamais une vraie capture d'écran d'une autre app), « Compris ».
// - Le dessin rejoue le geste étape par étape (useLessonTimeline), deux fois, puis reste sur sa dernière image : il
//   n'anime que des opacités et de petits déplacements de vues (jamais un attribut SVG), avec le pilote natif.
// - « Réduire les animations » (R13) : la dernière image tout de suite, rien ne bouge ; « Compris » sans fondu.
// - VoiceOver : le dessin, décoratif, est caché ; le titre est un en-tête, la phrase dit tout le geste.
// - Une seule action (R16) : « Compris », le bouton encadré commun, jamais plein.

const useNativeDriver = Platform.OS !== "web";

/** Le dessin rejoue son geste deux fois, puis s'arrête sur sa dernière image. */
export const LESSON_LOOPS = 2;

/** Le temps d'un dessin en `steps` étapes : une valeur qui va de 0 à `steps`, une étape à la fois (chacune paraît en
 * `duration.large`, puis reste le temps d'une respiration), revient au début, rejoue, puis s'arrête sur la dernière.
 * « Réduire les animations » : la dernière étape tout de suite. */
export function useLessonTimeline(steps: number): Animated.Value {
  const reduceMotion = useReduceMotion();
  const progress = useRef(new Animated.Value(reduceMotion ? steps : 0)).current;
  useEffect(() => {
    progress.stopAnimation();
    if (reduceMotion) {
      progress.setValue(steps);
      return;
    }
    // Des animations neuves à chaque usage : une même animation n'est jamais posée deux fois dans la suite.
    const forward = () =>
      Array.from({ length: steps }, (_, step) =>
        Animated.sequence([Animated.timing(progress, { toValue: step + 1, duration: duration.large, easing: easing.standard, useNativeDriver }), Animated.delay(breath.half)])
      );
    const cycle = Animated.sequence([
      Animated.delay(breath.delay),
      ...forward(),
      Animated.delay(breath.half),
      Animated.timing(progress, { toValue: 0, duration: duration.standard, easing: easing.standard, useNativeDriver }),
    ]);
    progress.setValue(0);
    const run = Animated.sequence([Animated.loop(cycle, { iterations: LESSON_LOOPS }), Animated.delay(breath.delay), ...forward()]);
    run.start();
    return () => run.stop();
  }, [reduceMotion, steps, progress]);
  return progress;
}

/** Ce qui paraît à l'étape `step` (et reste ensuite). */
export function shownFrom(progress: Animated.Value, step: number): Animated.AnimatedInterpolation<number> {
  return progress.interpolate({ inputRange: [step - 1, step], outputRange: [0, 1], extrapolate: "clamp" });
}

/** Ce qui s'efface à l'étape `step`. */
export function hiddenFrom(progress: Animated.Value, step: number): Animated.AnimatedInterpolation<number> {
  return progress.interpolate({ inputRange: [step - 1, step], outputRange: [1, 0], extrapolate: "clamp" });
}

/** La carte : titre, phrase, dessin, « Compris » (elle s'efface alors, et ne revient pas : la marque est déjà rangée
 * par l'écran qui la montre). */
export function GestureLessonCard({
  title,
  body,
  art,
  doneLabel,
  doneHint,
  testID,
}: {
  title: string;
  body: string;
  art: ReactNode;
  doneLabel: string;
  doneHint?: string;
  testID?: string;
}) {
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  const [gone, setGone] = useState(false);
  // Un seul « Compris » compte (un double toucher pendant le fondu ne ferme pas deux fois).
  const closing = useRef(false);

  function close() {
    if (closing.current) return;
    closing.current = true;
    if (reduceMotion) return setGone(true);
    Animated.timing(opacity, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start(() => setGone(true));
  }

  if (gone) return null;
  return (
    <Animated.View style={[styles.card, { opacity }]} testID={testID}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      <View style={styles.art} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {art}
      </View>
      <Button variant="secondary" label={doneLabel} onPress={close} accessibilityHint={doneHint} />
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  // La carte du guide (croquis 36) : un filet fin, le rayon des cartes (R27), sans fond ; à la même place sous les outils.
  card: {
    marginTop: space.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    borderRadius: radius.card,
    borderCurve: "continuous",
    padding: space.md,
    gap: space.sm + space.xs,
  },
  // Charte (R21) : la police éditoriale pour le titre d'une carte qui apprend (comme le guide).
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  // Le dessin : posé sur la plinthe, au rayon des cartes ; sa hauteur vient de son contenu (texte agrandi compris).
  art: { borderRadius: radius.card, borderCurve: "continuous", backgroundColor: color.plinthe, padding: space.sm + space.xs, overflow: "hidden" },
}));
