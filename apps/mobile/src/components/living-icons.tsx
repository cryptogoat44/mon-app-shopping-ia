import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Animated, Platform, StyleSheet, View } from "react-native";
import { BellIcon, BookmarkIcon, HeartIcon, PersonIcon } from "@/components/icons";
import { bellAngle, clapperShift, curve, echoBounce, echoGlow, waterTilt } from "@/lib/gesture-curves";
import { useKeepEcho } from "@/lib/keep-echo";
import { usePaint } from "@/lib/on-night";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { bellSwing, easing, keepEcho, keepFill } from "@/theme/motion";
import { color } from "@/theme/tokens";

// Les signes qui prennent vie (animations validées par le fondateur, 26 décembre 2026), UNE fois, quand la personne agit :
// - `KeepIcon` : gardée, le signet se remplit de bronze par le bas, comme de l'eau ;
// - `LikeIcon` : aimée, le cœur d'une publication se remplit de la même eau (essai du build 16, 1er janvier 2027) ;
// - `AlertBell` : l'alerte allumée, la cloche prend sa couleur et balance, son battant un peu en retard ;
// - `EchoIcon` : la pièce gardée, l'icône Profil de la barre du bas prend le bronze un instant.
// Sur le fil de l'affichage (transform et opacité seulement). Avant et après, l'icône simple, celle de toujours. Déjà gardée
// ou déjà allumée à l'ouverture de l'écran, et sous « Réduire les animations » : rien ne joue.

const useNativeDriver = Platform.OS !== "web";
const { inputRange: FILL_AT, outputRange: TILT } = curve(keepFill.fill, waterTilt);
const LEVEL = FILL_AT.map((at) => easing.loop(at));
const SWING = curve(bellSwing.swing, bellAngle);
const CLAPPER = curve(bellSwing.swing, clapperShift);
const ECHO_MS = keepEcho.up + keepEcho.hold + keepEcho.down;
const GLOW = curve(ECHO_MS, echoGlow);
const BOUNCE = curve(ECHO_MS, echoBounce);
/** La cloche tourne autour de son anneau (3,2 sur 24), pas de son milieu. */
const RING_FROM_CENTER = (3.2 - 12) / 24;
/** Le niveau de l'eau : juste sous la pointe du signe, puis juste au-dessus de son bord haut (part de sa boîte). */
interface Water {
  from: number;
  to: number;
}
const IN_BOOKMARK: Water = { from: 21 / 24, to: 1.5 / 24 };
const IN_HEART: Water = { from: 16 / 18, to: 2.4 / 18 };

const degrees = (values: readonly number[]) => values.map((value) => `${value}deg`);
const opposite = (values: readonly number[]) => values.map((value) => -value);

/** Une horloge de 0 à 1 à chaque nouveau `run` (0 : rien) ; `onEnd` à la fin, jamais si l'écran s'en va. */
function useClock(run: number, lasts: number, onEnd: () => void): Animated.Value {
  const [clock] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    if (run === 0) return;
    clock.setValue(0);
    const play = Animated.timing(clock, { toValue: 1, duration: lasts, easing: linear, useNativeDriver });
    play.start(({ finished }) => finished && onEnd());
    return () => play.stop();
  }, [run]);
  return clock;
}

const linear = (value: number) => value;

/** Le signet de « Garder ». `tint` : sa couleur tant que la pièce n'est pas gardée. */
export function KeepIcon({ kept, size, tint, strokeWidth }: { kept: boolean; size: number; tint: string; strokeWidth: number }) {
  return <FillingIcon icon={BookmarkIcon} water={IN_BOOKMARK} on={kept} size={size} tint={tint} strokeWidth={strokeWidth} />;
}

/** Le cœur d'une publication. `tint` : sa couleur tant qu'elle n'est pas aimée. */
export function LikeIcon({ liked, size, tint, strokeWidth }: { liked: boolean; size: number; tint: string; strokeWidth: number }) {
  return <FillingIcon icon={HeartIcon} water={IN_HEART} on={liked} size={size} tint={tint} strokeWidth={strokeWidth} />;
}

/** Un signe qui se remplit de bronze par le bas quand `on` passe à vrai ; il se vide d'un coup. */
function FillingIcon({ icon: Icon, water, on, size, tint, strokeWidth }: { icon: ComponentType<{ size?: number; tint?: string; strokeWidth?: number; filled?: boolean }>; water: Water; on: boolean; size: number; tint: string; strokeWidth: number }) {
  const paint = usePaint();
  const [now, setNow] = useState({ on, run: 0 });
  if (now.on !== on) setNow({ on, run: on && !reduceMotionNow() ? now.run + 1 : 0 });
  const clock = useClock(now.run, keepFill.fill, () => setNow((current) => ({ ...current, run: 0 })));
  if (now.run === 0) return <Icon size={size} tint={on ? paint.signeMot : tint} strokeWidth={strokeWidth} filled={on} />;

  // L'eau : un grand carré qui coupe ce qui le dépasse, son bord haut à la surface ; il monte et penche, et ce qu'il contient
  // fait l'inverse : le signe plein ne bouge pas, on le découvre.
  const pool = 3 * size;
  const rise = (sign: 1 | -1) => LEVEL.map((level) => sign * size * (water.from + (water.to - water.from) * level));
  const tilt = (values: readonly number[]) => clock.interpolate({ inputRange: FILL_AT, outputRange: degrees(values) });
  const outline = clock.interpolate({ inputRange: [0, keepFill.outline, 1], outputRange: [0, 0, 1] });
  return (
    <View style={{ width: size, height: size }}>
      <Layer>
        <Icon size={size} tint={tint} strokeWidth={strokeWidth} />
      </Layer>
      <Animated.View
        style={[
          styles.pool,
          { left: (size - pool) / 2, width: pool, height: pool },
          { transform: [{ translateY: clock.interpolate({ inputRange: FILL_AT, outputRange: rise(1) }) }, { translateY: -pool / 2 }, { rotate: tilt(TILT) }, { translateY: pool / 2 }] },
        ]}
      >
        <Animated.View
          style={{
            width: pool,
            height: pool,
            paddingLeft: (pool - size) / 2,
            transform: [{ translateY: -pool / 2 }, { rotate: tilt(opposite(TILT)) }, { translateY: pool / 2 }, { translateY: clock.interpolate({ inputRange: FILL_AT, outputRange: rise(-1) }) }],
          }}
        >
          <Icon size={size} tint={paint.signeMot} strokeWidth={0} filled />
        </Animated.View>
      </Animated.View>
      <Layer opacity={outline}>
        <Icon size={size} tint={paint.signeMot} strokeWidth={strokeWidth} />
      </Layer>
    </View>
  );
}

/** L'icône Profil de la barre du bas, sur les résultats. Sous « Réduire les animations », elle prend le bronze sans sauter. */
export function EchoIcon({ tint }: { tint: string }) {
  const echo = useKeepEcho();
  const heard = useRef(echo);
  const [clock] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (heard.current === echo) return;
    heard.current = echo;
    clock.setValue(0);
    const play = Animated.timing(clock, { toValue: 1, duration: ECHO_MS, easing: linear, useNativeDriver });
    play.start();
    return () => play.stop();
  }, [echo]);
  const jump = reduceMotionNow() ? 0 : 1;
  const bounce = (size: number, rest: number) => clock.interpolate({ inputRange: BOUNCE.inputRange, outputRange: BOUNCE.outputRange.map((part) => rest + jump * size * part) });
  return (
    <Animated.View style={{ transform: [{ translateY: bounce(-keepEcho.bounce.lift, 0) }, { scale: bounce(keepEcho.bounce.scale, 1) }] }}>
      <PersonIcon tint={tint} />
      <Layer opacity={clock.interpolate(GLOW)}>
        <PersonIcon tint={color.signeMot} filled />
      </Layer>
    </Animated.View>
  );
}

/** La cloche de l'alerte. `ring` : augmente quand l'alerte vient d'être allumée sous les yeux de la personne. */
export function AlertBell({ on, ring, size, tint, strokeWidth, slashed }: { on: boolean; ring: number; size: number; tint: string; strokeWidth: number; slashed: boolean }) {
  const [now, setNow] = useState({ ring, run: 0 });
  if (now.ring !== ring) setNow({ ring, run: reduceMotionNow() ? 0 : now.run + 1 });
  const clock = useClock(now.run, bellSwing.swing, () => setNow((current) => ({ ...current, run: 0 })));
  if (now.run === 0 || !on) return <BellIcon size={size} tint={on ? color.signeMot : tint} strokeWidth={strokeWidth} filled={on} slashed={slashed} />;

  const pivot = size * RING_FROM_CENTER;
  const swing = [{ translateY: pivot }, { rotate: clock.interpolate({ inputRange: SWING.inputRange, outputRange: degrees(SWING.outputRange) }) }, { translateY: -pivot }];
  const late = [...swing, { translateX: clock.interpolate({ inputRange: CLAPPER.inputRange, outputRange: CLAPPER.outputRange.map((part) => part * size) }) }];
  const filled = clock.interpolate({ inputRange: [0, bellSwing.fill / bellSwing.swing, 1], outputRange: [0, 1, 1] });
  const empty = clock.interpolate({ inputRange: [0, bellSwing.fill / bellSwing.swing, 1], outputRange: [1, 0, 0] });
  return (
    <View style={{ width: size, height: size }}>
      {(["dome", "clapper"] as const).map((part) => (
        <Animated.View key={part} style={[StyleSheet.absoluteFill, { transform: part === "dome" ? swing : late }]}>
          <Layer opacity={empty}>
            <BellIcon part={part} size={size} tint={tint} strokeWidth={strokeWidth} />
          </Layer>
          <Layer opacity={filled}>
            <BellIcon part={part} size={size} tint={color.signeMot} strokeWidth={strokeWidth} filled />
          </Layer>
        </Animated.View>
      ))}
    </View>
  );
}

function Layer({ opacity, children }: { opacity?: Animated.AnimatedInterpolation<number>; children: ReactNode }) {
  return <Animated.View style={[StyleSheet.absoluteFill, opacity ? { opacity } : null]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({ pool: { position: "absolute", top: 0, overflow: "hidden" } });
