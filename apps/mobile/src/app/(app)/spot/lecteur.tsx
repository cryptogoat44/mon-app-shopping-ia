// Écran « vidéo partagée » (mission « liens vidéo »), ouvert dès qu'un lien
// TikTok ou Instagram arrive (partagé à l'app, ou collé) ; paramètre `url`.
// À l'ouverture : GET /api/video-links/lookup (vidéo reconnue, interrupteurs
// des lecteurs, pièces déjà repérées par d'autres membres).
// - App iPhone, lecteur permis (build × serveur × accord) : le lecteur
//   officiel, jamais modifié ; trois vues de l'app seulement peuvent être
//   posées dessus, chacune sous sa condition (lot 4b, décision 12) : le voile
//   de l'amorçage, la couche qui fait lecture/pause au toucher, l'image figée
//   et le liseré du moment pris ; dessous, « Vidéo TikTok de @pseudo » et
//   « Ouvrir dans TikTok » ; puis « Spotter ce moment » (instantané de la
//   vue : lib/player-snapshot.ts, et image du serveur) ; puis les pièces déjà
//   repérées.
// - Sinon : l'écran de secours « Spottez cette vidéo » (components/video-fallback.tsx).
// - Site : jamais de lecteur ; les pièces déjà repérées et la consigne
//   « capture, puis glisser-déposer ou coller l'image ».
// - Lien non reconnu : l'aide « capture d'écran d'abord ».
// Lot « vidéo auto » (décision du fondateur, 14 et 15 novembre 2026) : quand
// le serveur dit l'analyse d'un lien allumée (GET /api/video-links/analyze/status,
// valeur exacte `true`), l'écran montre D'ABORD « Que cherchez-vous dans
// cette vidéo ? » et « Trouver la pièce », sur l'app comme sur le site : le
// serveur fait récupérer la vidéo publique (sans la garder), l'IA y trouve la
// pièce, puis le moment choisi suit le parcours d'une vidéo du téléphone
// (lib/use-video-link-analysis.ts). Le lecteur officiel (iPhone) et la
// capture d'écran restent proposés, et la capture s'affiche à chaque échec.
// Analyse coupée, ou serveur muet : l'écran reste exactement celui d'avant.
// Retours du build 2 (« la vidéo d'abord », 24 novembre 2026) : sur l'app
// iPhone, quand le lecteur peut vraiment s'ouvrir (lib/player-decision.ts
// openingPath), l'accord puis le lecteur passent AVANT l'analyse ; « Trouver
// la pièce automatiquement » reste un bouton sous « Spotter ce moment ».
// Lecteur impossible, en échec ou refusé : l'analyse (si elle est allumée,
// afterPlayerFailure), sinon l'écran de secours, comme avant. Le site ne
// change pas.
// Retours du build 3 (26 novembre 2026) : les commandes de TikTok cachées par
// ses paramètres officiels et NOTRE barre de lecture sous la vidéo
// (components/player-controls.tsx), repli sur les siennes si elle ne parle
// pas ; vidéo aux coins arrondis ; la vidéo prend la place qui reste après la
// zone d'actions MESURÉE (les deux actions visibles sans défiler) ; plus
// d'écran d'accord : le bouton Lecture vaut accord (étape « firstPlay » : rien
// n'est chargé chez TikTok ni chez Instagram avant cet appui) ; « Spotter ce
// moment » demande l'image du moment au serveur (TikTok, `frame: true`), et
// l'instantané contrôlé (noir, blanc, flou) reste le secours.
// Retours du build 4, lot 4b (décisions du fondateur du 29 novembre 2026,
// « une seule voie : entourer », maquettes validées « fluide et précis ») :
// - une seule voie : l'analyse d'un lien n'est plus offerte (LINK_AI_OFFERED,
//   lib/player-flags.ts, la seule porte, dans load()) ; son code reste ;
// - la vidéo TikTok s'ouvre EN PAUSE sur sa première image, son coupé
//   (amorçage, lib/player-state.ts primeStep), sous un voile ; pas d'amorçage
//   quand le membre vient de toucher Lecture (firstPlay) ;
// - la grande barre au dixième et les pas « ‹ » « › » (player-controls.tsx) ;
//   toucher la vidéo = lecture/pause ;
// - « Spotter ce moment » prend l'instant du DOIGT, fige l'écran (liseré,
//   pastille, image figée posée sur le lecteur), et la carte du moment prend
//   la place de la barre (même hauteur : la vidéo ne bouge pas) ; image floue :
//   on reste sur le lecteur ; Instagram : sa carte, figée, sans défilement.
// Lot 4c (« Instagram comme TikTok ») : pour Instagram, un script de l'app
// (lib/player-host-page.ts, instagramFrameScript), donné à la seule vue web de
// l'étape « player », montre la vidéo seule et la fait piloter par nos
// commandes (poignée de main found → adopt → adopted) ; même écran, mêmes
// gestes que TikTok, cadre au format de la vidéo. Chaque attente a sa
// minuterie (6 s, 1,5 s) et retombe sur la carte figée du lot 4b ;
// INSTAGRAM_OUR_CONTROLS (lib/player-flags.ts) la rend directement.
// Build 7 (lot 4) : INSTAGRAM_OUR_CONTROLS est coupé (la carte telle quelle,
// repli de la voie B) ; l'avis « Ce lien s'ouvre dans Instagram » est posé sur
// le bas de la carte et s'efface seul, la place de la carte est fixée une fois
// sa taille connue (captures 01-02) ; un lien « /p/ » a des textes neutres.
// Lot « propositions » (Parcours 2, 21 novembre 2026) : si le serveur dit
// aussi `pieces` (valeur exacte `true`), la question propose d'abord « Voir
// les propositions de l'IA » ; sinon elle reste celle d'avant.
// L'app ne télécharge rien elle-même : les images des moments arrivent du
// serveur et restent en mémoire. Le lien reste en attente 10 minutes
// (lib/pending-video-link.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, AppState, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { WebView } from "react-native-webview";
import { parseVideoLink, type VideoLink, type VideoLinkFilmstripResponse, type VideoLookupResponse } from "@monapp/shared-types";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { getActiveLocale, t } from "@/i18n";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { EmbeddedPlayer } from "@/components/embedded-player";
import { MomentCard, PlayIcon, PlayerControls, TIME_MAX_FONT_SCALE, type PlayerSound } from "@/components/player-controls";
import { ErrorMessage } from "@/components/error-message";
import { ScreenshotHelp } from "@/components/screenshot-help";
import { ConsentView } from "@/components/spot-launch-views";
import { VideoFallback } from "@/components/video-fallback";
import { SpotViewerGate } from "@/components/spot-viewer-gate";
import { OfficialTikTokEntry } from "@/components/official-spot";
import { InstagramPrecheckGate } from "@/components/instagram-precheck-gate";
import { LinkAskView, LinkFailureView, LinkMomentsView, LinkWaitingView } from "@/components/video-link-analysis";
import { VideoProducts } from "@/components/video-products";
import { track } from "@/lib/analytics";
import { fetchInstagramEmbed, fetchVideoLinkAnalysisStatus, fetchVideoLinkFilmstrip, fetchVideoLinkFrame, lookupVideoLink } from "@/lib/api";
import { afterUnplayable, nearestStopIndex } from "@/lib/filmstrip";
import { features } from "@/lib/features";
import { importPhotoForSpotter, type ImportResult } from "@/lib/image-import";
import { useImageDrop } from "@/lib/image-drop";
import { photoPickerEntry, type PhotoJourneyEntry } from "@/lib/journey-entries";
import { detectLink } from "@/lib/link-detection";
import { grantPlayerConsent, readPlayerConsent } from "@/lib/player-access";
import { afterPlayerFailure, afterSpotFailure, decidePlayer, embedFailureReason, openingPath, playerOffered, playerStaysOffered, retryOffered, type FallbackReason } from "@/lib/player-decision";
import { INSTAGRAM_ELSEWHERE_CARD, INSTAGRAM_OUR_CONTROLS, LINK_AI_OFFERED, NATIVE_VIEWER, OFFICIAL_TIKTOK_SPOT, PAUSED_SEEK_NUDGE, PLAYER_OPEN_PAUSED, PLAYER_STEP_SECONDS, VIDEO_TAP_TOGGLES } from "@/lib/player-flags";
import { hostOrigin, instagramFrameScript, instagramHostPage, tiktokHostPage } from "@/lib/player-host-page";
import { TIKTOK_PLAYER_PARAMS_NATIVE, isPlayerPlatform, playerBaseUrl, videoOpenUrl, type PlayerPlatform } from "@/lib/player-link";
import { snapshotAvailable, snapshotPlayer, type PlayerSnapshot } from "@/lib/player-snapshot";
import {
  LEAVE_NOTICE_MS,
  PLAYER_TIMINGS,
  acceptPlayerTime,
  cardRoomFor,
  embedHeight,
  estimatedActionsHeight,
  formatPlayerTime,
  formatPreciseTime,
  freezeCardRoom,
  isInstagramPost,
  isPlaybackSignal,
  isPlayerAnswer,
  momentSeconds,
  playerCommand,
  playerLayout,
  primeLateCommands,
  primeOver,
  primeStep,
  seekCommand,
  tiktokErrorAction,
  type CardRoom,
  type HostMessage,
  type PlayerState,
  type PrimeEvent,
  type PrimeState,
} from "@/lib/player-state";
import { PLAYER_CONSENT_BY_PLAY_BUTTON, PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { chooseSpotImage, frameFailureReason, frameSeconds, momentFromServer, shouldAskServer, snapshotErrorCode, timeAtTap, type ServerFrame, type SnapshotError } from "@/lib/spot-moment";
import { beginFromPhoto } from "@/lib/spot-flow";
import { closeSpotter } from "@/lib/spot-navigation";
import { useVideoImport } from "@/lib/use-video-import";
import { useVideoLinkAnalysis } from "@/lib/use-video-link-analysis";
import { LINK_ANALYSIS_OFF, cleanQuery } from "@/lib/video-link-analysis";
import { keepDescriptionInDraft } from "@/lib/video-link-run";
import { beginPhotoSearch, pendingVideoLinks } from "@/lib/video-context";
import { discardLocalFile } from "@/lib/video-frames";
import { themedStyles } from "@/theme/themed-styles";

type Stage =
  | { kind: "loading" }
  /** Lien qui ne mène à aucune vidéo reconnue : l'aide « capture d'écran d'abord ». */
  | { kind: "unknown" }
  /** Accord préalable (une fois par plateforme) avant de charger le lecteur officiel (écran d'avant, PLAYER_CONSENT_BY_PLAY_BUTTON à false). */
  | { kind: "consent" }
  /** Retours du build 3 : la toute première fois, rien n'est chargé ; le bouton Lecture vaut accord. */
  | { kind: "firstPlay" }
  /** Code d'intégration Instagram demandé au serveur. */
  | { kind: "preparing" }
  | { kind: "player"; html: string }
  /** Retours du build 5 : la pellicule (le lecteur ne peut pas lire ; `strip` null pendant la préparation). */
  | { kind: "filmstrip"; reason: FallbackReason; strip: VideoLinkFilmstripResponse | null }
  | { kind: "fallback"; reason: FallbackReason }
  | { kind: "web" }
  /** Lot « vidéo auto » : l'analyse du lien (question, accord, attente, moments, échec). */
  | { kind: "auto" }
  /** App iPhone : la capture d'écran choisie à la place de l'analyse (sur le site : « web »). */
  | { kind: "capture" };
/** « blurry » (lot 4b) : instantané flou et pas d'image du serveur, on reste sur le lecteur. « frame_failed »
 * (retours du build 5) : aucune image au premier essai, avec nos commandes, on reste aussi sur le lecteur. */
type Notice = "tap_to_play" | "leave" | "reloaded" | "blurry" | "frame_failed";
/** Les avis sous lesquels « Faire une capture à la place » s'affiche (l'autre moyen de chercher). */
const noticeWithCapture = (kind: Notice | null) => kind === "blurry" || kind === "frame_failed";
/** « Spotter ce moment » en cours (lot 4b) : l'instant du doigt, et ce que l'écran montre pendant l'attente. */
interface Moment {
  at: number | null;
  startedAt: number;
  /** L'image est demandée au serveur (« Image du moment en préparation… » ; jamais « nette » : rien ne dit à l'app si la règle de l'image nette est allumée). */
  askServer: boolean;
  /** Nos commandes étaient là : la carte prend leur place ; liseré, pastille et image figée sur la vidéo. */
  card: boolean;
  /** Instantané contrôlé : vignette, image figée, et sortie « Continuer avec l'image de l'écran ». */
  thumb: string | null;
  /** Plus de 10 s sans image : « Encore un instant… ». */
  slow: boolean;
  /** La ligne d'avis montrée au toucher, figée pendant le moment (rien n'apparaît ni ne disparaît). */
  notice: Notice | null;
}

const BASE_URL = playerBaseUrl(PUBLIC_WEB_URL);
/** Lot 4c : le script du cadre d'Instagram (null : interrupteur coupé ou origine illisible → la carte figée). */
const IG_FRAME_SCRIPT = INSTAGRAM_OUR_CONTROLS ? instagramFrameScript(hostOrigin(BASE_URL)) : null;
/** Instagram, lot 4c : « card » la carte figée (lot 4b, le repli) ; « looking » le script cherche la vidéo ;
 * « adopting » adopt envoyé ; « adopted » la vidéo seule, nos commandes. */
type IgMode = "card" | "looking" | "adopting" | "adopted";
/** Repli : 5 s après la première lecture sans aucun temps avec une durée, les commandes de TikTok reviennent. */
const CONTROLS_FALLBACK_MS = 5_000;
/** « Spotter ce moment » : l'instant noté au toucher (onPressIn) sert s'il a moins d'une seconde à l'activation. */
const TAP_FRESH_MS = 1_000;
/** PAUSED_SEEK_NUDGE : relance brève après la fin d'un geste, puis pause au premier temps ou après ce délai. */
const NUDGE_DELAY_MS = 300;
const NUDGE_PLAY_MS = 150;

function fallbackLead(reason: FallbackReason, platformName: string): string {
  if (reason === "consent_refused") return t.videoLink.fallbackLead.refused;
  // Retours du build 5 : la vraie raison (refus d'Instagram, définitif ; ou panne passagère, « Réessayer »).
  if (reason === "embed_not_playable") return t.videoLink.leadNotPlayable;
  if (reason === "embed_refused") return t.videoLink.leadRefused;
  if (retryOffered(reason) && platformName) return t.videoLink.leadBusy(platformName);
  if (reason === "snapshot_failed" || reason === "snapshot_blurry") return t.videoLink.fallbackLead.snapshot;
  if (reason === "server_unknown") return t.videoLink.fallbackLead.unchecked;
  return t.videoLink.fallbackLead.notHere;
}

/** Build 7 (lot 4) : « Ce lien s'ouvre dans Instagram », posé sur le bas de la carte (rien ne change de taille),
 * apparaît et s'efface en fondu (gardé sous « Réduire les animations »), puis disparaît seul. VoiceOver l'annonce
 * (noticeText). Aucun toucher : la carte reste utilisable dessous. */
function LeaveNotice({ text, onDone }: { text: string; onDone: () => void }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    const timer = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => done.current());
    }, LEAVE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [opacity]);
  return (
    <Animated.View pointerEvents="none" style={[styles.leaveOnCard, { opacity }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.leavePill}>
        <Text style={styles.leaveText} numberOfLines={2}>
          {text}
        </Text>
      </View>
    </Animated.View>
  );
}

function TopBar({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  return (
    <View style={styles.nav}>
      <Pressable onPress={onBack} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
        <Text style={styles.back}>‹ {t.common.back}</Text>
      </Pressable>
      <Pressable onPress={onClose} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
        <Text style={styles.close}>{t.spotter.close}</Text>
      </Pressable>
    </View>
  );
}

export default function VideoScreen() {
  const params = useLocalSearchParams<{ url?: string; search?: string }>();
  const url = typeof params.url === "string" ? params.url.trim() : "";
  const detection = detectLink(url);
  const platform = detection.kind === "supported" && isPlayerPlatform(detection.platform) ? detection.platform : null;
  // Build 9 (lot « TikTok officiel ») : derrière OFFICIAL_TIKTOK_SPOT (ÉTEINT), dans l'app iPhone, un lien TikTok
  // s'ouvre dans le lecteur officiel piloté (components/official-spot.tsx) ; tout repli rend l'écran du build 8 ci-dessous.
  const [officialFailed, setOfficialFailed] = useState(false);
  if (OFFICIAL_TIKTOK_SPOT && Platform.OS === "ios" && platform === "tiktok" && !officialFailed && !params.search) {
    return <OfficialTikTokEntry key={url} url={url} onFallback={() => setOfficialFailed(true)} />;
  }
  // Build 7 (voie B, lot « branchement ») : le lecteur de Spotto, app iPhone seulement, constante allumée, lien d'une
  // publication TikTok ou Instagram (components/spot-viewer-gate.tsx). Tout échec y rend le corps du build 6 ci-dessous,
  // inchangé. Ailleurs (site, Android, constante éteinte) : le corps du build 6, seul.
  if (NATIVE_VIEWER && Platform.OS === "ios" && platform !== null) {
    const search = typeof params.search === "string" && params.search.length > 0 ? params.search : null;
    const viewer = <SpotViewerGate key={url} url={url} platform={platform} search={search} renderBuild6={({ onConsentPlay, consentJustGiven, downloaded }) => <SharedVideo key={url} url={url} platform={platform} onConsentPlay={onConsentPlay} consentJustGiven={consentJustGiven} downloaded={downloaded} />} />;
    // Build 9 (lot « Instagram prévisible ») : un lien Instagram, dans l'app iPhone seulement, passe d'abord par la
    // pré-lecture des oui/non (components/instagram-precheck-gate.tsx) : non lisible → la carte « À voir dans
    // Instagram » ; lisible ou inconnu → l'écran ci-dessus, tel quel. INSTAGRAM_ELSEWHERE_CARD éteint : rien ne change.
    if (INSTAGRAM_ELSEWHERE_CARD && Platform.OS === "ios" && platform === "instagram") {
      return (
        <InstagramPrecheckGate key={url} url={url}>
          {viewer}
        </InstagramPrecheckGate>
      );
    }
    return viewer;
  }
  // Un lien par ouverture de l'écran : un autre lien ouvre un nouvel écran.
  return <SharedVideo key={url} url={url} platform={platform} />;
}

/** `onConsentPlay` (build 7, lot « branchement », seulement depuis SpotViewerGate) : le « Lecture » de l'accord, une fois
 * l'accord retenu, lance l'obtention par le téléphone au lieu de charger le lecteur officiel. `consentJustGiven` : repli
 * juste après ce « Lecture » ; la première décision vaut ce toucher (la vidéo joue, comme au build 6). `downloaded` :
 * repli après un téléchargement (relecture finale) — la phrase « …sans téléchargement » n'est pas affichée, elle serait
 * fausse. Absents : le build 6. */
function SharedVideo({ url, platform: linkPlatform, onConsentPlay, consentJustGiven, downloaded }: { url: string; platform: PlayerPlatform | null; onConsentPlay?: () => void; consentJustGiven?: boolean; downloaded?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const embedWidth = Math.floor(Math.min(screen.width - 2 * space.md, 400));
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  // Zone d'actions sous la vidéo, mesurée (null avant la première mesure : estimée).
  const [actionsHeight, setActionsHeight] = useState<number | null>(null);
  // Notre barre de lecture (« ours »), ou les commandes de TikTok si elle ne reçoit aucun temps (repli).
  const [controlsMode, setControlsMode] = useState<"ours" | "tiktok">("ours");
  const controlsModeRef = useRef<"ours" | "tiktok">("ours");
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState<PlayerSound>("unknown");
  const [progress, setProgress] = useState<{ currentTime: number; duration: number } | null>(null);
  // Image du moment demandée au serveur (lot 1) : seule la valeur exacte `true` l'allume.
  const [frameEnabled, setFrameEnabled] = useState(false);
  // Lot 4a : l'image du moment aussi pour Instagram (valeur exacte `true`, avec `frame`).
  const [frameInstagramEnabled, setFrameInstagramEnabled] = useState(false);
  const [lookup, setLookup] = useState<VideoLookupResponse | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  // Lot 4c : le nom du compte lu dans la page d'Instagram, pour la ligne sous la vidéo SEULEMENT
  // (jamais dans pendingVideoLinks, jamais dans le contexte du spot ; `handle` reste celui du serveur ou du lien).
  const [pageHandle, setPageHandle] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  // Pièce entourée sur l'écran des moments : le défilement s'arrête pendant le tracé.
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(false);
  const [embedSize, setEmbedSize] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"spot" | "photo" | null>(null);
  // Lot « vidéo auto » : analyse d'un lien allumée sur le serveur (faux tant qu'il ne l'a pas dit).
  const [analysisEnabled, setAnalysisEnabled] = useState(false);
  // Lot « propositions » : « Voir les propositions de l'IA » permis par le serveur (faux tant qu'il ne l'a pas dit).
  const [piecesEnabled, setPiecesEnabled] = useState(false);
  // « La vidéo d'abord » : le lecteur qui vient d'échouer n'est plus reproposé sur l'écran de l'analyse.
  const [playerBroken, setPlayerBroken] = useState<FallbackReason | null>(null);
  const { importing, importVideo } = useVideoImport(setMessage);
  const webRef = useRef<WebView>(null);
  const frameRef = useRef<View>(null);
  // Refs lues après un `await` ou dans un message du lecteur : jamais l'état d'un rendu précédent.
  const alive = useRef(true);
  const readyRef = useRef(false);
  // Le lecteur a répondu (même s'il attend un toucher) : plus de remplacement au bout de 12 s.
  const answered = useRef(false);
  // L'analyse allumée, lue par fallback() depuis un minuteur ou un message de la vue web.
  const analysisRef = useRef(false);
  const lastTime = useRef<number | null>(null);
  const crashed = useRef(false);
  // Une durée > 0 est arrivée du lecteur (notre barre marche) ; la première lecture a été vue.
  const gotDuration = useRef(false);
  const sawPlaying = useRef(false);
  const spotAbort = useRef<AbortController | null>(null);
  // Lot 4b. Heure d'arrivée du dernier temps (ou du dernier saut demandé), dernier état du lecteur, dernier saut.
  const lastTimeAt = useRef<number | null>(null);
  const playerState = useRef<PlayerState | null>(null);
  const lastSeekAt = useRef<number | null>(null);
  // Glissé en cours (barre) : les temps du lecteur n'écrivent plus la position, l'écran ne se re-dessine pas.
  const scrubbing = useRef(false);
  // Amorçage : son état, ses minuteries, le voile ; le premier Lecture remet le son (il a été coupé).
  const primeRef = useRef<PrimeState | null>(null);
  // Les 4 s de l'amorçage ont commencé (premier message de la page hôte).
  const primeArmed = useRef(false);
  const primeTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const primeNext = useRef(PLAYER_OPEN_PAUSED);
  /** Build 7 : repli juste après le « Lecture » de l'accord (SpotViewerGate) : la première décision vaut ce toucher. */
  const freshConsent = useRef(consentJustGiven === true);
  const unmuteOnPlay = useRef(false);
  const [veiled, setVeiled] = useState(false);
  // Lecture automatique refusée (3002) : la couche tactile s'efface, le membre touche le lecteur lui-même.
  const [autoplayRefused, setAutoplayRefused] = useState(false);
  // Le même, lu par les messages du lecteur sans attendre un nouveau rendu.
  const autoplayRefusedRef = useRef(false);
  const refuseAutoplay = (value: boolean) => {
    autoplayRefusedRef.current = value;
    setAutoplayRefused(value);
  };
  // « Spotter ce moment » : l'instant noté au toucher, le moment en cours, la raison d'un arrêt.
  const tapRef = useRef<{ at: number | null; tappedAt: number } | null>(null);
  const [moment, setMoment] = useState<Moment | null>(null);
  const stopReason = useRef<"use_screen" | "cancel" | null>(null);
  // Comment le membre a visé depuis le dernier « Spotter ce moment » (statistique `adjusted`).
  const aimed = useRef({ drag: false, step: false });
  // PAUSED_SEEK_NUDGE (coupé) : relance brève après un geste, en pause.
  const nudge = useRef<{ target: number; timer: ReturnType<typeof setTimeout> | null; phase: "wait" | "playing" } | null>(null);
  // Lot 4c, Instagram : où en est la poignée de main (ref lue par les messages et les minuteries), si le script
  // est donné à la vue web de cette génération, le format de la vidéo, ses minuteries, et la durée annoncée.
  const [igMode, setIgModeState] = useState<IgMode>("card");
  // Build 7 (lot 4) : la place de la carte d'Instagram, fixée une fois sa taille connue (captures 01-02).
  const [cardRoom, setCardRoom] = useState<CardRoom | null>(null);
  const igModeRef = useRef<IgMode>("card");
  const setIgMode = (value: IgMode) => {
    igModeRef.current = value;
    setIgModeState(value);
  };
  const [igScripted, setIgScripted] = useState(false);
  const [igAspect, setIgAspect] = useState<number | null>(null);
  const igTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const igFoundArmed = useRef(false);
  const igDuration = useRef<number | null>(null);
  // La toute première vidéo Instagram (l'appui sur Lecture vaut demande de lecture) : elle démarre à l'adoption.
  const igPlayOnAdopt = useRef(false);
  // Retours du build 5 : « Spotter ce moment » sans aucune image, échecs de suite (le deuxième quitte le lecteur).
  const spotFailures = useRef(0);
  // La pellicule : annoncée par le serveur (valeur exacte `true`), déjà essayée pour ce lien, sa demande en cours,
  // l'image montrée. Refs lues par fallback() depuis une minuterie ou un message de la vue web.
  const filmstripAnnounced = useRef(false);
  const filmstripTried = useRef(false);
  const filmstripAbort = useRef<AbortController | null>(null);
  const filmstripSpotting = useRef(false);
  const [filmIndex, setFilmIndex] = useState(0);

  const link: VideoLink | null = lookup?.link ?? null;
  const linkRef = useRef<VideoLink | null>(null);
  linkRef.current = link;
  const platform: PlayerPlatform | null = link?.platform ?? linkPlatform;
  const name = platform ? t.spotter.platformName[platform] : "";
  // Build 7 (lot 4) : lien Instagram « /p/ » (photo, carrousel ou vidéo) → textes neutres.
  const post = platform === "instagram" && isInstagramPost(link?.canonicalUrl ?? url);
  // Retours du build 7 : l'ouverture d'un lien court TikTok (vidéo ou photos, on ne sait pas encore) ou d'une publication
  // TikTok de photos dit « Ouverture de la publication… », comme l'attente du lecteur de Spotto juste avant : jamais
  // « vidéo » puis « publication » sur la même page. Seule cette phrase d'ouverture change.
  const neutralOpening = post || (platform === "tiktok" && (parseVideoLink(url)?.kind === "tiktok_short" || /\/photo\/\d/.test(url)));
  const openUrl = platform ? videoOpenUrl(url, platform, link) : null;
  const isTikTokPlayer = stage.kind === "player" && platform === "tiktok";
  // Lot 4c : nos commandes (barre, pas, toucher, carte du moment) pour TikTok (mode « ours ») ET pour
  // Instagram une fois la vidéo adoptée par le script ; jamais sur la carte figée.
  const hasOurControls = stage.kind === "player" && ((platform === "tiktok" && controlsMode === "ours") || (platform === "instagram" && igMode === "adopted"));
  // Le lecteur qui obéit à pause (TikTok, même en repli ; Instagram adopté).
  const playerTalks = stage.kind === "player" && (platform === "tiktok" || (platform === "instagram" && igMode === "adopted"));
  // Instagram, script en route (sous le voile) : la place de la barre est gardée (au repos), rien ne saute.
  const igPending = stage.kind === "player" && platform === "instagram" && (igMode === "looking" || igMode === "adopting");
  const igOurControls = IG_FRAME_SCRIPT !== null;
  const ourControls = (platform === "tiktok" && controlsMode === "ours") || (platform === "instagram" && igOurControls && (stage.kind === "firstPlay" || igMode !== "card"));
  // La pellicule : le format de ses images (borné entre 9:16 et 1:1 par playerLayout).
  const filmFirst = stage.kind === "filmstrip" ? (stage.strip?.frames[0] ?? null) : null;
  const layout = playerLayout(
    screen.width,
    screen.height - insets.top - insets.bottom,
    actionsHeight ?? estimatedActionsHeight({ analysis: analysisEnabled, firstPlay: stage.kind === "firstPlay", controls: ourControls || stage.kind === "filmstrip" }),
    // Instagram (lot 4c) : le format de la vidéo dès « found » (borné entre 9:16 et 1:1) ; sinon 9:16.
    filmFirst ? filmFirst.width / filmFirst.height : platform === "instagram" && igMode !== "card" && igAspect !== null ? igAspect : undefined
  );
  // Build 7 (lot 4) : la carte d'Instagram a dit sa taille et la zone d'actions est mesurée : sa place est fixée,
  // un avis ou une ligne de plus sous la carte ne la rétrécit plus (ni ses points coupés).
  const screenKey = `${screen.width}x${screen.height}`;
  const igCardShown = stage.kind === "player" && platform === "instagram" && igMode === "card";
  useEffect(() => {
    if (!igCardShown) return;
    const next = freezeCardRoom(cardRoom, { screen: screenKey, available: layout.height, reported: embedSize, measured: actionsHeight !== null });
    if (next !== cardRoom) setCardRoom(next);
  }, [igCardShown, cardRoom, screenKey, layout.height, embedSize, actionsHeight]);
  // « Regarder dans le lecteur » seulement s'il peut vraiment s'ouvrir : vidéo
  // reconnue par le serveur (sans elle, decide() tombe sur l'écran de secours)
  // et même décision que decide() pour le reste (lib/player-decision.ts).
  const withPlayer = platform !== null && link !== null && playerOffered({ platform, os: Platform.OS, build: features, server: lookup?.players ?? null, snapshotReady: snapshotAvailable });
  const auto = useVideoLinkAnalysis({
    active: analysisEnabled,
    pieces: piecesEnabled,
    url: link?.canonicalUrl ?? url,
    platform,
    origin: Platform.OS === "web" ? "web" : "app",
    onDeclined: () => showCapture(),
  });
  // La description, lue par une photo choisie ou déposée (le dépôt garde la fonction de son premier rendu).
  const queryRef = useRef("");
  queryRef.current = auto.query;
  const keptQuery = cleanQuery(auto.query);
  // L'état de l'analyse, lu par fallback() depuis un minuteur ou un message de la vue web.
  const phaseRef = useRef(auto.phase.kind);
  phaseRef.current = auto.phase.kind;

  useEffect(
    () => () => {
      alive.current = false;
      // Écran quitté pendant « Spotter ce moment » : la demande au serveur est abandonnée.
      spotAbort.current?.abort();
      filmstripAbort.current?.abort();
      clearPrimeTimers();
      clearIgTimers();
      cancelNudge();
    },
    []
  );

  function clearPrimeTimers() {
    for (const timer of primeTimers.current) clearTimeout(timer);
    primeTimers.current = [];
  }

  function clearIgTimers() {
    for (const timer of igTimers.current) clearTimeout(timer);
    igTimers.current = [];
  }

  function fallback(reason: FallbackReason) {
    if (!alive.current) return;
    clearPrimeTimers();
    clearIgTimers();
    primeRef.current = null;
    setVeiled(false);
    // Retours du build 5 : le lecteur Instagram ne peut pas lire, la pellicule est annoncée → elle d'abord
    // (une fois par lien) ; son échec ramène ici, à l'écran de secours avec la même raison.
    if (afterUnplayable({ reason, platform, os: Platform.OS, announced: filmstripAnnounced.current, linkKnown: linkRef.current !== null, tried: filmstripTried.current }) === "filmstrip") {
      if (platform) track("player_unavailable", { platform, reason, next: "filmstrip", link_platform: platform });
      setPlayerBroken(reason);
      return void startFilmstrip(reason);
    }
    // App iPhone, analyse allumée : la recherche automatique ; sinon l'écran de secours, comme avant.
    // Analyse déjà en échec (limite du jour, vidéo privée…) : l'écran de secours, qui dit pourquoi.
    const next = afterPlayerFailure({ os: Platform.OS, analysis: analysisRef.current, aiFailed: phaseRef.current === "failed" });
    if (platform) track("player_unavailable", { platform, reason, next, link_platform: platform });
    // Le lecteur qui vient d'échouer n'est plus reproposé, même après un retour à l'analyse.
    if (reason !== "consent_refused") setPlayerBroken(reason);
    if (next === "ai") {
      setMessage(null);
      return setStage({ kind: "auto" });
    }
    setStage({ kind: "fallback", reason });
  }

  /** La pellicule (retours du build 5) : quelques images fixes de toute la vidéo, demandées à notre serveur ;
   * l'attente a son délai (api.ts) ; échec : l'écran de secours de l'étape 1, avec la raison du lecteur. */
  async function startFilmstrip(reason: FallbackReason) {
    const video = linkRef.current;
    if (!video) return;
    filmstripTried.current = true;
    filmstripAbort.current?.abort();
    const controller = new AbortController();
    filmstripAbort.current = controller;
    setFilmIndex(0);
    setMessage(null);
    setStage({ kind: "filmstrip", reason, strip: null });
    try {
      const strip = await fetchVideoLinkFilmstrip(video.canonicalUrl, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      if (platform) track("player_filmstrip", { result: "shown", link_platform: platform });
      setStage({ kind: "filmstrip", reason, strip });
    } catch {
      if (!alive.current || controller.signal.aborted) return;
      if (platform) track("player_filmstrip", { result: "failed", link_platform: platform });
      fallback(reason);
    } finally {
      if (filmstripAbort.current === controller) filmstripAbort.current = null;
    }
  }

  /** La pellicule : la barre ou les pas montrent l'image la plus proche (déjà espacé par la barre). */
  function filmSeek(seconds: number) {
    if (stage.kind !== "filmstrip" || !stage.strip) return;
    const index = nearestStopIndex(
      stage.strip.frames.map((frame) => frame.timeSeconds),
      seconds
    );
    setFilmIndex(index);
  }

  /** « Spotter ce moment » sur la pellicule : immédiat, l'image est déjà sur le téléphone (en mémoire, « data: ») ;
   * elle suit le chemin d'une photo, avec son instant. Aucune demande ne part. */
  function spotFilmstrip() {
    if (stage.kind !== "filmstrip" || !stage.strip || !platform || filmstripSpotting.current) return;
    const frame = stage.strip.frames[Math.min(filmIndex, stage.strip.frames.length - 1)];
    if (!frame) return;
    filmstripSpotting.current = true;
    setTimeout(() => {
      filmstripSpotting.current = false;
    }, TAP_FRESH_MS);
    const adjusted = aimed.current.drag ? (aimed.current.step ? "both" : "drag") : aimed.current.step ? "step" : "none";
    aimed.current = { drag: false, step: false };
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    track("player_spot", { platform, image_source: "filmstrip", adjusted, link_platform: platform });
    const videoContext = { url: link?.canonicalUrl ?? url, platform, creatorHandle: handle, source: "instagram_player" as const, momentSeconds: momentSeconds(frame.timeSeconds) };
    beginFromPhoto(frame.image, { width: frame.width, height: frame.height }, { video: videoContext });
    keepDescriptionInDraft(queryRef.current);
    router.push({ pathname: "/spot/lancer", params: { source: "photo" } });
  }

  /** Lecteur permis : la page hôte, écrite par l'app (TikTok : l'identifiant seul ; Instagram : le code du serveur). */
  async function startPlayer(video: VideoLink) {
    readyRef.current = false;
    answered.current = false;
    gotDuration.current = false;
    lastTime.current = null;
    sawPlaying.current = false;
    lastTimeAt.current = null;
    lastSeekAt.current = null;
    playerState.current = null;
    spotFailures.current = 0;
    setReady(false);
    setEmbedSize(null);
    setCardRoom(null);
    setPlaying(false);
    setProgress(null);
    refuseAutoplay(false);
    const title = video.platform === "instagram" && isInstagramPost(video.canonicalUrl) ? t.player.postTitle(t.spotter.platformName[video.platform]) : t.player.frameTitle(t.spotter.platformName[video.platform]);
    if (video.platform === "tiktok") {
      // Lot 4b : ouverte en pause (amorçage), sauf juste après l'appui sur Lecture, et jamais en repli.
      if (primeNext.current && controlsModeRef.current === "ours") beginPrime();
      else primeRef.current = null;
      // Commandes de TikTok cachées (notre barre dessous), ou les siennes après le repli.
      const html = tiktokHostPage(video.videoKey, title, controlsModeRef.current === "tiktok" ? TIKTOK_PLAYER_PARAMS_NATIVE : undefined);
      return html ? setStage({ kind: "player", html }) : fallback("player_error");
    }
    setStage({ kind: "preparing" });
    // Lot 4c : le script du cadre (sauf interrupteur coupé), le voile jusqu'à l'adoption ; sans script, la carte figée.
    clearIgTimers();
    primeRef.current = null;
    igFoundArmed.current = false;
    igDuration.current = null;
    setIgAspect(null);
    const scripted = IG_FRAME_SCRIPT !== null;
    setIgScripted(scripted);
    setIgMode(scripted ? "looking" : "card");
    igPlayOnAdopt.current = !primeNext.current;
    setVeiled(scripted);
    try {
      const embed = await fetchInstagramEmbed(video.canonicalUrl);
      if (!alive.current) return;
      if (embed.creatorHandle) {
        setHandle(embed.creatorHandle);
        void pendingVideoLinks.learn(url, { creatorHandle: embed.creatorHandle });
      }
      const html = instagramHostPage(embed.html, title);
      if (!html) return fallback("embed_unavailable");
      // Lot 4c : si le cadre d'Instagram ne se charge jamais (ni « embedReady » ni « found »), la carte quand même
      // au bout de 10 s (avant l'écran de secours des 12 s) : le voile ne reste jamais.
      if (scripted) igTimers.current.push(setTimeout(() => igToCard("not_found"), PLAYER_TIMINGS.primeBackstopMs));
      return setStage({ kind: "player", html });
    } catch (error) {
      // Retours du build 5 : 404 « embed_unavailable » (Meta refuse, définitif), 503 / 429 / réseau
      // (passager : « Réessayer »), le reste (404 « player_off »…) : la phrase d'avant.
      if (!alive.current) return;
      fallback(embedFailureReason(error));
    }
  }

  async function decide(response: VideoLookupResponse | null, consentOverride?: "refused" | true) {
    if (consentOverride === undefined && freshConsent.current) consentOverride = true;
    freshConsent.current = false;
    const video = response?.link ?? null;
    const videoPlatform = video?.platform ?? linkPlatform;
    if (!videoPlatform) return setStage({ kind: "unknown" });
    const consent = consentOverride ?? (!PLAYER_CONSENT_GATE || (await readPlayerConsent())[videoPlatform]);
    if (!alive.current) return;
    const decision = decidePlayer({
      platform: videoPlatform,
      os: Platform.OS,
      build: features,
      server: response ? response.players : null,
      snapshotReady: snapshotAvailable,
      consent,
    });
    if (decision.kind === "web") return setStage({ kind: "web" });
    if (decision.kind === "fallback") return fallback(decision.reason);
    // Retours du build 3 : le bouton Lecture vaut accord ; l'écran d'accord d'avant reste joignable par la constante.
    if (decision.kind === "consent") return setStage(PLAYER_CONSENT_BY_PLAY_BUTTON ? { kind: "firstPlay" } : { kind: "consent" });
    // Le membre vient de toucher Lecture (accord donné à l'instant) : la vidéo joue, pas d'amorçage.
    primeNext.current = PLAYER_OPEN_PAUSED && consentOverride !== true;
    if (video) void startPlayer(video);
    else fallback("server_unknown");
  }

  async function load() {
    setStage({ kind: "loading" });
    setMessage(null);
    if (!linkPlatform) return setStage({ kind: "unknown" });
    // Analyse d'un lien (et ses propositions) : seule la valeur exacte `true` allume ; erreur, serveur plus ancien : tout coupé, l'écran d'avant.
    const [response, status] = await Promise.all([lookupVideoLink(url).catch(() => null), fetchVideoLinkAnalysisStatus().catch(() => LINK_ANALYSIS_OFF)]);
    if (!alive.current) return;
    // Une seule voie (lot 4b) : la SEULE porte de l'analyse d'un lien. Constante fausse : rien n'est offert,
    // et aucune demande liée à l'analyse ne part (ni analyse, ni lecture de son accord).
    const enabled = LINK_AI_OFFERED && status.enabled;
    setLookup(response);
    analysisRef.current = enabled;
    setAnalysisEnabled(enabled);
    setPiecesEnabled(LINK_AI_OFFERED && status.pieces);
    setFrameEnabled(status.frame);
    setFrameInstagramEnabled(status.frameInstagram);
    // Retours du build 5 : la pellicule, seulement si le serveur l'annonce (valeur exacte `true`, avec Instagram).
    filmstripAnnounced.current = status.filmstrip === true;
    if (response?.link) {
      setHandle(response.link.creatorHandle);
      void pendingVideoLinks.learn(url, { url: response.link.canonicalUrl, creatorHandle: response.link.creatorHandle });
    }
    // Lien que le serveur ne reconnaît pas : l'aide habituelle. Serveur injoignable ou TikTok
    // momentanément muet : pas de lecteur (ses interrupteurs sont inconnus), l'écran de secours.
    if (response && !response.link) {
      const transient = response.linkIssue === "unreachable" || response.linkIssue === "rate_limited";
      if (!transient) return setStage({ kind: "unknown" });
      if (enabled) return setStage({ kind: "auto" });
      return void decide(null);
    }
    // « La vidéo d'abord » : sur l'app iPhone, le lecteur (accord, puis lecteur) quand il peut s'ouvrir.
    const offered = response?.link ? playerOffered({ platform: response.link.platform, os: Platform.OS, build: features, server: response.players, snapshotReady: snapshotAvailable }) : false;
    if (openingPath({ os: Platform.OS, offered, analysis: enabled }) === "auto") return setStage({ kind: "auto" });
    void decide(response);
  }

  /** Le lecteur officiel (iPhone), proposé à côté de l'analyse : accord, lecteur, ou écran de secours. */
  function openPlayerPath() {
    setMessage(null);
    void decide(lookup);
  }

  /** La capture d'écran à la place de l'analyse : sur le site, la consigne d'avant ; sur iPhone, les trois gestes.
   * Plan B en un geste (lot « recherche confiance ») : le lien repart pour 10 minutes d'attente (la capture
   * ajoutée lui sera associée, même après une longue analyse), et la description sera reprise (openPicked). */
  function showCapture() {
    if (!alive.current) return;
    // « Spotter ce moment » encore en attente (lien sous la carte Instagram) : arrêté comme par « Annuler »,
    // rien ne part, l'instantané est effacé, et le membre n'est pas emmené ensuite sur « Entourez la pièce ».
    if (spotAbort.current) {
      stopReason.current = "cancel";
      spotAbort.current.abort();
      setMoment(null);
    }
    // La pellicule encore en préparation : abandonnée (rien ne s'affiche ensuite par-dessus la capture).
    filmstripAbort.current?.abort();
    setMessage(null);
    if (platform) void pendingVideoLinks.hold({ url: link?.canonicalUrl ?? url, platform, creatorHandle: handle });
    setStage({ kind: Platform.OS === "web" ? "web" : "capture" });
  }

  function backToAuto() {
    // « Spotter ce moment » encore en attente (image du serveur : jusqu'à 30 s) : abandonné, rien ne part
    // par-dessus l'analyse, l'instantané est effacé (spotMoment, finally).
    spotAbort.current?.abort();
    setMessage(null);
    // Après un échec : la question de nouveau, la description gardée (jamais le même échec réaffiché).
    if (auto.phase.kind === "failed") auto.editQuery();
    setStage({ kind: "auto" });
  }

  useEffect(() => {
    void load();
    // Une seule fois par lien.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lecteur muet 12 s : la recherche automatique ou l'écran de secours. Un lecteur qui a
  // répondu mais attend un toucher (lecture automatique refusée) n'est pas remplacé.
  useEffect(() => {
    if (stage.kind !== "player" || ready) return;
    const timer = setTimeout(() => {
      if (alive.current && !answered.current) fallback("no_answer");
    }, PLAYER_TIMINGS.noAnswerMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, ready, generation]);

  /** Pause par la commande du lecteur : TikTok (commande officielle), Instagram adopté (lot 4c, notre script) ;
   * la carte d'Instagram figée n'en a aucune. */
  // Lue par une ref : la fonction ne change pas quand Instagram est adopté ou revient à la carte (sinon le
  // retour d'« Entourez la pièce », ci-dessous, se rejouerait et effacerait un moment en cours).
  const playerTalksRef = useRef(false);
  playerTalksRef.current = playerTalks;
  const pausePlayer = useCallback(() => {
    if (playerTalksRef.current && readyRef.current) webRef.current?.postMessage(playerCommand("pause"));
  }, []);

  // Arrière-plan, ou écran recouvert (« Entourez la pièce ») : la vidéo s'arrête où elle est.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") pausePlayer();
    });
    return () => subscription.remove();
  }, [pausePlayer]);
  // Retour d'« Entourez la pièce » (lot 4b) : plus de moment, d'image figée ni de liseré ; la barre revient,
  // la vidéo en pause à l'instant pris (elle a été mise en pause en quittant l'écran).
  useFocusEffect(
    useCallback(() => {
      setMoment(null);
      return () => pausePlayer();
    }, [pausePlayer])
  );

  // « Spotter ce moment » sans image après 10 s : « Encore un instant… » (et la sortie par l'image de l'écran).
  const momentStartedAt = moment?.startedAt ?? null;
  useEffect(() => {
    if (momentStartedAt === null) return;
    const timer = setTimeout(() => setMoment((current) => (current && current.startedAt === momentStartedAt ? { ...current, slow: true } : current)), PLAYER_TIMINGS.momentSlowMs);
    return () => clearTimeout(timer);
  }, [momentStartedAt]);

  function noticeText(kind: Notice | null): string | null {
    if (kind === "tap_to_play") return t.player.tapToPlay;
    if (kind === "reloaded") return t.player.reloaded;
    if (kind === "leave") return t.player.leaveLink(name);
    if (kind === "blurry") return t.player.moment.blurry;
    if (kind === "frame_failed") return t.player.frameFailed;
    return null;
  }
  const announced = noticeText(notice);
  useEffect(() => {
    if (announced) AccessibilityInfo.announceForAccessibility(announced);
  }, [announced]);
  // Lecteur en échec, l'analyse prend le relais : VoiceOver le dit, seulement quand la phrase
  // s'affiche vraiment au-dessus de la question (jamais sur un ancien échec de l'analyse).
  const playerLeadShown = playerBroken !== null && stage.kind === "auto" && auto.phase.kind === "ask";
  useEffect(() => {
    if (playerLeadShown && playerBroken) AccessibilityInfo.announceForAccessibility(playerBroken === "snapshot_failed" || playerBroken === "snapshot_blurry" ? t.videoLinkAuto.playerLead.snapshot : t.videoLinkAuto.playerLead.notHere);
  }, [playerLeadShown, playerBroken]);

  function markReady() {
    if (readyRef.current) return;
    readyRef.current = true;
    setReady(true);
    setNotice((current) => (current === "tap_to_play" ? null : current));
  }

  // ---- Amorçage (lot 4b) : la vidéo TikTok s'ouvre en pause sur sa première image, son coupé ----

  /** Page TikTok (re)chargée avec nos commandes : voile posé. Les 4 s comptent à partir du premier message de
   * la page (armPrime) ; si la page ne dit jamais rien, une minuterie de secours lève le voile avant les 12 s. */
  function beginPrime() {
    clearPrimeTimers();
    primeRef.current = "waitingReady";
    primeArmed.current = false;
    unmuteOnPlay.current = false;
    setVeiled(true);
    primeTimers.current.push(setTimeout(() => primeEvent({ kind: "primeTimeout" }), PLAYER_TIMINGS.primeBackstopMs));
  }

  /** Premier message de la page hôte pendant l'amorçage : la page est chargée, les 4 s commencent. */
  function armPrime() {
    if (primeArmed.current || primeOver(primeRef.current)) return;
    primeArmed.current = true;
    primeTimers.current.push(setTimeout(() => primeEvent({ kind: "primeTimeout" }), PLAYER_TIMINGS.primeMs));
  }

  /** Un message du lecteur (ou une minuterie) fait avancer l'amorçage : ses commandes partent, dans l'ordre. Jamais « play ». */
  function primeEvent(event: PrimeEvent) {
    const current = primeRef.current;
    if (!alive.current) return;
    // Amorçage abandonné (minuterie) avant que le lecteur ne soit prêt : le son est quand même coupé à son
    // « prêt » tardif (au pire le build 4, son coupé) ; le premier Lecture du membre le remettra.
    for (const command of primeLateCommands(current, event)) {
      sendCommand(playerCommand(command));
      unmuteOnPlay.current = true;
      setSound("muted");
    }
    if (current === null || primeOver(current)) return;
    const next = primeStep(current, event);
    if (next.state === current) return;
    primeRef.current = next.state;
    for (const command of next.commands) {
      // seekTo 0 par seekVideo : comme un saut du membre, un temps d'avant (déjà en route) est ignoré 400 ms.
      if (command === "seekStart") seekVideo(0);
      else sendCommand(playerCommand(command));
      if (command === "mute") {
        unmuteOnPlay.current = true;
        setSound("muted");
      }
    }
    if (next.state === "pausing") primeTimers.current.push(setTimeout(() => primeEvent({ kind: "pauseTimeout" }), PLAYER_TIMINGS.primePauseMs));
    if (next.state === "seeking") primeTimers.current.push(setTimeout(() => primeEvent({ kind: "seekTimeout" }), PLAYER_TIMINGS.primeSeekMs));
    if (!primeOver(next.state)) return;
    // Fin : le voile se lève. Prête : en pause à 0:00,0, barre active ; sinon le lecteur tel qu'il est (build 4).
    clearPrimeTimers();
    setVeiled(false);
    if (next.state === "primed") {
      // L'état réel du lecteur : s'il n'a pas obéi à « pause », notre bouton reste « Pause » et marche.
      setPlaying(playerState.current === "playing" || playerState.current === "buffering");
      lastTime.current = 0;
      lastTimeAt.current = Date.now();
      lastSeekAt.current = lastTimeAt.current;
      setProgress((value) => (value ? { ...value, currentTime: 0 } : value));
    }
    const result = next.state === "primed" ? "ready" : event.kind === "error" ? "autoplay_refused" : "timeout";
    if (platform) track("player_prime", { result, link_platform: platform });
  }

  function onHostMessage(hostMessage: HostMessage) {
    if (isPlayerAnswer(hostMessage)) answered.current = true;
    armPrime();
    if (hostMessage.kind === "other") {
      if (__DEV__) console.info("[player] message", hostMessage.type, hostMessage.origin);
      return;
    }
    if (hostMessage.kind === "size") return setEmbedSize(hostMessage.height);
    // Lot 4c, Instagram : la poignée de main, le toucher, le nom du compte, les erreurs du script.
    if (hostMessage.kind === "igFound") return igFound(hostMessage.duration, hostMessage.width, hostMessage.height);
    if (hostMessage.kind === "igAdopted") return igAdopted(hostMessage.currentTime);
    if (hostMessage.kind === "igTap") return igTap();
    // Le nom du compte lu dans la page : gardé à part (celui du serveur d'abord, voir videoLabel) ; il reste
    // à l'écran (ni envoyé au serveur, ni gardé dans pendingVideoLinks, ni dans le contexte du spot).
    if (hostMessage.kind === "author") return setPageHandle((current) => current ?? hostMessage.handle);
    if (hostMessage.kind === "igError") return igError(hostMessage.code);
    // Instagram : l'état, le temps et le son ne comptent qu'une fois la vidéo adoptée (jamais sur la carte figée).
    if (platform === "instagram" && igModeRef.current !== "adopted" && (hostMessage.kind === "state" || hostMessage.kind === "time" || hostMessage.kind === "muted")) return;
    if (hostMessage.kind === "embedReady") igEmbedReady();
    if (hostMessage.kind === "ready") primeEvent({ kind: "ready" });
    if (hostMessage.kind === "error") {
      primeEvent({ kind: "error", code: hostMessage.code });
      if (tiktokErrorAction(hostMessage.code) === "tap_to_play") {
        refuseAutoplay(true);
        return setNotice("tap_to_play");
      }
      return fallback("player_error");
    }
    if (hostMessage.kind === "state") {
      // L'état noté d'abord : la fin de l'amorçage le lit.
      playerState.current = hostMessage.state;
      primeEvent({ kind: "state", state: hostMessage.state });
      const nowPlaying = hostMessage.state === "playing" || hostMessage.state === "buffering";
      // Relance brève de PAUSED_SEEK_NUDGE : l'icône ne clignote pas.
      if (!nudge.current) setPlaying(nowPlaying);
      if (hostMessage.state === "playing") {
        sawPlaying.current = true;
        // Lecture automatique refusée (3002) puis lancée par le membre sur le lecteur de TikTok : c'est son
        // premier Lecture, le son revient (unMute), comme par notre bouton.
        if (autoplayRefusedRef.current && unmuteOnPlay.current && primeOver(primeRef.current)) {
          unmuteOnPlay.current = false;
          sendCommand(playerCommand("unMute"));
          setSound("on");
        }
        refuseAutoplay(false);
        // Instagram : la vidéo joue enfin (toucher du membre après un refus) ; la phrase « Touchez la vidéo… » s'efface.
        if (platform === "instagram") setNotice((current) => (current === "tap_to_play" ? null : current));
      }
    }
    if (hostMessage.kind === "muted") setSound(hostMessage.muted ? "muted" : "on");
    if (hostMessage.kind === "time") {
      primeEvent({ kind: "time", currentTime: hostMessage.currentTime, duration: hostMessage.duration });
      if (nudge.current?.phase === "playing") finishNudge();
      const now = Date.now();
      // Pendant le glissé, ou juste après un saut demandé, un temps d'avant ne remplace pas la position choisie.
      const accepted = !scrubbing.current && !nudge.current && acceptPlayerTime({ now, lastSeekAt: lastSeekAt.current, target: lastTime.current, currentTime: hostMessage.currentTime });
      if (accepted) {
        lastTime.current = hostMessage.currentTime;
        lastTimeAt.current = now;
        if (hostMessage.duration > 0) {
          gotDuration.current = true;
          setProgress({ currentTime: hostMessage.currentTime, duration: hostMessage.duration });
        }
      } else if (hostMessage.duration > 0 && !gotDuration.current) {
        gotDuration.current = true;
        setProgress({ currentTime: lastTime.current ?? 0, duration: hostMessage.duration });
      }
    }
    if (hostMessage.kind === "embedReady" || isPlaybackSignal(hostMessage)) markReady();
  }

  // ---- Instagram (lot 4c) : la vidéo seule, nos commandes — sinon la carte figée du lot 4b ----

  /** Nos commandes, lues dans les refs (après une attente ou depuis un message) : TikTok « ours » ou Instagram adopté. */
  function ourControlsNow(): boolean {
    return (platform === "tiktok" && controlsModeRef.current === "ours") || (platform === "instagram" && igModeRef.current === "adopted");
  }

  /** Le cadre d'Instagram a chargé : le script a 6 s pour trouver la vidéo. Carte rechargée sans script : le voile se lève. */
  function igEmbedReady() {
    if (platform !== "instagram") return;
    if (igModeRef.current === "card") return setVeiled(false);
    if (igModeRef.current !== "looking" || igFoundArmed.current) return;
    igFoundArmed.current = true;
    // La minuterie de secours (cadre jamais chargé) laisse la place aux 6 s comptées d'ici.
    clearIgTimers();
    igTimers.current.push(setTimeout(() => igToCard("not_found"), PLAYER_TIMINGS.igFoundMs));
  }

  /** « found » : le cadre prend le format de la vidéo (sous le voile), puis « adopt » ; 1,5 s pour « adopted ». */
  function igFound(duration: number, width: number, height: number) {
    if (igModeRef.current !== "looking") return;
    clearIgTimers();
    igDuration.current = duration;
    setIgAspect(width / height);
    setIgMode("adopting");
    sendCommand(playerCommand("adopt"));
    igTimers.current.push(setTimeout(() => igToCard("not_adopted"), PLAYER_TIMINGS.igAdoptMs));
  }

  /** « adopted » : la vidéo seule, en pause là où elle est ; nos commandes, et le voile se lève. Toute première
   * vidéo (l'appui sur Lecture vaut demande de lecture) : le son puis la lecture, comme le premier Lecture. */
  function igAdopted(currentTime: number) {
    if (igModeRef.current !== "adopting") return;
    clearIgTimers();
    setIgMode("adopted");
    const duration = igDuration.current ?? 0;
    const now = Date.now();
    lastTime.current = currentTime;
    lastTimeAt.current = now;
    lastSeekAt.current = null;
    playerState.current = "paused";
    gotDuration.current = duration > 0;
    setProgress(duration > 0 ? { currentTime: Math.min(currentTime, duration), duration } : null);
    setPlaying(false);
    // Comme après l'amorçage de TikTok : le premier Lecture remet le son.
    unmuteOnPlay.current = true;
    markReady();
    setVeiled(false);
    if (platform) track("player_ig_video", { result: "adopted", link_platform: platform });
    if (igPlayOnAdopt.current) {
      igPlayOnAdopt.current = false;
      playVideo();
    }
  }

  /** Toucher la vidéo adoptée (bouclier du script) : lecture/pause, aux mêmes conditions que la couche de TikTok. */
  function igTap() {
    if (!VIDEO_TAP_TOGGLES || igModeRef.current !== "adopted" || veiled || moment !== null || autoplayRefusedRef.current) return;
    toggleFromVideo();
  }

  /** Lecture refusée deux fois (avec puis sans le son) : « Touchez la vidéo pour la lancer. » (le toucher du membre
   * la lance, dans le cadre). Vidéo retirée de la page : la carte figée, rechargée sans script. Retours du build 5 :
   * page d'Instagram sans aucune vidéo pendant la recherche (« no_video ») : plus d'attente ni de carte morte,
   * l'écran de secours avec la vraie raison. */
  function igError(code: "play_rejected" | "video_lost" | "no_video") {
    if (code === "no_video") return igNoVideo();
    if (igModeRef.current !== "adopted") return;
    if (code === "video_lost") return igToCard("lost");
    refuseAutoplay(true);
    setPlaying(false);
    setNotice("tap_to_play");
  }

  /** « no_video » (retours du build 5) : seulement pendant la recherche de la vidéo (jamais après « found ») ;
   * Instagram ne laisse lire ce reel que dans son application : aucun lecteur intégré ne le peut. Lien « /p/ »
   * (souvent une photo ou un carrousel, sans aucune vidéo) : rien ici, le chemin du build 5 (6 s, puis la carte
   * figée, dont l'instantané cherche la photo en un toucher). */
  function igNoVideo() {
    if (!alive.current || igModeRef.current !== "looking") return;
    if (linkRef.current?.canonicalUrl.includes("/p/")) return;
    clearIgTimers();
    setIgMode("card");
    if (platform) track("player_ig_video", { result: "no_video", link_platform: platform });
    fallback("embed_not_playable");
  }

  /** Le repli : la carte d'Instagram figée du lot 4b (sans défilement, phrase d'aide, « Spotter ce moment » par
   * l'instantané, « Faire une capture à la place »). Si le script avait commencé à changer la page (adopt envoyé,
   * ou vidéo perdue), la vue web est rechargée SANS script (génération suivante) et le voile reste jusqu'au
   * chargement de la carte (au plus 6 s) ; sinon le voile se lève tout de suite. La taille de la carte est posée
   * dans le même rendu que la levée du voile : jamais un cadre vide. `callerReloads` : l'appelant recharge déjà la
   * vue web (arrêt de la vue web) ; elle repart alors elle aussi sans script. */
  function igToCard(result: "not_found" | "not_adopted" | "lost", callerReloads = false) {
    if (!alive.current || igModeRef.current === "card") return;
    const touched = igModeRef.current !== "looking";
    clearIgTimers();
    setIgMode("card");
    if (platform) track("player_ig_video", { result, link_platform: platform });
    // Plus de barre : un moment en cours garde son bouton (et « Faire une capture à la place » l'arrête), sans carte ni image figée.
    setMoment((current) => (current ? { ...current, card: false } : current));
    setProgress(null);
    setPlaying(false);
    lastTime.current = null;
    lastTimeAt.current = null;
    gotDuration.current = false;
    playerState.current = null;
    refuseAutoplay(false);
    // Sur la carte, « Faire une capture à la place » est déjà dessous : l'avis d'un échec d'image s'efface.
    setNotice((current) => (current === "tap_to_play" || current === "frame_failed" ? null : current));
    if (!touched && !callerReloads) return setVeiled(false);
    setIgScripted(false);
    setVeiled(true);
    igTimers.current.push(setTimeout(() => setVeiled(false), PLAYER_TIMINGS.igFoundMs));
    if (!callerReloads) setGeneration((value) => value + 1);
  }

  // ---- Notre barre de lecture : les commandes officielles du lecteur TikTok (relayées par la page hôte) ----

  function sendCommand(command: string) {
    webRef.current?.postMessage(command);
  }

  /** Lecture : marche même avant le premier signal (il relance une lecture automatique refusée, 3002).
   * Premier Lecture après l'amorçage : le son revient d'abord (unMute, puis play). */
  function playVideo() {
    cancelNudge();
    clearBlurry();
    if (unmuteOnPlay.current) {
      unmuteOnPlay.current = false;
      sendCommand(playerCommand("unMute"));
      setSound("on");
    }
    sendCommand(playerCommand("play"));
  }

  function pauseVideo() {
    cancelNudge();
    clearBlurry();
    sendCommand(playerCommand("pause"));
  }

  /** Toucher la vidéo (couche transparente de l'app, VIDEO_TAP_TOGGLES) : lecture ou pause. */
  function toggleFromVideo() {
    if (playing) pauseVideo();
    else playVideo();
  }

  /** Position demandée par la barre ou les pas (déjà espacée par elle) : la commande, et les refs seulement —
   * l'écran ne se re-dessine pas pendant le geste (settle() à la fin). */
  function seekVideo(seconds: number) {
    sendCommand(seekCommand(seconds));
    // Le moment choisi par la personne, même si le lecteur en pause ne redonne pas son temps.
    const now = Date.now();
    lastTime.current = seconds;
    lastTimeAt.current = now;
    lastSeekAt.current = now;
  }

  /** Fin d'un glissé ou d'une série de pas : la position finale devient celle de l'écran. */
  function settle(seconds: number) {
    lastTime.current = seconds;
    setProgress((current) => (current ? { ...current, currentTime: seconds } : current));
    scheduleNudge(seconds);
  }

  function onScrubbed(how: "drag" | "step") {
    aimed.current[how] = true;
    clearBlurry();
  }

  function onScrubbingChange(value: boolean) {
    scrubbing.current = value;
    if (value) cancelNudge();
    setDragging(value);
  }

  /** L'avis « Image floue… » (ou « L'image de ce moment n'a pas pu être prise… ») reste jusqu'au prochain glissé,
   * pas, lecture ou « Spotter ce moment ». */
  function clearBlurry() {
    setNotice((current) => (noticeWithCapture(current) ? null : current));
  }

  // PAUSED_SEEK_NUDGE (coupé, décision 8) : si l'image de TikTok ne suit pas un saut en pause, une relance
  // brève 300 ms après le geste, puis pause et saut au même endroit au premier temps (ou 150 ms).
  function scheduleNudge(target: number) {
    // TikTok seulement : la vidéo d'Instagram est pilotée directement (currentTime redessine l'image en pause).
    if (!PAUSED_SEEK_NUDGE || platform !== "tiktok" || playerState.current === "playing") return;
    cancelNudge();
    const timer = setTimeout(() => {
      if (!nudge.current) return;
      nudge.current.phase = "playing";
      sendCommand(playerCommand("play"));
      nudge.current.timer = setTimeout(finishNudge, NUDGE_PLAY_MS);
    }, NUDGE_DELAY_MS);
    nudge.current = { target, timer, phase: "wait" };
  }

  function finishNudge() {
    const current = nudge.current;
    if (!current) return;
    if (current.timer) clearTimeout(current.timer);
    nudge.current = null;
    sendCommand(playerCommand("pause"));
    seekVideo(current.target);
  }

  function cancelNudge() {
    if (nudge.current?.timer) clearTimeout(nudge.current.timer);
    nudge.current = null;
  }

  /** Son : inconnu → activé, activé → coupé, coupé → activé ; suit onMute s'il arrive, sinon notre dernière commande. */
  function toggleSound() {
    unmuteOnPlay.current = false;
    const next: PlayerSound = sound === "on" ? "muted" : "on";
    sendCommand(playerCommand(next === "muted" ? "mute" : "unMute"));
    setSound(next);
  }

  // Repli honnête : 5 s après la première lecture, toujours aucun temps avec une durée → le lecteur est
  // rechargé UNE fois avec ses propres commandes (comme au build 3), et notre barre se retire.
  // Lot 4b : la minuterie ne démarre qu'une fois l'amorçage fini (voile levé).
  useEffect(() => {
    if (!isTikTokPlayer || controlsMode !== "ours" || !ready || !link || veiled) return;
    const video = link;
    const timer = setTimeout(() => {
      if (!alive.current || gotDuration.current || !sawPlaying.current || controlsModeRef.current !== "ours") return;
      if (__DEV__) console.info("[player] repli sur les commandes de TikTok");
      controlsModeRef.current = "tiktok";
      setControlsMode("tiktok");
      setGeneration((value) => value + 1);
      void startPlayer(video);
    }, CONTROLS_FALLBACK_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTikTokPlayer, controlsMode, ready, generation, link, veiled]);

  function onCrash() {
    // Un seul redémarrage ; au second arrêt, l'écran de secours.
    if (crashed.current) return fallback("webview_error");
    crashed.current = true;
    readyRef.current = false;
    answered.current = false;
    setReady(false);
    setNotice("reloaded");
    // Lot 4b : la page TikTok rechargée repart en pause (amorçage), avec nos commandes.
    if (PLAYER_OPEN_PAUSED && platform === "tiktok" && controlsModeRef.current === "ours") beginPrime();
    // Lot 4c : Instagram rechargé après un arrêt de la vue web, par prudence sans script : la carte figée.
    if (platform === "instagram" && igModeRef.current !== "card") igToCard("lost", true);
    setGeneration((value) => value + 1);
  }

  function openVideo() {
    if (!openUrl || !platform) return;
    track("player_fallback", { platform, choice: "open_app", link_platform: platform });
    void Linking.openURL(openUrl).catch(() => {});
  }

  /** La vidéo d'origine, dans TikTok ou Instagram (lien affiché au-dessus de l'analyse). */
  function openOriginal() {
    if (openUrl) void Linking.openURL(openUrl).catch(() => {});
  }

  /** Photo prête (choisie, ou déposée sur le site) : « Entourez la pièce », associée au lien en attente.
   * La description écrite pour l'analyse est reprise sous la photo (plan B en un geste).
   * `entry` : d'où vient la photo (mesure du parcours : un nouveau parcours, celui d'une photo). */
  async function openPicked(picked: ImportResult, entry: PhotoJourneyEntry) {
    if (picked.kind === "unavailable") return setMessage(t.common.photoUnavailable);
    if (picked.kind !== "picked") return;
    await beginPhotoSearch(picked, Platform.OS === "web" ? "web" : "app", { entry });
    keepDescriptionInDraft(queryRef.current);
    if (alive.current) router.push({ pathname: "/spot/lancer", params: { source: "photo" } });
  }

  async function addScreenshot() {
    setMessage(null);
    setBusy("photo");
    if (platform) track("player_fallback", { platform, choice: "screenshot", link_platform: platform });
    try {
      await openPicked(await importPhotoForSpotter(), photoPickerEntry(Platform.OS));
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  useImageDrop(
    useCallback((picked: ImportResult) => void openPicked(picked, "photo_drop"), []),
    useCallback(() => setMessage(t.videoLink.notAnImage), [])
  );

  /** L'instant du doigt (lot 4b) : jamais lu après une attente. */
  function instantNow(now: number): number | null {
    return timeAtTap({ lastTime: lastTime.current, lastTimeAt: lastTimeAt.current, now, state: playerState.current, duration: progress?.duration ?? null });
  }

  /** Le doigt se pose sur « Spotter ce moment » : l'instant est noté là. */
  function spotPressIn() {
    const now = Date.now();
    tapRef.current = { at: instantNow(now), tappedAt: now };
  }

  /** Après « Annuler » ou une image floue : la vidéo bien arrêtée sur l'instant pris (même si la première pause
   * n'avait pas pris), avant de retirer l'image figée. Nos commandes seulement. */
  function restoreAt(at: number | null) {
    if (!ourControlsNow() || !readyRef.current) return;
    sendCommand(playerCommand("pause"));
    if (at === null) return;
    seekVideo(at);
    setProgress((current) => (current ? { ...current, currentTime: at } : current));
  }

  /** « Spotter ce moment » (retours du build 3 ; lot 4b) : l'instant du DOIGT ; avant toute attente, la
   * vibration, le moment affiché (carte, liseré, pastille) et l'annonce ; puis, ENSEMBLE et tout de suite,
   * la pause (sans l'attendre), l'instantané de la vue et, si le serveur le permet, l'image du moment.
   * L'image du serveur d'abord, sinon l'instantané contrôlé ; instantané flou : on reste sur le lecteur ;
   * noir, blanc ou impossible : l'écran de secours. Puis « Entourez la pièce », sans autre toucher. */
  async function spotMoment() {
    // Double toucher dans la même image (l'état du rendu n'a pas encore changé) : un seul moment.
    if (!platform || busy || moment || spotAbort.current) return;
    const now = Date.now();
    const tap = tapRef.current;
    tapRef.current = null;
    // L'instant noté quand le doigt s'est posé (ou recalculé : VoiceOver, clavier).
    const at = tap && now - tap.tappedAt < TAP_FRESH_MS ? tap.at : instantNow(now);
    // Décidé au toucher, sur ce que montrait la phrase de confidentialité (progress !== null) : jamais
    // une durée arrivée PENDANT l'attente (« sans téléchargement » lu).
    const hadDuration = progress !== null;
    const video = link;
    const askServer = video !== null && at !== null && hadDuration && shouldAskServer({ platform, frame: frameEnabled, frameInstagram: frameInstagramEnabled, lastTime: at });
    const wasPlaying = playerState.current === "playing" || playerState.current === "buffering";
    const adjusted = aimed.current.drag ? (aimed.current.step ? "both" : "drag") : aimed.current.step ? "step" : "none";
    aimed.current = { drag: false, step: false };
    cancelNudge();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setMoment({ at, startedAt: now, askServer, card: hasOurControls, thumb: null, slow: false, notice });
    clearBlurry();
    setMessage(null);
    setBusy("spot");
    AccessibilityInfo.announceForAccessibility(at !== null ? t.player.moment.announce(formatPlayerTime(at)) : t.player.moment.announceNoTime);
    const controller = new AbortController();
    spotAbort.current = controller;
    stopReason.current = null;
    let shot: PlayerSnapshot | null = null;
    try {
      if (playerTalks && readyRef.current && wasPlaying) sendCommand(playerCommand("pause"));
      const tag = frameRef.current ? findNodeHandle(frameRef.current) : null;
      const snapshotTask = tag === null ? Promise.reject(new Error("no_view")) : snapshotPlayer(tag, platform);
      const serverTask = askServer && video && at !== null ? fetchVideoLinkFrame({ url: video.canonicalUrl, atSeconds: frameSeconds(at) }, controller.signal) : Promise.resolve(null);
      // L'instantané contrôlé devient la vignette ET l'image figée posée sur le lecteur, dès qu'il est prêt.
      snapshotTask.then(
        (ready) => {
          if (alive.current) setMoment((current) => (current && current.startedAt === now ? { ...current, thumb: ready.uri } : current));
        },
        () => {}
      );
      const [snapshotResult, serverResult] = await Promise.allSettled([snapshotTask, serverTask]);
      shot = snapshotResult.status === "fulfilled" ? snapshotResult.value : null;
      const snapshotError: SnapshotError | null = snapshotResult.status === "rejected" ? snapshotErrorCode(snapshotResult.reason) : null;
      // « Continuer avec l'image de l'écran » : la demande au serveur abandonnée, l'instantané contrôlé part.
      const usingScreen = controller.signal.aborted && stopReason.current === "use_screen" && shot !== null;
      // Écran quitté, ou « Annuler » : rien ne part, l'instantané est effacé (finally).
      if (!alive.current || (controller.signal.aborted && !usingScreen)) return;
      const server: ServerFrame | null = !usingScreen && serverResult.status === "fulfilled" ? serverResult.value : null;
      if (serverResult.status === "rejected" && !usingScreen) track("player_frame_failed", { reason: frameFailureReason(serverResult.reason), link_platform: platform });
      const choice = chooseSpotImage({ platform, server, snapshot: shot, snapshotError });
      if (choice.source === "none") {
        // Image floue : on reste sur le lecteur, en pause au même instant, avec l'avis et la capture dessous.
        if (choice.reason === "snapshot_blurry") {
          restoreAt(at);
          setMoment(null);
          setNotice("blurry");
          track("player_moment", { action: "blurry", link_platform: platform });
          return;
        }
        // Retours du build 5 : avec nos commandes, le premier échec garde le lecteur (en pause au même instant,
        // avis, « Faire une capture à la place ») ; le deuxième de suite seulement le quitte.
        const failuresBefore = spotFailures.current;
        spotFailures.current = failuresBefore + 1;
        if (afterSpotFailure({ ourControls: ourControlsNow(), failuresBefore }) === "stay") {
          restoreAt(at);
          setMoment(null);
          setNotice("frame_failed");
          track("player_moment", { action: "frame_failed", link_platform: platform });
          return;
        }
        return fallback("snapshot_failed");
      }
      spotFailures.current = 0;
      const videoContext = {
        url: link?.canonicalUrl ?? url,
        platform,
        creatorHandle: handle,
        source: platform === "tiktok" ? ("tiktok_player" as const) : ("instagram_player" as const),
        // L'instant réel de l'image du serveur s'il est proche de l'instant visé ; sinon l'instant visé.
        momentSeconds: choice.source === "server" ? momentFromServer(at, choice.timeSeconds) : momentSeconds(at),
      };
      track("player_spot", { platform, image_source: choice.source, adjusted, link_platform: platform });
      // L'image du serveur reste en mémoire (« data: ») et suit le chemin d'une photo ; l'instantané n'a pas servi.
      if (choice.source === "server") beginFromPhoto(choice.image, { width: choice.width, height: choice.height }, { video: videoContext });
      if (choice.source === "snapshot") {
        // Règle n° 4 : l'instantané est effacé dès que la recherche est partie.
        beginFromPhoto(choice.uri, { width: choice.width, height: choice.height }, { video: videoContext, discardImageAfterSearch: true });
        shot = null;
      }
      // Plan B en un geste : la description écrite pour l'analyse suit aussi l'image du moment.
      keepDescriptionInDraft(queryRef.current);
      router.push({ pathname: "/spot/lancer", params: { source: "photo" } });
    } finally {
      // Instantané qui n'a pas servi (image du serveur choisie, écran quitté, « Annuler », flou, secours) : effacé.
      if (shot) discardLocalFile(shot.uri);
      if (spotAbort.current === controller) spotAbort.current = null;
      if (alive.current) setBusy(null);
    }
  }

  /** « Annuler » sur la carte du moment : rien ne part, la vidéo reste arrêtée sur l'instant pris, la barre revient. */
  function cancelMoment() {
    if (!moment) return;
    stopReason.current = "cancel";
    spotAbort.current?.abort();
    if (platform) track("player_moment", { action: "cancel", link_platform: platform });
    restoreAt(moment.at);
    setMoment(null);
  }

  /** « Continuer avec l'image de l'écran » (après 10 s, instantané contrôlé seulement) : la demande au serveur
   * est abandonnée et l'instantané part (spotMoment, raison « use_screen »). */
  function continueWithScreen() {
    if (!moment?.thumb) return;
    stopReason.current = "use_screen";
    if (platform) track("player_moment", { action: "use_screen", link_platform: platform });
    spotAbort.current?.abort();
  }

  /** Retours du build 3 : le premier appui sur Lecture vaut accord (retenu par plateforme, retirable dans
   * Réglages), puis le lecteur se charge. Rien n'est demandé à TikTok, à Meta ni à notre serveur avant. */
  async function firstPlay() {
    if (!platform) return;
    track("player_consent", { platform, choice: "play", link_platform: platform });
    await grantPlayerConsent(platform);
    if (alive.current && onConsentPlay) return onConsentPlay();
    if (alive.current) void decide(lookup, true);
  }

  async function acceptConsent() {
    if (!platform) return;
    track("player_consent", { platform, choice: "play", link_platform: platform });
    await grantPlayerConsent(platform);
    if (alive.current && onConsentPlay) return onConsentPlay();
    if (alive.current) void decide(lookup, true);
  }

  function refuseConsent() {
    if (!platform) return;
    track("player_consent", { platform, choice: "refuse", link_platform: platform });
    void decide(lookup, "refused");
  }

  /** « Réessayer » (retours du build 5) : Instagram, ou le lecteur, ne répondait pas ; le lecteur est redemandé
   * (accord déjà donné : aucune question de plus). */
  function retryPlayer() {
    if (!platform) return;
    track("player_fallback", { platform, choice: "retry", link_platform: platform });
    setMessage(null);
    setPlayerBroken(null);
    setGeneration((value) => value + 1);
    void decide(lookup);
  }

  /** « Trouver la pièce automatiquement », sous « Spotter ce moment » : l'analyse du lien. */
  function playerToAuto() {
    if (platform) track("player_to_ai", { platform, from: "player", link_platform: platform });
    backToAuto();
  }

  const back = () => router.back();
  const close = () => closeSpotter(router);
  const products = lookup?.products ?? [];
  const memory = <VideoProducts products={products} videoUrl={link?.canonicalUrl ?? url} showEmpty={Boolean(lookup?.memoryAvailable && link)} />;
  const shownHandle = handle ?? pageHandle;
  const videoLabel = post ? (shownHandle ? t.player.postBy(name, shownHandle) : t.player.postTitle(name)) : shownHandle ? t.player.videoBy(name, shownHandle) : t.player.frameTitle(name);

  const errorLine = message ? <ErrorMessage style={styles.message}>{message}</ErrorMessage> : null;
  // Lot « vidéo auto » : depuis le lecteur ou la capture, retour à l'analyse du lien (seulement si elle est allumée).
  const autoLink = analysisEnabled ? (
    <Pressable onPress={backToAuto} style={styles.discreet} accessibilityRole="button">
      <Text style={styles.discreetLabel}>{t.videoLinkAuto.backToAuto}</Text>
    </Pressable>
  ) : null;
  // App iPhone : le lecteur officiel reste proposé à côté de l'analyse, sauf s'il vient d'échouer
  // (un instantané refusé pour flou ne compte pas : la mesure peut se tromper, un autre moment peut être spotté).
  const playerButton = withPlayer && playerStaysOffered(playerBroken) ? (
    <Pressable style={styles.secondary} onPress={openPlayerPath} accessibilityRole="button">
      <Text style={styles.secondaryLabel}>{t.videoLinkAuto.player(name)}</Text>
    </Pressable>
  ) : null;
  const captureLink = (
    <Pressable onPress={showCapture} style={styles.discreet} accessibilityRole="button">
      <Text style={styles.discreetLabel}>{t.videoLinkAuto.capture}</Text>
    </Pressable>
  );
  /** Consigne du site : capture, puis glisser-déposer ou coller ; `title` : sous un échec de l'analyse. */
  const webBox = (title?: string) => (
    <View style={styles.box}>
      {title ? (
        <Text style={styles.boxTitle} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <Text style={styles.body}>{t.videoLink.webInstruction}</Text>
      <Pressable style={styles.primary} onPress={() => void addScreenshot()} disabled={busy !== null} accessibilityRole="button">
        <Text style={styles.primaryLabel}>{t.spotter.addPhoto}</Text>
      </Pressable>
      {openUrl ? (
        <Pressable style={styles.secondary} onPress={openVideo} accessibilityRole="button">
          <Text style={styles.secondaryLabel}>{t.player.open}</Text>
        </Pressable>
      ) : null}
    </View>
  );
  // Plan B en un geste : la description écrite pour l'analyse sera reprise sous la capture.
  const keptNote = keptQuery ? <Text style={styles.keptNote}>{t.videoLinkAuto.planB.keptQuery(keptQuery)}</Text> : null;
  /** La capture d'écran, à la place de l'analyse (ou après son échec, par son bouton) : jamais d'impasse. */
  const captureBlock =
    Platform.OS === "web" ? (
      webBox(t.videoLinkAuto.capture)
    ) : (
      <>
        <VideoFallback title={t.videoLinkAuto.capture} lead={t.videoLinkAuto.captureLead} onOpenVideo={openUrl ? openVideo : null} onAddScreenshot={() => void addScreenshot()} busy={busy !== null} />
        {playerButton}
      </>
    );

  let body;
  if (stage.kind === "loading" || stage.kind === "preparing") {
    body = (
      <View style={styles.centered}>
        <ActivityIndicator color={color.encre} />
        <Text style={[styles.body, styles.center]}>{neutralOpening ? t.player.postOpening : t.player.opening}</Text>
      </View>
    );
  } else if (stage.kind === "unknown") {
    body = (
      <View style={styles.content}>
        <ScreenshotHelp onAddScreenshot={() => void addScreenshot()} onAddVideo={() => void importVideo()} busy={importing || busy !== null} />
        {errorLine}
      </View>
    );
  } else if (stage.kind === "auto") {
    const phase = auto.phase;
    let autoBody;
    if (phase.kind === "consent") {
      autoBody = (
        <ConsentView
          saving={auto.saving}
          error={auto.consentError}
          onAccept={auto.accept}
          onChooseMyself={auto.decline}
          onPolicy={() => router.push("/confidentialite")}
          declineLabel={t.videoLinkAuto.consentDecline}
        />
      );
    } else if (phase.kind === "working") {
      autoBody = <LinkWaitingView startedAt={phase.startedAt} query={auto.query} mode={phase.mode} onCancel={auto.cancel} />;
    } else if (phase.kind === "moments") {
      autoBody = (
        <>
          <LinkMomentsView
            analysis={phase.analysis}
            selected={phase.selected}
            zone={phase.zone}
            zoneFromAi={phase.zoneFromAi}
            onSelect={auto.select}
            onZone={auto.changeZone}
            onDragChange={setDragging}
            onSearch={auto.search}
            onEditQuery={auto.editQuery}
            onDescribe={auto.describeInstead}
          />
          {captureLink}
        </>
      );
    } else if (phase.kind === "failed") {
      // Plan B en un geste (lot « recherche confiance ») : une phrase calme et un seul bouton, la capture
      // d'écran (lien gardé, description reprise) ; jamais d'impasse. `platform` : statistiques du plan B.
      // Lot « propositions » : le geste « décrire » suit le mode de l'essai manqué (onDescribe) ; rien d'écrit, « Votre lien est gardé ».
      autoBody = <LinkFailureView info={phase.info} mode={phase.mode} keptDescription={keptQuery !== ""} onDescribe={auto.describeInstead} platformName={name || undefined} platform={platform} onRetry={auto.retry} onEditQuery={auto.editQuery} onCapture={showCapture} />;
    } else {
      // Lecteur en échec juste avant : une phrase dit pourquoi l'analyse prend le relais.
      const playerLead = playerBroken === null ? null : playerBroken === "snapshot_failed" || playerBroken === "snapshot_blurry" ? t.videoLinkAuto.playerLead.snapshot : t.videoLinkAuto.playerLead.notHere;
      autoBody = (
        <>
          {playerLead ? <Text style={styles.body}>{playerLead}</Text> : null}
          <LinkAskView
            query={auto.query}
            onQuery={auto.onQuery}
            onFind={auto.find}
            problem={phase.problem}
            checking={auto.checking}
            onPieces={auto.piecesAvailable ? auto.findPieces : undefined}
            checkingMode={auto.checkingMode}
            focusQuery={auto.focusQuery}
          />
          {playerButton}
          {captureLink}
        </>
      );
    }
    body = (
      <View style={styles.content}>
        <View style={styles.captionRow}>
          <Text style={styles.caption} numberOfLines={1}>
            {videoLabel}
          </Text>
          {openUrl ? (
            <Pressable onPress={openOriginal} hitSlop={8} style={styles.link} accessibilityRole="link">
              <Text style={styles.linkLabel}>{t.player.openIn(name)}</Text>
            </Pressable>
          ) : null}
        </View>
        {autoBody}
        {errorLine}
        {phase.kind === "working" ? null : memory}
      </View>
    );
  } else if (stage.kind === "capture") {
    body = (
      <View style={styles.content}>
        {captureBlock}
        {keptNote}
        {autoLink}
        {errorLine}
        {memory}
      </View>
    );
  } else if (stage.kind === "consent") {
    body = (
      <View style={styles.content}>
        <Text style={styles.body}>{t.player.gate.body(name)}</Text>
        <Pressable style={styles.primary} onPress={() => void acceptConsent()} accessibilityRole="button">
          <Text style={styles.primaryLabel}>{t.player.gate.play}</Text>
        </Pressable>
        {/* Le libellé suit la même règle que fallback() : « chercher automatiquement » seulement si « Non merci » y mène (analyse allumée, pas déjà en échec). */}
        <Pressable style={styles.secondary} onPress={refuseConsent} accessibilityRole="button">
          <Text style={styles.secondaryLabel}>
            {afterPlayerFailure({ os: Platform.OS, analysis: analysisEnabled, aiFailed: auto.phase.kind === "failed" }) === "ai" ? t.player.gate.refuseAuto : t.player.gate.refuse}
          </Text>
        </Pressable>
        {memory}
      </View>
    );
  } else if (stage.kind === "fallback") {
    body = (
      <View style={styles.content}>
        <VideoFallback lead={fallbackLead(stage.reason, name)} onOpenVideo={openUrl ? openVideo : null} onAddScreenshot={() => void addScreenshot()} busy={busy !== null} />
        {/* Retours du build 5 : panne passagère (Instagram ou le lecteur ne répondait pas) : « Réessayer ». */}
        {retryOffered(stage.reason) && lookup?.link ? (
          <Pressable style={styles.secondary} onPress={retryPlayer} accessibilityRole="button">
            <Text style={styles.secondaryLabel}>{t.videoLink.retry}</Text>
          </Pressable>
        ) : null}
        {stage.reason === "snapshot_blurry" ? playerButton : null}
        {autoLink}
        {errorLine}
        {memory}
      </View>
    );
  } else if (stage.kind === "web") {
    body = (
      <View style={styles.content}>
        {memory}
        {webBox()}
        {keptNote}
        {autoLink}
        {errorLine}
      </View>
    );
  } else if (stage.kind === "filmstrip") {
    // Retours du build 5 : la pellicule — même écran que le lecteur qui marche (image au format de la vidéo, grande
    // barre avec un cran par image, « ‹ » « › », temps, « Spotter ce moment »), sans Lecture ni son.
    const strip = stage.strip;
    const shownIndex = strip ? Math.min(filmIndex, strip.frames.length - 1) : 0;
    const shownFrame = strip ? strip.frames[shownIndex] : null;
    const locale = getActiveLocale();
    body = (
      <View style={styles.playerContent}>
        <View style={[styles.poster, styles.filmFrame, { width: layout.width, height: layout.height }]}>
          {shownFrame && strip ? (
            <Image
              source={{ uri: shownFrame.image }}
              style={styles.filmImage}
              resizeMode="contain"
              fadeDuration={0}
              accessible
              accessibilityRole="image"
              accessibilityLabel={t.player.filmstripImage(formatPreciseTime(shownFrame.timeSeconds, locale), formatPlayerTime(strip.durationSeconds))}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View style={styles.filmWait} accessibilityLiveRegion="polite">
              <ActivityIndicator color={color.surNuit} />
              <Text style={styles.veilText} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
                {t.player.filmstripPreparing}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.actions} onLayout={(event) => setActionsHeight(Math.ceil(event.nativeEvent.layout.height))}>
          <View style={styles.controlsSlot}>
            <PlayerControls
              duration={strip ? strip.durationSeconds : null}
              currentTime={shownFrame ? shownFrame.timeSeconds : null}
              playing={false}
              sound="unknown"
              onPlay={() => {}}
              onPause={() => {}}
              onSeek={filmSeek}
              onSound={() => {}}
              onSettled={filmSeek}
              onScrubbed={(how) => {
                aimed.current[how] = true;
              }}
              step={PLAYER_STEP_SECONDS}
              hint={t.player.scrub.hint}
              locked={!strip}
              onDraggingChange={setDragging}
              stops={strip ? strip.frames.map((frame) => frame.timeSeconds) : []}
            />
          </View>
          <View style={styles.captionRow}>
            <Text style={styles.caption} numberOfLines={1}>
              {videoLabel}
            </Text>
            {openUrl ? (
              <Pressable onPress={openVideo} hitSlop={8} style={styles.link} accessibilityRole="link">
                <Text style={styles.linkLabel}>{t.player.openIn(name)}</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.help}>{t.player.filmstripHelp}</Text>
          <Pressable
            style={[styles.primary, !strip ? styles.primaryDisabled : null]}
            onPress={spotFilmstrip}
            disabled={!strip}
            accessibilityRole="button"
            accessibilityState={{ disabled: !strip }}
          >
            <Text style={[styles.primaryLabel, !strip ? styles.primaryLabelDisabled : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t.player.spot}
            </Text>
          </Pressable>
          {captureLink}
        </View>
        <Text style={styles.privacy}>{t.player.filmstripPrivacy}</Text>
        {errorLine}
        {memory}
      </View>
    );
  } else if (stage.kind === "firstPlay") {
    // La toute première fois (retours du build 3) : RIEN n'est chargé chez TikTok ni chez Instagram (ni image,
    // ni cadre, ni code d'intégration demandé au serveur) : un fond sobre au format du lecteur, notre bouton de
    // lecture au centre, une phrase dessous. Le premier appui vaut accord (firstPlay).
    // Lot 4c : Instagram avec nos commandes prend le même cadre et la même barre au repos que TikTok.
    const isEmbed = platform === "instagram" && !igOurControls;
    const lineLead = post ? t.player.postLineLead(name) : t.player.firstPlay.lineLead(name);
    const lineLabel = `${lineLead}${t.player.firstPlay.lineLink}${t.player.firstPlay.lineEnd}`;
    body = (
      <View style={styles.playerContent}>
        <Pressable
          onPress={() => void firstPlay()}
          style={[styles.poster, { width: isEmbed ? embedWidth : layout.width, height: layout.height }]}
          accessibilityRole="button"
          accessibilityLabel={post ? t.player.postPlay(name) : t.player.firstPlay.play(name)}
          accessibilityHint={post ? t.player.postHint : t.player.firstPlay.hint}
        >
          <View style={styles.playDisc}>
            <PlayIcon size={28} fill={color.surNuit} />
          </View>
        </Pressable>
        <View style={styles.actions} onLayout={(event) => setActionsHeight(Math.ceil(event.nativeEvent.layout.height))}>
          {/* Notre barre au repos (TikTok) : la place est gardée, rien ne saute à l'arrivée du lecteur. */}
          {platform === "tiktok" || (platform === "instagram" && igOurControls) ? (
            <PlayerControls duration={null} currentTime={null} playing={false} sound="unknown" onPlay={() => void firstPlay()} onPause={() => void firstPlay()} onSeek={() => {}} onSound={() => {}} step={PLAYER_STEP_SECONDS} idle />
          ) : null}
          <Pressable onPress={() => router.push("/settings")} style={styles.consentLine} accessibilityRole="link" accessibilityLabel={lineLabel}>
            <Text style={styles.consentText}>
              {lineLead}
              <Text style={styles.consentLink}>{t.player.firstPlay.lineLink}</Text>
              {t.player.firstPlay.lineEnd}
            </Text>
          </Pressable>
          <View style={styles.captionRow}>
            <Text style={styles.caption} numberOfLines={1}>
              {videoLabel}
            </Text>
            {openUrl ? (
              <Pressable onPress={openVideo} hitSlop={8} style={styles.link} accessibilityRole="link">
                <Text style={styles.linkLabel}>{t.player.openIn(name)}</Text>
              </Pressable>
            ) : null}
          </View>
          {/* « Spotter ce moment » grisé tant que la vidéo n'est pas lancée. */}
          <Pressable style={[styles.primary, styles.primaryDisabled]} disabled accessibilityRole="button" accessibilityState={{ disabled: true }}>
            <Text style={[styles.primaryLabel, styles.primaryLabelDisabled]}>{t.player.spot}</Text>
          </Pressable>
          {analysisEnabled ? (
            <Pressable style={styles.secondary} onPress={playerToAuto} accessibilityRole="button">
              <Text style={styles.secondaryLabel}>{t.videoLinkAuto.backToAuto}</Text>
            </Pressable>
          ) : (
            captureLink
          )}
        </View>
        {errorLine}
        {memory}
      </View>
    );
  } else {
    const isEmbed = platform === "instagram";
    // Lot 4c : la carte d'Instagram figée (repli, ou interrupteur coupé) ; sinon le cadre au format de la vidéo
    // (9:16 sous le voile avant « found »), comme TikTok.
    const igCard = isEmbed && igMode === "card";
    const embedBox = embedHeight(embedSize, igCard ? cardRoomFor(cardRoom, screenKey, layout.height) : layout.height);
    const frameWidth = igCard ? embedWidth : layout.width;
    const frameHeight = igCard ? embedBox.height : layout.height;
    const locale = getActiveLocale();
    // Lot 4b : la carte du moment, le liseré, la pastille et l'image figée n'existent que là où NOS commandes
    // existent (elles prennent leur place) ; sans elles (Instagram, repli), seul le bouton change.
    const momentCard = moment !== null && moment.card;
    // Toucher la vidéo = lecture/pause : nos commandes seulement, jamais sous le voile, après un refus de
    // lecture automatique (3002 : le membre touche le lecteur lui-même), ni pendant un moment.
    const tapLayer = VIDEO_TAP_TOGGLES && isTikTokPlayer && controlsMode === "ours" && !veiled && !autoplayRefused && moment === null;
    const spotDisabled = !ready || busy !== null || veiled || moment !== null;
    const privacyAsksServer = progress !== null && (isTikTokPlayer || hasOurControls) && platform !== null && shouldAskServer({ platform, frame: frameEnabled, frameInstagram: frameInstagramEnabled, lastTime: 0 });
    // Pendant un moment, la ligne d'avis montrée au toucher garde sa place (la vidéo ne change pas de taille) ;
    // l'avis « Image floue » d'un moment précédent et son lien y sont seulement réservés : invisibles, inactifs.
    const shownNotice = moment ? moment.notice : notice;
    // Build 7 (lot 4) : sur Instagram, « Ce lien s'ouvre dans Instagram » est posé sur le bas de la carte (LeaveNotice),
    // jamais dans la zone d'actions : la carte ne change pas de taille.
    const leaveOnCard = isEmbed && notice === "leave";
    const noticeLine = isEmbed && shownNotice === "leave" ? null : noticeText(shownNotice);
    const staleBlurry = moment !== null && noticeWithCapture(shownNotice);
    const reserved = staleBlurry ? ({ pointerEvents: "none", accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const) : null;
    body = (
      <View style={styles.playerContent}>
        <View style={{ width: frameWidth, height: frameHeight }}>
          <EmbeddedPlayer
            key={generation}
            html={stage.html}
            baseUrl={BASE_URL}
            width={frameWidth}
            height={frameHeight}
            scrollable={false}
            webRef={webRef}
            frameRef={frameRef}
            onMessage={onHostMessage}
            onLeave={() => setNotice("leave")}
            onLoadFailure={() => fallback("webview_error")}
            onCrash={onCrash}
            frameScript={isEmbed && igScripted && IG_FRAME_SCRIPT ? IG_FRAME_SCRIPT : undefined}
          />
          {/* Les trois seules vues posées sur le lecteur (lot 4b, décision 12), chacune sous sa condition. */}
          {veiled ? (
            <View pointerEvents="none" style={[styles.poster, styles.overlay]}>
              <ActivityIndicator color={color.surNuit} />
              <Text style={styles.veilText} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
                {t.player.preparingVideo}
              </Text>
            </View>
          ) : null}
          {leaveOnCard ? <LeaveNotice text={t.player.leaveLink(name)} onDone={() => setNotice((current) => (current === "leave" ? null : current))} /> : null}
          {tapLayer ? <Pressable onPress={toggleFromVideo} style={styles.overlay} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}
          {momentCard && moment.thumb ? <Image source={{ uri: moment.thumb }} style={[styles.overlay, styles.frozen]} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
          {momentCard ? (
            <View pointerEvents="none" style={[styles.overlay, styles.momentFrame]}>
              {moment.at !== null ? (
                <View style={styles.momentPill}>
                  <Text style={styles.momentPillText} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
                    {formatPreciseTime(moment.at, locale)}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        {/* Zone d'actions, mesurée : la vidéo prend la place qui reste, l'action reste visible sans défiler. */}
        <View style={styles.actions} onLayout={(event) => setActionsHeight(Math.ceil(event.nativeEvent.layout.height))}>
          {hasOurControls || igPending ? (
            <View style={styles.controlsSlot}>
              {momentCard ? (
                <MomentCard
                  title={moment.at !== null ? t.player.moment.title(formatPreciseTime(moment.at, locale)) : t.player.moment.titleNoTime}
                  line={moment.slow ? t.player.moment.slow : moment.askServer ? t.player.moment.preparing : t.player.moment.button}
                  thumb={moment.thumb}
                  onUseScreen={moment.slow && moment.thumb ? continueWithScreen : null}
                  onCancel={cancelMoment}
                  startedAt={moment.startedAt}
                />
              ) : (
                <PlayerControls
                  duration={progress?.duration ?? null}
                  currentTime={progress?.currentTime ?? null}
                  playing={playing}
                  sound={sound}
                  onPlay={playVideo}
                  onPause={pauseVideo}
                  onSeek={seekVideo}
                  onSound={toggleSound}
                  onSettled={settle}
                  onScrubbed={onScrubbed}
                  step={PLAYER_STEP_SECONDS}
                  hint={t.player.scrub.hint}
                  locked={veiled}
                  onDraggingChange={onScrubbingChange}
                />
              )}
            </View>
          ) : null}
          {/* Instagram (lot 4b, décision 11 ; lot 4c : le repli) : sa carte, figée, sans défilement ; la marche à suivre dessous. */}
          {igCard ? <Text style={styles.help}>{post ? t.player.postHelp : t.player.instagramHelp}</Text> : null}
          <View style={styles.captionRow}>
            <Text style={styles.caption} numberOfLines={1}>
              {videoLabel}
            </Text>
            {openUrl ? (
              <Pressable onPress={openVideo} hitSlop={8} style={styles.link} accessibilityRole="link">
                <Text style={styles.linkLabel}>{t.player.openIn(name)}</Text>
              </Pressable>
            ) : null}
          </View>
          {noticeLine ? (
            <View style={[styles.noticeBox, staleBlurry ? styles.reserved : null]} {...reserved}>
              <Text style={styles.notice}>{noticeLine}</Text>
            </View>
          ) : null}
          {/* Image floue, ou image ratée (retours du build 5) : l'autre moyen de chercher, sous l'avis (la politique le promet). */}
          {noticeWithCapture(shownNotice) ? (
            <View style={staleBlurry ? styles.reserved : null} {...reserved}>
              {captureLink}
            </View>
          ) : null}
          <Pressable
            style={[styles.primary, spotDisabled ? styles.primaryDisabled : null]}
            onPressIn={spotPressIn}
            onPress={() => void spotMoment()}
            disabled={spotDisabled}
            accessibilityRole="button"
            accessibilityState={{ disabled: spotDisabled, busy: moment !== null }}
          >
            {moment ? <ActivityIndicator color={color.surInactif} /> : null}
            <Text style={[styles.primaryLabel, spotDisabled ? styles.primaryLabelDisabled : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {moment ? t.player.moment.button : t.player.spot}
            </Text>
          </Pressable>
          {analysisEnabled ? (
            <Pressable style={styles.secondary} onPress={playerToAuto} accessibilityRole="button">
              <Text style={styles.secondaryLabel}>{t.videoLinkAuto.backToAuto}</Text>
            </Pressable>
          ) : null}
          {igCard ? captureLink : null}
        </View>
        {/* L'image sera demandée à notre serveur (TikTok, ou Instagram adopté avec `frameInstagram` (lot 4c) ;
            interrupteur allumé, temps du lecteur connu : comme shouldAskServer) : la phrase le dit ; sinon (temps
            pas encore arrivé, repli sans temps, carte d'Instagram figée) celle d'avant. */}
        {downloaded && !privacyAsksServer ? null : <Text style={styles.privacy}>{privacyAsksServer ? t.player.privacyFrame(name) : post ? t.player.postPrivacy(name) : t.player.privacy(name)}</Text>}
        {errorLine}
        {memory}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={back} onClose={close} />
      {/* Clavier ouvert sur « Que cherchez-vous dans cette vidéo ? » : la vue remonte jusqu'au bouton (iPhone). */}
      <ScrollView contentContainerStyle={styles.scroll} scrollEnabled={!dragging} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  scroll: { flexGrow: 1, paddingBottom: space.xxl },
  // Lot « finitions de l'œil » : la gouttière de 16 points des autres écrans (24 avant).
  content: { paddingHorizontal: space.md, gap: space.md, maxWidth: 480, alignSelf: "center", width: "100%" },
  playerContent: { alignItems: "center", paddingHorizontal: space.md, gap: space.sm, maxWidth: 480, alignSelf: "center", width: "100%" },
  centered: { flex: 1, justifyContent: "center", paddingHorizontal: space.xl, gap: space.lg },
  center: { textAlign: "center" },
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  // « ‹ Retour » écrit en toutes lettres : sur cet écran, le geste « glisser pour revenir » est coupé.
  back: { fontSize: font.body, fontWeight: "400", color: color.encre },
  close: { fontSize: font.body, fontWeight: "400", color: color.encre },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 21 },
  box: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, padding: space.md, gap: space.sm, alignSelf: "stretch", marginTop: space.md },
  boxTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.body, lineHeight: serifLineHeight.body, color: color.encre },
  discreet: { minHeight: 44, alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
  discreetLabel: { ...lienSouligne, fontSize: font.secondary, color: color.acier, borderBottomColor: color.acier, textAlign: "center" },
  // Lot 4b (maquettes du lecteur) : ligne de 36 pt ; « Ouvrir dans … » garde une cible de 52 pt (hitSlop 8).
  captionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, alignSelf: "stretch", minHeight: 36 },
  caption: { fontSize: font.caption, color: color.acier, flexShrink: 1 },
  link: { minHeight: 36, justifyContent: "center" },
  linkLabel: { ...lienSouligne, fontSize: font.caption, color: color.vert, alignSelf: "flex-start" },
  // Place gardée sans rien montrer (avis d'un moment précédent, pendant un nouveau moment).
  reserved: { opacity: 0 },
  noticeBox: { alignSelf: "stretch" },
  notice: { fontSize: font.caption, color: color.acier, lineHeight: 18, alignSelf: "stretch", textAlign: "center" },
  primary: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: 56, flexDirection: "row", gap: space.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md, alignSelf: "stretch" },
  primaryDisabled: { backgroundColor: color.inactif },
  primaryLabelDisabled: { color: color.surInactif },
  primaryLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600", textAlign: "center", flexShrink: 1 },
  secondary: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, minHeight: 48, alignItems: "center", justifyContent: "center", alignSelf: "stretch", paddingHorizontal: space.md },
  secondaryLabel: { color: color.encre, fontSize: font.body, fontWeight: "500", textAlign: "center" },
  message: { fontSize: font.caption, lineHeight: 18, alignSelf: "stretch" },
  privacy: { fontSize: font.caption, color: color.acier, lineHeight: 18, textAlign: "center" },
  keptNote: { fontSize: font.caption, color: color.acier, lineHeight: 18, alignSelf: "stretch" },
  // Retours du build 3 : zone d'actions mesurée sous la vidéo, et la toute première fois.
  actions: { alignSelf: "stretch", alignItems: "center", gap: space.sm },
  // Première fois, sans aucune image (rien n'est chargé chez TikTok avant le premier appui) : le cadre 9:16 se détache du fond (lot « fidélité aux maquettes »).
  poster: {
    backgroundColor: color.nuitCadre,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.nuitFilet,
    borderRadius: radius.piece,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  playDisc: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: color.voileImage,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.surNuit,
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 3,
  },
  consentLine: { minHeight: 44, justifyContent: "center", alignSelf: "stretch" },
  consentText: { fontSize: font.caption, color: color.acier, lineHeight: 18 },
  consentLink: { ...lienDansUnePhrase, color: color.encre },
  // Lot 4b : les vues posées sur le lecteur (voile, couche tactile, image figée, liseré) couvrent son cadre.
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  veilText: { fontSize: font.caption, color: color.brume, marginTop: space.sm, textAlign: "center" },
  frozen: { borderRadius: radius.piece },
  momentFrame: { borderWidth: 2, borderColor: color.encre, borderRadius: radius.piece, borderCurve: "continuous", justifyContent: "flex-end", alignItems: "flex-start", padding: 10 },
  momentPill: { backgroundColor: color.voileImage, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  momentPillText: { color: color.surImage, fontSize: font.secondary, fontWeight: "600", fontVariant: ["tabular-nums"] },
  help: { fontSize: font.caption, color: color.acier, lineHeight: 18, alignSelf: "stretch", textAlign: "center" },
  // Build 7 (lot 4) : l'avis posé sur le bas de la carte d'Instagram.
  leaveOnCard: { position: "absolute", left: space.sm, right: space.sm, bottom: space.sm, alignItems: "center" },
  leavePill: { backgroundColor: color.voileImage, borderRadius: radius.full, paddingHorizontal: space.md, paddingVertical: 6, maxWidth: "100%" },
  leaveText: { color: color.surImage, fontSize: font.caption, lineHeight: 18, textAlign: "center" },
  // La pellicule (retours du build 5) : l'image entière (sans coupe) dans le cadre arrondi du lecteur.
  filmFrame: { overflow: "hidden" },
  filmImage: { width: "100%", height: "100%" },
  filmWait: { alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.md },
  // Maquettes du lecteur : 4 pt (et non 8) entre la rangée des commandes, ou la carte du moment, et « Vidéo TikTok de… » :
  // zone d'actions de 212 pt (barre 56 + rangée 52 + 4 + ligne 36 + 8 + bouton 56).
  controlsSlot: { alignSelf: "stretch", marginBottom: -space.xs },
}));
