import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, View, type GestureResponderEvent } from "react-native";
import { Image } from "expo-image";
import { curve, heartGlow, heartLift, heartScale } from "@/lib/gesture-curves";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing, likeHeart } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";

// Deux appuis sur une photo : « j'aime » (essai du build 16, 1er janvier 2027 : « essayer de faire un cœur plus sympa, une animation
// pour le cœur, pas juste un cœur en 2D qui pope comme ça »). Un cœur de bronze poli, en volume, naît sous le doigt, tourne sur
// lui-même, bat deux fois et s'envole ; pendant ce temps, celui du bouton se remplit (components/living-icons.tsx, LikeIcon).
// Il est calculé d'avance : 30 images d'un vrai objet éclairé, jouées une seule fois (assets/coeur) ; sa taille, son battement et
// son envol sont sur le fil de l'affichage. « Réduire les animations » : le même cœur, de face, paraît et s'efface. Décoratif :
// caché à VoiceOver (le bouton dit « Aimée »), il ne reçoit jamais le doigt.

const TURNING = require("../../assets/coeur/coeur.webp") as number;
const STILL = require("../../assets/coeur/coeur-fixe.webp") as number;

/** Le côté de l'image, en points (288 pixels). */
const HEART_SIZE = 96;
/** Il reste entier sur la photo. */
const MARGIN = HEART_SIZE / 2;
/** D'un cœur à l'autre, il ne penche pas pareil (degrés). */
const LEANS = [-9, 7, -5, 10];
/** L'image est déjà dans l'app ; si elle tarde quand même, il part sans attendre. */
const START_AT_MOST_MS = 150;
/** « Réduire les animations » : le temps qu'il reste. */
const STILL_MS = 420;

const useNativeDriver = Platform.OS !== "web";
const linear = (value: number) => value;
const GLOW = curve(likeHeart.lasts, heartGlow);
const SCALE = curve(likeHeart.lasts, heartScale);
const LIFT = curve(likeHeart.lasts, heartLift);

interface Burst {
  run: number;
  x: number;
  y: number;
}

/** `play` : au deuxième appui, à l'endroit touché (au milieu sans lui : VoiceOver) ; `layer` : à poser sur la photo. */
export function useHeartBurst(): { play: (event?: GestureResponderEvent) => void; layer: ReactNode } {
  const frame = useRef<View>(null);
  const runs = useRef(0);
  const [burst, setBurst] = useState<Burst | null>(null);
  const play = (event?: GestureResponderEvent) => {
    const { pageX, pageY } = event?.nativeEvent ?? {};
    frame.current?.measureInWindow((left, top, width, height) => {
      runs.current += 1;
      setBurst({ run: runs.current, x: inside(pageX === undefined ? NaN : pageX - left, width), y: inside(pageY === undefined ? NaN : pageY - top, height) });
    });
  };
  const layer = (
    <View ref={frame} collapsable={false} style={styles.layer} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {burst ? <Heart key={burst.run} burst={burst} onEnd={() => setBurst((now) => (now?.run === burst.run ? null : now))} /> : null}
    </View>
  );
  return { play, layer };
}

/** L'endroit touché, sans dépasser de la photo ; inconnu : le milieu. */
function inside(at: number, length: number): number {
  return Number.isFinite(at) && length > 2 * MARGIN ? Math.min(length - MARGIN, Math.max(MARGIN, at)) : length / 2;
}

function Heart({ burst, onEnd }: { burst: Burst; onEnd: () => void }) {
  const reduceMotion = useReduceMotion();
  const [clock] = useState(() => new Animated.Value(0));
  const begin = useRef(() => {});
  useLayoutEffect(() => {
    let started = false;
    const movement = reduceMotion
      ? Animated.sequence([
          Animated.timing(clock, { toValue: 1, duration: duration.quick, easing: easing.standard, useNativeDriver }),
          Animated.timing(clock, { toValue: 0, duration: duration.quick, delay: STILL_MS, easing: easing.standard, useNativeDriver }),
        ])
      : Animated.timing(clock, { toValue: 1, duration: likeHeart.lasts, easing: linear, useNativeDriver });
    begin.current = () => {
      if (started) return;
      started = true;
      movement.start(({ finished }) => finished && onEnd());
    };
    const late = setTimeout(() => begin.current(), START_AT_MOST_MS);
    return () => {
      clearTimeout(late);
      started = true;
      movement.stop();
    };
  }, [clock]);
  const motion = reduceMotion
    ? { opacity: clock }
    : { opacity: clock.interpolate(GLOW), transform: [{ translateY: clock.interpolate(LIFT) }, { scale: clock.interpolate(SCALE) }, { rotate: `${LEANS[burst.run % LEANS.length]}deg` }] };
  return (
    <Animated.View style={[styles.heart, { left: burst.x - HEART_SIZE / 2, top: burst.y - HEART_SIZE / 2 }, motion]}>
      <Image source={reduceMotion ? STILL : TURNING} style={styles.image} onLoad={() => begin.current()} transition={0} cachePolicy="memory" useAppleWebpCodec={false} allowDownscaling={false} accessible={false} />
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  layer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  heart: { position: "absolute", width: HEART_SIZE, height: HEART_SIZE },
  image: { width: HEART_SIZE, height: HEART_SIZE },
}));
