import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Image as BundledImage, Platform, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import type { PieceOutline } from "@/lib/piece-outline-types";
import type { PieceLightState } from "@/lib/use-piece-light";
import { BADGE, LIGHT_SECONDS, TRACE_COLORS, badgeAt, lightAt, lightSteps } from "@/lib/trace-light";
import { duration, easing } from "@/theme/motion";

// La lumière posée sur la pièce entourée, et la pastille du « S » (lib/trace-light.ts, croquis n° 3) : quatre images
// transparentes déjà calculées (lib/piece-outline), étirées au cadre et fondues par leur seule opacité, d'une même
// horloge dans le pilote natif. Dessin seulement : le doigt et VoiceOver passent au travers.

const useNativeDriver = Platform.OS !== "web";
const LETTER = require("../../assets/images/trace/s.png") as number;

export interface PieceLightProps {
  /** Le contour calculé ; null : aucun (la pastille seule). */
  outline: PieceOutline | null;
  /** Le centre où se pose la pastille, en proportions du cadre (il rétrécit pendant que la lumière arrive : en
   * proportions, rien n'est redessiné). */
  center: { x: number; y: number };
  /** Vrai juste après le geste ; faux quand une zone déjà choisie revient à l'écran : la lumière est là, posée. */
  arriving: boolean;
  reduceMotion: boolean;
  /** La pastille plus petite, pour une toute petite pièce (l'exemple guidé) ; 1 : celle du croquis. */
  badgeScale?: number;
}

export const PieceLight = memo(function PieceLight({ outline, center, arriving, reduceMotion, badgeScale = 1 }: PieceLightProps) {
  const [clock] = useState(() => new Animated.Value(0));
  const [shown] = useState(() => new Animated.Value(0));
  const day = outline?.day ?? 0;
  const layers = useMemo(() => {
    if (!outline) return [];
    return (["wide", "near", "edge", "flash"] as const).flatMap((name) => {
      const source = outline.layers[name];
      return source === null ? [] : [{ name, source, opacity: clock.interpolate(lightSteps((r) => lightAt(r, day)[name])) }];
    });
  }, [outline, day, clock]);
  const badge = useMemo(
    () => ({
      opacity: clock.interpolate(lightSteps((r) => badgeAt(r).opacity)),
      scale: clock.interpolate(lightSteps((r) => badgeAt(r).scale)),
    }),
    [clock]
  );

  // L'horloge part quand les images sont prêtes : aucune ne manque au départ.
  const waiting = useRef(layers.length);
  const started = useRef(false);
  const start = () => {
    if (started.current) return;
    started.current = true;
    if (arriving && !reduceMotion) {
      shown.setValue(1);
      Animated.timing(clock, { toValue: 1, duration: LIGHT_SECONDS * 1000, easing: Easing.linear, isInteraction: false, useNativeDriver }).start();
      return;
    }
    // Zone retrouvée, ou « Réduire les animations » : la lumière déjà posée, en un fondu.
    clock.setValue(1);
    Animated.timing(shown, { toValue: 1, duration: duration.quick, easing: easing.standard, isInteraction: false, useNativeDriver }).start();
  };
  const ready = () => {
    waiting.current -= 1;
    if (waiting.current <= 0) start();
  };
  const startNow = useRef(start);
  startNow.current = start;
  useEffect(() => {
    if (waiting.current === 0) startNow.current();
  }, []);

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: shown }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {layers.map(({ name, source, opacity }) => (
        <Animated.View key={name} style={[StyleSheet.absoluteFill, { opacity }]}>
          <Image source={typeof source === "string" ? { uri: source } : source} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} cachePolicy="none" onLoad={ready} onError={ready} accessible={false} />
        </Animated.View>
      ))}
      <View style={[styles.badgePlace, { left: `${center.x * 100}%`, top: `${center.y * 100}%` }, badgeScale === 1 ? null : { transform: [{ scale: badgeScale }] }]}>
        <Animated.View style={[styles.badge, { opacity: badge.opacity, transform: [{ scale: badge.scale }] }]}>
          <BundledImage source={LETTER} style={styles.letter} fadeDuration={0} accessible={false} />
        </Animated.View>
      </View>
    </Animated.View>
  );
});

/** La lumière montrée ; quand elle passe sur une autre pièce du même tour (la pièce écrite), celle d'avant s'efface
 * dessous pendant qu'elle arrive. Une lumière retirée (nouveau tracé, agrandissement) disparaît, comme avant. */
export function PieceLights({ light, reduceMotion, badgeScale }: { light: PieceLightState | null; reduceMotion: boolean; badgeScale?: number }) {
  const [shown, setShown] = useState<{ now: PieceLightState | null; before: PieceLightState | null }>({ now: light, before: null });
  if (shown.now !== light) setShown({ now: light, before: light && shown.now && light.id !== shown.now.id ? shown.now : null });
  const all = [shown.before, shown.now].filter((item) => item !== null);
  return all.map((item) => <Fading key={item.id} light={item} leaving={item === shown.before} reduceMotion={reduceMotion} badgeScale={badgeScale} onGone={() => setShown((last) => (last.before === item ? { ...last, before: null } : last))} />);
}

/** Son propre fondu, autour de la lumière : celle-ci n'est jamais redessinée pendant qu'elle bouge. */
function Fading({ light, leaving, reduceMotion, badgeScale, onGone }: { light: PieceLightState; leaving: boolean; reduceMotion: boolean; badgeScale?: number; onGone: () => void }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (!leaving) return;
    const fade = Animated.timing(opacity, { toValue: 0, duration: duration.standard, easing: easing.standard, isInteraction: false, useNativeDriver });
    fade.start(({ finished }) => finished && gone.current());
    return () => fade.stop();
  }, [leaving, opacity]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
      <PieceLight outline={light.outline} center={light.center} arriving={light.arriving} reduceMotion={reduceMotion} badgeScale={badgeScale} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badgePlace: { position: "absolute", width: 0, height: 0 },
  badge: { position: "absolute", left: -BADGE.size / 2, top: -BADGE.size / 2, width: BADGE.size, height: BADGE.size, borderRadius: BADGE.size / 2, alignItems: "center", justifyContent: "center", backgroundColor: TRACE_COLORS.badge, boxShadow: TRACE_COLORS.badgeShadow },
  letter: { width: BADGE.letterWidth, height: BADGE.letterHeight },
});
