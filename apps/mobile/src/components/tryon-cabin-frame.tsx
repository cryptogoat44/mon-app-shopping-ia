import { useEffect, useId, useLayoutEffect, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { tryonText } from "@/i18n/tryon";
import { fitFrame, type OwnPhoto } from "@/lib/tryon-cabin";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { duration, easing, tryonWait } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La glace de la cabine (croquis « vide », « prete », « attente », « resultat » et « echec », validés par le fondateur le
// 30 décembre 2026) : la photo de la personne, entière, ses coins arrondis au bord de l'image ; elle ne bouge plus de sa place
// du choix de la photo au résultat. L'image produite paraît en fondu par-dessus ; tenue sous le doigt, elle s'efface et rend
// la photo d'avant. Elle porte déjà, en bas, la bande « Image générée par IA » du serveur (lib/tryon/band.ts) : jamais rognée,
// jamais redite. Tout reste en mémoire : `cachePolicy="memory"`, aucune copie de plus sur le disque.

const useNativeDriver = Platform.OS !== "web";

/** La bande du serveur, au bas de l'image (part de sa hauteur, lib/tryon/band.ts) : rien ne se pose dessus. */
const BAND_SHARE = 0.055;

/** Une silhouette en pointillé, à l'endroit où l'on se placera. */
const SILHOUETTE =
  "M200 38C176 38 165 58 166 83 167 112 182 134 187 135 187 146 178 156 160 162 142 168 135 178 130 206 122 246 119 288 114 350 109 376 105 406 114 420 124 416 126 382 131 350 146 286 152 256 156 330 151 430 158 560 164 690 186 696 194 560 200 436 206 560 214 696 236 690 242 560 249 430 244 330 248 256 254 286 269 350 274 382 276 416 286 420 295 406 291 376 286 350 281 288 278 246 270 206 265 178 258 168 240 162 222 156 213 146 213 135 218 134 233 112 234 83 235 58 224 38 200 38Z";
const SILHOUETTE_BOX = { width: 220, height: 680 };

export interface Room {
  width: number;
  height: number;
}

/** Une opacité qui passe en fondu à `target`. Le fondu fini, sa valeur est redite (components/spot-image.tsx, Appear). */
function useFade(target: number, ms: number): Animated.Value {
  const [opacity] = useState(() => new Animated.Value(target));
  useLayoutEffect(() => {
    const play = Animated.timing(opacity, { toValue: target, duration: ms, easing: easing.standard, useNativeDriver });
    play.start(({ finished }) => {
      if (finished) opacity.setValue(target);
    });
    return () => play.stop();
  }, [target, ms]);
  return opacity;
}

/** Une pastille posée sur la photo : 44 pt sous le doigt, une petite capsule à l'œil. */
export function CabinPill({ label, onPress, style, testID }: { label: string; onPress?: () => void; style: StyleProp<ViewStyle>; testID?: string }) {
  const words = (
    <Text style={styles.pillLabel} maxFontSizeMultiplier={PILL_MAX_SCALE}>
      {label}
    </Text>
  );
  if (!onPress)
    return (
      <View style={[styles.pill, style]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {words}
      </View>
    );
  return (
    <Pressable onPress={onPress} hitSlop={PILL_SLOP} accessibilityRole="button" accessibilityLabel={label} style={withPressed([styles.pill, style])} testID={testID}>
      {words}
    </Pressable>
  );
}

const PILL_MAX_SCALE = 1.6;
const PILL_SLOP = { top: 10, bottom: 8, left: 12, right: 12 };

/** Sans photo : la silhouette et le conseil. */
export function EmptyFrame({ room, large, children }: { room: Room; large: boolean; children?: ReactNode }) {
  const height = Math.min(300, room.height * (large ? 0.34 : 0.58));
  return (
    <View style={[styles.frame, styles.empty, { width: room.width, minHeight: room.height }]}>
      <Svg width={(height * SILHOUETTE_BOX.width) / SILHOUETTE_BOX.height} height={height} viewBox="90 28 220 680" fill="none" opacity={0.7}>
        <Path d={SILHOUETTE} stroke={color.avisIvoire} strokeWidth={3} strokeDasharray="1 9" strokeLinecap="round" />
      </Svg>
      <Text style={styles.guidance}>{tryonText.cabin.guidance}</Text>
      {children}
    </View>
  );
}

export function PhotoFrame({
  room,
  photo,
  result,
  waiting,
  shade,
  onReveal,
  onPhotoGone,
  onResultFailed,
  children,
}: {
  room: Room;
  photo: OwnPhoto;
  /** L'image produite (« data: »), ou null. */
  result: string | null;
  waiting: boolean;
  /** L'ombre posée sur la photo (0 : aucune). */
  shade: number;
  /** L'image produite est à l'écran. */
  onReveal: () => void;
  /** Le fichier de la photo n'est plus là (iPhone à court de place). */
  onPhotoGone: () => void;
  onResultFailed: () => void;
  children?: ReactNode;
}) {
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReader();
  // La taille de l'image produite : la même que la photo le plus souvent ; sinon, le cadre prend la sienne avant qu'elle paraisse.
  const [shape, setShape] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [before, setBefore] = useState(false);
  const ready = result !== null && shape?.uri === result;
  const frame = fitFrame(ready ? shape : photo, room);
  const revealed = useFade(ready && !before ? 1 : 0, before || !ready ? duration.quick : duration.large);
  const dim = useFade(shade, duration.large);

  useEffect(() => {
    if (ready) onReveal();
  }, [ready]);
  useEffect(() => {
    if (!result) setBefore(false);
  }, [result]);

  const bandTop = Math.ceil(frame.height * BAND_SHARE) + space.sm;
  return (
    <View style={[styles.frame, frame]}>
      <Image
        source={{ uri: photo.uri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        cachePolicy="memory"
        transition={0}
        onError={onPhotoGone}
        accessible={result === null}
        accessibilityLabel={tryonText.photo.previewLabel}
      />
      {result ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: revealed }]}>
          <Image
            source={{ uri: result }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="memory"
            transition={0}
            accessible={false}
            onLoad={(event) => setShape({ uri: result, width: event.source.width, height: event.source.height })}
            onError={onResultFailed}
          />
        </Animated.View>
      ) : null}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, { opacity: dim }]} />
      {waiting && !reduceMotion ? <SilkSweep frame={frame} /> : null}
      {ready ? (
        <>
          {/* Le doigt posé montre la photo d'avant, le temps qu'il reste. VoiceOver : un double toucher passe de l'une à l'autre. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPressIn={screenReader ? undefined : () => setBefore(true)}
            onPressOut={screenReader ? undefined : () => setBefore(false)}
            onPress={screenReader ? () => setBefore((shown) => !shown) : undefined}
            accessibilityRole="imagebutton"
            accessibilityLabel={before ? tryonText.photo.previewLabel : tryonText.result.imageLabel}
            accessibilityHint={before ? tryonText.cabin.seeAfter : tryonText.cabin.seeBefore}
            testID="image-essayage"
          />
          <CabinPill label={before ? tryonText.cabin.before : tryonText.cabin.hold} style={{ right: space.cell, bottom: bandTop }} />
        </>
      ) : null}
      <View pointerEvents="none" style={styles.edge} />
      {children}
    </View>
  );
}

/** La soie du logo passe sur la photo, encore et encore : une bande de lumière penchée, bronze, ivoire, bronze. La même sur la
 * vidéo qui se prépare (components/tryon-video-frame.tsx). */
export function SilkSweep({ frame }: { frame: Room }) {
  const gradient = `soie-${useId().replace(/:/g, "")}`;
  const [travel] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const pass = Animated.loop(Animated.timing(travel, { toValue: 1, duration: tryonWait.sweep, easing: easing.loop, useNativeDriver, isInteraction: false }));
    pass.start();
    return () => pass.stop();
  }, []);
  const band = { width: Math.round(frame.width * 0.62), height: Math.round(frame.height * 1.3) };
  // Penchée, elle entre et sort entièrement du cadre.
  const reach = frame.width + band.width;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.sweep,
        { width: band.width, height: band.height, top: (frame.height - band.height) / 2, left: (frame.width - band.width) / 2 },
        { transform: [{ translateX: travel.interpolate({ inputRange: [0, 1], outputRange: [-reach, reach] }) }] },
      ]}
    >
      <Svg width={band.width} height={band.height} style={styles.tilt}>
        <Defs>
          <LinearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={color.signe} stopOpacity={0} />
            <Stop offset="0.26" stopColor={color.signe} stopOpacity={0.4} />
            <Stop offset="0.44" stopColor={color.avisIvoire} stopOpacity={0.85} />
            <Stop offset="0.5" stopColor={color.surNuit} stopOpacity={0.95} />
            <Stop offset="0.57" stopColor={color.avisIvoire} stopOpacity={0.7} />
            <Stop offset="0.78" stopColor={color.signe} stopOpacity={0.32} />
            <Stop offset="1" stopColor={color.signe} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={band.width} height={band.height} fill={`url(#${gradient})`} />
      </Svg>
    </Animated.View>
  );
}

/** Le trait de l'attente, sous la photo : vite, puis presque plus (theme/motion.ts, tryonWait). */
export function WaitingLine() {
  const gradient = `trait-${useId().replace(/:/g, "")}`;
  const [width, setWidth] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.sequence([
      Animated.timing(progress, { toValue: 0.9, duration: tryonWait.line, easing: easing.standard, useNativeDriver, isInteraction: false }),
      Animated.timing(progress, { toValue: 0.98, duration: tryonWait.rest, easing: easing.standard, useNativeDriver, isInteraction: false }),
    ]);
    run.start();
    return () => run.stop();
  }, []);
  return (
    <View style={styles.track} onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {width > 0 ? (
        <Animated.View style={[styles.fill, { width, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }]}>
          <Svg width={width} height={LINE}>
            <Defs>
              <LinearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={color.signe} />
                <Stop offset="1" stopColor={color.avisIvoire} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={width} height={LINE} fill={`url(#${gradient})`} />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const LINE = 3;

const styles = themedStyles(() => ({
  frame: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.nuitCadre },
  // Un filet clair sur le bord, à peine : une photo sombre se détache du noir.
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.photo, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.nuitFilet },
  empty: { alignItems: "center", justifyContent: "center", padding: space.lg, gap: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.nuitFilet },
  guidance: { maxWidth: 270, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.brume, textAlign: "center" },
  dim: { backgroundColor: color.nuit },
  sweep: { position: "absolute" },
  tilt: { transform: [{ rotate: "12deg" }] },
  track: { height: LINE, borderRadius: radius.full, overflow: "hidden", backgroundColor: color.nuitFilet },
  fill: { height: LINE, borderRadius: radius.full, overflow: "hidden" },
  pill: { position: "absolute", minHeight: 28, justifyContent: "center", paddingHorizontal: space.cell, borderRadius: radius.full, backgroundColor: color.voileImage },
  pillLabel: { fontSize: font.label, lineHeight: lineHeight.label, color: color.surNuit },
}));
