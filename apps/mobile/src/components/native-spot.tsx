// Le lecteur de Spotto (build 7, voie B, lot « lecteur ») : l'écran unique « regarder et entourer » (croquis circuit 1).
// La vidéo est jouée par l'app elle-même, depuis un fichier DÉJÀ sur le téléphone (LocalMedia, lib/spot-media.ts) :
// cet écran n'obtient ni ne télécharge rien. iPhone seulement (Platform.OS === "ios") : le site et Android gardent
// l'écran du build 6 ; rien ne monte cet écran tant que NATIVE_VIEWER (lib/player-flags.ts) est éteint, sauf la route
// d'essai de développement.
//
// 1. Ouverture : la page est déjà là (barre du haut, cadre au format de la vidéo, barre de lecture au repos, ligne du
//    compte) ; l'attente (MediaPreparing) jusqu'à la première image ; la vidéo s'ouvre EN PAUSE à `startAt` (saut
//    exact), son coupé, sans couper la musique d'une autre app.
// 2. Lecture / pause : toucher la vidéo, ou Lecture ; la barre du build 6 (saut exact, mode « glissé » natif : l'image
//    suit le doigt). Le son s'ouvre au premier Lecture.
// 3. En pause, on entoure DIRECTEMENT sur la vidéo (TraceLayer du lot « socle ») : pas de second écran. Un toucher la
//    relance ; une boucle choisit la zone.
// 4. Entourée : en un seul mouvement (240 ms), la vidéo rétrécit et la barre cède la place à « Reprendre la vidéo » ·
//    « Utiliser toute l'image », puis au bloc « question » du lot « socle » (pastille « Associée à la vidéo … · 0:03 »,
//    « Plusieurs pièces dans la zone ? », le champ, « Chercher cette pièce » visible sans défiler).
// 5. L'image cherchée est prise sur le téléphone, à l'image près, dès qu'une zone est retenue (lib/frame-capture.ts),
//    en arrière-plan ; rien n'est envoyé avant le toucher de « Chercher cette pièce ». Jamais d'image demandée au
//    serveur. « Chercher cette pièce » attend cette image (bouton grisé le temps de la prendre).
// 6. Tout échec (fichier absent, erreur du lecteur, 12 s sans lecture possible, élément qui n'est pas une vidéo seule)
//    appelle onFailure UNE SEULE fois, sans message à l'écran : c'est l'appelant qui replie sur le lecteur officiel.
// Gestes : PanResponder et Animated seulement (barre, couche de tracé). Statistiques : aucune ici (onReady, onFrame :
// le lot « branchement » les comptera) ; la recherche envoie les siennes comme « Entourez la pièce ».
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Keyboard, Linking, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { useVideoPlayer } from "expo-video";
import { color, font, size as sizes, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { isAdjustedCrop, type Size } from "@/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, type PieceZone } from "@/lib/piece-trace";
import { PLAYER_STEP_SECONDS } from "@/lib/player-flags";
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia, type LocalMediaItem, type MediaFailure } from "@/lib/spot-media";
import {
  VIEWER_START,
  circledHeight,
  fallbackDue,
  momentOfFrame,
  openFrame,
  pickItem,
  startSeconds,
  viewerReducer,
  type ViewerStartAt,
} from "@/lib/viewer-state";
import { captureFrame, localFileExists } from "@/lib/frame-capture";
import { discardLocalFile } from "@/lib/video-frames";
import { beginFromPhoto } from "@/lib/spot-flow";
import { clearDraft, getDraft, type SpotDraft } from "@/lib/spot-draft";
import { useSpotQuestion } from "@/lib/use-spot-question";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { PlayIcon, PlayerControls, type PlayerSound } from "@/components/player-controls";
import { MediaStage } from "@/components/media-stage";
import { SpotQuestion, SpotQuestionLimits, SpotQuestionWaiting } from "@/components/spot-question";
import { VideoContextLabel } from "@/components/video-context-label";
import { themedStyles } from "@/theme/themed-styles";

/** Le changement d'état « entourée » : un seul mouvement doux. */
const GLIDE_MS = 240;
/** Glissé de la barre : une position demandée au plus toutes les 33 ms (une image à 30 i/s). */
const SEEK_SPACING_MS = 33;
/** La première image peinte n'est pas signalée (cas limite) : l'attente s'efface quand même, peu après « prête ». */
const REVEAL_FALLBACK_MS = 400;
/** Ouverture à un autre instant que 0 : le temps que le saut exact soit peint avant de lever l'attente. */
const START_SEEK_SETTLE_MS = 200;

export interface NativeSpotProps {
  /** Les fichiers du téléphone (jamais une adresse distante). Ce lot montre une vidéo seule. */
  media: LocalMedia;
  /** Où s'ouvrir, en pause : l'élément et l'instant exact (zone effacée). */
  startAt?: ViewerStartAt;
  /** Appelé une seule fois, sans rien afficher : l'appelant replie sur le lecteur officiel. */
  onFailure: (reason: MediaFailure) => void;
  /** La vidéo est prête et sa première image peinte : en ms depuis l'apparition de l'écran. */
  onReady?: (ms: number) => void;
  /** L'image cherchée : prise du premier coup, par le secours, ou pas du tout. */
  onFrame?: (result: "ok" | "retried" | "failed") => void;
  /** L'instant exact (en s) de l'image prise pour la recherche (lot « branchement » : la trace du moment). */
  onShot?: (seconds: number) => void;
  /** Début de l'attente (Date.now()) quand l'appelant a déjà montré « Préparation de la vidéo… » : elle continue. */
  preparingSince?: number;
  /** Son avancement exact quand l'appelant le connaît (1 : le téléchargement est fini) : la ligne reste où elle était,
   * sans repartir de 0. Absent : elle reprend sa dérive au point atteint depuis `preparingSince`. */
  preparingProgress?: number | null;
  /** « ‹ Retour » ; par défaut, l'écran d'avant. */
  onBack?: () => void;
}

/** Appelle `onFailure` une seule fois, quoi qu'il arrive ensuite. */
function useFailOnce(onFailure: (reason: MediaFailure) => void) {
  const done = useRef(false);
  const latest = useRef(onFailure);
  latest.current = onFailure;
  return useCallback((reason: MediaFailure) => {
    if (done.current) return;
    done.current = true;
    latest.current(reason);
  }, []);
}

export function NativeSpot(props: NativeSpotProps) {
  const picked = useMemo(() => pickItem(props.media, props.startAt), [props.media, props.startAt?.itemIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileThere = useMemo(() => picked.ok && localFileExists(picked.item.uri), [picked]);
  if (!picked.ok || !fileThere) return <Refused reason={picked.ok ? "unreadable" : picked.reason} onFailure={props.onFailure} />;
  return <VideoSpot {...props} item={picked.item} />;
}

/** Rien à montrer : l'appelant replie aussitôt ; pas de message, une page vide de la couleur de l'écran. */
function Refused({ reason, onFailure }: { reason: MediaFailure; onFailure: (reason: MediaFailure) => void }) {
  const fail = useFailOnce(onFailure);
  useEffect(() => fail(reason), [fail, reason]);
  return <View style={styles.screen} />;
}

/** Un nombre qui suit sa cible d'un mouvement doux (240 ms) ; aussitôt sous « Réduire les animations ». */
function useGlide(target: number, reduceMotion: boolean): number {
  const [shown, setShown] = useState(target);
  const value = useRef(new Animated.Value(target)).current;
  useEffect(() => {
    const id = value.addListener(({ value: next }) => setShown(Math.round(next)));
    return () => value.removeListener(id);
  }, [value]);
  useEffect(() => {
    value.stopAnimation();
    if (reduceMotion) {
      value.setValue(target);
      setShown(target);
      return;
    }
    Animated.timing(value, { toValue: target, duration: GLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [target, reduceMotion, value]);
  return shown;
}

type FrameState = { status: "idle" | "capturing" | "failed" } | { status: "ready"; draft: SpotDraft; key: number; size: Size };

function VideoSpot({ media, item, startAt, onFailure, onReady, onFrame, onShot, preparingSince, preparingProgress, onBack }: NativeSpotProps & { item: Extract<LocalMediaItem, { kind: "video" }> }) {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const mountedAt = useRef(Date.now()).current;
  const since = useRef(preparingSince ?? mountedAt).current;
  const fail = useFailOnce(onFailure);
  // L'instant d'ouverture est lu quand la vidéo est prête (la dernière valeur reçue, pas celle du premier affichage).
  const startRef = useRef(startAt);
  startRef.current = startAt;

  // Le lecteur : le fichier du téléphone, en pause, son coupé, sans couper la musique d'une autre app.
  const player = useVideoPlayer({ uri: item.uri }, (created) => {
    created.muted = true;
    created.loop = false;
    created.audioMixingMode = "mixWithOthers";
    created.timeUpdateEventInterval = 0.25;
  });

  const [state, dispatch] = useReducer(viewerReducer, VIEWER_START);
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  const [duration, setDuration] = useState<number | null>(item.durationSeconds);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState<PlayerSound>("muted");
  const soundTouched = useRef(false);
  const [trackSize, setTrackSize] = useState<Size | null>(null);
  const frameRate = useRef<number | null>(null);
  const [firstFrame, setFirstFrame] = useState(false);
  const [settled, setSettled] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [tracing, setTracing] = useState(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    []
  );

  const failNow = useCallback(
    (reason: MediaFailure) => {
      dispatch({ type: "fail" });
      try {
        player.pause();
      } catch {
        // Lecteur déjà libéré : rien à faire.
      }
      fail(reason);
    },
    [player, fail]
  );

  // Ouverture : prête → saut exact à l'instant voulu, en pause ; erreur → repli ; 12 s sans lecture possible → repli.
  const readyOnce = useRef(false);
  useEffect(() => {
    function onReadyToPlay() {
      if (readyOnce.current) return;
      readyOnce.current = true;
      const known = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : item.durationSeconds;
      setDuration(known ?? null);
      const track = player.videoTrack;
      frameRate.current = track?.frameRate ?? null;
      if (track && track.size.width > 0 && track.size.height > 0) setTrackSize({ width: track.size.width, height: track.size.height });
      const start = startSeconds(startRef.current?.seconds, known ?? null);
      if (start > 0) player.currentTime = start;
      setCurrentTime(start);
      setTimeout(() => alive.current && setSettled(true), start > 0 ? START_SEEK_SETTLE_MS : 0);
      dispatch({ type: "ready" });
    }
    const status = player.addListener("statusChange", ({ status: next }) => {
      if (next === "error") failNow("unreadable");
      else if (next === "readyToPlay") onReadyToPlay();
    });
    const playingSub = player.addListener("playingChange", ({ isPlaying }) => {
      setPlaying(isPlaying);
      // Lecture lancée ou arrêtée par le système (app en arrière-plan, fin de la vidéo) : l'écran suit.
      if (!isPlaying && phaseRef.current === "playing") {
        dispatch({ type: "pause" });
        setCurrentTime(player.currentTime);
      }
    });
    const timeSub = player.addListener("timeUpdate", ({ currentTime: now }) => setCurrentTime(now));
    if (player.status === "readyToPlay") onReadyToPlay();
    else if (player.status === "error") failNow("unreadable");
    const timer = setTimeout(() => {
      const due = fallbackDue(Date.now() - mountedAt, readyOnce.current ? "readyToPlay" : player.status);
      if (due) failNow(due);
    }, MEDIA_READY_TIMEOUT_MS);
    return () => {
      status.remove();
      playingSub.remove();
      timeSub.remove();
      clearTimeout(timer);
    };
    // Une fois par lecteur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  // L'attente s'efface à la première image peinte (ou peu après « prête », si elle n'est pas signalée).
  const ready = state.phase !== "opening" && state.phase !== "failed";
  const [revealTimeout, setRevealTimeout] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setRevealTimeout(true), REVEAL_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  const revealed = ready && settled && (firstFrame || revealTimeout);
  const reportedReady = useRef(false);
  useEffect(() => {
    if (!revealed || reportedReady.current) return;
    reportedReady.current = true;
    onReady?.(Date.now() - mountedAt);
  }, [revealed, onReady, mountedAt]);

  // Écran quitté (résultats ouverts par-dessus, « Fermer ») : la vidéo s'arrête.
  useFocusEffect(
    useCallback(
      () => () => {
        try {
          if (player.playing) player.pause();
        } catch {
          // Lecteur déjà libéré.
        }
      },
      [player]
    )
  );

  // ---- L'image cherchée ----
  const [frame, setFrame] = useState<FrameState>({ status: "idle" });
  const frameRef = useRef<FrameState>(frame);
  frameRef.current = frame;
  const captureToken = useRef(0);
  const ownImages = useRef(new Set<string>());
  const invalidateFrame = useCallback(() => {
    captureToken.current += 1;
    if (frameRef.current.status !== "idle") setFrame({ status: "idle" });
  }, []);

  const ensureFrame = useCallback(async () => {
    const current = frameRef.current.status;
    if (current === "ready" || current === "capturing") return;
    const token = ++captureToken.current;
    setFrame({ status: "capturing" });
    const result = await captureFrame(player, player.currentTime, { localUri: item.uri, duration, frameRate: frameRate.current });
    if (token !== captureToken.current || !alive.current) {
      // La vidéo est repartie entre-temps (ou l'écran est parti) : cette image ne sert pas.
      if (result.ok) discardLocalFile(result.frame.uri);
      return;
    }
    onFrame?.(result.ok ? (result.retried ? "retried" : "ok") : "failed");
    if (!result.ok) {
      // VoiceOver n'entend pas accessibilityLiveRegion (Android seulement) : l'échec est annoncé, comme « Zone choisie. ».
      if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.player.native.frameFailed);
      return setFrame({ status: "failed" });
    }
    const { frame: shot } = result;
    ownImages.current.add(shot.uri);
    const platform = media.context.platform;
    const draft = beginFromPhoto(
      shot.uri,
      { width: shot.width, height: shot.height },
      {
        video: {
          url: media.context.url,
          platform,
          creatorHandle: media.context.creatorHandle,
          source: platform === "tiktok" ? "tiktok_player" : "instagram_player",
          momentSeconds: momentOfFrame(shot.actualTime),
        },
        // L'image du moment n'est pas gardée : effacée à « Fermer », au prochain moment, ou quand l'écran part.
        discardImageAfterSearch: true,
      }
    );
    onShot?.(shot.actualTime);
    setFrame({ status: "ready", draft, key: token, size: { width: shot.width, height: shot.height } });
  }, [player, item.uri, duration, onFrame, onShot, media.context]);

  // L'écran part : l'image de la séance (si le brouillon en cours est le nôtre) est effacée avec lui.
  useEffect(
    () => () => {
      const uri = getDraft()?.localImageUri;
      if (uri && ownImages.current.has(uri)) clearDraft();
    },
    []
  );

  // ---- Les gestes ----
  const play = useCallback(() => {
    if (phaseRef.current === "opening" || phaseRef.current === "failed") return;
    if (duration !== null && player.currentTime >= duration - 0.05) player.currentTime = 0;
    // Le son s'ouvre au premier Lecture (comme le lecteur du build 6), sauf si le membre a déjà choisi.
    if (!soundTouched.current) {
      soundTouched.current = true;
      player.muted = false;
      player.audioMixingMode = "auto";
      setSound("on");
    }
    Keyboard.dismiss();
    invalidateFrame();
    dispatch({ type: "play" });
    player.play();
  }, [duration, player, invalidateFrame]);

  const pause = useCallback(() => {
    player.pause();
    setCurrentTime(player.currentTime);
    dispatch({ type: "pause" });
  }, [player]);

  const seek = useCallback(
    (seconds: number) => {
      player.currentTime = seconds;
      invalidateFrame();
      dispatch({ type: "seek" });
    },
    [player, invalidateFrame]
  );

  const toggleSound = useCallback(() => {
    soundTouched.current = true;
    const muted = !player.muted;
    player.muted = muted;
    // Coupé : la musique d'une autre app continue ; ouvert : elle s'arrête, comme dans les apps vidéo.
    player.audioMixingMode = muted ? "mixWithOthers" : "auto";
    setSound(muted ? "muted" : "on");
  }, [player]);

  const scrubbingChange = useCallback(
    (dragging: boolean) => {
      setScrubbing(dragging);
      player.scrubbingModeOptions = { scrubbingModeEnabled: dragging };
    },
    [player]
  );

  const chooseZone = useCallback(
    (zone: PieceZone) => {
      if (phaseRef.current !== "paused" && phaseRef.current !== "circled") return;
      dispatch({ type: "zone", zone });
      if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.player.native.zoneChosen);
      void ensureFrame();
    },
    [ensureFrame]
  );

  // ---- Le bloc « question » (lot « socle ») : il ne connaît la zone qu'une fois l'image prise ----
  const frameReady = frame.status === "ready" ? frame : null;
  const question = useSpotQuestion({
    media: { source: "photo", video: null, draft: frameReady?.draft ?? null },
    setMedia: noop,
    params: NO_PARAMS,
    preview: NO_PREVIEW,
    zone: frameReady && state.phase === "circled" ? state.zone : null,
    zoneFromAi: false,
    imageSize: frameReady?.size ?? null,
  });

  // ---- Les hauteurs ----
  const available = windowHeight - insets.top - insets.bottom;
  const mediaSize: Size | null = item.width && item.height ? { width: item.width, height: item.height } : trackSize;
  const open = openFrame(windowWidth - insets.left - insets.right, available, mediaSize ? mediaSize.width / mediaSize.height : null);
  const circled = state.phase === "circled";
  const target = circled ? circledHeight({ questionPhotoHeight: question.photoHeight, openHeight: open.height, available }) : open.height;
  const stageHeight = useGlide(target, reduceMotion);

  // Le bas d'écran « entourée » apparaît en fondu (les fondus restent sous « Réduire les animations »).
  const panel = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!circled) return panel.setValue(0);
    Animated.timing(panel, { toValue: 1, duration: GLIDE_MS, useNativeDriver: true }).start();
  }, [circled, panel]);

  // La recherche est partie : l'attente prend tout l'écran (le bloc « question » la rend).
  if (question.flow.phase.kind === "working") return <SpotQuestionWaiting question={question} />;

  const platformName = t.spotter.platformName[media.context.platform];
  const handle = media.context.creatorHandle;
  const paused = state.phase === "paused";
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <Pressable onPress={onBack ?? (() => router.back())} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
          <Text style={styles.navLabel}>‹ {t.common.back}</Text>
        </Pressable>
        <Pressable onPress={question.flow.close} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
          <Text style={styles.navLabel}>{t.spotter.close}</Text>
        </Pressable>
      </View>
      <ScrollView
        ref={question.scrollRef}
        contentContainerStyle={styles.content}
        scrollEnabled={!scrubbing && !tracing}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        onScroll={question.onScroll}
        scrollEventThrottle={32}
        onContentSizeChange={question.onContentSizeChange}
      >
        <MediaStage
          player={player}
          mediaSize={mediaSize}
          phase={state.phase}
          zone={state.zone}
          height={stageHeight}
          revealed={revealed}
          preparingSince={since}
          preparingProgress={preparingProgress ?? null}
          currentTime={currentTime}
          scrubbing={scrubbing}
          onZone={chooseZone}
          onTapPaused={play}
          onTapPlaying={pause}
          onDragChange={setTracing}
          onFirstFrame={() => setFirstFrame(true)}
        />
        {/* Champ touché (clavier ouvert) : un toucher sur la vidéo ferme seulement le clavier — ni lecture, ni tracé
            (comme sur « Entourez la pièce »). */}
        {circled && question.wordsFocused ? (
          <Pressable
            style={[styles.shield, { height: stageHeight }]}
            onPress={() => {
              Keyboard.dismiss();
              question.setWordsFocused(false);
            }}
            accessible={false}
            importantForAccessibility="no"
            testID="native-spot-words-shield"
          />
        ) : null}
        {circled ? (
          <Animated.View style={{ opacity: panel }}>
            <View style={styles.zoneRow}>
              <Pressable onPress={play} style={styles.resume} accessibilityRole="button" accessibilityLabel={t.player.native.resume}>
                <PlayIcon size={14} fill={color.encre} />
                <Text style={styles.link}>{t.player.native.resume}</Text>
              </Pressable>
              <Pressable onPress={() => chooseZone({ ...WHOLE_IMAGE_ZONE })} style={styles.wholeRight} accessibilityRole="button">
                <Text style={styles.link}>{t.targeting.wholeImage}</Text>
              </Pressable>
            </View>
            {frame.status === "failed" ? (
              <Text style={styles.frameFailed} accessibilityLiveRegion="polite">
                {t.player.native.frameFailed}
              </Text>
            ) : null}
            <SpotQuestionLimits question={question} style={styles.limits} />
            {frameReady ? (
              <SpotQuestion key={frameReady.key} question={question} photoShown />
            ) : (
              // L'image se prend (ou a échoué) : le même bloc, à la même place, dès la zone choisie — il se mesure, et la
              // vidéo rétrécit d'un seul mouvement ; « Chercher cette pièce » grisé jusqu'à l'image. La pastille dit
              // l'instant du lecteur (son brouillon n'existe pas encore).
              <>
                <View onLayout={(event) => question.measureAsk("context", event.nativeEvent.layout.height)}>
                  <VideoContextLabel
                    preview={{
                      url: media.context.url,
                      platform: media.context.platform,
                      creatorHandle: media.context.creatorHandle,
                      source: media.context.platform === "tiktok" ? "tiktok_player" : "instagram_player",
                      momentSeconds: momentOfFrame(currentTime),
                    }}
                  />
                </View>
                <SpotQuestion key="pending" question={{ ...question, ask: { ...question.ask, canLaunch: false, frameHint: !isAdjustedCrop(state.zone?.crop ?? null) } }} photoShown={false} />
              </>
            )}
          </Animated.View>
        ) : (
          <>
            <View style={styles.controls}>
              <PlayerControls
                duration={duration}
                currentTime={currentTime}
                playing={playing}
                sound={sound}
                onPlay={play}
                onPause={pause}
                onSeek={seek}
                onSound={toggleSound}
                onSettled={setCurrentTime}
                step={PLAYER_STEP_SECONDS}
                hint={t.player.scrub.hint}
                locked={!revealed}
                onDraggingChange={scrubbingChange}
                seekSpacingMs={SEEK_SPACING_MS}
              />
            </View>
            <View style={styles.captionRow}>
              <Text style={styles.caption} numberOfLines={1}>
                {handle ? t.player.videoBy(platformName, handle) : t.player.frameTitle(platformName)}
              </Text>
              <Pressable onPress={() => void Linking.openURL(media.context.url).catch(() => {})} hitSlop={8} style={styles.openLink} accessibilityRole="link">
                <Text style={styles.link}>{t.player.openIn(platformName)}</Text>
              </Pressable>
            </View>
            {/* En pause seulement ; sa place reste en lecture (rien ne saute). */}
            <View style={[styles.wholeCenter, paused ? null : styles.hidden]} pointerEvents={paused ? "auto" : "none"} accessibilityElementsHidden={!paused} importantForAccessibility={paused ? "auto" : "no-hide-descendants"}>
              <Pressable onPress={() => chooseZone({ ...WHOLE_IMAGE_ZONE })} disabled={!paused} style={styles.wholeButton} accessibilityRole="button">
                <Text style={styles.link}>{t.targeting.wholeImage}</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const noop = () => {};
const NO_PARAMS = {};
const NO_PREVIEW = { source: null };

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  // « ‹ Retour » écrit en toutes lettres : le geste « glisser pour revenir » est coupé sur le lecteur.
  navLabel: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  controls: { marginTop: space.sm },
  captionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: 36, marginTop: 4 },
  caption: { fontSize: font.caption, color: color.acier, flexShrink: 1 },
  openLink: { minHeight: 36, justifyContent: "center" },
  link: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  wholeCenter: { alignItems: "center", marginTop: space.sm },
  wholeButton: { minHeight: sizes.touchTarget, justifyContent: "center" },
  hidden: { opacity: 0 },
  zoneRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: sizes.touchTarget, marginTop: 4 },
  resume: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: sizes.touchTarget, flexShrink: 1 },
  wholeRight: { minHeight: sizes.touchTarget, justifyContent: "center", alignItems: "flex-end", flexShrink: 1 },
  frameFailed: { fontSize: font.caption, lineHeight: 18, color: color.acier, marginTop: space.xs },
  limits: { marginTop: space.sm, marginBottom: 0 },
  shield: { position: "absolute", top: 0, left: space.md, right: space.md },
}));



