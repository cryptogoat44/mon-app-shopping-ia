import { useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { tryonFilm } from "@/theme/motion";
import { color, font, lineHeight, serifFont, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le minuteur avant de filmer (croquis « vcompte », validé par le fondateur le 30 décembre 2026) : un grand chiffre au milieu de
// l'écran, lu à deux mètres, et ce qu'il faut faire. Muet pour VoiceOver, qui a ses propres annonces (lib/use-tryon-video.ts).

const useNativeDriver = Platform.OS !== "web";
/** 148 points, la taille du croquis : un chiffre se lit de loin. Il ne grandit pas plus avec le texte de l'iPhone. */
const NUMERAL = 148;
const NUMERAL_LINE = 216;

export function Countdown({ seconds, advice }: { seconds: number; advice: string }) {
  const reduceMotion = useReduceMotion();
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    beat.setValue(0);
    const play = Animated.timing(beat, { toValue: 1, duration: tryonFilm.beat, easing: Easing.linear, useNativeDriver, isInteraction: false });
    play.start();
    return () => play.stop();
  }, [seconds]);
  return (
    <View style={styles.all} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.Text
        allowFontScaling={false}
        style={[
          styles.numeral,
          reduceMotion
            ? null
            : {
                opacity: beat.interpolate({ inputRange: [0, 0.22, 0.8, 1], outputRange: [0, 1, 1, 0.25] }),
                transform: [{ scale: beat.interpolate({ inputRange: [0, 0.22, 1], outputRange: [1.14, 1, 1] }) }],
              },
        ]}
        testID="minuteur"
      >
        {seconds}
      </Animated.Text>
      <Text style={styles.advice}>{advice}</Text>
    </View>
  );
}

const styles = themedStyles(() => {
  // Une ombre douce sous les mots (celle du croquis) : ils se lisent aussi devant un mur clair, sans assombrir la personne.
  const halo = { textShadowColor: color.voileImage, textShadowOffset: { width: 0, height: 1 } };
  return {
    all: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
    numeral: { fontFamily: serifFont, fontSize: NUMERAL, lineHeight: NUMERAL_LINE, color: color.surNuit, textAlign: "center", ...halo, textShadowRadius: 30 },
    advice: { position: "absolute", top: "62%", left: space.lg, right: space.lg, fontSize: font.body, lineHeight: lineHeight.body, color: color.surNuit, textAlign: "center", ...halo, textShadowRadius: 12 },
  };
});
