import { memo, useImperativeHandle, useMemo, useState, type Ref } from "react";
import { Animated, Easing, Image, Platform, StyleSheet } from "react-native";
import { STAMP_LIFE, TRACE_COLORS, TRAIL, WHITE_LIFE, shadeOf, trailPath, type Life } from "@/lib/trace-light";
import { duration, easing } from "@/theme/motion";

// Le trait de lumière d'« Entourez la pièce » (lib/trace-light.ts, croquis n° 3). Des empreintes rondes montées
// d'avance : poser l'une d'elles, c'est changer sa place puis lancer sa vie dans le pilote natif. Aucun rendu de React
// pendant le geste, aucun dessin SVG, aucun flou calculé (iOS ignore les flous de React Native).

const useNativeDriver = Platform.OS !== "web";

const SHADES = [
  require("../../assets/images/trace/soie-1.png") as number,
  require("../../assets/images/trace/soie-2.png") as number,
  require("../../assets/images/trace/soie-3.png") as number,
  require("../../assets/images/trace/soie-4.png") as number,
  require("../../assets/images/trace/soie-5.png") as number,
  require("../../assets/images/trace/soie-6.png") as number,
  require("../../assets/images/trace/soie-7.png") as number,
  require("../../assets/images/trace/soie-8.png") as number,
  require("../../assets/images/trace/soie-9.png") as number,
];
const WHITE = require("../../assets/images/trace/blanc.png") as number;
const GLOW = require("../../assets/images/trace/clarte.png") as number;

export interface TraceTrailHandle {
  /** Le doigt se pose, bouge (points du cadre). */
  begin: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  /** Le doigt se lève : la clarté s'éteint, le trait finit sa vie. `leave` : l'image va bouger dessous (retour du zoom),
   * le trait s'efface vite au lieu de rester à côté de la pièce. */
  end: (leave?: boolean) => void;
}

interface Stamp {
  x: Animated.Value;
  y: Animated.Value;
  life: Animated.Value;
}
/** Confiée au pilote natif dès sa création : sinon, au premier geste, chaque empreinte passerait d'abord par React. */
const driven = (value: number) => new Animated.Value(value, { useNativeDriver });
const stamps = (count: number): Stamp[] => Array.from({ length: count }, () => ({ x: driven(0), y: driven(0), life: driven(1) }));
const place = ({ x, y }: { x: Animated.Value; y: Animated.Value }) => [{ translateX: x }, { translateY: y }];
const lifeStyle = (stamp: Stamp, life: Life) => ({
  opacity: stamp.life.interpolate({ inputRange: life.at, outputRange: life.opacity }),
  transform: [...place(stamp), { scale: stamp.life.interpolate({ inputRange: life.at, outputRange: life.scale }) }],
});

export const TraceTrail = memo(function TraceTrail({ ref }: { ref: Ref<TraceTrailHandle> }) {
  const [colours] = useState(() => stamps(TRAIL.slots));
  const [whites] = useState(() => stamps(TRAIL.whiteSlots));
  const [links] = useState(() => Array.from({ length: TRAIL.links }, () => ({ x: driven(0), y: driven(0) })));
  const [head] = useState(() => ({ x: driven(0), y: driven(0), disc: driven(0), glow: driven(0), all: driven(1) }));

  const handle = useMemo<TraceTrailHandle>(() => {
    let next = 0;
    let nextWhite = 0;
    let lastAt = 0;
    let left = false;
    const live = (stamp: Stamp, x: number, y: number, ms: number) => {
      stamp.x.setValue(x);
      stamp.y.setValue(y);
      stamp.life.setValue(0);
      Animated.timing(stamp.life, { toValue: 1, duration: ms, easing: Easing.linear, isInteraction: false, useNativeDriver }).start();
    };
    const path = trailPath(TRAIL.step, (x, y) => {
      live(colours[next % TRAIL.slots], x, y, TRAIL.life);
      live(whites[nextWhite % TRAIL.whiteSlots], x, y, TRAIL.whiteLife);
      next += 1;
      nextWhite += 1;
      lastAt = Date.now();
    });
    const fade = (value: Animated.Value, toValue: number, ms: number) => Animated.timing(value, { toValue, duration: ms, easing: easing.standard, isInteraction: false, useNativeDriver }).start();
    const follow = (x: number, y: number, tail = { x, y }) => {
      head.x.setValue(x);
      head.y.setValue(y);
      links.forEach((link, k) => {
        const share = (k + 1) / (links.length + 1);
        link.x.setValue(tail.x + (x - tail.x) * share);
        link.y.setValue(tail.y + (y - tail.y) * share);
      });
    };
    return {
      begin(x, y) {
        // Le trait d'avant est éteint : la soie repart de sa couleur la plus claire.
        if (Date.now() - lastAt > TRAIL.life) next = 0;
        // Effacé avant la fin de sa vie : ses empreintes ne reviennent pas avec le nouveau.
        else if (left) for (const stamp of [...colours, ...whites]) stamp.life.setValue(1);
        left = false;
        head.all.stopAnimation();
        head.all.setValue(1);
        follow(x, y);
        head.disc.setValue(1);
        head.glow.setValue(0);
        fade(head.glow, 1, duration.quick);
        path.begin(x, y);
      },
      move(x, y) {
        follow(x, y, path.move(x, y));
      },
      end(leave = false) {
        path.end(Date.now() - lastAt < duration.quick);
        fade(head.disc, 0, duration.quick);
        fade(head.glow, 0, duration.large);
        left = leave;
        if (leave) fade(head.all, 0, duration.quick);
      },
    };
  }, [colours, whites, links, head]);
  useImperativeHandle(ref, () => handle, [handle]);

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: head.all }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {colours.map((stamp, slot) => (
        <Animated.View key={slot} style={[styles.stamp, lifeStyle(stamp, STAMP_LIFE)]}>
          <Image source={SHADES[shadeOf(slot)]} style={styles.stampImage} fadeDuration={0} accessible={false} />
        </Animated.View>
      ))}
      <Animated.View style={[styles.glow, { opacity: head.glow, transform: place(head) }]}>
        <Image source={GLOW} style={styles.glowImage} fadeDuration={0} accessible={false} />
      </Animated.View>
      {whites.map((stamp, slot) => (
        <Animated.View key={slot} style={[styles.white, lifeStyle(stamp, WHITE_LIFE)]}>
          <Image source={WHITE} style={styles.whiteImage} fadeDuration={0} accessible={false} />
        </Animated.View>
      ))}
      {links.map((link, k) => (
        <Animated.View key={k} style={[styles.white, { opacity: head.disc, transform: place(link) }]}>
          <Image source={WHITE} style={styles.whiteImage} fadeDuration={0} accessible={false} />
        </Animated.View>
      ))}
      <Animated.View style={[styles.finger, { opacity: head.disc, transform: place(head) }]} />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  stamp: { position: "absolute", left: -TRAIL.stamp / 2, top: -TRAIL.stamp / 2, width: TRAIL.stamp, height: TRAIL.stamp },
  stampImage: { width: TRAIL.stamp, height: TRAIL.stamp },
  white: { position: "absolute", left: -TRAIL.whiteStamp / 2, top: -TRAIL.whiteStamp / 2, width: TRAIL.whiteStamp, height: TRAIL.whiteStamp },
  whiteImage: { width: TRAIL.whiteStamp, height: TRAIL.whiteStamp },
  finger: { position: "absolute", left: -TRAIL.white / 2, top: -TRAIL.white / 2, width: TRAIL.white, height: TRAIL.white, borderRadius: TRAIL.white / 2, backgroundColor: TRACE_COLORS.ivory },
  glow: { position: "absolute", left: -TRAIL.glow / 2, top: -TRAIL.glow / 2, width: TRAIL.glow, height: TRAIL.glow },
  glowImage: { width: TRAIL.glow, height: TRAIL.glow },
});
