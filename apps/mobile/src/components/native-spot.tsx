// Le lecteur de Spotto (build 7, voie B, lots « lecteur » et « photos ») : l'écran unique « regarder et entourer »
// (croquis circuits 1 et 2). La vidéo ou les photos sont montrées par l'app elle-même, depuis des fichiers DÉJÀ sur le
// téléphone (LocalMedia, lib/spot-media.ts) : cet écran n'obtient ni ne télécharge rien. iPhone seulement
// (Platform.OS === "ios") : le site et Android gardent l'écran du build 6 ; rien ne monte cet écran tant que
// NATIVE_VIEWER (lib/player-flags.ts) est éteint, sauf la route d'essai de développement.
//
// 1. Ouverture : la page est déjà là (barre du haut, cadre au format du média, barre de lecture au repos ou bande des
//    photos, ligne du compte) ; l'attente (MediaPreparing) jusqu'à la première image ; la vidéo s'ouvre EN PAUSE à
//    `startAt` (saut exact), son coupé, sans couper la musique d'une autre app ; une publication s'ouvre sur
//    l'élément `startAt.itemIndex`.
// 2. Vidéo — lecture / pause : toucher la vidéo, ou Lecture ; la barre du build 6 (saut exact, mode « glissé » natif :
//    l'image suit le doigt). Le son s'ouvre au premier Lecture. En pause, on entoure DIRECTEMENT sur la vidéo.
// 3. Photos (lot « photos ») : une photo est TOUJOURS entourable (un toucher court ne fait rien) ; on ne change jamais
//    de photo en glissant dessus (ce geste est le tracé) : la bande de vignettes et « ‹ 3 / 8 › », sous la photo, le
//    font (components/photo-strip.tsx), dans la place de la barre (108 pt). Une photo seule : ni bande ni compteur.
//    Publication mêlée : la bande contient tout ; sous elle, la barre pour une vidéo, la rangée pour une photo (la
//    place la plus haute est réservée dès l'ouverture). Changer d'élément efface la zone.
// 4. Entourée : en un seul mouvement (240 ms), le média rétrécit et la barre (ou la bande) cède la place à « Reprendre
//    la vidéo » (ou « ‹ Changer de photo ») · « Utiliser toute l'image », puis au bloc « question » du lot « socle »
//    (pastille du lien, « Plusieurs pièces dans la zone ? », le champ, « Chercher cette pièce » visible sans défiler).
// 5. L'image cherchée est prise sur le téléphone dès qu'une zone est retenue, en arrière-plan : l'image affichée de la
//    vidéo (lib/frame-capture.ts), ou le fichier de la photo affichée réduit comme une photo importée
//    (prepareSharedPhoto). Rien n'est envoyé avant le toucher de « Chercher cette pièce ». Jamais d'image demandée au
//    serveur. « Chercher cette pièce » attend cette image (bouton grisé le temps de la prendre).
// 6. Tout échec qui ne laisse RIEN à montrer (fichier absent, erreur du lecteur, 12 s sans lecture possible, aucun
//    élément lisible) appelle onFailure UNE SEULE fois, sans message à l'écran : c'est l'appelant qui replie sur le
//    lecteur officiel. Dans une publication de plusieurs éléments, un élément illisible montre la plinthe à sa place
//    et l'on passe au suivant.
// Gestes : PanResponder et Animated seulement (barre, couche de tracé) ; la bande est une liste native. Statistiques :
// aucune ici (onReady, onFrame : le lot « branchement » les comptera) ; la recherche envoie les siennes comme
// « Entourez la pièce ».
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Keyboard, Linking, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { useVideoPlayer, type VideoThumbnail } from "expo-video";
import { color, font, size as sizes, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { isAdjustedCrop, type Size } from "@/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, type PieceZone } from "@/lib/piece-trace";
import { PLAYER_STEP_SECONDS } from "@/lib/player-flags";
import { CONTROLS_HEIGHT } from "@/lib/player-state";
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia, type MediaFailure } from "@/lib/spot-media";
import {
  circledHeight,
  controlsHeight,
  fallbackDue,
  frameStillCurrent,
  galleryAspect,
  momentOfFrame,
  noneReadable,
  openFrame,
  pickItem,
  positionText,
  startSeconds,
  stepItem,
  unreadableItems,
  viewerLayout,
  viewerReducer,
  viewerStart,
  type ViewerStartAt,
} from "@/lib/viewer-state";
import { captureFrame, localFileExists, videoPoster } from "@/lib/frame-capture";
import { prepareSharedPhoto } from "@/lib/image-import";
import { discardLocalFile } from "@/lib/video-frames";
import { intoSnapshotFolder } from "@/lib/player-snapshot-files";
import { beginFromPhoto } from "@/lib/spot-flow";
import { clearDraft, getDraft, type SpotDraft } from "@/lib/spot-draft";
import { useSpotQuestion } from "@/lib/use-spot-question";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { ChevronIcon, PlayIcon, PlayerControls, type PlayerSound } from "@/components/player-controls";
import { MediaStage } from "@/components/media-stage";
import { PhotoStepper, PhotoStrip } from "@/components/photo-strip";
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
/** La vignette d'une vidéo dans la bande : petite (bord en pixels). */
const POSTER_EDGE = 160;

export interface NativeSpotProps {
  /** Les fichiers du téléphone (jamais une adresse distante) : une vidéo, une photo, ou une publication de 1 à 20
   * éléments (photos, ou photos et vidéos mêlées), dans l'ordre de la publication. */
  media: LocalMedia;
  /** Où s'ouvrir, en pause : l'élément et l'instant exact (zone effacée). */
  startAt?: ViewerStartAt;
  /** Appelé une seule fois, sans rien afficher : l'appelant replie sur le lecteur officiel. */
  onFailure: (reason: MediaFailure) => void;
  /** Le média est prêt et sa première image peinte : en ms depuis l'apparition de l'écran. */
  onReady?: (ms: number) => void;
  /** L'image cherchée : prise du premier coup, par le secours, ou pas du tout. */
  onFrame?: (result: "ok" | "retried" | "failed") => void;
  /** L'image prise pour la recherche (lot « branchement » : la trace du moment) : l'élément de la publication, et pour
   * un élément vidéo l'instant exact (en s) de l'image prise ; null pour une photo. */
  onShot?: (shot: { itemIndex: number; seconds: number | null }) => void;
  /** Début de l'attente (Date.now()) quand l'appelant a déjà montré « Préparation de la vidéo… » : elle continue. */
  preparingSince?: number;
  /** Son avancement exact quand l'appelant le connaît (1 : le téléchargement est fini) : la ligne reste où elle était,
   * sans repartir de 0. Absent : elle reprend sa dérive au point atteint depuis `preparingSince`. */
  preparingProgress?: number | null;
  /** « ‹ Retour » ; par défaut, l'écran d'avant. */
  onBack?: () => void;
  /** Sous le pli, après la ligne du compte, tant que rien n'est entouré (relecture finale : « Pièces déjà repérées
   * dans cette vidéo », comme sous le lecteur du build 6). */
  belowFold?: ReactNode;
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
  // Les fichiers absents d'emblée (l'iPhone peut vider le cache s'il manque de place) : aucun lisible → repli.
  const missing = useMemo(() => unreadableItems(props.media.items, localFileExists), [props.media]);
  if (!picked.ok || noneReadable(missing, props.media.items.length)) return <Refused reason={picked.ok ? "unreadable" : picked.reason} onFailure={props.onFailure} />;
  return <ViewerSpot {...props} startIndex={picked.index} missing={missing} />;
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
/** L'image prise, quel que soit l'élément : un JPEG du cache, sa taille, l'instant noté (vidéo seule) ou null, et
 * l'instant exact de l'image dans la vidéo (tout élément vidéo, même dans une publication) ou null (photo). */
type Shot = { ok: true; uri: string; width: number; height: number; momentSeconds: number | null; actualTime: number | null; retried: boolean } | { ok: false };

function ViewerSpot({
  media,
  startIndex,
  missing,
  startAt,
  onFailure,
  onReady,
  onFrame,
  onShot,
  preparingSince,
  preparingProgress,
  onBack,
  belowFold,
}: NativeSpotProps & { startIndex: number; missing: ReadonlySet<number> }) {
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

  // ---- L'élément montré (lot « photos ») ----
  const items = media.items;
  const count = items.length;
  const layout = viewerLayout(items);
  const multi = count > 1;
  const [index, setIndex] = useState(startIndex);
  const indexRef = useRef(index);
  indexRef.current = index;
  const item = items[index]!;
  const [unreadable, setUnreadable] = useState<ReadonlySet<number>>(missing);
  const isBad = unreadable.has(index);
  const videoItem = item.kind === "video" && !isBad ? item : null;
  // L'élément d'ouverture garde l'attente de l'appelant ; un autre élément a la sienne, depuis son affichage.
  const [moved, setMoved] = useState(false);
  const itemShownAt = useRef(mountedAt);
  const markUnreadable = useCallback((at: number) => setUnreadable((prev) => (prev.has(at) ? prev : new Set(prev).add(at))), []);

  // Le lecteur : le fichier du téléphone (élément vidéo seulement), en pause, son coupé, sans couper la musique d'une
  // autre app. Une photo : aucun fichier (`null`).
  const player = useVideoPlayer(videoItem ? { uri: videoItem.uri } : null, (created) => {
    created.muted = true;
    created.loop = false;
    created.audioMixingMode = "mixWithOthers";
    created.timeUpdateEventInterval = 0.25;
  });

  const [state, dispatch] = useReducer(viewerReducer, items[startIndex]!.kind, viewerStart);
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  const [duration, setDuration] = useState<number | null>(item.kind === "video" ? item.durationSeconds : null);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState<PlayerSound>("muted");
  const soundTouched = useRef(false);
  const [trackSize, setTrackSize] = useState<Size | null>(null);
  const frameRate = useRef<number | null>(null);
  // Les signaux de la vidéo, notés avec l'index de l'élément : un signal d'un élément quitté ne compte jamais.
  const [readyIndex, setReadyIndex] = useState<number | null>(null);
  const readyIndexRef = useRef<number | null>(null);
  const [firstFrame, setFirstFrame] = useState<number | null>(null);
  const [settled, setSettled] = useState<number | null>(null);
  const startUsed = useRef(false);
  // Les photos décodées (leur taille réelle, en pixels).
  const [photoLoaded, setPhotoLoaded] = useState<ReadonlyMap<number, Size>>(() => new Map());
  const [shownOnce, setShownOnce] = useState(false);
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

  // Plus aucun élément lisible (une vidéo seule illisible, ou toutes les photos) : repli, une seule fois.
  useEffect(() => {
    if (noneReadable(unreadable, count)) failNow("unreadable");
  }, [unreadable, count, failNow]);

  // Vidéo : prête → saut exact à l'instant voulu (élément d'ouverture seulement), en pause ; erreur → élément illisible.
  useEffect(() => {
    if (!videoItem) return;
    const shown = index;
    let readyOnce = false;
    function onReadyToPlay() {
      if (readyOnce || indexRef.current !== shown) return;
      readyOnce = true;
      const known = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : videoItem!.durationSeconds;
      setDuration(known ?? null);
      const track = player.videoTrack;
      frameRate.current = track?.frameRate ?? null;
      if (track && track.size.width > 0 && track.size.height > 0) setTrackSize({ width: track.size.width, height: track.size.height });
      const opening = shown === startIndex && !startUsed.current;
      if (shown === startIndex) startUsed.current = true;
      const start = opening ? startSeconds(startRef.current?.seconds, known ?? null) : 0;
      if (start > 0) player.currentTime = start;
      setCurrentTime(start);
      setTimeout(() => alive.current && setSettled(shown), start > 0 ? START_SEEK_SETTLE_MS : 0);
      readyIndexRef.current = shown;
      setReadyIndex(shown);
      dispatch({ type: "ready" });
    }
    const status = player.addListener("statusChange", ({ status: next }) => {
      if (indexRef.current !== shown) return;
      if (next === "error") markUnreadable(shown);
      else if (next === "readyToPlay") onReadyToPlay();
    });
    const playingSub = player.addListener("playingChange", ({ isPlaying }) => {
      if (indexRef.current !== shown) return;
      setPlaying(isPlaying);
      // Lecture lancée ou arrêtée par le système (app en arrière-plan, fin de la vidéo) : l'écran suit.
      if (!isPlaying && phaseRef.current === "playing") {
        dispatch({ type: "pause" });
        setCurrentTime(player.currentTime);
      }
    });
    const timeSub = player.addListener("timeUpdate", ({ currentTime: now }) => indexRef.current === shown && setCurrentTime(now));
    if (player.status === "readyToPlay") onReadyToPlay();
    else if (player.status === "error") markUnreadable(shown);
    return () => {
      status.remove();
      playingSub.remove();
      timeSub.remove();
    };
    // Une fois par lecteur (un lecteur par élément vidéo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  // L'attente s'efface à la première image peinte (vidéo ; ou peu après « prête », si elle n'est pas signalée), au
  // décodage de la photo d'ouverture ; une photo suivante arrive en fondu, sans attente.
  const videoReady = item.kind === "video" && readyIndex === index;
  const [revealTimeout, setRevealTimeout] = useState<number | null>(null);
  useEffect(() => {
    if (!videoReady) return;
    const shown = index;
    const timer = setTimeout(() => setRevealTimeout(shown), REVEAL_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [videoReady, index]);
  const currentReady = item.kind === "video" ? videoReady : photoLoaded.has(index);
  const revealed =
    isBad || (item.kind === "video" ? videoReady && settled === index && (firstFrame === index || revealTimeout === index) : photoLoaded.has(index) || shownOnce);
  useEffect(() => {
    if (!revealed || isBad || shownOnce) return;
    setShownOnce(true);
    onReady?.(Date.now() - mountedAt);
  }, [revealed, isBad, shownOnce, onReady, mountedAt]);

  // 12 s sans que l'élément montré soit prêt : une vidéo ou une photo seule → repli (« timeout ») ; dans une
  // publication de plusieurs éléments, cet élément devient illisible (plinthe) et l'on peut passer au suivant.
  useEffect(() => {
    if (isBad || currentReady) return;
    const shown = index;
    const left = Math.max(0, MEDIA_READY_TIMEOUT_MS - (Date.now() - itemShownAt.current));
    const timer = setTimeout(() => {
      if (indexRef.current !== shown) return;
      const due = fallbackDue(Date.now() - (shown === startIndex && !moved ? mountedAt : itemShownAt.current), readyIndexRef.current === shown ? "readyToPlay" : "loading");
      if (!due) return;
      if (multi) markUnreadable(shown);
      else failNow(due);
    }, left);
    return () => clearTimeout(timer);
  }, [index, isBad, currentReady, multi, moved, startIndex, mountedAt, markUnreadable, failNow]);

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

  // Les vignettes des vidéos d'une publication mêlée : prises sur le téléphone, une à la fois, une fois le premier
  // élément montré (pour ne pas lui disputer le décodage) ; libérées avec l'écran.
  const [posters, setPosters] = useState<ReadonlyMap<number, VideoThumbnail>>(() => new Map());
  useEffect(() => {
    if (layout !== "mixed" || !shownOnce) return;
    let cancelled = false;
    const made: VideoThumbnail[] = [];
    void (async () => {
      for (let at = 0; at < count; at += 1) {
        const one = items[at]!;
        if (one.kind !== "video" || missing.has(at)) continue;
        const poster = await videoPoster(one.uri, POSTER_EDGE);
        if (!poster) continue;
        if (cancelled) {
          poster.release();
          return;
        }
        made.push(poster);
        setPosters((prev) => new Map(prev).set(at, poster));
      }
    })();
    return () => {
      cancelled = true;
      for (const poster of made) {
        try {
          poster.release();
        } catch {
          // Déjà libérée.
        }
      }
    };
    // Une fois, quand le premier élément est montré.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownOnce]);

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

  /** La photo affichée, réduite au bord SPOTTER_IMAGE_MAX_EDGE comme une photo importée (un nouveau JPEG du cache :
   * le fichier gardé dans « Mes vidéos » n'est jamais envoyé ni effacé). */
  const shootPhoto = useCallback(async (): Promise<Shot> => {
    const known = photoLoaded.get(index) ?? (item.width && item.height ? { width: item.width, height: item.height } : null);
    const prepared = await prepareSharedPhoto(item.uri, known?.width ?? null, known?.height ?? null);
    return prepared.kind === "picked" ? { ok: true, uri: prepared.uri, width: prepared.width, height: prepared.height, momentSeconds: null, actualTime: null, retried: false } : { ok: false };
  }, [photoLoaded, index, item]);

  // Retour sur cet écran (un autre lecteur ouvert par-dessus a pu remplacer le brouillon et effacer son image) : une
  // image qui n'est plus celle du brouillon en cours ne sera pas cherchée ; la zone s'efface, on entoure à nouveau.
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
    // Déjà prise et toujours celle du brouillon en cours : rien à refaire ; sinon une image neuve.
    if (kept.status === "ready" && frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;
    const token = ++captureToken.current;
    setFrame({ status: "capturing" });
    let shot: Shot;
    const shotIndex = indexRef.current;
    if (videoItem) {
      const result = await captureFrame(player, player.currentTime, { localUri: videoItem.uri, duration, frameRate: frameRate.current });
      // L'instant n'est noté que pour une vidéo seule : dans une publication, « 0:03 » ne dirait pas de quel élément.
      shot = result.ok
        ? { ok: true, uri: result.frame.uri, width: result.frame.width, height: result.frame.height, momentSeconds: multi ? null : momentOfFrame(result.frame.actualTime), actualTime: result.frame.actualTime, retried: result.retried }
        : { ok: false };
    } else {
      shot = await shootPhoto();
    }
    // L'image rejoint le dossier effacé à chaque lancement (lib/player-snapshot-files.ts) : app fermée avant
    // « Fermer », elle ne reste pas sur le téléphone. Pas rangée : elle est effacée, et ne sert pas.
    if (shot.ok) {
      const moved = await intoSnapshotFolder(shot.uri);
      shot = moved ? { ...shot, uri: moved } : { ok: false };
    }
    if (token !== captureToken.current || !alive.current) {
      // La vidéo est repartie, l'élément a changé (ou l'écran est parti) : cette image ne sert pas.
      if (shot.ok) discardLocalFile(shot.uri);
      return;
    }
    onFrame?.(shot.ok ? (shot.retried ? "retried" : "ok") : "failed");
    if (!shot.ok) {
      // VoiceOver n'entend pas accessibilityLiveRegion (Android seulement) : l'échec est annoncé, comme « Zone choisie. ».
      if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.player.native.frameFailed);
      return setFrame({ status: "failed" });
    }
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
          momentSeconds: shot.momentSeconds,
        },
        // L'image n'est pas gardée : effacée à « Fermer », au prochain moment, ou quand l'écran part.
        discardImageAfterSearch: true,
      }
    );
    onShot?.({ itemIndex: shotIndex, seconds: shot.actualTime });
    setFrame({ status: "ready", draft, key: token, size: { width: shot.width, height: shot.height } });
  }, [player, videoItem, duration, multi, shootPhoto, onFrame, onShot, media.context]);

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
    if (!videoItem || phaseRef.current === "opening" || phaseRef.current === "failed") return;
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
  }, [videoItem, duration, player, invalidateFrame]);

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

  /** Lot « photos » : un autre élément de la publication. La zone est effacée (revenir ne la rappelle pas) ; une
   * vidéo quittée s'arrête (son lecteur est libéré) ; une nouvelle vidéo s'ouvre en pause, à 0, son coupé. */
  const goTo = useCallback(
    (next: number, announce = false) => {
      const target = Math.min(Math.max(0, next), count - 1);
      if (target === indexRef.current || phaseRef.current === "failed") return;
      Keyboard.dismiss();
      invalidateFrame();
      try {
        if (player.playing) player.pause();
      } catch {
        // Lecteur déjà libéré.
      }
      const kind = items[target]!.kind;
      indexRef.current = target;
      itemShownAt.current = Date.now();
      setMoved(true);
      setIndex(target);
      const nextItem = items[target]!;
      setDuration(nextItem.kind === "video" ? nextItem.durationSeconds : null);
      setCurrentTime(0);
      setPlaying(false);
      setTrackSize(null);
      frameRate.current = null;
      // Une vidéo déjà vue a un nouveau lecteur : ses signaux d'avant ne comptent plus (l'attente et le délai reviennent).
      readyIndexRef.current = null;
      setReadyIndex(null);
      setSettled(null);
      setFirstFrame(null);
      setRevealTimeout(null);
      soundTouched.current = false;
      setSound("muted");
      dispatch({ type: "item", kind });
      if (announce && Platform.OS !== "web") {
        AccessibilityInfo.announceForAccessibility(kind === "video" ? t.player.photos.videoPosition(target + 1, count) : t.carousel.position(target + 1, count));
      }
    },
    [count, items, player, invalidateFrame]
  );

  /** « ‹ Changer de photo » : la zone s'efface, la bande revient. */
  const clearZone = useCallback(() => {
    Keyboard.dismiss();
    invalidateFrame();
    dispatch({ type: "clear" });
  }, [invalidateFrame]);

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
  const loadedSize = photoLoaded.get(index) ?? null;
  const mediaSize: Size | null = item.width && item.height ? { width: item.width, height: item.height } : item.kind === "video" ? trackSize : loadedSize;
  // Plusieurs éléments : le cadre prend le plus haut des formats, et garde sa taille d'une photo à l'autre.
  const frameAspect = multi ? galleryAspect(items) : null;
  const aspect = frameAspect ?? (mediaSize ? mediaSize.width / mediaSize.height : null);
  const open = openFrame(windowWidth - insets.left - insets.right, available, aspect, controlsHeight(layout));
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
  const wholeShown = paused && revealed && !isBad;
  const isPhoto = item.kind === "photo";
  const caption =
    layout === "video"
      ? handle
        ? t.player.videoBy(platformName, handle)
        : t.player.frameTitle(platformName)
      : layout === "photo"
        ? handle
          ? t.player.photos.photoBy(platformName, handle)
          : t.player.photos.photoTitle(platformName)
        : layout === "photos"
          ? handle
            ? t.player.photos.photosBy(platformName, handle)
            : t.player.photos.photosTitle(platformName)
          : handle
            ? t.player.photos.postBy(platformName, handle)
            : t.player.photos.postTitle(platformName);
  // La pastille du lien (« Associée aux photos Instagram · 3 / 8 ») ; une vidéo seule garde la sienne (« · 0:03 »).
  const contextLabel =
    layout === "video"
      ? undefined
      : layout === "photo"
        ? t.player.photos.attachedPhoto(platformName)
        : layout === "photos"
          ? t.player.photos.attachedPhotos(platformName, positionText(index, count))
          : t.player.photos.attachedPost(platformName, positionText(index, count));
  // VoiceOver : dans une publication, une photo est « réglable » (balayer haut/bas = photo suivante/précédente).
  const adjustable = multi && (isPhoto || isBad) && Platform.OS !== "web";
  const zoneValue = !state.zone ? t.crop.none : state.zone.trace ? t.crop.value(Math.round(state.zone.crop.width * 100), Math.round(state.zone.crop.height * 100)) : t.crop.whole;
  const stepLabel = item.kind === "video" ? t.player.photos.videoPosition(index + 1, count) : t.carousel.position(index + 1, count);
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
        <View
          accessible={adjustable}
          accessibilityRole={adjustable ? "adjustable" : undefined}
          accessibilityLabel={adjustable ? stepLabel : undefined}
          accessibilityValue={adjustable ? { text: zoneValue } : undefined}
          accessibilityHint={adjustable ? t.crop.hint(t.targeting.instruction.finger, t.targeting.wholeImage) : undefined}
          accessibilityActions={adjustable ? [{ name: "increment" }, { name: "decrement" }] : undefined}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "increment") goTo(stepItem(index, 1, count), true);
            else if (event.nativeEvent.actionName === "decrement") goTo(stepItem(index, -1, count), true);
          }}
        >
          <MediaStage
            player={player}
            mediaSize={mediaSize}
            phase={state.phase}
            zone={state.zone}
            height={stageHeight}
            revealed={revealed}
            preparingSince={moved ? itemShownAt.current : since}
            preparingProgress={moved ? null : (preparingProgress ?? null)}
            currentTime={currentTime}
            scrubbing={scrubbing}
            onZone={chooseZone}
            // Une photo : un toucher court ne fait rien (le tracé seul compte).
            onTapPaused={videoItem ? play : noop}
            onTapPlaying={pause}
            onDragChange={setTracing}
            onFirstFrame={() => setFirstFrame(indexRef.current)}
            photo={isPhoto && !isBad ? { uri: item.uri } : null}
            onPhotoLoad={(size) => {
              const shown = indexRef.current;
              setPhotoLoaded((prev) => (prev.has(shown) ? prev : new Map(prev).set(shown, size)));
            }}
            onPhotoError={() => markUnreadable(indexRef.current)}
            unreadable={isBad ? item.kind : null}
            preparingKind={isPhoto ? "photos" : "video"}
            boxHeight={multi ? stageHeight : undefined}
          />
        </View>
        {/* Champ touché (clavier ouvert) : un toucher sur le média ferme seulement le clavier — ni lecture, ni tracé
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
              {videoItem ? (
                <Pressable onPress={play} style={styles.resume} accessibilityRole="button" accessibilityLabel={t.player.native.resume}>
                  <PlayIcon size={14} fill={color.encre} />
                  <Text style={styles.link}>{t.player.native.resume}</Text>
                </Pressable>
              ) : multi ? (
                <Pressable onPress={clearZone} style={styles.resume} accessibilityRole="button" accessibilityLabel={t.player.photos.changePhoto}>
                  <ChevronIcon back stroke={color.encre} />
                  <Text style={styles.link}>{t.player.photos.changePhoto}</Text>
                </Pressable>
              ) : (
                <View />
              )}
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
            {frameReady && contextLabel === undefined ? (
              <SpotQuestion key={frameReady.key} question={question} photoShown />
            ) : frameReady ? (
              // Photos : la même pastille, à la même place, avec son texte (« Associée aux photos Instagram · 3 / 8 ») et
              // sa croix (le brouillon existe) ; le bloc dessous, tel quel.
              <>
                <View onLayout={(event) => question.measureAsk("context", event.nativeEvent.layout.height)}>
                  <VideoContextLabel key={frameReady.key} label={contextLabel} />
                </View>
                <SpotQuestion key={frameReady.key} question={question} photoShown={false} />
              </>
            ) : (
              // L'image se prend (ou a échoué) : le même bloc, à la même place, dès la zone choisie — il se mesure, et le
              // média rétrécit d'un seul mouvement ; « Chercher cette pièce » grisé jusqu'à l'image. La pastille dit
              // l'instant du lecteur (son brouillon n'existe pas encore).
              <>
                <View onLayout={(event) => question.measureAsk("context", event.nativeEvent.layout.height)}>
                  <VideoContextLabel
                    label={contextLabel}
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
            {multi ? (
              <View style={styles.controls}>
                <PhotoStrip items={items} index={index} unreadable={unreadable} posters={posters} onSelect={(at) => goTo(at)} onUnreadable={markUnreadable} />
              </View>
            ) : null}
            {videoItem ? (
              <View style={multi ? null : styles.controls}>
                <PlayerControls
                  key={index}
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
            ) : multi ? (
              // Publication mêlée : la place de la barre (108) reste réservée sous la rangée — rien ne saute.
              <View style={layout === "mixed" ? styles.reserved : null}>
                <PhotoStepper index={index} count={count} onStep={(delta) => goTo(stepItem(index, delta, count))} photosOnly={layout === "photos"} />
              </View>
            ) : null}
            <View style={styles.captionRow}>
              <Text style={styles.caption} numberOfLines={1}>
                {caption}
              </Text>
              <Pressable onPress={() => void Linking.openURL(media.context.url).catch(() => {})} hitSlop={8} style={styles.openLink} accessibilityRole="link">
                <Text style={styles.link}>{t.player.openIn(platformName)}</Text>
              </Pressable>
            </View>
            {/* En pause seulement (une photo : toujours) ; sa place reste en lecture (rien ne saute). */}
            <View
              style={[styles.wholeCenter, wholeShown ? null : styles.hidden]}
              pointerEvents={wholeShown ? "auto" : "none"}
              accessibilityElementsHidden={!wholeShown}
              importantForAccessibility={wholeShown ? "auto" : "no-hide-descendants"}
            >
              <Pressable onPress={() => chooseZone({ ...WHOLE_IMAGE_ZONE })} disabled={!wholeShown} style={styles.wholeButton} accessibilityRole="button">
                <Text style={styles.link}>{t.targeting.wholeImage}</Text>
              </Pressable>
            </View>
            {belowFold}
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
  reserved: { height: CONTROLS_HEIGHT },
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
