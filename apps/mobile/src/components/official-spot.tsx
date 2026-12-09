// Build 9, lot « TikTok officiel » (décisions du fondateur du 8 décembre 2026, croquis v3 validés : planche 1 a-f,
// planche 3 a, planche 4) : l'écran « regarder et entourer » autour du lecteur OFFICIEL de TikTok. Il est bâti comme
// components/native-spot.tsx, avec les mêmes pièces (PlayerControls, PhotoStepper, useSpotQuestion / SpotQuestion,
// VideoContextLabel, viewerReducer) ; seul le cadre change (components/official-stage.tsx). iPhone seulement, derrière
// OFFICIAL_TIKTOK_SPOT (lib/player-flags.ts), éteint : rien ne monte cet écran, sauf la route d'essai de développement.
// Le lecteur est chargé chez TikTok par la vue web ; l'app ne télécharge rien.
//
// 1. Ouverture : la page déjà dessinée (barre du haut, cadre 316 × 563 sur un iPhone de 390 × 844, barre au repos,
//    la ligne de l'attribution) ; l'attente (MediaPreparing) pendant que la machine (lib/tiktok-official.ts) amorce le
//    lecteur sous le voile : la vidéo s'ouvre EN PAUSE à l'instant voulu, son coupé ; des photos, musique arrêtée,
//    sur la photo voulue, avec leur nombre quand le lecteur le donne.
// 2. Vidéo : toucher = lecture/pause ; notre barre (sauts espacés, le dernier gagne) et ‹ › ; le son au premier
//    Lecture. Photos : « ‹ 3 / 8 › » (ou « ‹ 3 › » sans total), un toucher court ne fait rien, jamais de glissé.
// 3. En pause : l'image posée (photo du lecteur prise sur le téléphone, lib/player-capture.ts) recouvre exactement le
//    lecteur ; on entoure directement, ou après deux touchers / un pincement (×2, components/zoom-trace.tsx).
//    « Toute l'image » choisit la zone sans la colonne ni l'en-tête de TikTok (lib/official-layout.ts).
// 4. Entourée : l'image posée rétrécit (240 ms) ; « Reprendre la vidéo » (ou « Changer de photo ») · « Utiliser toute
//    l'image », la pastille « Associée à la vidéo TikTok · 0:03 », la question, « Chercher cette pièce » sans défiler.
//    La recherche part comme depuis NativeSpot (beginFromPhoto, source « tiktok_player »).
// 5. Erreurs : 1001 « plus disponible » + « Ouvrir dans TikTok » ; 2001 « ne répond pas » + « Réessayer » ; 3002 :
//    « Touchez Lecture pour lancer la vidéo. » (les commandes de TikTok, nos couches retirées jusqu'à la première
//    lecture) ; image refusée : « L'image n'a pas pu être prise. Réessayez. » + « Faire une capture à la place ». Tout
//    repli final appelle onFallback UNE fois, sans message : l'appelant rend l'écran d'avant.
// 6. Arrière-plan, appel : la vidéo s'arrête ; aucune image n'est prise tant que l'app n'est pas au premier plan et
//    l'écran visible ; au retour, une seule prise.
// Statistiques : player_error (crochet), player_capture, player_zoom ; la recherche envoie les siennes.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, Keyboard, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { color, font, size as sizes, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { track } from "@/lib/analytics";
import { isAdjustedCrop, type Size } from "@/lib/crop-geometry";
import { zoneFromCrop, type PieceZone } from "@/lib/piece-trace";
import { PLAYER_STEP_SECONDS } from "@/lib/player-flags";
import { playerBaseUrl, videoOpenUrl } from "@/lib/player-link";
import { readPlayerConsent } from "@/lib/player-access";
import { snapshotAvailable, snapshotPlayer } from "@/lib/player-snapshot";
import { captureAllowed, createPosedImageKeeper, createSnapshotCapture, stillWantsImage } from "@/lib/player-capture-rules";
import { OFFICIAL_GAP, OFFICIAL_LINE_HEIGHT, officialFrame, photoPositionText, tiktokWholeCrop } from "@/lib/official-layout";
import { TIKTOK_SEEK_SPACING_MS, officialTikTokTarget, type TikTokKind } from "@/lib/tiktok-official";
import { useTikTokOfficial } from "@/lib/use-tiktok-official";
import { CONTROLS_HEIGHT } from "@/lib/player-state";
import { STEPPER_HEIGHT, circledHeight, frameStillCurrent, momentOfFrame, viewerReducer, viewerStart } from "@/lib/viewer-state";
import { discardLocalFile } from "@/lib/video-frames";
import { beginFromPhoto } from "@/lib/spot-flow";
import { clearDraft, getDraft, type SpotDraft } from "@/lib/spot-draft";
import { useSpotQuestion } from "@/lib/use-spot-question";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { ChevronIcon, PlayIcon, PlayerControls } from "@/components/player-controls";
import { PhotoStepper } from "@/components/photo-strip";
import { OfficialStage } from "@/components/official-stage";
import { SpotQuestion, SpotQuestionLimits, SpotQuestionWaiting } from "@/components/spot-question";
import { VideoContextLabel } from "@/components/video-context-label";
import { themedStyles } from "@/theme/themed-styles";

/** Le changement d'état « entourée » : un seul mouvement doux. */
const GLIDE_MS = 240;
const BASE_URL = playerBaseUrl(PUBLIC_WEB_URL);

export interface OfficialSpotProps {
  /** L'identifiant de la publication TikTok (des chiffres seulement). */
  videoId: string;
  /** L'adresse publique de la publication (contexte de la recherche, « Ouvrir dans TikTok »). */
  url: string;
  kind: TikTokKind;
  creatorHandle: string | null;
  /** Où s'ouvrir : l'instant (vidéo) ou la photo (photos). */
  startAt?: { seconds?: number; photoIndex?: number };
  /** Appelé une seule fois, sans rien afficher : l'appelant rend l'écran d'avant. */
  onFallback: () => void;
  /** « ‹ Retour » ; par défaut, l'écran d'avant. */
  onBack?: () => void;
  /** Sous la ligne de l'attribution, tant que rien n'est entouré (les pièces déjà repérées : lot de branchement). */
  belowFold?: ReactNode;
}

/** Appelle `onFallback` une seule fois, quoi qu'il arrive ensuite. */
function useOnce(callback: () => void) {
  const done = useRef(false);
  const latest = useRef(callback);
  latest.current = callback;
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    latest.current();
  }, []);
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

/** L'image posée : un JPEG du cache (dossier vidé à chaque lancement), sa taille, l'arrêt et l'instant où elle a été
 * prise, la photo montrée. */
interface Posed {
  uri: string;
  width: number;
  height: number;
  still: number;
  seconds: number;
  photoIndex: number;
}
type FrameState = { status: "idle" | "capturing" | "failed" } | { status: "ready"; draft: SpotDraft; key: number; size: Size };

/** L'entrée de l'écran « vidéo partagée » (app/(app)/spot/lecteur.tsx, derrière OFFICIAL_TIKTOK_SPOT) : un lien TikTok
 * complet et l'accord déjà donné pour TikTok (le lecteur officiel est chargé chez TikTok) ; sinon, le repli tout de
 * suite (l'écran d'avant demande l'accord, résout un lien court). Le branchement définitif est un lot à venir. */
export function OfficialTikTokEntry({ url, onFallback }: { url: string; onFallback: () => void }) {
  const target = useMemo(() => officialTikTokTarget(url), [url]);
  const fallback = useOnce(onFallback);
  const [consent, setConsent] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void readPlayerConsent().then((value) => active && setConsent(value.tiktok));
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (target === null || consent === false) fallback();
  }, [target, consent, fallback]);
  if (target === null || consent !== true) return <View style={styles.screen} />;
  return <OfficialSpot videoId={target.videoId} url={target.canonicalUrl} kind={target.kind} creatorHandle={target.creatorHandle} onFallback={fallback} />;
}

export function OfficialSpot({ videoId, url, kind, creatorHandle, startAt, onFallback, onBack, belowFold }: OfficialSpotProps) {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const mountedAt = useRef(Date.now()).current;
  const fallback = useOnce(onFallback);
  const platformName = t.spotter.platformName.tiktok;
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    []
  );

  const hook = useTikTokOfficial({
    videoId,
    kind,
    startAt: startAt?.seconds,
    photoIndex: startAt?.photoIndex,
    // Le titre de la page suit le lien (pas la machine) : la page ne se recharge pas quand des photos se révèlent.
    title: kind === "photos" ? t.player.photos.photosTitle(platformName) : t.player.frameTitle(platformName),
    onFallback: fallback,
  });
  const tk = hook.state;
  const tkRef = useRef(tk);
  tkRef.current = tk;
  // La sorte vient de la machine : un lien « /video/ » qui mène à des photos (premier onImageChange, sous le voile)
  // devient des photos ici aussi (cadre, « ‹ 3 / 8 › », toucher, contexte de la recherche).
  const isPhotos = tk.kind === "photos";

  const [state, dispatch] = useReducer(viewerReducer, kind === "photos" ? "photo" : "video", viewerStart);
  useEffect(() => {
    if (tk.kind === "photos" && kind === "video") dispatch({ type: "item", kind: "photo" });
  }, [tk.kind, kind]);
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  const [scrubbing, setScrubbing] = useState(false);
  const [tracing, setTracing] = useState(false);
  const [zoomResetKey, setZoomResetKey] = useState(0);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  // Le repli 3002 : nos couches se retirent, le doigt touche le bouton Lecture de TikTok ; le voile ne le cache pas.
  const revealed = hook.revealed || !hook.layersShown;

  // ---- L'image posée ----
  const keeper = useMemo(() => createPosedImageKeeper(discardLocalFile), []);
  const capturer = useMemo(() => createSnapshotCapture({ available: snapshotAvailable, snapshot: snapshotPlayer }), []);
  const [posed, setPosed] = useState<Posed | null>(null);
  const posedRef = useRef<Posed | null>(null);
  const captureToken = useRef(0);
  const inflight = useRef<Promise<Posed | null> | null>(null);
  const [captureFailed, setCaptureFailed] = useState(false);
  // L'arrêt pendant lequel l'image a été jetée : pas de prise avant l'arrêt suivant (rien avant le premier arrêt).
  const droppedStill = useRef<number | null>(tk.still);

  /** L'image posée ne vaut plus (lecture, saut, autre photo) : effacée, et toute prise en cours ne sert plus. */
  const dropPosed = useCallback(() => {
    droppedStill.current = tkRef.current.still;
    captureToken.current += 1;
    inflight.current = null;
    keeper.clear();
    if (posedRef.current) {
      posedRef.current = null;
      setPosed(null);
    }
    setCaptureFailed(false);
  }, [keeper]);

  /** Une prise (une seule à la fois) : seulement l'app au premier plan et l'écran visible. */
  const captureNow = useCallback((): Promise<Posed | null> => {
    if (inflight.current) return inflight.current;
    const tag = hook.frameRef.current ? findNodeHandle(hook.frameRef.current) : null;
    if (tag === null || !captureAllowed({ appState: AppState.currentState, focused: focusedRef.current })) return Promise.resolve(null);
    const token = ++captureToken.current;
    const at = tkRef.current;
    const holder: { task: Promise<Posed | null> | null } = { task: null };
    holder.task = (async () => {
      const result = await capturer.capture({ viewTag: tag, platform: "tiktok" });
      if (inflight.current === holder.task) inflight.current = null;
      track("player_capture", { link_platform: "tiktok", method: capturer.method, outcome: result.ok ? "ok" : result.reason === "unavailable" ? "failed" : result.reason });
      if (token !== captureToken.current || !alive.current) {
        // La vidéo est repartie, la photo a changé (ou l'écran est parti) : cette image ne sert pas.
        if (result.ok) discardLocalFile(result.uri);
        return null;
      }
      if (!result.ok) {
        setCaptureFailed(true);
        return null;
      }
      keeper.pose(result.uri);
      const next: Posed = { uri: result.uri, width: result.width, height: result.height, still: at.still, seconds: at.currentTime, photoIndex: at.photoIndex };
      posedRef.current = next;
      setPosed(next);
      setCaptureFailed(false);
      return next;
    })();
    inflight.current = holder.task;
    return holder.task;
  }, [capturer, keeper, hook.frameRef]);

  // À chaque arrêt confirmé (prête, pause, fin d'un glissé, photo montrée), une prise ; au retour au premier plan, une
  // seule, si l'arrêt n'a pas encore son image. Jamais avant l'arrêt confirmé : au lâcher de la barre ou à la pause,
  // l'image peinte est encore l'ancienne (le dernier saut peut attendre son tour).
  useEffect(() => {
    if (!hook.revealed || tk.playing || state.phase !== "paused" || scrubbing || !appActive || !focused) return;
    if (!stillWantsImage({ still: tk.still, posedStill: posedRef.current?.still ?? null, droppedStill: droppedStill.current })) return;
    void captureNow();
  }, [tk.still, tk.playing, hook.revealed, state.phase, scrubbing, appActive, focused, captureNow]);

  // L'écran part : l'image posée non cherchée est effacée ; l'image de la recherche (si le brouillon en cours est le
  // nôtre) part avec le brouillon.
  const ownImages = useRef(new Set<string>());
  useEffect(
    () => () => {
      keeper.clear();
      const uri = getDraft()?.localImageUri;
      if (uri && ownImages.current.has(uri)) clearDraft();
    },
    [keeper]
  );

  // ---- L'état de l'écran suit le lecteur ----
  useEffect(() => {
    if (revealed && phaseRef.current === "opening") dispatch({ type: "ready" });
  }, [revealed]);
  useEffect(() => {
    if (tk.playing && (phaseRef.current === "paused" || phaseRef.current === "circled")) {
      // La vidéo joue (après le repli 3002, le toucher du membre sur le bouton de TikTok) : plus d'image posée.
      dropPosed();
      dispatch({ type: "play" });
    } else if (!tk.playing && phaseRef.current === "playing") {
      // Arrêtée par le lecteur lui-même (appel, fin de la vidéo) : l'écran suit.
      dispatch({ type: "pause" });
    }
  }, [tk.playing, dropPosed]);

  // Arrière-plan, appel, Centre de contrôle : la vidéo s'arrête où elle est (aucune prise tant que l'app n'est pas
  // revenue au premier plan).
  const pauseRef = useRef(hook.pause);
  pauseRef.current = hook.pause;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      setAppActive(next === "active");
      if (next !== "active") pauseRef.current();
    });
    return () => subscription.remove();
  }, []);
  // Écran recouvert (résultats, « Fermer ») : la vidéo s'arrête.
  useFocusEffect(useCallback(() => () => pauseRef.current(), []));

  // ---- L'image cherchée (le brouillon de la recherche) ----
  const [frame, setFrame] = useState<FrameState>({ status: "idle" });
  const frameRef = useRef<FrameState>(frame);
  frameRef.current = frame;
  const frameToken = useRef(0);
  const invalidateFrame = useCallback(() => {
    frameToken.current += 1;
    if (frameRef.current.status !== "idle") setFrame({ status: "idle" });
  }, []);

  // Retour sur cet écran : une image qui n'est plus celle du brouillon en cours ne sera pas cherchée (on entoure à nouveau).
  useFocusEffect(
    useCallback(() => {
      const kept = frameRef.current;
      if (kept.status !== "ready" || frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;
      invalidateFrame();
      dispatch({ type: "clear" });
    }, [invalidateFrame])
  );

  const ensureFrame = useCallback(async () => {
    const kept = frameRef.current;
    if (kept.status === "capturing") return;
    if (kept.status === "ready" && frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;
    const token = ++frameToken.current;
    let shot = posedRef.current;
    if (!shot) {
      setFrame({ status: "capturing" });
      shot = await captureNow();
    }
    if (token !== frameToken.current || !alive.current) return;
    if (!shot) {
      // VoiceOver n'entend pas accessibilityLiveRegion (Android seulement) : l'échec est annoncé.
      if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.player.native.frameFailed);
      return setFrame({ status: "failed" });
    }
    // L'image passe au brouillon de la recherche : c'est lui qui l'efface (« Fermer », brouillon suivant).
    keeper.searched(shot.uri);
    ownImages.current.add(shot.uri);
    const draft = beginFromPhoto(
      shot.uri,
      { width: shot.width, height: shot.height },
      {
        video: { url, platform: "tiktok", creatorHandle, source: "tiktok_player", momentSeconds: isPhotos ? null : momentOfFrame(shot.seconds) },
        discardImageAfterSearch: true,
      }
    );
    setFrame({ status: "ready", draft, key: token, size: { width: shot.width, height: shot.height } });
  }, [captureNow, keeper, url, creatorHandle, isPhotos]);

  // ---- Les gestes ----
  const play = useCallback(() => {
    if (isPhotos || !hook.revealed || phaseRef.current === "opening" || phaseRef.current === "failed") return;
    Keyboard.dismiss();
    invalidateFrame();
    dropPosed();
    setZoomResetKey((value) => value + 1);
    dispatch({ type: "play" });
    hook.play();
  }, [isPhotos, hook, invalidateFrame, dropPosed]);

  const pause = useCallback(() => {
    hook.pause();
    dispatch({ type: "pause" });
  }, [hook]);

  const seek = useCallback(
    (seconds: number) => {
      invalidateFrame();
      // Toujours : même sans image posée (prise refusée), ce saut n'est pas encore peint.
      dropPosed();
      dispatch({ type: "seek" });
      hook.seek(seconds);
    },
    [hook, invalidateFrame, dropPosed]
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

  /** « Toute l'image » : la zone sans la colonne ni l'en-tête que TikTok dessine sur l'image (à l'échelle du lecteur). */
  const chooseWhole = useCallback(() => chooseZone(zoneFromCrop(tiktokWholeCrop(hook.scale))), [chooseZone, hook.scale]);

  /** Photos : une autre photo (la zone s'efface, l'image posée aussi). */
  const goTo = useCallback(
    (next: number) => {
      const current = tkRef.current;
      if (current.phase !== "ready" || current.pendingPhoto !== null || next < 0 || next === current.photoIndex) return;
      if (current.photoCount !== null ? next >= current.photoCount : next > current.photoIndex && !hook.canGoForward) return;
      Keyboard.dismiss();
      invalidateFrame();
      dropPosed();
      setZoomResetKey((value) => value + 1);
      dispatch({ type: "item", kind: "photo" });
      hook.goToPhoto(next);
      if (Platform.OS !== "web") {
        AccessibilityInfo.announceForAccessibility(current.photoCount !== null ? t.player.official.photoPosition(next + 1, current.photoCount) : t.player.official.photoPositionUnknown(next + 1));
      }
    },
    [hook, invalidateFrame, dropPosed]
  );

  /** « ‹ Changer de photo » : la zone s'efface, la rangée revient. */
  const clearZone = useCallback(() => {
    Keyboard.dismiss();
    invalidateFrame();
    dispatch({ type: "clear" });
  }, [invalidateFrame]);

  // Les messages de TikTok (repli 3002, publication introuvable, serveurs) : VoiceOver les entend.
  const notice = tk.phase === "tapPlay" ? t.player.official.tapPlay : tk.phase === "gone" ? t.player.official.gone : tk.phase === "busy" ? t.player.official.busy : null;
  useEffect(() => {
    if (notice && Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  // ---- Le bloc « question » : il ne connaît la zone qu'une fois l'image prise ----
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
  const open = officialFrame(windowWidth - insets.left - insets.right, available, tk.kind);
  const circled = state.phase === "circled";
  // Seule l'image posée rétrécit (la vue web ne change jamais de taille) : sans elle, le cadre garde sa place.
  const shrink = circled && posed !== null;
  const target = shrink ? circledHeight({ questionPhotoHeight: question.photoHeight, openHeight: open.height, available }) : open.height;
  const stageHeight = useGlide(target, reduceMotion);

  // Le bas d'écran « entourée » apparaît en fondu (les fondus restent sous « Réduire les animations »).
  const panel = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!circled) return panel.setValue(0);
    Animated.timing(panel, { toValue: 1, duration: GLIDE_MS, useNativeDriver: true }).start();
  }, [circled, panel]);

  // La recherche est partie : l'attente prend tout l'écran (le bloc « question » la rend), en CALQUE par-dessus. L'écran
  // reste monté dessous, avec la vue web de TikTok, pendant l'attente et les résultats (plan 2.3, « Retour des
  // résultats ») : au retour, la vidéo est toujours en pause au moment spotté ; aucun rechargement chez TikTok.
  const working = question.flow.phase.kind === "working";
  // Le champ reste monté sous l'attente : le clavier ne doit pas rester ouvert par-dessus elle.
  useEffect(() => {
    if (working) Keyboard.dismiss();
  }, [working]);

  const openUrl = videoOpenUrl(url, "tiktok", null);
  const openInTikTok = () => {
    if (openUrl) void Linking.openURL(openUrl).catch(() => {});
  };
  const paused = state.phase === "paused";
  const wholeShown = paused && hook.revealed && hook.layersShown;
  const caption = isPhotos
    ? creatorHandle
      ? t.player.photos.photosBy(platformName, creatorHandle)
      : t.player.photos.photosTitle(platformName)
    : creatorHandle
      ? t.player.videoBy(platformName, creatorHandle)
      : t.player.frameTitle(platformName);
  const position = photoPositionText(tk.photoIndex, tk.photoCount);
  const contextLabel = isPhotos ? t.player.photos.attachedPhotos(platformName, position) : undefined;
  const zoomEnabled = paused && hook.revealed && hook.layersShown && posed !== null && !scrubbing;
  // VoiceOver : des photos sont « réglables » (balayer haut/bas = photo suivante/précédente).
  const adjustable = isPhotos && hook.revealed && Platform.OS !== "web";
  const zoneValue = !state.zone ? t.crop.none : state.zone.trace ? t.crop.value(Math.round(state.zone.crop.width * 100), Math.round(state.zone.crop.height * 100)) : t.crop.whole;
  const stepLabel = tk.photoCount !== null ? t.player.official.photoPosition(tk.photoIndex + 1, tk.photoCount) : t.player.official.photoPositionUnknown(tk.photoIndex + 1);
  const terminal = tk.phase === "gone" || tk.phase === "busy";

  return (
    <View style={styles.root}>
      <SafeAreaView
        style={styles.screen}
        pointerEvents={working ? "none" : "auto"}
        accessibilityElementsHidden={working}
        importantForAccessibility={working ? "no-hide-descendants" : "auto"}
      >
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
          <View
            accessible={adjustable}
            accessibilityRole={adjustable ? "adjustable" : undefined}
            accessibilityLabel={adjustable ? stepLabel : undefined}
            accessibilityValue={adjustable ? { text: zoneValue } : undefined}
            accessibilityHint={adjustable ? t.crop.hint(t.targeting.instruction.finger, t.targeting.wholeImage) : undefined}
            accessibilityActions={adjustable ? [{ name: "increment" }, { name: "decrement" }] : undefined}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "increment") goTo(tk.photoIndex + 1);
              else if (event.nativeEvent.actionName === "decrement") goTo(tk.photoIndex - 1);
            }}
          >
            <OfficialStage
              frame={open}
              height={stageHeight}
              html={hook.html ?? ""}
              baseUrl={BASE_URL}
              generation={hook.generation}
              webRef={hook.webRef}
              frameRef={hook.frameRef}
              onMessage={hook.onMessage}
              onLeave={noop}
              onLoadFailure={hook.onLoadFailure}
              onCrash={hook.onCrash}
              phase={state.phase}
              zone={state.zone}
              revealed={revealed}
              layersShown={hook.layersShown}
              posed={posed}
              preparingSince={mountedAt}
              preparingKind={isPhotos ? "photos" : "video"}
              currentTime={tk.currentTime}
              isPhoto={isPhotos}
              scrubbing={scrubbing}
              zoomEnabled={zoomEnabled}
              zoomResetKey={zoomResetKey}
              onZone={chooseZone}
              // Une photo : un toucher court ne fait rien (le tracé seul compte, deux touchers agrandissent).
              onTapPaused={isPhotos ? noop : play}
              onTapPlaying={pause}
              onDragChange={setTracing}
              onZoom={(gesture) => track("player_zoom", { gesture })}
            />
          </View>
          {/* Champ touché (clavier ouvert) : un toucher sur l'image ferme seulement le clavier. */}
          {circled && question.wordsFocused ? (
            <Pressable
              style={[styles.shield, { height: stageHeight }]}
              onPress={() => {
                Keyboard.dismiss();
                question.setWordsFocused(false);
              }}
              accessible={false}
              importantForAccessibility="no"
              testID="official-spot-words-shield"
            />
          ) : null}
          {circled ? (
            <Animated.View style={{ opacity: panel }}>
              <View style={styles.zoneRow}>
                {isPhotos ? (
                  <Pressable onPress={clearZone} style={styles.resume} accessibilityRole="button" accessibilityLabel={t.player.photos.changePhoto}>
                    <ChevronIcon back stroke={color.encre} />
                    <Text style={styles.link}>{t.player.photos.changePhoto}</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={play} style={styles.resume} accessibilityRole="button" accessibilityLabel={t.player.native.resume}>
                    <PlayIcon size={14} fill={color.encre} />
                    <Text style={styles.link}>{t.player.native.resume}</Text>
                  </Pressable>
                )}
                <Pressable onPress={chooseWhole} style={styles.wholeRight} accessibilityRole="button">
                  <Text style={styles.link}>{t.targeting.wholeImage}</Text>
                </Pressable>
              </View>
              {frame.status === "failed" ? (
                <View style={styles.failedBlock}>
                  <Text style={styles.frameFailed} accessibilityLiveRegion="polite">
                    {t.player.native.frameFailed}
                  </Text>
                  <Pressable onPress={fallback} style={styles.inlineAction} accessibilityRole="button">
                    <Text style={styles.link}>{t.player.official.screenshotInstead}</Text>
                  </Pressable>
                </View>
              ) : null}
              <SpotQuestionLimits question={question} style={styles.limits} />
              {frameReady && contextLabel === undefined ? (
                <SpotQuestion key={frameReady.key} question={question} photoShown />
              ) : frameReady ? (
                <>
                  <View onLayout={(event) => question.measureAsk("context", event.nativeEvent.layout.height)}>
                    <VideoContextLabel key={frameReady.key} label={contextLabel} />
                  </View>
                  <SpotQuestion key={frameReady.key} question={question} photoShown={false} />
                </>
              ) : (
                // L'image se prend (ou a échoué) : le même bloc, à la même place, « Chercher cette pièce » grisé.
                <>
                  <View onLayout={(event) => question.measureAsk("context", event.nativeEvent.layout.height)}>
                    <VideoContextLabel
                      label={contextLabel}
                      preview={{ url, platform: "tiktok", creatorHandle, source: "tiktok_player", momentSeconds: isPhotos ? null : momentOfFrame(tk.currentTime) }}
                    />
                  </View>
                  <SpotQuestion key="pending" question={{ ...question, ask: { ...question.ask, canLaunch: false, frameHint: !isAdjustedCrop(state.zone?.crop ?? null) } }} photoShown={false} />
                </>
              )}
            </Animated.View>
          ) : (
            <>
              {terminal || tk.phase === "tapPlay" ? (
                // À la place de la barre, à la même hauteur (rien ne saute) : le message de TikTok et son action.
                <View style={[styles.noticeBlock, { minHeight: isPhotos ? STEPPER_HEIGHT : CONTROLS_HEIGHT }]} accessibilityLiveRegion="polite">
                  <Text style={styles.noticeText}>{notice}</Text>
                  {tk.phase === "gone" && openUrl ? (
                    <Pressable onPress={openInTikTok} style={styles.inlineAction} accessibilityRole="link">
                      <Text style={styles.link}>{t.player.openIn(platformName)}</Text>
                    </Pressable>
                  ) : null}
                  {tk.phase === "busy" ? (
                    <Pressable onPress={hook.retry} style={styles.inlineAction} accessibilityRole="button">
                      <Text style={styles.link}>{t.videoLink.retry}</Text>
                    </Pressable>
                  ) : null}
                  {terminal ? (
                    <Pressable onPress={fallback} style={styles.inlineAction} accessibilityRole="button">
                      <Text style={styles.link}>{t.player.official.screenshotInstead}</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : isPhotos ? (
                <View style={styles.controls}>
                  <PhotoStepper index={tk.photoIndex} count={tk.photoCount} onStep={(delta) => goTo(tk.photoIndex + delta)} photosOnly forwardDisabled={!hook.canGoForward} />
                </View>
              ) : (
                <View style={styles.controls}>
                  <PlayerControls
                    duration={tk.duration}
                    currentTime={tk.currentTime}
                    playing={tk.playing}
                    sound={tk.muted ? "muted" : "on"}
                    onPlay={play}
                    onPause={pause}
                    onSeek={seek}
                    onSound={hook.toggleSound}
                    onSettled={hook.settle}
                    step={PLAYER_STEP_SECONDS}
                    hint={t.player.scrub.hint}
                    locked={!hook.revealed}
                    onDraggingChange={setScrubbing}
                    seekSpacingMs={TIKTOK_SEEK_SPACING_MS}
                  />
                </View>
              )}
              {/* La ligne de 44 pt : l'attribution (le compte, « Ouvrir dans TikTok ») et « Toute l'image », en pause
                  seulement (sa place reste en lecture : rien ne saute). */}
              <View style={styles.line}>
                <View style={styles.attribution}>
                  <Text style={styles.caption} numberOfLines={1}>
                    {caption}
                  </Text>
                  {openUrl ? (
                    <Pressable onPress={openInTikTok} hitSlop={HIT_SLOP} style={styles.openLink} accessibilityRole="link" accessibilityLabel={t.player.openIn(platformName)}>
                      <Text style={styles.link} numberOfLines={1}>
                        {t.player.openIn(platformName)}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <View
                  style={[styles.wholeSlot, wholeShown ? null : styles.hidden]}
                  pointerEvents={wholeShown ? "auto" : "none"}
                  accessibilityElementsHidden={!wholeShown}
                  importantForAccessibility={wholeShown ? "auto" : "no-hide-descendants"}
                >
                  <Pressable onPress={chooseWhole} disabled={!wholeShown} style={styles.wholeButton} accessibilityRole="button" accessibilityLabel={t.targeting.wholeImage}>
                    <Text style={styles.link}>{t.player.official.wholeImageShort}</Text>
                  </Pressable>
                </View>
              </View>
              {/* L'image de cet arrêt n'a pas pu être prise (noire, floue) : on peut encore entourer (une nouvelle prise
                  part alors), ou passer par une capture d'écran. Sous la ligne : rien au-dessus ne bouge. */}
              {captureFailed && paused && hook.revealed ? (
                <View style={styles.failedBlock}>
                  <Text style={styles.frameFailed} accessibilityLiveRegion="polite">
                    {t.player.native.frameFailed}
                  </Text>
                  <Pressable onPress={fallback} style={styles.inlineAction} accessibilityRole="button">
                    <Text style={styles.link}>{t.player.official.screenshotInstead}</Text>
                  </Pressable>
                </View>
              ) : null}
              {belowFold}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
      {working ? (
        <View style={StyleSheet.absoluteFill}>
          <SpotQuestionWaiting question={question} />
        </View>
      ) : null}
    </View>
  );
}

const noop = () => {};
const NO_PARAMS = {};
const NO_PREVIEW = { source: null };
const HIT_SLOP = { top: 6, bottom: 10, left: 8, right: 8 };

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: color.porcelaine },
  screen: { flex: 1, backgroundColor: color.porcelaine },
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  // « ‹ Retour » écrit en toutes lettres : le geste « glisser pour revenir » est coupé sur le lecteur.
  navLabel: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  controls: { marginTop: OFFICIAL_GAP },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: OFFICIAL_LINE_HEIGHT },
  attribution: { flexShrink: 1, minWidth: 0 },
  caption: { fontSize: font.caption, lineHeight: 18, color: color.acier },
  openLink: { alignSelf: "flex-start" },
  link: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  wholeSlot: { flexShrink: 0 },
  wholeButton: { minHeight: sizes.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  hidden: { opacity: 0 },
  zoneRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: sizes.touchTarget, marginTop: 4 },
  resume: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: sizes.touchTarget, flexShrink: 1 },
  wholeRight: { minHeight: sizes.touchTarget, justifyContent: "center", alignItems: "flex-end", flexShrink: 1 },
  failedBlock: { marginTop: space.xs },
  frameFailed: { fontSize: font.caption, lineHeight: 18, color: color.acier },
  inlineAction: { minHeight: sizes.touchTarget, justifyContent: "center", alignSelf: "flex-start" },
  noticeBlock: { marginTop: OFFICIAL_GAP, justifyContent: "center" },
  noticeText: { fontSize: font.caption, lineHeight: 18, color: color.acier },
  limits: { marginTop: space.sm, marginBottom: 0 },
  shield: { position: "absolute", top: 0, left: space.md, right: space.md },
}));
