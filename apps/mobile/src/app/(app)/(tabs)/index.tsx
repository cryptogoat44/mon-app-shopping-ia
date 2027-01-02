import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Dimensions, Linking, PixelRatio, Platform, Pressable, Text, View, useWindowDimensions, type FlatList, type TextInput, type ViewStyle } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useRouter } from "expo-router";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { clearLastSpotResult } from "@/api/spotSession";
import { ErrorMessage } from "@/components/error-message";
import { Button } from "@/components/button";
import { LoadFailure } from "@/components/load-failure";
import { CapsuleRoom } from "@/components/capsule-room";
import { Pinned, PinnedTitle, usePinnedTitle } from "@/components/pinned-title";
import { AppRefreshControl, LoadingIndicator } from "@/components/refresh-control";
import { FirstRunGuide } from "@/components/first-run-guide";
import { HowItWorksCard } from "@/components/how-it-works";
import { LinkEntry } from "@/components/link-entry";
import { MyVideosRow } from "@/components/my-videos-row";
import { HistorySearchField, RecentSearchTile } from "@/components/recent-searches";
import { PHOTO_ENTRY } from "@/lib/photo-flight";
import { FirstWave } from "@/components/rise";
import { HistorySearchMode, useHistorySearchMode } from "@/components/history-search-mode";
import { homeFieldTop } from "@/lib/history-search-travel";
import { sectionTitleMaxScale } from "@/lib/text-fit";
import { HistoryEraseContext, useHistoryErase } from "@/components/history-erase-sheet";
import { RecentSearchActionsContext, useRecentSearchActions } from "@/components/recent-search-actions";
import { MostSpottedSection, useMostSpotted } from "@/components/most-spotted";
import { ScreenshotHelp } from "@/components/screenshot-help";
import { EntryTiles, LatestVideoCard, LatestVideoNote, LatestVideoQuestion } from "@/components/spot-entry";
import { ONE_LINE_LARGE_TITLE } from "@/components/screen-header";
import { LatestScreenshotsNote, LatestScreenshotsQuestion, LatestScreenshotsStrip, useLatestScreenshots } from "@/components/latest-screenshots";
import { SearchLimitsNotice } from "@/components/search-limits-notice";
import { VisualSearchTip, useVisualSearchTipDue } from "@/components/visual-search-tip";
import { ShareGestureCard, useShareGestureDue } from "@/components/share-gesture-card";
import { useAuth } from "@/lib/auth-context";
import { importPhotoForSpotter, prepareSharedPhoto, takePhotoForSpotter, type ImportResult } from "@/lib/image-import";
import { latestVideoUri, loadLatestVideo, loadLatestVideoReduced, saveLatestVideoChoice, saveLatestVideoReduced } from "@/lib/latest-video";
import type { LatestVideo, LatestVideoChoice, LatestVideoState } from "@/lib/latest-video-state";
import { screenshotFileUri, type LatestScreenshot } from "@/lib/latest-screenshots";
import { reopenParams } from "@/lib/recent-searches";
import { refreshOutcome, type RefreshOutcome } from "@/lib/refresh-band";
import { useSearchHistory, type HistoryEntry } from "@/lib/use-search-history";
import { useGlideTail } from "@/lib/use-glide-tail";
import { sharedRefusalMessage, type SharedItem } from "@/lib/shared-item";
import { useImageDrop } from "@/lib/image-drop";
import { beginPhotoSearch, type PhotoOrigin } from "@/lib/video-context";
import { photoPickerEntry, type PhotoJourneyEntry } from "@/lib/journey-entries";
import { adoptSpotVideo, videoImportMessage } from "@/lib/spot-video";
import { useLinkEntry } from "@/lib/use-link-entry";
import { usePendingSharedItem, useShareReading, useSharedItemOpener } from "@/lib/use-shared-item";
import { useAnnounce } from "@/lib/accessibility";
import { useVideoImport } from "@/lib/use-video-import";
import { discardLocalFile } from "@/lib/video-frames";
import { moveIntoCaptureCache } from "@/lib/visual-search-intake";
import { useSearchLimits } from "@/lib/use-search-limits";
import { fetchSearchCapacity } from "@/lib/api";
import { blocksLaunch, limitsNotice } from "@/lib/search-limits";
import { WHOLE_IMAGE } from "@/lib/crop-geometry";
import { updateDraft } from "@/lib/spot-draft";
import { withFinally } from "@/lib/attempt";
import {
  CAPACITY_WAIT_MS,
  VISUAL_CAPTURE_WIDE_CHECK,
  settleWithin,
  visualCaptureLooksWide,
  visualCaptureOpening,
  visualCaptureShape,
  type VisualCaptureFacts,
  type VisualCaptureInfo,
  type VisualCaptureOutcome,
  type VisualCaptureShape,
} from "@/lib/visual-search-link";
import { trackVisualCaptureOpened } from "@/lib/visual-capture-stats";
import { useFirstRunGuide } from "@/lib/use-first-run-guide";
import { firstRunHelps } from "@/lib/first-run-guide";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { useTabScrollToTop } from "@/lib/use-tab-scroll-to-top";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { onSpotterEntryFocus, takeSpotterEntryFocus } from "@/lib/spotter-entry-focus";
import {
  historyPinnedAtEdit,
  historyFieldShown,
  historyContentMinHeight,
  historyHoldsField,
  historyRowKey,
  historyRows,
  historyStickyIndices,
  type HistoryRow,
} from "@/lib/history-rows";

type Size = { width: number; height: number };

/** Build 9 (lot 7a) : comment ouvrir une capture de la recherche d'image d'iOS, et ce qui en est mesuré.
 * Tout l'écran (proportions exactes, personne n'a entouré) : « Entourez la pièce », toute l'image choisie, une phrase
 * franche —
 * rien ne part tout seul, donc nul besoin d'attendre le compteur (l'écran le lit lui-même et grise « Chercher cette
 * pièce » s'il est épuisé). Taille illisible : l'écran d'aujourd'hui, rien de choisi. Une zone entourée : le compteur est
 * relu AVANT de décider (à l'ouverture à froid, il n'est pas encore connu) ; épuisé ou en pause, toute l'image reste
 * choisie et l'écran grise « Chercher cette pièce » avec son avis (jamais à réentourer) ; lecture en échec ou trop
 * lente, on lance (le serveur reste le garde-fou). */
async function decideVisualCapture(
  picked: Size,
  original: VisualCaptureInfo | null,
  shape: VisualCaptureShape,
  screen: Size,
  screenPixels: Size
): Promise<{ start?: { auto: boolean; wide?: boolean }; outcome: VisualCaptureOutcome }> {
  if (shape === "unknown") return { outcome: "circle_unknown" };
  if (shape === "full_screen") return { start: { auto: false, wide: true }, outcome: "circle_screen" };
  // Retours du build 5 : capture LARGE (interrupteur allumé) — rien ne part tout seul, donc nul besoin d'attendre le
  // compteur : l'écran le lit lui-même et grise « Chercher cette pièce » s'il est épuisé.
  if (VISUAL_CAPTURE_WIDE_CHECK && visualCaptureLooksWide(picked, screenPixels)) return { start: { auto: false, wide: true }, outcome: "circle_whole" };
  const status = await settleWithin(fetchSearchCapacity(), CAPACITY_WAIT_MS, null);
  const blocked = blocksLaunch(limitsNotice(status, Date.now()));
  const opening = visualCaptureOpening({ image: picked, original, screen, screenPixels, blocked });
  if (opening.zone !== "whole") return { outcome: "circle_unknown" };
  return { start: { auto: opening.auto }, outcome: blocked ? "blocked" : opening.auto ? "searched" : "circle_whole" };
}

// Site : le navigateur « ancre » la liste sur la roue du pied et la fait descendre
// quand les résultats arrivent au-dessus d'elle (les premiers passaient sous le
// champ accroché). Coupé pendant la frappe dans le champ accroché : les résultats
// commencent sous le champ, comme sur l'iPhone, qui n'ancre jamais.
const WEB_NO_SCROLL_ANCHOR: ViewStyle | null = Platform.OS === "web" ? ({ overflowAnchor: "none" } as unknown as ViewStyle) : null;
/** Le Spotter, le temps qu'un lien partagé ouvre le lecteur : invisible (son fond reste). */
const HIDDEN_FOR_SHARE: ViewStyle = { opacity: 0 };

/** La dernière vidéo et la forme de sa carte, lues ensemble : la carte ne s'affiche jamais grande puis petite. Forme
 * illisible : repliée, le défaut (jamais la carte cachée pour si peu). Build 12, lot 7 (fluidité, audit du 18 décembre
 * 2026) : écrite ici, hors du `try` du crochet, parce que le compilateur React ne sait pas lire une condition dans un
 * `try` (il laissait tout le crochet de côté). */
function readLatestVideo(userId: string | null) {
  return Promise.all([loadLatestVideo(userId), userId ? loadLatestVideoReduced(userId).catch(() => true) : Promise.resolve(true)]);
}

/** Lot 7 (fluidité, cause 8) : la même dernière vidéo relue au retour sur Spotter garde son objet (la carte ne se
 * redessine pas pour rien). */
function sameLatestVideo(current: LatestVideoState, next: LatestVideoState): LatestVideoState {
  return JSON.stringify(current) === JSON.stringify(next) ? current : next;
}

/** Dernière vidéo de la galerie (app iPhone, en option), relue à chaque retour
 * sur Spotter. L'accès aux photos n'est demandé à iOS qu'après un « oui ». */
function useLatestVideo() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<LatestVideoState>({ kind: "off" });
  const [answer, setAnswer] = useState<"idle" | "saving" | "failed" | "answered">("idle");
  // Retours du build 3, point 3 : la carte se replie en une ligne fine au lieu
  // de disparaître ; la forme est retenue sur l'appareil, par compte.
  // Lot « fidélité aux maquettes » (décision 17) : repliée par défaut, la ligne fine de la maquette.
  const [reduced, setReduced] = useState(true);
  // Un geste pendant une relecture l'emporte sur la valeur relue (lue avant lui).
  const reducedTouches = useRef(0);
  // Carte repliée sur une ligne par défaut, et de nouveau à chaque retour sur Spotter.
  const [expanded, setExpanded] = useState(false);
  const load = useCallback(async () => {
    const touches = reducedTouches.current;
    try {
      // Lues ensemble (readLatestVideo, plus haut).
      const [next, isReduced] = await readLatestVideo(userId);
      if (touches === reducedTouches.current) setReduced(isReduced);
      setState((current) => sameLatestVideo(current, next));
    } catch {
      // Galerie ou réponse illisible : le sélecteur reste proposé.
      setState({ kind: "off" });
    }
  }, [userId]);
  // Retour sur Spotter : la note d'après la réponse a été lue.
  const refresh = useCallback(() => {
    setAnswer((current) => (current === "saving" ? current : "idle"));
    setExpanded(false);
    return load();
  }, [load]);

  async function choose(choice: LatestVideoChoice) {
    if (!userId) return;
    setAnswer("saving");
    try {
      await saveLatestVideoChoice(userId, choice);
    } catch {
      return setAnswer("failed");
    }
    await load();
    setAnswer("answered");
  }

  /** Réduire / rouvrir : la forme change tout de suite ; si l'enregistrement
   * échoue, elle vaut pour cette visite seulement (simple préférence
   * d'affichage : ni message, ni accord touché — Réglages seul éteint la proposition). */
  function setCardReduced(next: boolean) {
    reducedTouches.current += 1;
    setReduced(next);
    setExpanded(false);
    if (userId) void saveLatestVideoReduced(userId, next).catch(() => {});
  }

  // Juste après un « oui » qui ne peut rien montrer : on dit pourquoi.
  const note = answer !== "answered" ? null : state.kind === "no_access" ? t.spotter.latestVideoNoAccess : state.kind === "none" ? t.spotter.latestVideoEmpty : null;
  return {
    state,
    refresh,
    choose: (choice: LatestVideoChoice) => void choose(choice),
    saving: answer === "saving",
    failed: answer === "failed",
    note,
    expanded,
    toggle: () => setExpanded((value) => !value),
    reduced,
    reduce: () => setCardReduced(true),
    reveal: () => setCardReduced(false),
  };
}

/** Entrées du Spotter : vidéo (sélecteur), photo, dernière vidéo de la galerie,
 * et ce qui arrive par la feuille de partage d'iOS (lot « partager vers Spotto »).
 * `reveal` remonte en haut de l'écran, où s'affichent l'aide et les messages. */
function useSpotterEntries(reveal: () => void) {
  const router = useRouter();
  const openLink = useLinkEntry();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"photo" | "camera" | "latest" | null>(null);
  // Lien partagé qui ne se lit pas : l'aide « capture d'écran d'abord », en haut de l'écran.
  const [linkHelp, setLinkHelp] = useState(false);
  // Build 10 (« un petit bug à l'entrée quand on partage ») : un lien partagé s'ouvre dans le lecteur ; le Spotter ne
  // se montre pas entre le démarrage et lui. De retour sur le Spotter, il se montre de nouveau.
  const [openingShared, setOpeningShared] = useState(false);
  // Relecture du build 10 : un partage qui arrive pendant que le lecteur est ouvert ramène au Spotter, qui peut ouvrir
  // le nouveau lien AVANT de recevoir le focus. Le focus ne remet donc l'écran visible que si aucune ouverture n'a
  // commencé depuis qu'il a été quitté (sinon l'accueil se montrait environ 0,25 s avant le nouveau lecteur).
  const sharedOpenings = useRef(0);
  const leftAtOpening = useRef<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      const left = leftAtOpening.current;
      leftAtOpening.current = null;
      if (left !== null && left === sharedOpenings.current) setOpeningShared(false);
      return () => {
        leftAtOpening.current = sharedOpenings.current;
      };
    }, [])
  );
  const { importing, importVideo, importSharedVideo } = useVideoImport(setMessage);
  // Elle ne sert qu'à ce moment-là : refermée quand on quitte Spotter.
  useFocusEffect(useCallback(() => () => setLinkHelp(false), []));

  /** Photo prête, choisie, partagée ou déposée : l'écran « Entourez la pièce ».
   * Un lien de vidéo en attente (10 minutes) lui est associé (lib/video-context.ts).
   * `entry` : d'où vient la photo (mesure du parcours, journey_started).
   * `wholeImage` (capture déjà entourée dans iOS, retours du build 4) : toute
   * l'image est la zone ; `auto` lance la recherche dès l'ouverture de l'écran. */
  async function openPhoto(
    picked: ImportResult,
    unavailable: string,
    origin: PhotoOrigin,
    options: { entry: PhotoJourneyEntry; discardImageAfterSearch?: boolean; wholeImage?: { auto: boolean; wide?: boolean }; visualCapture?: VisualCaptureFacts }
  ) {
    if (picked.kind === "unavailable") return setMessage(unavailable);
    if (picked.kind !== "picked") return;
    await beginPhotoSearch(picked, origin, options);
    // Build 9 (lot 7a) : ce qu'iOS a envoyé reste avec le brouillon (phrase de « Entourez la pièce », ligne locale de « Votre pièce »).
    if (options.visualCapture) updateDraft({ visualCapture: options.visualCapture });
    if (!options.wholeImage) return router.push({ pathname: "/spot/lancer", params: { source: "photo" } });
    // Jamais l'ancienne zone centrale par défaut : l'image reçue EST la zone entourée.
    // Retours du build 5 : capture large, montrée d'abord — « Entourez la pièce » le dit sous le titre.
    updateDraft(options.wholeImage.wide ? { crop: WHOLE_IMAGE, zoneByCapture: true } : { crop: WHOLE_IMAGE });
    router.push({ pathname: "/spot/lancer", params: options.wholeImage.auto ? { source: "photo", auto: "1" } : { source: "photo" } });
  }

  /** Retours du build 4, point 8 : « qu'il n'entoure qu'une seule fois la pièce ».
   * Une capture entourée dans la feuille d'iOS part tout de suite (ou, constante
   * VISUAL_CAPTURE_AUTO_SEARCH à faux, s'ouvre déjà cadrée). Build 9 (lot 7a) :
   * tout l'écran, d'après les proportions de la taille d'origine notée par le
   * Swift (sinon de l'image) → « Entourez la pièce », toute l'image choisie,
   * une phrase franche (decideVisualCapture) ; jamais un second tracé après un
   * vrai tracé dans iOS. Rend aussi
   * ce qu'iOS a envoyé, pour le brouillon ; mesuré (visual_capture_opened) sans
   * donnée personnelle. */
  async function visualCaptureStartOptions(picked: ImportResult, capture: VisualCaptureInfo | null): Promise<{ start?: { auto: boolean; wide?: boolean }; facts?: VisualCaptureFacts }> {
    const screen = Dimensions.get("screen");
    const screenPixels = { width: screen.width * PixelRatio.get(), height: screen.height * PixelRatio.get() };
    const report = (outcome: VisualCaptureOutcome, shape: VisualCaptureShape) => trackVisualCaptureOpened({ outcome, shape, info: capture, screenPixels, now: Date.now() });
    if (picked.kind !== "picked") {
      report("unreadable", "unknown");
      return {};
    }
    const shape = visualCaptureShape(capture ?? picked, screen, { original: capture, screenPixels });
    const facts: VisualCaptureFacts = {
      sent: shape === "full_screen" ? shape : null,
      original: capture ? { width: capture.width, height: capture.height } : null,
      screen: { width: Math.round(screenPixels.width), height: Math.round(screenPixels.height) },
      call: capture ? capture.call : null,
      calls: capture ? capture.calls : null,
      // Mots d'iOS : pour la ligne locale de « Votre pièce » seulement (jamais dans la statistique ni la recherche).
      words: capture ? capture.words : null,
    };
    const decided = await decideVisualCapture(picked, capture, shape, screen, screenPixels);
    report(decided.outcome, shape);
    return { start: decided.start, facts };
  }

  const photoOrigin: PhotoOrigin = Platform.OS === "web" ? "web" : "app";

  async function addPhoto() {
    setMessage(null);
    await openPhoto(await importPhotoForSpotter(), t.common.photoUnavailable, photoOrigin, { entry: photoPickerEntry(Platform.OS) });
  }

  // Site : une image glissée-déposée sur la page, ou collée (Ctrl+V / ⌘V).
  useImageDrop(
    useCallback((picked: ImportResult) => {
      setMessage(null);
      void openPhoto(picked, t.common.photoUnavailable, "web", { entry: "photo_drop" });
      // openPhoto ne dépend que de setters stables et du routeur. Build 12, lot 7 (fluidité) : nommée dans les
      // dépendances plutôt qu'une règle de React coupée en commentaire (le compilateur laissait tout le crochet de côté).
    }, [openPhoto]),
    useCallback(() => setMessage(t.videoLink.notAnImage), [])
  );

  /** « Prendre une photo » (app iPhone, lot « app iPhone prête ») : la même
   * suite qu'une photo choisie ; autorisation refusée : on dit où la donner. */
  async function takePhoto() {
    setMessage(null);
    setBusy("camera");
    // Build 12, lot 7 (fluidité) : le `try … finally` d'avant, écrit hors du crochet (lib/attempt.ts).
    await withFinally(
      async () => {
        const taken = await takePhotoForSpotter();
        if (taken.kind === "denied") return setMessage(t.cameraCapture.denied);
        await openPhoto(taken, t.cameraCapture.unavailable(t.spotter.tilePhoto), "app", { entry: "photo_camera" });
      },
      () => setBusy(null)
    );
  }

  /** Élément partagé : les mêmes chemins que les boutons de l'écran. */
  async function openShared(item: SharedItem) {
    setMessage(null);
    setLinkHelp(false);
    // Spotter déjà défilé vers le bas : l'aide ou le message serait hors de vue.
    reveal();
    if (item.kind === "refused") {
      // Build 9 (lot 7a) : capture d'iOS introuvable ou illisible — dite, et mesurée sans donnée personnelle.
      if (item.origin === "visual_intelligence") {
        const outcome = item.reason === "captureGone" ? "missing" : "unreadable";
        trackVisualCaptureOpened({ outcome, shape: "unknown", info: null, screenPixels: null, now: Date.now() });
      }
      return setMessage(sharedRefusalMessage(item.reason));
    }
    if (item.kind === "video") return importSharedVideo(item.uri, item.sizeBytes);
    if (item.kind === "link") {
      sharedOpenings.current += 1;
      setOpeningShared(true);
      const outcome = await openLink(item.text, "share");
      if (outcome.kind !== "opened") setOpeningShared(false);
      if (outcome.kind === "refused") setMessage(outcome.message);
      if (outcome.kind === "help") {
        setLinkHelp(true);
        // VoiceOver : l'aide apparaît sans rien dire (un message d'erreur, lui, s'annonce).
        if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.firstTry.linkHelp.title);
      }
      return;
    }
    setBusy("photo");
    // Lot 7 (fluidité) : le `try … finally` d'avant, écrit hors du crochet (lib/attempt.ts).
    await withFinally(async () => {
      const prepared = await prepareSharedPhoto(item.uri, item.width, item.height);
      // L'image préparée est un nouveau fichier : la copie reçue n'a plus d'usage.
      discardLocalFile(item.uri);
      // Capture de la recherche d'image d'iOS : jamais gardée après la recherche (règle n° 4) ;
      // rangée dans « recherche-image/ » du cache, vidé à chaque lancement (app fermée en plein parcours).
      const visual = item.origin === "visual_intelligence";
      const ready = visual && prepared.kind === "picked" ? { ...prepared, uri: await moveIntoCaptureCache(prepared.uri) } : prepared;
      // Seulement la recherche d'image d'iOS : une image partagée d'ailleurs n'a pas été entourée.
      const capture = visual ? await visualCaptureStartOptions(ready, item.capture ?? null) : null;
      await openPhoto(ready, t.share.imageUnreadable(t.spotter.tilePhoto), visual ? "visual_intelligence" : "share", {
        discardImageAfterSearch: visual,
        entry: visual ? "photo_visual_search" : "photo_share",
        wholeImage: capture?.start,
        visualCapture: capture?.facts,
      });
    }, () => setBusy(null));
  }

  /** « Choisir l'image » sur la dernière vidéo : elle s'ouvre (téléchargée depuis iCloud si besoin), puis le choix du
   * moment au curseur. Décision du fondateur du 16 décembre 2026 (au soir) : plus d'analyse automatique par l'IA, donc
   * plus de mots à taper ici ; le membre choisit le moment, puis entoure la pièce. */
  async function launchLatest(latest: LatestVideo) {
    setMessage(null);
    setBusy("latest");
    // Lot 7 (fluidité) : plus de `finally` (le compilateur React ne sait pas le lire) ; `busy` rendu aux mêmes moments.
    try {
      const result = await adoptSpotVideo(await latestVideoUri(latest.id), null, "latest");
      if (result.kind !== "ready") setMessage(videoImportMessage(result));
      else router.push({ pathname: "/spot/video", params: {} });
    } catch {
      setMessage(t.video.unavailable);
    }
    setBusy(null);
  }

  /** Croquis 32 (validé par le fondateur le 16 décembre 2026) : une capture de « Vos dernières captures » touchée.
   * Le même chemin qu'une photo choisie dans la photothèque (« Entourez la pièce ») ; seule la capture choisie est
   * ouverte, préparée dans le cache de Spotto (une copie réduite), et la galerie n'est jamais modifiée. */
  async function openScreenshot(shot: LatestScreenshot) {
    setMessage(null);
    let picked: ImportResult;
    try {
      picked = await prepareSharedPhoto(await screenshotFileUri(shot.id), shot.width, shot.height);
    } catch {
      picked = { kind: "unavailable" };
    }
    await openPhoto(picked, t.spotter.screenshotUnavailable, "app", { entry: "photo_library" });
  }

  return {
    message,
    openingShared,
    linkHelp,
    showLinkHelp: () => setLinkHelp(true),
    openShared: (item: SharedItem) => void openShared(item),
    busy: importing ? ("video" as const) : busy,
    importing,
    addVideo: () => void importVideo(),
    addPhoto: () => void addPhoto(),
    // L'appareil photo : sur l'app iPhone seulement (le site garde l'import).
    takePhoto: Platform.OS === "ios" ? () => void takePhoto() : undefined,
    launchLatest: (latest: LatestVideo) => void launchLatest(latest),
    openScreenshot,
  };
}

/** « Récemment spottées » (lot « historique ») : le titre de la section —
 * rien tant que l'historique est vide (ou pas encore lu), sauf l'échec de la
 * première lecture, dit avec « Réessayer ». Retours du build 4 (point 3) : le
 * champ de recherche et la phrase du quota sont désormais les deux premières
 * lignes de la liste (le champ y reste accroché en haut en descendant). */
function HistoryHeader({ history }: { history: ReturnType<typeof useSearchHistory> }) {
  // Lot « effacer l'historique » : lien « Effacer », seulement quand le serveur le propose (contexte posé autour de la liste).
  const onEraseAll = useContext(HistoryEraseContext).askAll;
  // Recette à la plus grande taille du texte (point 69) : « Récemment » sortait de l'écran. Le titre ne grandit que tant
  // que chacun de ses mots tient sur la largeur du contenu (« Effacer » passe alors dessous : la rangée va à la ligne).
  const { width: windowWidth } = useWindowDimensions();
  const failedFirst = history.status === "failed" && !history.loaded;
  if (!failedFirst && (!history.loaded || history.empty)) return null;
  return (
    <View style={[styles.recentSection, styles.recentTitleRow]}>
      <Text style={styles.recentTitle} accessibilityRole="header" maxFontSizeMultiplier={sectionTitleMaxScale(windowWidth, t.spotter.recentlySpotted)}>
        {t.spotter.recentlySpotted}
      </Text>
      {/* Lot « effacer l'historique » : à droite du titre, seulement quand le serveur le propose et qu'il y a un historique. */}
      {onEraseAll && history.loaded && !history.empty ? (
        <Pressable onPress={onEraseAll} style={({ pressed }) => [styles.eraseAll, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.eraseAllLinkLabel} testID="effacer-historique">
          <Text style={styles.eraseAllLabel}>{t.retrouverPieces.eraseAllLink}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Sous la liste : chargement, aucune correspondance, échec avec « Réessayer », ou fin de l'historique. */
function HistoryFooter({ history }: { history: ReturnType<typeof useSearchHistory> }) {
  const { status, query, entries } = history;
  if (status === "loading" || status === "more") {
    // Une relecture avec des lignes déjà là (retour sur Spotter) : pas de roue en plus.
    if (status === "loading" && entries.length > 0) return null;
    if (status === "loading" && query === null && !history.loaded) return null;
    // Retours du build 11 (point 9) : la petite roue commune des parties d'écran (components/refresh-control.tsx).
    return <LoadingIndicator style={styles.historyLoading} label={t.retrouverPieces.historyLoading} />;
  }
  if (status === "failed" || status === "moreFailed") {
    return (
      // Charte d'homogénéité (R16 ; croquis 26, validé par le fondateur le 16 décembre 2026) : l'état « erreur » commun,
      // la phrase puis « Réessayer » (components/load-failure.tsx).
      <View style={styles.historyNote} accessibilityLiveRegion="polite">
        <LoadFailure message={status === "failed" ? t.retrouverPieces.recentLoadError : t.retrouverPieces.historyMoreFailed} onRetry={history.retry} />
      </View>
    );
  }
  if (status === "unavailable") return <Text style={styles.historyEnd} accessibilityLiveRegion="polite">{t.retrouverPieces.historyUnavailable}</Text>;
  if (query !== null && entries.length === 0) return <Text style={styles.historyEnd} accessibilityLiveRegion="polite">{t.retrouverPieces.historyNoMatch(query)}</Text>;
  if (history.endConfirmed && entries.length > 0) return <Text style={styles.historyEnd}>{t.retrouverPieces.historyEnd}</Text>;
  return null;
}

// Spotter (lot 4 ter) : un seul point d'entrée, « Ajouter une vidéo », et la
// photo à égalité ; sur l'app iPhone, en option, la dernière vidéo de la
// galerie — il ne reste qu'à taper quelques mots et « Lancer ».
// Retours du build 2, lot « historique » : l'écran est une liste. Tout le haut
// (messages, champ du lien, tuiles, dernière vidéo) en est l'en-tête, passé
// comme un élément (jamais un composant recréé à chaque rendu : les champs
// perdraient le clavier et le texte) ; puis « Récemment spottées », tout
// l'historique, chargé par pages de 20 en descendant.
// Retours du build 3, point 7 : l'historique en grille de deux colonnes (l'écart
// entre les colonnes est porté par chaque case, pour qu'une case seule en fin
// de liste garde sa demi-largeur, à côté d'une case vide).
// Retours du build 4, points 2 et 3 : toucher la loupe de la barre, déjà sur
// Spotter, remonte tout en haut ; le champ de recherche de l'historique reste
// accroché en haut en descendant (lignes typées, lib/history-rows.ts : le
// champ, la phrase du quota, puis les cases par paires, au lieu de
// `numColumns` qui ne permet pas de ligne pleine largeur collante).
export default function SpotterScreen() {
  const router = useRouter();
  const history = useSearchHistory();
  // Lot « effacer l'historique » : appui long sur une case, lien « Effacer », feuille de confirmation (rien sans 0059).
  const historyErase = useHistoryErase(history);
  // Croquis 44 et 45 (validés par le fondateur le 16 décembre 2026) : la mention de chaque case, « Garder » et « Envoyer »
  // à l'appui long, et l'historique relu quand une recherche laissée en cours aboutit (components/recent-search-actions.tsx).
  const pieceActions = useRecentSearchActions(history);
  // Historique relu au moins une fois : « Comment ça marche » ne s'affiche pas avant.
  const recentLoaded = history.loaded;
  const list = useRef<FlatList<HistoryRow<HistoryEntry>>>(null);
  // « Réduire les animations » (le réglage commun, lu à cet instant) : la liste saute en haut au lieu de défiler.
  const entries = useSpotterEntries(() => list.current?.scrollToOffset({ offset: 0, animated: !reduceMotionNow() }));
  useTabScrollToTop(() => list.current);
  const latestVideo = useLatestVideo();
  // Croquis 32 : « Vos dernières captures » (app iPhone, sur accord).
  const screenshots = useLatestScreenshots();
  // Croquis 52 : « Les plus spottées cette semaine » (rien tant que le serveur ne la donne pas).
  const mostSpotted = useMostSpotted();
  const latest = latestVideo.state.kind === "ready" ? latestVideo.state.video : null;
  // Lot limites annoncées : pause du service ou dernières recherches, dites avant de choisir une photo.
  const limits = useSearchLimits();
  // Lot « partager vers Spotto » : l'élément partagé s'ouvre ici, Spotter affiché et libre.
  useSharedItemOpener(entries.openShared, entries.busy === null);
  const pendingShared = usePendingSharedItem();
  const shareReading = useShareReading();
  const hiddenForShare = shareReading || pendingShared?.kind === "link" || entries.openingShared;
  // Invisible, Spotter sort aussi du parcours de VoiceOver (plus de champs ni de cases touchables sans les voir) ; il
  // dit ce qui se passe (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(hiddenForShare ? t.share.opening : null);
  // Lot « recherche confiance » : le guide de la première recherche, une seule fois par appareil, pour un historique vide.
  // Analyse « premier lancement » (16 décembre 2026) : décidé seulement Spotter visible — un partage qui s'ouvre cache
  // Spotter, et le guide n'y est plus compté « vu » sans avoir été lu.
  const guide = useFirstRunGuide(recentLoaded && !hiddenForShare ? history.empty : null);
  // Lot « simplicité » : une seule aide à la fois au premier lancement (lib/first-run-guide.ts).
  // Analyse « premier lancement » (16 décembre 2026) : après la première recherche aussi, une aide par visite (l'astuce
  // d'abord, la question sur la dernière vidéo ensuite).
  const tipDue = useVisualSearchTipDue();
  // Croquis 50 (validé par le fondateur le 16 décembre 2026) : après la première pièce trouvée, la carte qui apprend à
  // mettre l'app en favori du partage passe la première ; pas pendant qu'un partage s'ouvre (Spotter est caché, elle y
  // serait comptée « vue » sans avoir été lue).
  const shareDue = useShareGestureDue();
  const helps = firstRunHelps(recentLoaded ? history.empty : null, guide.state, guide.closedThisVisit, tipDue, hiddenForShare ? null : shareDue);
  // Retours du build 3 (point 5) : la barre flotte au-dessus de la liste ; la dernière rangée remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  // Taper dans le champ accroché (ou toucher sa croix) : il reste en haut pendant
  // la recherche, au lieu de retomber sous tout l'en-tête quand la liste se vide
  // (lib/history-rows.ts). Position du champ dans la liste = marge du haut de la
  // liste + hauteur de l'en-tête ; mesures prises à l'affichage, défilement suivi.
  const scrollY = useRef(0);
  const fieldY = useRef<number | null>(null);
  // La même position, pour le rendu : l'écran n'est redessiné que si l'en-tête change de hauteur.
  const [fieldTop, setFieldTop] = useState<number | null>(null);
  const [listHeight, setListHeight] = useState(0);
  const [pinnedAtEdit, setPinnedAtEdit] = useState(false);
  const holdingField = historyHoldsField(pinnedAtEdit, history);
  const holdingRef = useRef(holdingField);
  // Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : recopiée après chaque rendu, et non pendant (le compilateur
  // React laissait tout Spotter de côté) ; lue seulement par la frappe et l'effet plus bas, comme avant.
  useLayoutEffect(() => {
    holdingRef.current = holdingField;
  });
  const markEdit = () => setPinnedAtEdit(historyPinnedAtEdit(holdingRef.current, scrollY.current, fieldY.current));
  // Les mots tapés et la croix, dans le champ accroché (site) comme dans la recherche ouverte (iPhone, build 11) :
  // la même règle, le champ de l'accueil reste où il était pendant que la liste change dessous.
  const onFieldText = (value: string) => {
    markEdit();
    history.onChangeText(value);
  };
  const onFieldClear = () => {
    markEdit();
    history.clear();
  };
  // Build 11 (croquis « Taper dans une recherche », validé par le fondateur le 14 décembre 2026) : toucher le champ
  // ouvre la recherche en haut de l'écran (components/history-search-mode.tsx) ; le champ part de là où il est —
  // sa ligne, collante, plus ses 4 pt du haut — et y revient avec « Annuler ».
  const searchMode = useHistorySearchMode();
  const fieldOnScreen = () => homeFieldTop(fieldY.current, scrollY.current);
  // Build 12, lot 7 (fluidité, cause 9 de l'audit du 18 décembre 2026) : la recherche ouverte (iPhone) cache la grille
  // de l'accueil ; tant que des mots y sont tapés, cette grille cachée garde les cases qu'elle avait à l'ouverture, au
  // lieu d'être vidée puis reconstruite à chaque mot. Sans mots (rien de tapé, la croix, « Annuler » qui les efface),
  // elle suit de nouveau l'historique : rien ne change à l'écran.
  const [rowsAtOpen, setRowsAtOpen] = useState<HistoryRow<HistoryEntry>[] | null>(null);
  const liveRows = historyRows(history.entries, historyFieldShown(history));
  const rows = searchMode.isOpen && history.query !== null && rowsAtOpen !== null ? rowsAtOpen : liveRows;
  function openSearch() {
    setRowsAtOpen(liveRows);
    searchMode.open(fieldOnScreen());
  }
  function cancelSearch() {
    // « Annuler » efface les mots : tout l'historique revient sous le champ.
    if (history.text !== "" || history.query !== null) onFieldClear();
    searchMode.close(fieldOnScreen());
  }
  // Hauteur minimale du contenu tant que le champ est gardé en haut : la mise en
  // page ne comble que ce qui manque sous les résultats, sans aucune mesure du
  // contenu qui pourrait être périmée (roue, texte du pied, lignes, largeur).
  const contentMinHeight = historyContentMinHeight(holdingField, fieldTop, listHeight);
  // La liste vient de se vider pour les nouveaux mots (ou la croix) : on la ramène
  // sur le champ, la phrase et la roue juste dessous ; les résultats s'y ajoutent ensuite.
  useEffect(() => {
    if (!holdingRef.current || fieldY.current === null) return;
    const offset = fieldY.current;
    const frame = requestAnimationFrame(() => list.current?.scrollToOffset({ offset, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [history.query]);

  // « Spotter une pièce » (lib/spotter-entry-focus.ts) : Spotter remonte en haut et son champ du lien prend la main,
  // clavier ouvert — à l'arrivée sur l'onglet, ou tout de suite s'il est déjà à l'écran. Une recherche dans
  // l'historique ouverte se referme d'abord. Le menu du « + » de la barre qui le demandait est parti (croquis 53,
  // 16 décembre 2026) ; l'écoute reste, sans effet tant que personne ne le demande.
  const linkInput = useRef<TextInput>(null);
  const focusEntryRef = useRef(() => {});
  // Lot 7 (fluidité) : la même chose, posée après chaque rendu (jamais pendant).
  useLayoutEffect(() => {
    focusEntryRef.current = () => {
      if (searchMode.isOpen) cancelSearch();
      list.current?.scrollToOffset({ offset: 0, animated: false });
      linkInput.current?.focus();
    };
  });
  useFocusEffect(
    useCallback(() => {
      if (takeSpotterEntryFocus()) focusEntryRef.current();
      return onSpotterEntryFocus(() => {
        if (takeSpotterEntryFocus()) focusEntryRef.current();
      });
    }, [])
  );

  const reloadHistory = history.reload;
  // Lot 7 (fluidité) : les fonctions elles-mêmes (stables), et non un appel sur l'objet entier, que le compilateur React
  // aurait suivi à chaque rendu.
  const refreshLatestVideo = latestVideo.refresh;
  const refreshScreenshots = screenshots.refresh;
  useFocusEffect(
    useCallback(() => {
      void reloadHistory();
      void refreshLatestVideo();
      void refreshScreenshots();
    }, [reloadHistory, refreshLatestVideo, refreshScreenshots])
  );

  // Sur « Récemment spottées », un toucher à la toute fin de l'élan ouvre la pièce (lib/glide-tail.ts).
  const glideTail = useGlideTail((y) => list.current?.scrollToOffset({ offset: y, animated: false }));
  // Tirer pour relire : le titre et sa phrase restent en haut, la bande s'ouvre dessous (components/pinned-title.tsx).
  const pinned = usePinnedTitle(
    () => list.current,
    (event) => {
      scrollY.current = event.nativeEvent.contentOffset.y;
      glideTail.sample(event);
    }
  );

  async function handleRefresh(): Promise<RefreshOutcome> {
    const [read] = await Promise.all([history.reload(), latestVideo.refresh(), screenshots.refresh(), limits.refresh(), mostSpotted.refresh()]);
    return refreshOutcome(read);
  }

  function openEntry(entry: HistoryEntry, flying = false) {
    // Rouverte depuis l'historique : toujours relue sur le serveur (gratuit), jamais
    // la copie en mémoire du dernier lancement, qui peut être périmée (voie B lancée
    // ou plus admissible, propositions de vos mots arrivées depuis). La pièce de la
    // ligne (avec une recherche : celle qui correspond) s'y affiche en grand (lib/recent-searches.ts).
    clearLastSpotResult();
    router.push({ pathname: "/spot/result", params: flying ? { ...reopenParams(entry), entree: PHOTO_ENTRY } : reopenParams(entry) });
  }

  // Croquis 33 « Transitions comme Instagram » (validé par le fondateur le 16 décembre 2026) : la même ouverture
  // qu'openEntry, faite par la case elle-même pour qu'elle grandisse jusqu'à la grande image (iPhone, iOS 18 et plus).
  const reopenZoom = (entry: HistoryEntry) => ({ href: { pathname: "/spot/result" as const, params: reopenParams(entry) }, onBeforeOpen: clearLastSpotResult });

  const header = (
    <View
      onLayout={(event) => {
        const top = event.nativeEvent.layout.height;
        fieldY.current = top;
        setFieldTop((previous) => (previous !== null && Math.abs(previous - top) < 1 ? previous : top));
      }}
    >
      {/* Croquis 53 (validé par le fondateur le 16 décembre 2026) : plus d'icône des messages en haut à droite (elle
          ferait doublon avec l'onglet Messages, au milieu de la barre du bas) ; le titre seul, la ligne garde sa hauteur. */}
      <PinnedTitle pinned={pinned} style={styles.top}>
      <View style={styles.titleRow}>
        {/* Recette du build 12 (point 51) : au très grand texte, une ligne qui rétrécit, plafonnée comme le grand titre
            d'iOS (components/screen-header.tsx) ; avant, le titre grandissait sans fin et était tranché en haut. */}
        <Text style={styles.title} accessibilityRole="header" {...ONE_LINE_LARGE_TITLE}>
          {t.spotter.title}
        </Text>
      </View>
      {/* Hors ligne : la capsule ne couvre ni la phrase ni « Coller » (essai du build 17, 1er janvier 2027). */}
      <CapsuleRoom atTop={pinned.pin.atTop} />
      <Text style={styles.lead}>{t.spotter.lead}</Text>
      </PinnedTitle>
      <SearchLimitsNotice notice={limits.notice} />
      {entries.linkHelp ? (
        <View style={styles.sharedHelp}>
          <ScreenshotHelp onAddScreenshot={entries.addPhoto} onAddVideo={entries.addVideo} busy={entries.importing} />
        </View>
      ) : null}
      {/* Retours du build 2 : le champ du lien, toujours visible, avant les tuiles (plus de question à déplier). */}
      <LinkEntry onHelp={entries.showLinkHelp} inputRef={linkInput} />
      <EntryTiles
        videoLabel={latest ? t.spotter.otherVideo : t.spotter.addVideo}
        onVideo={entries.addVideo}
        onPhoto={entries.addPhoto}
        onCamera={entries.takePhoto}
        busy={entries.busy}
      />
      {entries.message ? <ErrorMessage style={styles.feedback}>{entries.message}</ErrorMessage> : null}
      {/* Charte (R29) : l'appareil photo refusé, un chemin pour avancer (analyse « parcours » du 16 décembre 2026). */}
      {entries.message === t.cameraCapture.denied && Platform.OS !== "web" ? (
        <Button variant="tertiary" label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(() => {})} style={styles.openSettings} />
      ) : null}
      {Platform.OS === "web" ? <Text style={styles.dropHint}>{t.videoLink.dropHint}</Text> : null}
      {/* Formules (croquis « spotter » validé par le fondateur le 30 décembre 2026) : le compteur du mois d'un compte gratuit,
          toujours là, sous les outils ; rien sans formules, ni pour un abonné. */}
      <SearchLimitsNotice notice={limits.counter} room={limits.counterRoom} style={styles.counter} />
      {/* Croquis 32 (validé par le fondateur le 16 décembre 2026) : les dernières captures, sous les outils. */}
      {/* Retours du build 11 (point 1) : appui long « Masquer cette capture », « ••• » de la rangée (« Ne plus afficher »). */}
      {screenshots.state.kind === "ready" ? (
        <LatestScreenshotsStrip
          shots={screenshots.state.shots}
          now={screenshots.loadedAt}
          hiddenCount={screenshots.state.hiddenCount}
          onOpen={entries.openScreenshot}
          onHide={screenshots.hide}
          onShowHidden={screenshots.showHidden}
          onHideRow={screenshots.hideRow}
        />
      ) : null}
      {screenshots.note ? <LatestScreenshotsNote message={screenshots.note} openSettings={screenshots.noteOpensSettings} /> : null}
      {latest ? (
        <LatestVideoCard
          video={latest}
          onLaunch={() => entries.launchLatest(latest)}
          busy={entries.busy === "latest"}
          expanded={latestVideo.expanded}
          onToggle={latestVideo.toggle}
          reduced={latestVideo.reduced}
          onReduce={latestVideo.reduce}
          onReveal={latestVideo.reveal}
        />
      ) : null}
      {/* Une aide par visite : la question sur les captures (croquis 32) d'abord, celle sur la dernière vidéo à une
          visite suivante ; répondre à l'une ne fait pas paraître l'autre dans la même visite. */}
      {helps.includes("latestVideoQuestion") && screenshots.state.kind === "ask" ? (
        <LatestScreenshotsQuestion onAnswer={screenshots.choose} saving={screenshots.saving} failed={screenshots.failed} />
      ) : helps.includes("latestVideoQuestion") && !screenshots.answeredThisVisit && latestVideo.state.kind === "ask" ? (
        <LatestVideoQuestion onAnswer={latestVideo.choose} saving={latestVideo.saving} failed={latestVideo.failed} />
      ) : null}
      {latestVideo.note ? <LatestVideoNote message={latestVideo.note} /> : null}
      {/* Croquis 36 « Spotter le premier jour » (validé par le fondateur le 16 décembre 2026) : les outils d'abord,
          toujours visibles ; le guide dessous, à la place de « Comment ça marche » (l'écran vide de Spotter). */}
      {helps.includes("guide") ? <FirstRunGuide onClose={guide.close} /> : null}
      {/* Après une première recherche (lot « simplicité ») : les cartes dessinées qui apprennent un geste (croquis 50),
          à la même place que le guide, sous les outils : le partage depuis TikTok ou Instagram (app iPhone), puis
          l'astuce d'iOS 26 (capture, entourer, choisir l'app) à une visite suivante. */}
      {helps.includes("shareGesture") ? <ShareGestureCard /> : null}
      {helps.includes("tip") ? <VisualSearchTip /> : null}
      {helps.includes("howItWorks") ? <HowItWorksCard /> : null}
      {/* Croquis 52 « Les plus spottées cette semaine » (validé par le fondateur le 16 décembre 2026) : sous les outils et
          le guide, avant « Mes vidéos » et l'historique ; remplit aussi l'accueil d'un nouveau membre. */}
      <MostSpottedSection pieces={mostSpotted.pieces} />
      {/* Build 7, lot « garder » : « Mes vidéos », seulement quand une publication est gardée sur ce téléphone (et le ménage, une fois par visite). */}
      <MyVideosRow />
      <HistoryHeader history={history} />
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <RecentSearchActionsContext.Provider value={pieceActions.context}>
      {/* Lot « effacer l'historique » : appui long des cases et lien « Effacer » (rien sans le feu vert du serveur). */}
      <HistoryEraseContext.Provider value={historyErase.context}>
      {/* Build 11 : l'accueil glisse vers le haut avec le champ quand la recherche s'ouvre (caché à VoiceOver pendant). */}
      <Animated.View
        style={searchMode.restStyle}
        accessibilityElementsHidden={searchMode.isOpen || hiddenForShare}
        importantForAccessibility={searchMode.isOpen || hiddenForShare ? "no-hide-descendants" : "auto"}
      >
      {/* Version 9 : les photos du premier écran montent dans leur cadre (components/rise.tsx). */}
      <FirstWave>
      <Pinned.FlatList
        ref={list}
        style={[holdingField ? WEB_NO_SCROLL_ANCHOR : null, hiddenForShare ? HIDDEN_FOR_SHARE : null]}
        data={rows}
        keyExtractor={(row) => historyRowKey(row, (entry) => entry.searchId)}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace, minHeight: contentMinHeight }]}
        scrollIndicatorInsets={{ bottom: tabBarSpace }}
        renderItem={({ item: row }) =>
          row.kind === "field" ? (
            // Fond plein : les photos ne se voient pas à travers quand le champ est accroché.
            <View style={styles.fieldRow}>
              <HistorySearchField
                value={history.text}
                onChangeText={onFieldText}
                onClear={onFieldClear}
                onActivate={searchMode.available ? openSearch : undefined}
              />
            </View>
          ) : row.kind === "lead" ? (
            // Règle du quota : gardée, juste au-dessus des cases qu'elle concerne (lot « fidélité aux maquettes »).
            <Text style={styles.recentLead}>{t.retrouverPieces.recentLead}</Text>
          ) : (
            <View style={styles.pairRow}>
              {/* Lot 7 (fluidité) : des fonctions stables, qui reçoivent la case (components/recent-searches.tsx, mémorisée). */}
              <RecentSearchTile entry={row.left} column="left" onOpen={openEntry} zoomOf={reopenZoom} />
              {row.right ? <RecentSearchTile entry={row.right} column="right" onOpen={openEntry} zoomOf={reopenZoom} /> : <View style={styles.pairEmpty} />}
            </View>
          )
        }
        stickyHeaderIndices={historyStickyIndices(rows, true)}
        ListHeaderComponent={header}
        ListFooterComponent={<HistoryFooter history={history} />}
        onLayout={(event) => setListHeight(event.nativeEvent.layout.height)}
        {...pinned.scrollProps}
        onScrollBeginDrag={glideTail.begin}
        onScrollEndDrag={glideTail.release}
        onMomentumScrollEnd={glideTail.end}
        onEndReached={history.loadMore}
        // Fluidité (26 décembre 2026) : la suite de l'historique est demandée 3 écrans avant la fin, au lieu d'un demi : on ne
        // bute plus sur le bas de la liste à chaque page. Dans une recherche (plus longue sur le serveur), comme avant.
        onEndReachedThreshold={history.query === null ? 3 : 0.5}
        // Build 12, lot 7 (fluidité, cause 9) : moins de cases montées d'avance (5 hauteurs d'écran, comme le Fil, au lieu
        // de 21 par défaut) ; les lignes du haut (champ, phrase, premières cases) sont rendues dès l'ouverture. Puis 2 lignes
        // par lot, et non 4 : chaque case porte un menu d'iOS, long à créer ; deux petits à-coups se voient moins qu'un grand.
        initialNumToRender={6}
        maxToRenderPerBatch={2}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        // Charte d'homogénéité (R24, 16 décembre 2026) : glisser la liste range le clavier (champ du lien, recherche) ;
        // pas sur le site, où react-native-web le fermerait à tout défilement.
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        refreshControl={<AppRefreshControl pinned={pinned} onRefresh={handleRefresh} />}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
      </FirstWave>
      </Animated.View>
      {/* Build 11 : la recherche ouverte, par-dessus tout l'écran (rien tant qu'elle est fermée). */}
      <HistorySearchMode
        mode={searchMode}
        history={history}
        onChangeText={onFieldText}
        onClear={onFieldClear}
        onCancel={cancelSearch}
        onOpen={openEntry}
        footer={<HistoryFooter history={history} />}
      />
      </HistoryEraseContext.Provider>
      </RecentSearchActionsContext.Provider>
      {historyErase.sheet}
      {pieceActions.sheet}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Le titre et sa phrase, sur toute la largeur : leur fond plein cache la bande de rechargement au repos.
  top: { marginHorizontal: -space.page, paddingHorizontal: space.page },
  // La ligne du titre (croquis 53 : l'icône des messages en est partie) : en très grand texte, le titre rétrécit sur sa
  // ligne (point 51, ONE_LINE_LARGE_TITLE).
  // La hauteur de la barre des autres onglets (components/screen-header.tsx) : le titre ne saute pas d'un onglet à l'autre.
  titleRow: { minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  title: { flexShrink: 1, fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  lead: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  feedback: { fontSize: font.caption, marginTop: space.sm, lineHeight: lineHeight.caption },
  // Le texte seul du bouton commun, aligné sur le bord du message au-dessus.
  openSettings: { alignSelf: "flex-start", marginLeft: -space.sm },
  sharedHelp: { marginTop: space.lg },
  // La zone de 44 pt est plus haute que son texte : la suite garde l'écart des autres blocs.
  counter: { marginTop: space.xs, marginBottom: -space.sm },
  dropHint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.sm, textAlign: "center" },
  recentSection: { marginTop: space.lg },
  recentTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  // Le champ, ligne collante : mêmes écarts qu'avant (4 pt sous le titre, 8 au-dessus de la phrase), fond de l'écran.
  fieldRow: { backgroundColor: color.porcelaine, paddingTop: space.xs, paddingBottom: space.xs },
  // Le champ ne colle pas à la première rangée de photos : 12 pt, la maquette (lot « fidélité aux maquettes »).
  recentLead: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs, marginBottom: 12 },
  // Deux cases côte à côte ; une case seule en fin de liste garde sa demi-largeur à côté d'une case vide.
  pairRow: { flexDirection: "row" },
  pairEmpty: { width: "50%" },
  historyLoading: { marginTop: space.lg, minHeight: size.touchTarget },
  historyNote: { marginTop: space.sm },
  historyEnd: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.lg, textAlign: "center" },
  // Lot « effacer l'historique » : le titre et « Effacer » sur une ligne ; à 320 pt en grand texte, « Effacer » passe dessous.
  recentTitleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm },
  eraseAll: { minHeight: size.touchTarget, minWidth: size.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  eraseAllLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert },
}));
