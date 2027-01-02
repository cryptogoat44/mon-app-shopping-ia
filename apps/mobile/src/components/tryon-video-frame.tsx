import { useEffect, useId, useLayoutEffect, useState, type ReactNode } from "react";
import { Animated, AppState, Easing, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import { SpotImage } from "@/components/spot-image";
import { CabinPill, SilkSweep, type Room } from "@/components/tryon-cabin-frame";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { fitFrame, type TryonPiece } from "@/lib/tryon-cabin";
import { waitShare } from "@/lib/tryon-video";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { quietFilm } from "@/lib/welcome-film";
import { duration, easing, tryonFilm } from "@/theme/motion";
import { color, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La glace du mode « Vidéo » : la même forme (9 sur 16, celle d'une vidéo d'iPhone) et la même place de la caméra au résultat,
// entière, jamais rognée : on doit voir la pièce jusqu'aux pieds. Les vidéos y tournent en boucle, muettes, sans toucher à la
// musique ni au son des lecteurs (quietFilm, lib/welcome-film.ts).

const useNativeDriver = Platform.OS !== "web";
const PORTRAIT = { width: 9, height: 16 };

export function filmFrame(room: Room): Room {
  return fitFrame(PORTRAIT, room);
}

/** Une opacité qui passe en fondu à `target`. Le fondu fini, sa valeur est redite (components/tryon-cabin-frame.tsx). */
export function useFilmFade(target: number, ms: number = duration.large, from = target): Animated.Value {
  const [opacity] = useState(() => new Animated.Value(from));
  useLayoutEffect(() => {
    const play = Animated.timing(opacity, { toValue: target, duration: ms, easing: easing.standard, useNativeDriver });
    play.start(({ finished }) => {
      if (finished) opacity.setValue(target);
    });
    return () => play.stop();
  }, [target, ms]);
  return opacity;
}

function playFrom(player: VideoPlayer, seconds: number): void {
  player.currentTime = seconds;
  player.play();
}

/** Une vidéo de l'iPhone, en boucle. Elle ne se montre qu'à sa première image : jamais un rectangle noir. `onGone` : son fichier
 * ne se lit pas, ou n'est plus là. */
function useLoop(uri: string, onGone: () => void) {
  const [shown, setShown] = useState(false);
  const player = useVideoPlayer(uri, (film) => {
    quietFilm(film);
    film.loop = true;
  });
  useEffect(() => {
    if (player.status === "error") onGone();
    const status = player.addListener("statusChange", ({ status: now }) => {
      if (now === "error") onGone();
    });
    return () => status.remove();
  }, [player]);
  useEffect(() => {
    if (!shown) return;
    player.play();
    // iOS arrête la vidéo quand on quitte l'app (ou pendant un appel) : elle reprend au retour.
    const foreground = AppState.addEventListener("change", (state) => state === "active" && player.play());
    return () => foreground.remove();
  }, [player, shown]);
  return { player, shown, onFirstFrame: () => setShown(true) };
}

type Loop = ReturnType<typeof useLoop>;

function LoopView({ loop, fit }: { loop: Loop; /** Notre prise a la forme du cadre ; la vidéo produite, presque : rien n'en est coupé. */ fit: "cover" | "contain" }) {
  const opacity = useFilmFade(loop.shown ? 1 : 0, duration.standard);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none">
      <VideoView
        player={loop.player}
        style={StyleSheet.absoluteFill}
        contentFit={fit}
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        allowsVideoFrameAnalysis={false}
        onFirstFrameRender={loop.onFirstFrame}
      />
    </Animated.View>
  );
}

/** Le bord, par-dessus la vidéo : une prise sombre se détache du noir. */
function Edge() {
  return <View pointerEvents="none" style={styles.edge} />;
}

/** La prise, avant qu'elle parte. */
export function TakeFrame({ room, clip, onGone }: { room: Room; clip: string; onGone: () => void }) {
  const loop = useLoop(clip, onGone);
  return (
    <View style={[styles.frame, filmFrame(room)]} accessible accessibilityRole="image" accessibilityLabel={tryonLiveText.video.take.label} testID="ma-prise">
      <LoopView loop={loop} fit="cover" />
      <Edge />
    </View>
  );
}

function DimmedTake({ clip, onGone }: { clip: string; onGone: () => void }) {
  return <LoopView loop={useLoop(clip, onGone)} fit="cover" />;
}

/** L'envoi et l'attente : la prise assombrie, la soie passe dessus. Retrouvée après un nouveau lancement de l'app, la prise n'est
 * plus là : la pièce tient sa place. */
export function WaitFrame({ room, clip, piece }: { room: Room; clip: string | null; piece: TryonPiece }) {
  const reduceMotion = useReduceMotion();
  const [gone, setGone] = useState(false);
  const frame = filmFrame(room);
  const shade = useFilmFade(1, duration.large, 0);
  return (
    <View style={[styles.frame, frame]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {clip && !gone ? <DimmedTake key={clip} clip={clip} onGone={() => setGone(true)} /> : <SpotImage hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} size="large" fit="cover" style={StyleSheet.absoluteFill} />}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: shade }]}>
        <View style={styles.dim} />
      </Animated.View>
      {reduceMotion ? null : <SilkSweep frame={frame} />}
      <Edge />
    </View>
  );
}

/** La vidéo produite, et dessous la prise tant qu'elle est sur l'iPhone : le doigt posé la rend. « Vidéo générée par IA » reste
 * sur la vidéo produite, et s'en va avec elle le temps de revoir la vraie. */
export function ResultFrame({ room, film, clip, onGone, onShown }: { room: Room; film: string; clip: string | null; onGone: () => void; /** Sa première image est à l'écran. */ onShown: () => void }) {
  const text = tryonLiveText.video;
  const screenReader = useScreenReader();
  const made = useLoop(film, onGone);
  const [before, setBefore] = useState(false);
  const [lost, setLost] = useState(false);
  const comparable = clip !== null && !lost;
  const showsBefore = before && comparable;
  const opacity = useFilmFade(showsBefore ? 0 : 1, duration.quick);
  useEffect(() => {
    if (made.shown) onShown();
  }, [made.shown]);
  return (
    <View style={[styles.frame, filmFrame(room)]}>
      {comparable ? <Before key={clip} clip={clip} beside={made.player} shown={showsBefore} onGone={() => setLost(true)} /> : null}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none">
        <LoopView loop={made} fit="contain" />
        {made.shown ? <CabinPill label={text.madeByAi} style={styles.pillBottom} /> : null}
      </Animated.View>
      <Pressable
        style={StyleSheet.absoluteFill}
        disabled={!comparable || !made.shown}
        onPressIn={screenReader ? undefined : () => setBefore(true)}
        onPressOut={screenReader ? undefined : () => setBefore(false)}
        onPress={screenReader ? () => setBefore((now) => !now) : undefined}
        accessible
        accessibilityRole={comparable ? "imagebutton" : "image"}
        accessibilityLabel={showsBefore ? text.result.before : text.result.label}
        accessibilityHint={!comparable ? undefined : showsBefore ? tryonText.cabin.seeAfter : text.result.seeBefore}
        testID="video-essayage"
      />
      {comparable && made.shown ? <CabinPill label={showsBefore ? tryonText.cabin.before : tryonText.cabin.hold} style={styles.pillTop} /> : null}
      <Edge />
    </View>
  );
}

/** La prise sous la vidéo produite, au même instant du geste. */
function Before({ clip, beside, shown, onGone }: { clip: string; beside: VideoPlayer; shown: boolean; onGone: () => void }) {
  const loop = useLoop(clip, onGone);
  useEffect(() => {
    if (shown) playFrom(loop.player, beside.currentTime);
  }, [shown]);
  return <LoopView loop={loop} fit="cover" />;
}

/** Le trait fin, bronze puis ivoire (croquis « vfilme » et « vattente »). `progress` : de 0 à 1. */
function FilmLine({ progress }: { progress: Animated.Value }) {
  const gradient = `trait-${useId().replace(/:/g, "")}`;
  const [width, setWidth] = useState(0);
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

/** Les dix secondes de la prise : le trait se vide avec elles, comme le compte au-dessus descend (croquis « vfilme »). */
export function TakeLine() {
  const [progress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const run = Animated.timing(progress, { toValue: 0, duration: tryonFilm.take, easing: Easing.linear, useNativeDriver, isInteraction: false });
    run.start();
    return () => run.stop();
  }, []);
  return <FilmLine progress={progress} />;
}

/** L'attente, depuis `since` (ms) : le trait reprend où il en était, même après être parti ailleurs. */
export function VideoWaitLine({ since }: { since: number }) {
  const [progress] = useState(() => new Animated.Value(waitShare(Date.now() - since)));
  useEffect(() => {
    let run: Animated.CompositeAnimation;
    const step = () => {
      run = Animated.timing(progress, { toValue: waitShare(Date.now() - since + tryonFilm.wait), duration: tryonFilm.wait, easing: Easing.linear, useNativeDriver, isInteraction: false });
      run.start(({ finished }) => {
        if (finished) step();
      });
    };
    step();
    return () => run.stop();
  }, [since]);
  return <FilmLine progress={progress} />;
}

/** Le voile du haut de la caméra : la croix et l'heure se lisent sur une pièce claire. */
export function TopShade({ height, children, style }: { height: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const gradient = `voile-${useId().replace(/:/g, "")}`;
  return (
    <View style={style}>
      <Svg width="100%" height={height} style={StyleSheet.absoluteFill} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color.nuit} stopOpacity={0.72} />
            <Stop offset="0.55" stopColor={color.nuit} stopOpacity={0.42} />
            <Stop offset="1" stopColor={color.nuit} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={height} fill={`url(#${gradient})`} />
      </Svg>
      {children}
    </View>
  );
}

const LINE = 3;

const styles = themedStyles(() => ({
  frame: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.nuitCadre },
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.photo, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.nuitFilet },
  dim: { flex: 1, backgroundColor: color.nuit, opacity: 0.4 },
  pillBottom: { left: space.cell, bottom: space.cell },
  pillTop: { right: space.cell, top: space.cell },
  track: { height: LINE, borderRadius: radius.full, overflow: "hidden", backgroundColor: color.nuitFilet },
  fill: { height: LINE, borderRadius: radius.full, overflow: "hidden" },
}));
