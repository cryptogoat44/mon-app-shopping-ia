import { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { NoticeFill } from "@/components/notice-fill";
import { color, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { useReduceMotion } from "@/lib/use-reduce-motion";

// Un e-mail est parti, on attend : l'enveloppe arrive une fois, puis un petit point, ivoire qui tourne au bronze, respire doucement :
// un halo léger part de lui et s'efface ; au repos, plus rien autour. Rien ne bouge
// sous « Réduire les animations ». Centrée : l'attente d'un e-mail est le seul écran centré (version 6). Dessin seul : caché à VoiceOver (le titre de l'écran dit déjà ce qui se passe).
const PULSE_MS = 1600;

export function MailWait() {
  const reduceMotion = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      enter.setValue(1);
      pulse.setValue(0);
      return;
    }
    const arrival = Animated.timing(enter, { toValue: 1, duration: 420, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true });
    const breath = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: PULSE_MS, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(500),
      ])
    );
    arrival.start(({ finished }) => {
      if (finished) breath.start();
    });
    return () => {
      arrival.stop();
      breath.stop();
    };
  }, [reduceMotion, enter, pulse]);

  return (
    <View style={styles.box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>
        <Svg width={56} height={44} viewBox="0 0 56 44" fill="none">
          <Path d="M5 6.5h46a2 2 0 0 1 2 2v31a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-31a2 2 0 0 1 2-2Z" stroke={color.encre} strokeWidth={1.4} strokeLinejoin="round" />
          <Path d="M4 8l21.4 17.2a4.2 4.2 0 0 0 5.2 0L52 8" stroke={color.encre} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
        <View style={styles.dotPlace}>
          <Animated.View
            style={[
              styles.halo,
              { opacity: pulse.interpolate({ inputRange: [0, 0.05, 1], outputRange: [0, 0.1, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] },
            ]}
          />
          <View style={styles.dot}>
            <NoticeFill />
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  box: { alignSelf: "center", marginTop: space.section, marginBottom: space.md },
  dotPlace: { position: "absolute", top: 0, right: -3, width: 14, height: 14, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 12, height: 12, borderRadius: radius.full, backgroundColor: color.avisBronze },
  dot: { width: 12, height: 12, borderRadius: radius.full, borderWidth: 2, borderColor: color.porcelaine },
}));
