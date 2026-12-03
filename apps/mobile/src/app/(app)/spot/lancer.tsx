import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { VIDEO_AI, type CropRect } from "@monapp/shared-types";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { containsLink } from "@/lib/link-detection";
import { closeSpotter } from "@/lib/spot-navigation";
import { isAdjustedCrop, zoneLooksWide, type Size } from "@/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, zoneFromCrop, zoneReady, type PieceZone } from "@/lib/piece-trace";
import { draftImageUri, getDraft, leaveLaunchScreen, updateDraft, type SpotDraft } from "@/lib/spot-draft";
import { getSpotVideo, holdSpotVideo, importSpotVideo, letGoSpotVideo, videoImportMessage } from "@/lib/spot-video";
import { blocksLaunch } from "@/lib/search-limits";
import { SPOT_WORDS_FIELD, SPOT_WORDS_WHEN_WIDE } from "@/lib/spot-flags";
import { photoFrameHeight, photoLevel, photoWordsMode, photoWordsNoteShown, SMALL_SCREEN_EXTRA, SMALL_SCREEN_HEIGHT, type PhotoWordsMode } from "@/lib/words-outcome";
import { useSearchLimits } from "@/lib/use-search-limits";
import { useNamedPieceAi } from "@/lib/use-named-piece-ai";
import { namedPieceAiAsked, namedPieceConsentShown } from "@/lib/named-piece-ai";
import { useSpotLaunch, type LaunchPhase } from "@/lib/use-spot-launch";
import { clampTime, formatClock, type FramePreview, type OpenedVideo } from "@/lib/video-timeline";
import { AskView, ConsentView, FallbackView, LaunchPreview, PhotoFrame, type Action, type AskProps } from "@/components/spot-launch-views";
import { SpotWaitingScreen } from "@/components/spot-waiting";
import { CancelledNote, SearchRecoveryView } from "@/components/search-recovery";
import { SearchLimitsNotice } from "@/components/search-limits-notice";
import { VideoContextLabel } from "@/components/video-context-label";
import { themedStyles } from "@/theme/themed-styles";

const PREVIEW_EDGE = 900;
const SLOW_VIDEO_MS = 45_000;
const SLOW_PHOTO_MS = 20_000;

interface Media {
  source: "video" | "photo";
  video: OpenedVideo | null;
  draft: SpotDraft | null;
}

function initialMedia(source: string | undefined): Media {
  return source === "photo" ? { source: "photo", video: null, draft: getDraft() } : { source: "video", video: getSpotVideo(), draft: null };
}

/** Photo dont la zone est déjà connue (moment d'une vidéo, entouré sur
 * l'écran des moments ; retour sur cet écran après une recherche annulée) :
 * elle est retracée, modifiable. Sinon, rien tant que la personne n'a pas
 * entouré la pièce. */
function initialZone(media: Media): PieceZone | null {
  const crop = media.source === "photo" ? (media.draft?.crop ?? null) : null;
  if (!crop) return null;
  return isWholeImage(crop) ? { ...WHOLE_IMAGE_ZONE } : zoneFromCrop(crop);
}

const isWholeImage = (crop: CropRect) => crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;

/** Mots de départ : ceux de l'adresse (mots tapés sur l'accueil), sinon,
 * pour une photo, ceux du brouillon — la description d'un lien vidéo
 * analysé (video-link-run.ts), gardée hors de l'adresse. Sans eux, le
 * lancement automatique les effacerait du brouillon (launchPhoto).
 * Retours du build 4 : photo sans champ des mots (SPOT_WORDS_FIELD faux),
 * aucun mot — ni de l'adresse ni du brouillon — puisque la personne ne les
 * voit pas : rien ne part avec la recherche. Sauf les mots d'un lien
 * analysé par l'IA (textSearchIfNoPrice) : tapés ou choisis dans le
 * lecteur, jamais dans ce champ, ils trient les propositions et servent à
 * la recherche Shopping « lien vidéo sans prix », comme au build 4.
 * Lot 7A (SPOT_WORDS_WHEN_WIDE) : les mots du brouillon reviennent (retour
 * après une recherche annulée) — des mots tapés gardent le champ affiché
 * (photoWordsMode) : ils sont toujours visibles, jamais envoyés en cachette. */
function initialQuery(param: string | string[] | undefined, media: Media): string {
  if (media.source === "photo" && !SPOT_WORDS_FIELD && !SPOT_WORDS_WHEN_WIDE && media.draft?.textSearchIfNoPrice !== true) return "";
  if (typeof param === "string") return param;
  return media.source === "photo" ? (media.draft?.words ?? "") : "";
}

/** Aperçu : une image du milieu de la vidéo, ou la photo elle-même. */
function useLaunchPreview({ video, draft }: Media) {
  const [state, setState] = useState<{ source: FramePreview | null; failed: boolean }>({ source: null, failed: false });
  useEffect(() => {
    if (!video) {
      setState({ source: draft?.localImageUri ? { uri: draft.localImageUri } : null, failed: !draft?.localImageUri });
      return;
    }
    let cancelled = false;
    setState({ source: null, failed: false });
    // Une vignette « de frise » : gardée jusqu'à la libération de la vidéo (sur le
    // site, les grandes images du curseur sont oubliées au fil des déplacements).
    video
      .filmstrip([clampTime(video.durationMs / 2, video.durationMs)], PREVIEW_EDGE)
      .then(([source]) => !cancelled && setState({ source: source ?? null, failed: !source }))
      .catch(() => !cancelled && setState({ source: null, failed: true }));
    return () => {
      cancelled = true;
    };
  }, [video, draft]);
  return state;
}

/** La consigne sous le titre : sa hauteur au-delà de ce que PHOTO_FIXED_HEIGHT compte déjà (une ligne de 18 ; deux sur
 * petit écran, SMALL_SCREEN_EXTRA). */
function captionExtra(measured: number, available: number): number {
  return Math.max(0, measured - CAPTION_LINE - (available < SMALL_SCREEN_HEIGHT ? SMALL_SCREEN_EXTRA : 0));
}
const CAPTION_LINE = 18;

/** Vue de chaque état, hors attente (plein écran). Le choix manuel n'apparaît
 * qu'en repli : pièce non repérée ou panne. */
/** Le changement de taille de la photo quand la note apparaît : un seul mouvement doux (lot 7A, correction du tour 1). */
const PHOTO_RESIZE_MS = 240;

/** La hauteur affichée de la photo : suit `target` aussitôt (premier affichage, fenêtre qui change, mesures), sauf
 * quand `smoothKey` change (le champ apparaît) : alors UN mouvement doux (Animated), jamais un saut. Mouvements
 * réduits demandés : aussitôt. */
function useSmoothHeight(target: number, smoothKey: string): number {
  const [shown, setShown] = useState(target);
  const value = useRef(new Animated.Value(target)).current;
  const lastKey = useRef(smoothKey);
  const reduceMotion = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => (reduceMotion.current = enabled))
      .catch(() => undefined);
    const id = value.addListener(({ value: next }) => setShown(Math.round(next)));
    return () => value.removeListener(id);
  }, [value]);
  useEffect(() => {
    const smooth = lastKey.current !== smoothKey && !reduceMotion.current;
    lastKey.current = smoothKey;
    value.stopAnimation();
    if (!smooth) {
      value.setValue(target);
      setShown(target);
      return;
    }
    Animated.timing(value, { toValue: target, duration: PHOTO_RESIZE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [target, smoothKey, value]);
  return shown;
}


function PhaseContent({ phase, flow, ask }: { phase: LaunchPhase; flow: ReturnType<typeof useSpotLaunch>; ask: AskProps }) {
  const router = useRouter();
  const manual: Action = { label: t.videoAuto.chooseMyself, onPress: flow.chooseMyself };
  switch (phase.kind) {
    case "ask":
    case "working":
      return (
        <>
          {phase.kind === "ask" && phase.cancelled ? <CancelledNote /> : null}
          <AskView {...ask} />
        </>
      );
    case "consent":
      return (
        <ConsentView saving={flow.saving} error={flow.consentError} onAccept={flow.accept} onChooseMyself={flow.decline} onPolicy={() => router.push("/confidentialite")} />
      );
    case "not_found":
      return <FallbackView failure={false} title={t.videoAuto.notFoundTitle} text={t.videoAuto.notFound} actions={[manual, { label: t.videoAuto.editQuery, onPress: flow.ask }]} />;
    case "failed": {
      const retryable = phase.reason === "check" || phase.reason === "unavailable" || phase.reason === "network" || phase.reason === "video";
      const text = phase.reason === "check" ? t.videoAuto.checkFailed : t.videoAuto.failure[phase.reason];
      return <FallbackView failure title={t.videoAuto.failedTitle} text={text} actions={retryable ? [{ label: t.common.retry, onPress: flow.retry }, manual] : [manual]} />;
    }
    case "prepare_failed":
      return <FallbackView failure title={t.videoAuto.failedTitle} text={t.video.frameError} actions={[{ label: t.common.retry, onPress: flow.retryPrepare }, manual]} />;
    case "unsettled":
      return <SearchRecoveryView state={phase.state} onRelaunch={flow.relaunch} onCheck={flow.recheck} back={{ label: t.common.back, onPress: flow.ask }} />;
  }
}

/** Parcours perdu (page rechargée sur le site) : on repart proprement. */
function MissingView() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.centered}>
        <Text style={styles.lead}>{t.preview.missing}</Text>
        <Pressable style={styles.primary} onPress={() => closeSpotter(router)} accessibilityRole="button">
          <Text style={styles.primaryLabel}>{t.preview.back}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

/** La question : mots, lien collé (une autre vidéo s'ajoute ici même), libellé de « Lancer ». */
function useAsk(
  media: Media,
  setMedia: (media: Media) => void,
  query: string,
  setQuery: (value: string) => void,
  flow: ReturnType<typeof useSpotLaunch>,
  zone: PieceZone | null,
  wordsPrompt: AskProps["wordsPrompt"]
): AskProps {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [addingVideo, setAddingVideo] = useState(false);

  async function addVideo() {
    setMessage(null);
    setAddingVideo(true);
    try {
      const result = await importSpotVideo();
      if (result.kind !== "ready") return setMessage(videoImportMessage(result));
      setMedia({ source: "video", video: getSpotVideo(), draft: null });
      setQuery("");
      router.setParams({ source: "video" });
    } finally {
      setAddingVideo(false);
    }
  }

  const isVideo = media.source === "video";
  // Les mots ne servent qu'à l'IA, pour trouver la pièce dans la vidéo (petit lot, 2026-10-25).
  const withQuery = isVideo && !flow.declined;
  const linkInQuery = withQuery && containsLink(query);
  const enoughWords = !withQuery || query.trim().length >= VIDEO_AI.queryMinLength;
  // Photo : des mots facultatifs, qui trient les propositions (petit lot 2, 2026-10-27).
  const photoWords = media.source === "photo";
  return {
    withQuery,
    photoWords,
    // Moment d'un lien vidéo : la description, envoyée à Google Shopping si rien n'a de prix (lien vidéo sans prix).
    linkWords: photoWords && media.draft?.textSearchIfNoPrice === true,
    // Tant que la pièce n'est pas entourée, avec ou sans mots (lots « premier essai » et « entourer la pièce »).
    frameHint: photoWords && !isAdjustedCrop(zone?.crop ?? null),
    query,
    onQuery: (value) => {
      setQuery(value);
      setMessage(null);
    },
    onLaunch: flow.launch,
    // Photo : « Chercher cette pièce » (maquette « Écrin » 3) ; vidéo : « Lancer », ou « Choisir l'image » sans l'IA.
    launchLabel: photoWords ? t.launch.searchPiece : isVideo && flow.declined ? t.launch.chooseImage : t.launch.launch,
    // Photo : « Lancer » attend la zone, dont le résultat dépend (lot entourer la pièce).
    canLaunch: enoughWords && !linkInQuery && (!photoWords || zoneReady(zone)),
    declined: isVideo && flow.declined,
    onEnableAi: flow.enableAi,
    linkInQuery,
    onAddVideo: () => void addVideo(),
    addingVideo,
    message,
    privacy: isVideo ? (flow.declined ? t.video.privacy : t.videoAuto.privacyNote) : null,
    ...(photoWords && wordsPrompt ? { wordsPrompt } : {}),
  };
}

// Parcours unique du Spotter (lot 4 ter) : après le choix d'une vidéo ou
// d'une photo, un seul écran — l'aperçu, « Que cherchez-vous ? » (clavier
// ouvert seulement si la personne touche le champ, retours du build 4),
// « Lancer ». Tout le reste s'enchaîne seul jusqu'aux résultats.
export default function LaunchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ source?: string; query?: string; auto?: string }>();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Photo : hauteurs mesurées de la pastille de la vidéo associée, de la note des mots, du conseil « Zone large »,
  // des deux lignes « Plusieurs pièces… » (lot 7A) et de la demande d'accord de l'IA (retours du build 5).
  const [contextHeights, setContextHeights] = useState({ context: 0, note: 0, hint: 0, question: 0, consent: 0, caption: 0 });
  const measureAsk = useCallback((part: "context" | "note" | "hint" | "question" | "consent" | "caption", height: number) => {
    setContextHeights((previous) => (Math.abs(previous[part] - height) < 1 ? previous : { ...previous, [part]: height }));
  }, []);
  const measureHint = useCallback((height: number) => measureAsk("hint", height), [measureAsk]);
  // La consigne sous le titre : sa place ne diminue jamais sur cet écran (celle de l'IA ou de la capture large, sur deux
  // lignes, cède la place à la consigne habituelle au lever du doigt : la photo ne doit pas changer de taille).
  const measureCaption = useCallback((height: number) => {
    setContextHeights((previous) => (height <= previous.caption + 1 ? previous : { ...previous, caption: height }));
  }, []);
  const [media, setMedia] = useState(() => initialMedia(params.source));
  const [query, setQuery] = useState(() => initialQuery(params.query, media));
  // Photo : la zone entourée (rien tant que la pièce n'est pas entourée) ; le
  // défilement s'arrête pendant le tracé.
  const [zone, setZone] = useState<PieceZone | null>(() => initialZone(media));
  // Le cadre affiché est encore celui de l'IA (jamais retouché par la personne).
  const [zoneFromAi, setZoneFromAi] = useState(() => media.draft?.zoneByAi === true && initialZone(media) !== null);
  // Retours du build 5 : capture large d'iOS ouverte avec toute l'image choisie (jamais retouchée par la personne).
  const [zoneFromCapture, setZoneFromCapture] = useState(() => media.draft?.zoneByCapture === true && initialZone(media) !== null);
  const [dragging, setDragging] = useState(false);
  // Lot 7A : la taille de l'image (règle « silhouette »).
  const [imageSize, setImageSize] = useState<Size | null>(() => media.draft?.imageSize ?? null);
  // Retours du build 5 : le champ des mots est touché (la note s'affiche, un toucher sur la photo ferme le clavier).
  const [wordsFocused, setWordsFocused] = useState(false);
  const preview = useLaunchPreview(media);
  /** La personne entoure la pièce (ou choisit l'image entière) : la zone est la sienne, plus celle de l'IA. */
  const changeZone = (next: PieceZone) => {
    setZone(next);
    if (zoneFromAi) {
      setZoneFromAi(false);
      updateDraft({ zoneByAi: false });
    }
    if (zoneFromCapture) {
      setZoneFromCapture(false);
      updateDraft({ zoneByCapture: false });
    }
  };
  // Lot limites annoncées : Spotter en pause ou part du jour épuisée — le
  // serveur refuserait : « Lancer » est désactivé et l'écran dit pourquoi
  // (jamais de lancement automatique non plus). Compteur inconnu : rien ne change.
  const limits = useSearchLimits();
  const blocked = blocksLaunch(limits.notice);
  // Préciser la pièce (lot 7A, refait aux retours du build 5, option A) : sur une photo, les deux lignes et le champ
  // toujours là sous l'image, quelle que soit la zone (plus de lien « Préciser la pièce »). La zone large du membre ne
  // sert plus qu'à annoncer la question à VoiceOver.
  const wordsWhenWide = media.source === "photo" && !SPOT_WORDS_FIELD && SPOT_WORDS_WHEN_WIDE;
  const memberZone = !zoneFromAi && zone !== null && zone.trace !== null;
  const zoneWide = memberZone && zoneLooksWide(zone, imageSize);
  const wordsMode: PhotoWordsMode = photoWordsMode({ fieldAlways: SPOT_WORDS_FIELD, whenWide: wordsWhenWide });
  // La note : au toucher du champ, et tant qu'il contient des mots (décision du fondateur, 2 décembre).
  const noteShown = photoWordsNoteShown({ focused: wordsFocused, query });
  // Lot 7B, précision par écrit avec l'IA (deux interrupteurs du serveur) : l'accord lu seulement fonction allumée ; la
  // demande d'accord sous le champ quand des mots sont écrits ; l'IA demandée au lancement seulement avec l'accord.
  const namedPiece = useNamedPieceAi(wordsWhenWide && limits.namedPieceAi);
  const namedPieceState = {
    on: wordsWhenWide && limits.namedPieceAi,
    field: wordsMode === "field" && media.draft?.textSearchIfNoPrice !== true,
    typed: query.trim() !== "",
    choice: namedPiece.choice,
  };
  // Mode « none » compris : rien d'affiché, mais la question et la note sont mesurées d'avance (taille de la photo).
  const wordsPrompt: AskProps["wordsPrompt"] = wordsWhenWide
    ? {
        ...{ mode: wordsMode, wide: zoneWide, noteShown, onFocusChange: setWordsFocused, shopsNote: limits.wordsShop },
        aiNote: limits.namedPieceAi,
        consent: namedPieceConsentShown(namedPieceState)
          ? {
              saving: namedPiece.saving,
              // « Accepter » : l'accord enregistré, la recherche part avec l'IA (sans, si l'enregistrement échoue).
              // Seulement si l'écran est encore là, au premier plan, et la question encore posée quand l'enregistrement répond
              // (« ‹ Retour » touché entre-temps : aucune recherche, aucun crédit, aucun saut vers le résultat).
              onAccept: () => void namedPiece.accept().then((granted) => stillAsking.current() && flow.launchPhotoWith(granted)),
              // « Non merci » : jamais redemandé ; la recherche part aussitôt, sans IA.
              onDecline: () => void namedPiece.decline().then(() => stillAsking.current() && flow.launchPhotoWith(false)),
            }
          : null,
      }
    : undefined;
  // Lot 7A : les mots ne pourront partir vers les boutiques que si la note qui le dit est sous le champ au moment du lancement
  // (jamais avec la note de l'avocat, un compteur inconnu ou ancien, ni pour la description d'un lien analysé). Retours du
  // build 5 : la note est affichée dès que le champ contient des mots — des mots au lancement, la note est là.
  const shopsNoteShown = wordsMode === "field" && noteShown && wordsPrompt?.shopsNote === true && media.draft?.textSearchIfNoPrice !== true;
  const flow = useSpotLaunch({ ...media, preview: preview.source, query, crop: media.source === "photo" ? (zone?.crop ?? null) : null, auto: params.auto === "1" && !blocked, shopsNoteShown, pieceAi: namedPieceAiAsked(namedPieceState) });
  // Lot 7B : les boutons de l'accord ne lancent que ce que « Chercher cette pièce » lancerait (zone prête, rien de bloqué).
  const canLaunchPhoto = media.source === "photo" && !blocked && zoneReady(zone) && flow.phase.kind === "ask";
  // Lot 7B : lu au retour de l'enregistrement de l'accord (pas au toucher) — écran monté, au premier plan, lançable.
  const focused = useRef(true);
  const stillAsking = useRef<() => boolean>(() => false);
  stillAsking.current = () => focused.current && canLaunchPhoto;
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
      };
    }, [])
  );
  // Lancement automatique : une seule fois (il est déjà parti, effet de
  // useSpotLaunch). « auto » est aussitôt retiré de l'adresse : sur le site,
  // revenir sur cet écran par « Précédent » puis « Suivant » du navigateur
  // rouvre la question, sans relancer une recherche (payante) sans un geste.
  useEffect(() => {
    if (params.auto !== undefined) router.setParams({ auto: undefined });
    // Une seule fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Taille de la photo (retours du build 5) : la place des deux lignes et du champ comptée dès l'ouverture — la zone ne
  // change jamais la taille de la photo, au lever du doigt ou ailleurs ; quand la note apparaît (champ touché), UN
  // mouvement doux, d'après la note et la demande d'accord mesurées d'avance ; champ quitté vide, la photo reprend sa
  // taille d'un mouvement doux (correction après relecture).
  // Règle du fondateur : s'il manque de la place, c'est la photo qui rétrécit, jamais « Chercher cette pièce » qui sort.
  // Le champ quitte l'écran (attente, accord, résultat) sans prévenir de son départ : il n'est plus touché, sinon le
  // voile resterait sur la photo au retour à la question (correction après relecture).
  useEffect(() => {
    if (flow.phase.kind !== "ask") setWordsFocused(false);
  }, [flow.phase.kind]);
  const level = photoLevel({ fieldAlways: SPOT_WORDS_FIELD && media.source === "photo", whenWide: wordsWhenWide, noteShown });
  // La demande d'accord de l'IA pourra apparaître au premier mot : sa place est comptée avec la note (un seul mouvement).
  const consentPossible = namedPieceConsentShown({ ...namedPieceState, typed: true });
  const photoTarget = photoFrameHeight({
    available: windowHeight - insets.top - insets.bottom,
    level,
    // Retours du build 5 : la consigne sous le titre au-delà de sa ligne comptée (18 ; 38 sur petit écran) — celle de
    // l'IA ou de la capture large passe souvent sur deux lignes.
    context: contextHeights.context + captionExtra(contextHeights.caption, windowHeight - insets.top - insets.bottom),
    hint: contextHeights.hint,
    // Description d'un lien analysé, ou champ du build 4 : pas les deux lignes.
    lines: wordsWhenWide && media.draft?.textSearchIfNoPrice !== true ? contextHeights.question : 0,
    note: level === "noted" ? contextHeights.note : 0,
    consent: level === "noted" && consentPossible ? contextHeights.consent : 0,
  });
  const photoHeight = useSmoothHeight(photoTarget, level);
  const ask = useAsk(media, setMedia, query, setQuery, flow, zone, wordsPrompt);
  // Photo : l'image occupe le haut de l'écran ; quand le clavier s'ouvre, on
  // descend jusqu'à « Lancer », sinon caché dessous (constaté sur iPhone).
  // Retours du build 5 (règle du fondateur) : clavier ouvert, si la page grandit (la note, la demande d'accord), on
  // redescend jusqu'au bouton — il ne passe jamais sous le clavier.
  const scrollRef = useRef<ScrollView>(null);
  const keyboardShown = useRef(false);
  useEffect(() => {
    if (media.source !== "photo") return;
    const shown = Keyboard.addListener("keyboardDidShow", () => {
      keyboardShown.current = true;
      scrollRef.current?.scrollToEnd({ animated: true });
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => (keyboardShown.current = false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [media.source]);
  // Lot 7B : la demande d'accord apparaît sous le champ (souvent clavier ouvert) — l'écran descend une fois jusqu'à elle
  // et « Chercher cette pièce », comme à l'ouverture du clavier ; la photo garde sa taille.
  const consentShown = namedPieceConsentShown(namedPieceState);
  useEffect(() => {
    if (!consentShown) return;
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [consentShown]);
  // Lot 7A, refait aux retours du build 5 (règle du fondateur) : malgré la photo réduite jusqu'à son plancher (très
  // grand texte, accord de l'IA sur un petit écran), le bas de « Chercher cette pièce » sortirait de l'écran (à
  // l'ouverture, quand la note ou l'accord apparaissent) : une fois la page posée (après le changement de taille de la
  // photo), l'écran descend juste assez pour le montrer en entier. Jamais si le bouton est déjà visible (le titre reste
  // en haut) ; clavier ouvert, la descente jusqu'au bout s'en charge.
  const contentHeight = useRef(0);
  const launchButton = useRef<View>(null);
  const scrollY = useRef(0);
  const screenBottom = windowHeight - insets.bottom;
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepButtonInView = useCallback(() => {
    if (!wordsWhenWide) return;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      if (keyboardShown.current) return;
      // Le bas du bouton dans la fenêtre, comparé au bas de la page (au-dessus de la marge du bas de l'écran).
      launchButton.current?.measureInWindow((_x, y, _width, height) => {
        const overflow = y + height - screenBottom;
        if (height > 0 && overflow > 1) scrollRef.current?.scrollTo({ y: scrollY.current + overflow + space.sm, animated: true });
      });
    }, PHOTO_RESIZE_MS + 60);
  }, [wordsWhenWide, screenBottom]);
  useEffect(() => {
    keepButtonInView();
  }, [keepButtonInView, level]);
  useEffect(() => () => void (settleTimer.current && clearTimeout(settleTimer.current)), []);

  // La vidéo reste ouverte tant que cet écran est dans le parcours (résultats,
  // corrections) ; le dernier écran à partir la libère (copie effacée sur iPhone).
  useEffect(() => {
    holdSpotVideo();
    return letGoSpotVideo;
  }, []);
  // Écran quitté (« ‹ », ou retiré de la pile) : l'image à ne pas garder
  // (instantané du lecteur, capture de la recherche d'image d'iOS) est effacée
  // avec son brouillon. Les résultats s'ouvrent par-dessus cet écran : il
  // reste en place pendant la recherche, et après un échec (« Relancer »).
  useEffect(() => leaveLaunchScreen, []);
  // Une autre vidéo choisie entre-temps (depuis le curseur) : c'est elle qui compte.
  useFocusEffect(
    useCallback(() => {
      const current = getSpotVideo();
      if (media.source === "video" && current && current !== media.video) setMedia({ source: "video", video: current, draft: null });
    }, [media])
  );

  if (!media.video && !media.draft) return <MissingView />;
  const photoUri = media.source === "photo" && media.draft ? draftImageUri(media.draft) : null;
  if (flow.phase.kind === "working") {
    const isVideo = media.source === "video";
    const identifying = !isVideo || Boolean(flow.waitingImage?.crop);
    return (
      <SpotWaitingScreen
        image={flow.waitingImage}
        title={identifying ? t.analysis.title : t.launch.waitingVideo}
        query={identifying ? "" : query}
        usual={isVideo ? t.launch.usualVideo : t.analysis.usual}
        slowAfterMs={isVideo ? SLOW_VIDEO_MS : SLOW_PHOTO_MS}
        onCancel={flow.cancel}
        onClose={flow.close}
      />
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
          <Text style={styles.back}>‹ {t.common.back}</Text>
        </Pressable>
        <Pressable onPress={flow.close} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
          <Text style={styles.close}>{t.spotter.close}</Text>
        </Pressable>
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        scrollEnabled={!dragging}
        keyboardShouldPersistTaps="handled"
        // Retours du build 5 (« on ne peut pas en ressortir ») : un glissé de la page ferme le clavier ; les mots restent.
        // Pas sur le site : react-native-web ferme le clavier à TOUT défilement (même quand la photo rétrécit au focus).
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        onScroll={(event) => (scrollY.current = event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        onContentSizeChange={(_, height) => {
          const grew = height > contentHeight.current + 1;
          contentHeight.current = height;
          if (grew && keyboardShown.current) scrollRef.current?.scrollToEnd({ animated: true });
          keepButtonInView();
        }}
      >
        {flow.phase.kind === "ask" && blocked ? <SearchLimitsNotice notice={limits.notice} style={styles.limits} /> : null}
        {flow.phase.kind === "ask" && photoUri ? (
          <View>
            <PhotoFrame
              uri={photoUri}
              zone={zone}
              onChange={changeZone}
              onDragChange={setDragging}
              // Lot « fidélité aux maquettes » : la photo la plus grande possible, champ et bouton visibles sans défiler.
              height={photoHeight}
              onHintMeasure={measureHint}
              onCaptionMeasure={measureCaption}
              onImageSize={setImageSize}
              // Lot 7A : avec la précision par écrit, la question « Plusieurs pièces… » (au-dessus du champ) remplace ce conseil.
              wideHint={!zoneFromAi && !wordsWhenWide}
              caption={zoneFromAi ? t.targeting.aiCaption : zoneFromCapture ? t.targeting.captureCaption : t.targeting.caption}
            />
            {/* Retours du build 5 : champ touché, un toucher sur le titre, la photo ou « Utiliser toute l'image » ferme
                seulement le clavier — sans tracer ni changer la zone ; les mots restent. */}
            {wordsFocused ? (
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => {
                  Keyboard.dismiss();
                  setWordsFocused(false);
                }}
                accessible={false}
                importantForAccessibility="no"
                testID="spot-words-shield"
              />
            ) : null}
          </View>
        ) : flow.phase.kind === "ask" ? (
          <LaunchPreview
            source={preview.source}
            failed={preview.failed}
            duration={media.video ? formatClock(media.video.durationMs) : null}
            height={Math.min(Math.max(windowHeight - 640, 110), 300)}
          />
        ) : null}
        {/* Mission « liens vidéo » : recherche associée à une vidéo (lecteur, ou lien en attente), avec sa croix — sous la photo, avant le bouton. */}
        <PhaseContent
          phase={flow.phase}
          flow={flow}
          ask={{
            ...(blocked ? { ...ask, canLaunch: false } : ask),
            context: photoUri ? <VideoContextLabel /> : undefined,
            onMeasure: measureAsk,
            buttonRef: launchButton,
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center", paddingHorizontal: space.xl, gap: space.lg },
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  close: { fontSize: font.body, fontWeight: "400", color: color.encre },
  // « ‹ Retour » écrit en toutes lettres : sur cet écran, le geste « glisser pour revenir » est coupé.
  back: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  limits: { marginTop: 0, marginBottom: space.md },
  lead: { fontSize: font.secondary, color: color.acier, lineHeight: 21 },
  primary: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: 52, alignItems: "center", justifyContent: "center" },
  primaryLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
}));
