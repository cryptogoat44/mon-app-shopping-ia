// Build 9 (décisions du fondateur du 8 décembre 2026, croquis v3 validés : planche 1 a-f, planche 3 a, planche 4) :
// l'écran « regarder et entourer » autour du lecteur OFFICIEL de TikTok ET d'Instagram — un seul écran, identique pour
// les deux (même cadre, mêmes commandes, même ligne) ; seul ce que la plateforme dessine dans le cadre change (en-tête
// et colonne de TikTok ; en-tête d'Instagram, gardé : variante A). Il est bâti comme l'écran du build 8, avec les mêmes
// pièces (PlayerControls, PhotoDots, useSpotQuestion / SpotQuestion, VideoContextLabel, viewerReducer) ; seul le
// cadre change (components/official-stage.tsx). iPhone seulement, monté par components/official-gate.tsx (lot
// « branchement »). Le lecteur est chargé chez la plateforme par la vue web ; l'app ne télécharge rien. Chaque
// plateforme a son pilote (lib/use-official-driver.ts : TikTok, lib/use-tiktok-official.ts ; Instagram,
// lib/use-instagram-player.ts), ramené à la même forme.
//
// 1. Ouverture : la page déjà dessinée (barre du haut, cadre 316 × 563 sur un iPhone de 390 × 844, barre au repos,
//    la ligne de l'attribution) ; l'attente (MediaPreparing) pendant que le pilote amorce le lecteur sous le voile.
//    Décisions du fondateur des 12 et 26 décembre 2026 : toute vidéo SE LIT TOUTE SEULE dès qu'elle est prête
//    (`playWhenReady`, components/official-gate.tsx), chaque vidéo d'une publication mêlée comprise ; avec la pause
//    tenue de TikTok, le voile se lève sur la vidéo qui joue déjà. Une recherche rouverte (« Une autre pièce », « Mes
//    vidéos ») part de l'instant voulu ; des photos, sur la photo voulue, avec leur nombre quand il est connu. « Une
//    autre pièce de cette vidéo » : la copie du moment spotté est posée AUSSITÔT (entourable tout de suite : une pièce
//    entourée retient la lecture) pendant que le lecteur se remet à l'instant dessous.
// 2. Vidéo : toucher = lecture/pause ; notre barre (sauts espacés, le dernier gagne) et ‹ › ; le son au premier
//    Lecture. Photos (build 10) : des POINTS sous la photo (components/photo-strip.tsx : glisser le doigt dessus ou
//    toucher un point ; la dernière photo demandée gagne), un toucher court sur la photo ne fait rien, jamais de glissé
//    sur elle. « Toute l'image » (build 10, décision du fondateur) n'est plus montrée ; elle reste offerte à VoiceOver,
//    qui ne peut pas entourer.
//    L'élément vidéo d'un carrousel d'Instagram : la rangée, puis notre barre (réservée dès l'ouverture : relecture finale).
// 3. En pause : l'image posée (photo du lecteur prise sur le téléphone : redessin, puis script, lib/player-capture.ts)
//    recouvre exactement le lecteur ; on entoure directement, ou après deux touchers / un pincement (×2,
//    components/zoom-trace.tsx). « Toute l'image » : TikTok, sans sa colonne ni son en-tête ; Instagram, l'image sous
//    son en-tête.
//    Build 10, vidéo TikTok (« pause tenue ») : le téléphone arrête la vidéo, prend l'image et pose sur le lecteur
//    une vue figée de ce qu'il montrait ; c'est ELLE, l'image de la pause (rien ne bouge). L'image posée (la page de
//    TikTok en pause : image de la vidéo grossie de 5 %, en-tête, bande du bas) reste cachée dessous à ×1 ; elle se
//    montre agrandie, et une fois la pièce entourée. Une zone tracée sur la vue figée lui est rapportée (×1,05 autour
//    du centre). Aucun chemin ne laisse la page de TikTok en pause à l'écran : sans image, la vue figée est posée seule.
// 4. Entourée : l'image posée rétrécit (240 ms) ; « Reprendre la vidéo » · « Autre moment », ou des photos
//    « ‹ Photo 3/8 › » · « Effacer » (build 11, plus bas) ; « Utiliser toute l'image » pour VoiceOver ; la pastille
//    « Associée à la vidéo TikTok · 0:03 », la question, « Chercher cette pièce » sans défiler.
//    La recherche part avec la source « tiktok_player » ou « instagram_player ».
// Build 11 (« Croquis 22 23 validés » par le fondateur le 15 décembre 2026 ; sa plainte : « Changer de photo… je retourne
// exactement au même endroit… photos seules, carrousels, Instagram ou TikTok, photos et vidéos emmêlées, vidéos ») :
// - croquis 22 : les flèches de la rangée « entourée » changent VRAIMENT de photo (la même navigation que les points :
//   `goTo`, la zone et l'image posée s'effacent ; dans une publication mêlée, elles passent aussi par les vidéos) ;
//   « Effacer » efface la zone et garde la photo ; une seule photo : ni flèches ni compteur ;
// - croquis 23 : « Autre moment » efface la zone SANS relancer la vidéo (le cadre reprend sa taille, notre barre
//   revient, « Glissez la barre, puis entourez la pièce » sur le cadre) ; en pause, la barre et les pas « ‹ » « › » (de
//   0,05 s depuis les retours du build 11, point 16 ; avant, des capsules « −1 s » « +1 s ») changent le moment sans
//   lecture. Vidéo TikTok tenue : le saut en pause est le pas de la machine (son coupé,
//   saut, courte lecture SOUS la vue figée, puis une nouvelle vue figée posée à la place de l'ancienne, à l'image du
//   nouveau moment : lib/tiktok-official.ts, `stepCycle`) ; aucun réglage validé ne change. Instagram : le saut en pause
//   du script, suivi jusqu'à l'image affichée (« Image en chargement… » d'ici là), comme avant.
// 5. Erreurs : TikTok 1001 « plus disponible » + « Ouvrir dans TikTok » ; 2001 « ne répond pas » + « Réessayer » ;
//    3002 : « Touchez Lecture pour lancer la vidéo. » ; Instagram, lecture refusée : « Touchez la vidéo pour la
//    préparer. » (nos couches retirées le temps du toucher) ; script d'Instagram coupé ou en échec : la carte
//    d'Instagram telle quelle et « Figer cette image » ; Instagram ne laisse pas lire la vidéo ici : onSaid (la
//    carte « À voir dans Instagram ») ; image refusée : « L'image n'a pas pu être prise. Réessayez. » + « Faire une
//    capture à la place ». Tout repli final appelle onFallback UNE fois, sans message : l'appelant rend le guide.
// 6. Arrière-plan, appel : la vidéo s'arrête ; aucune image n'est prise tant que l'app n'est pas au premier plan et
//    l'écran visible ; au retour, une seule prise.
// Recette du build 12 dans le simulateur de l'iPhone (17 décembre 2026) :
// - point 40 (BLOQUANT) : le bas « entourée » et les commandes sont deux vues distinctes (clé `below`) ; les commandes
//   reviennent toujours après « Autre moment » ou « Une autre pièce de cette vidéo » (lib/viewer-state.ts, belowFrame) ;
// - point 43 : l'image d'un arrêt refusée est reprise aussitôt après l'arrêt, plus au moment d'entourer (les vidéos
//   suggérées de TikTok peuvent alors être dans sa page) ; une image de l'arrêt existe : jamais de reprise ;
// - point 48 : revenu par « Une autre pièce », « ‹ » rouvre la page des résultats quittée (lib/spot-return.ts).
// Statistiques : player_error (pilote TikTok), player_capture (lib/player-capture.ts, avec la durée), player_zoom ; la
// recherche envoie les siennes.
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, Keyboard, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { color, font, lineHeight, size as sizes, space } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { track } from "@/lib/analytics";
import { isAdjustedCrop, type Size } from "@/lib/crop-geometry";
import { zoneFromCrop, type PieceZone } from "@/lib/piece-trace";
import { FINE_STEP_SECONDS, arrowTarget, itemArrows } from "@/lib/circled-row";
import { playerBaseUrl, videoOpenUrl, type PlayerPlatform } from "@/lib/player-link";
import type { FallbackReason } from "@/lib/player-decision";
import type { IgReading } from "@/lib/instagram-verdict";
import { REOPEN_AFTER_NO_VIDEO_MS, worthReopening } from "@/lib/player-patience";
import { captureFrame, createPlayerCapturer, freezeFrame, holdFrame, releaseHeldFrame } from "@/lib/player-capture";
import { captureAllowed, stillWantsImage } from "@/lib/player-capture-rules";
import { OFFICIAL_GAP, OFFICIAL_LINE_HEIGHT, OFFICIAL_LINE_LIFT, officialFrame, photoPositionText, type OfficialKind } from "@/lib/official-layout";
import { TIKTOK_PAUSED_PICTURE_SCALE, type TikTokKind } from "@/lib/tiktok-official";
import { IG_ARRIVAL_WAIT_MS, IG_ITEM_VEIL_AFTER_MS, IG_STILL_AFTER_MS, useInstagramDriver, useTikTokDriver, type OfficialDriver } from "@/lib/use-official-driver";
import { CONTROLS_HEIGHT, isInstagramPost } from "@/lib/player-state";
import { STEPPER_HEIGHT, belowFrame, circledHeight, frameStillCurrent, heldRetake, momentOfFrame, viewerReducer, viewerStart } from "@/lib/viewer-state";
import { zoneAboutCentre } from "@/lib/zoom-view";
import { discardLocalFile } from "@/lib/video-frames";
import { beginFromPhoto } from "@/lib/spot-flow";
import { clearDraft, getDraft, type SpotDraft } from "@/lib/spot-draft";
import { useSpotQuestion } from "@/lib/use-spot-question";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import type { IgCardReason } from "@/lib/instagram-official";
import { useScreenReader } from "@/lib/use-screen-reader";
import { ChevronIcon, PlayIcon, PlayerControls, SoundIcon } from "@/components/player-controls";
import { PhotoDots } from "@/components/photo-strip";
import { OfficialStage } from "@/components/official-stage";
import { IgKnownKindContext, IgPreReadContext } from "@/components/instagram-precheck-gate";
import { SpotQuestion, SpotQuestionLimits, SpotQuestionWaiting } from "@/components/spot-question";
import { searchUnderway } from "@/lib/back-gesture";
import { useBackGesture } from "@/lib/use-back-gesture";
import { useBackStep } from "@/lib/use-back-step";
import { playerBack, resultBehindOnFocus, takeVideoReturnFrom } from "@/lib/spot-return";
import { VideoContextLabel } from "@/components/video-context-label";
import { Button } from "@/components/button";
import { SpotFlowHeader } from "@/components/spot-flow-header";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { FloorStack, FoundTab, useFloors } from "@/components/found-floor";
import type { FoundPieces } from "@/components/video-products";
import { themedStyles } from "@/theme/themed-styles";

/** Le changement d'état « entourée » : un seul mouvement doux. */
const GLIDE_MS = 240;
const BASE_URL = playerBaseUrl(PUBLIC_WEB_URL);

/** Où s'ouvrir : l'instant (vidéo), la photo ou l'élément (photos, carrousel). `key` : change quand « Une autre pièce »
 * revient à ce même lecteur pour une autre recherche (l'écran reste monté : la zone s'efface, le lecteur se remet là). */
export interface OfficialStart {
  seconds?: number;
  photoIndex?: number;
  key?: string;
}

/** La copie du moment spotté (« Une autre pièce de cette vidéo ») : un JPEG jetable du dossier des images posées. */
export interface OfficialMomentImage {
  uri: string;
  width: number;
  height: number;
}

/** L'image cherchée : l'élément, l'instant exact et la sorte (la trace de « Mes vidéos », lib/use-moment-trace.ts). */
export interface OfficialShot {
  itemIndex: number;
  seconds: number | null;
  kind: "video" | "photos";
}

interface CommonProps {
  /** L'adresse publique de la publication (contexte de la recherche, « Ouvrir dans … »). */
  url: string;
  /** Le compte (lien ou serveur) : contexte de la recherche et ligne d'attribution. */
  creatorHandle: string | null;
  startAt?: OfficialStart;
  /** La copie du moment spotté, posée aussitôt (entourable tout de suite) pendant que le lecteur se charge. */
  momentImage?: OfficialMomentImage | null;
  /** Ce qui suit le membre quand la porte remplace ce lecteur par un autre. */
  keptRef: RefObject<OfficialKept>;
  /** La vidéo joue dès qu'elle est prête (toujours, depuis le retour du build 14), sauf un lecteur rouvert après s'être
   * arrêté alors que le membre l'avait mis en pause : il revient en pause à l'instant montré. */
  playWhenReady?: boolean;
  /** Appelé une seule fois, sans rien afficher : l'appelant rend le guide de capture (avec la raison, si elle est
   * connue : l'image n'a pas pu être prise, le lecteur ne répond pas). */
  onFallback: (reason?: FallbackReason) => void;
  /** « ‹ Retour » ; par défaut, l'écran d'avant. */
  onBack?: () => void;
  /** L'image cherchée, à chaque recherche lancée (la trace de « Mes vidéos »). */
  onShot?: (shot: OfficialShot) => void;
  /** Les pièces déjà repérées ici (components/found-floor.tsx) : l'onglet à droite de l'attribution, et la page du dessous.
   * null : aucune, pas d'onglet. */
  found?: FoundPieces | null;
  /** Une de ses propres pièces est touchée : ses résultats. */
  onOpenOwn?: (searchId: string) => void;
  /** Aucune pièce encore : la phrase qui invite à spotter la première, seulement s'il reste la place de la lire. */
  nothingFound?: ReactNode;
  /** La sorte réellement montrée, à chaque changement (relecture du build 10 : un lien « /video/ » qui se révèle être
   * des photos ; la liste des pièces dit alors « cette publication »). */
  onKind?: (kind: OfficialKind) => void;
  /** Le voile est levé, ou la plateforme a donné une réponse nette (publication retirée, toucher demandé) : la porte arrête
   * ses essais automatiques et retire le guide posé par-dessus (lib/player-patience.ts). `raw` : c'est la carte d'Instagram
   * telle quelle, sans notre pilotage. */
  onReady?: (raw: boolean) => void;
  /** Le membre trace, a entouré une pièce ou attend sa recherche : rien ne doit recharger ce lecteur. `playWanted` : une
   * lecture est demandée (« Reprendre la vidéo »), ou reste à faire. */
  onBusy?: (busy: boolean, playWanted: boolean) => void;
  /** Build 10 : l'heure où l'attente a commencé (la porte) : « Préparation… » continue d'elle, sans repartir de zéro. */
  waitingSince?: number;
}

export interface OfficialSpotProps extends CommonProps {
  /** L'identifiant de la publication TikTok (des chiffres seulement). */
  videoId: string;
  kind: TikTokKind;
}

/** Ce que le membre voyait quand le lecteur s'est arrêté : l'élément, l'instant, et s'il jouait (ou allait jouer). */
export interface OfficialResume {
  item: number;
  seconds: number;
  play: boolean;
  /** Il avait coupé le son. */
  silenced: boolean;
}

/** Relecture du 1er janvier 2027 : ce qui appartient au membre, pas au lecteur. La porte le garde ; un lecteur rouvert le
 * reprend (avant, une réouverture perdait le moment demandé, les mots, le retour vers les résultats et la copie du moment). */
export interface OfficialKept {
  /** Ce que le membre voit, ou le moment demandé tant que la page n'y est pas arrivée (Instagram seulement). */
  at: OfficialResume | null;
  /** La recherche que « ‹ » rouvre. */
  resultBehind: string | null;
  words: string;
  /** Les images parties à la recherche : c'est le brouillon qui les efface (« Fermer »), jamais le lecteur. */
  searched: Set<string>;
}
export const officialKept = (): OfficialKept => ({ at: null, resultBehind: null, words: "", searched: new Set() });

/** Le membre quitte le lecteur : l'image de sa recherche (si le brouillon en cours est le nôtre) part avec le brouillon. */
export function leaveOfficialSpot(kept: OfficialKept): void {
  const uri = getDraft()?.localImageUri;
  if (uri && kept.searched.has(uri)) clearDraft();
}

/** La copie du moment ne sert plus (le membre est parti, ou a choisi une autre recherche) : effacée, sauf si cherchée. */
export function forgetMomentCopy(uri: string, kept: OfficialKept): void {
  if (erasedCopies.has(uri)) return;
  erasedCopies.add(uri);
  if (!kept.searched.has(uri)) discardLocalFile(uri);
}

export interface OfficialInstagramSpotProps extends CommonProps {
  /** La page hôte avec le code d'intégration officiel (lib/player-host-page.ts, instagramHostPage). */
  html: string;
  /** Une publication de photos (ou mêlée) déjà connue par la pré-lecture : le cadre des photos dès l'ouverture. */
  kind: OfficialKind;
  /** Faux : le serveur coupe le script (`instagramControls: false`) : la carte d'Instagram telle quelle. */
  controlsAllowed: boolean;
  /** Le membre avait coupé le son du lecteur que celui-ci remplace. */
  silenced?: boolean;
  /** Une autre recherche vient d'être choisie, son moment se lit encore : pas de réouverture avant de le savoir. */
  starting?: boolean;
  /** La page du lecteur dit elle-même si la publication se lit ici : une lecture de plus pour la porte, qui décide
   * (lib/instagram-verdict.ts). Une page restée sans la vidéo le dit aussi : « page_changed », arrivée sans la
   * publication ; « timeout », muette. */
  onSaid: (reading: IgReading) => void;
  /** La page d'Instagram est arrivée sans la vidéo : l'appelant la rouvre, sous le même voile (absent : assez essayé). */
  onReopen?: () => void;
  /** La vue web arrêtée par iOS : l'appelant rouvre le lecteur à ce que le membre voyait. */
  onCrash?: (from: OfficialResume) => void;
  /** La vidéo était là et la page l'a perdue : de même (absent : déjà fait une fois, la carte d'Instagram reste). */
  onLost?: (from: OfficialResume) => void;
}

/** Build 10, pause tenue : une zone tracée sur la vue figée (le lecteur tel qu'il jouait) rapportée à l'image posée
 * (la page de TikTok en pause, image de la vidéo grossie autour du centre). */
const heldZone = (zone: PieceZone): PieceZone => zoneAboutCentre(zone, TIKTOK_PAUSED_PICTURE_SCALE);
/** Pause tenue : le téléphone n'a pas pu donner d'image ; après ce nombre de reprises pour un même arrêt, l'écran
 * n'en redemande plus (« L'image n'a pas pu être prise »). */
const HOLD_REFRESH_TRIES = 2;
/** Photos Instagram : le pont (l'image de la photo d'avant) s'efface ce délai après que la nouvelle photo est à l'écran
 * dans la vue web (sa copie, posée par le script dès le toucher : quelques images peintes). */
const BRIDGE_AFTER_MS = 48;
/** Instagram : une prise ratée (rien de dessiné encore) est retentée une fois, ce délai plus tard. */
const CAPTURE_RETRY_MS = 400;

/** La page n'a pas montré la publication : rien à voir ni à toucher sur sa carte, le voile reste et les essais continuent.
 * (« not_adopted », « not_primed » : la vidéo y est ; après les réouvertures, la carte d'Instagram telle quelle la lit.) */
const EMPTY_PAGE: readonly (IgCardReason | null)[] = ["no_video", "no_answer", "not_found", "not_playable"];

/** Les copies du moment déjà effacées (`forgetEarly`) : un lecteur rouvert ne repose pas une image qui n'existe plus, et
 * ne la cherche pas (relecture du 1er janvier 2027). */
const erasedCopies = new Set<string>();

/** Appelle `onFallback` une seule fois, quoi qu'il arrive ensuite. */
function useOnce<A extends unknown[]>(callback: (...args: A) => void) {
  const done = useRef(false);
  const latest = useRef(callback);
  latest.current = callback;
  return useCallback((...args: A) => {
    if (done.current) return;
    done.current = true;
    latest.current(...args);
  }, []);
}

/** La hauteur du cadre (retours du build 10, enregistrement n° 5 : en entourant, le cadre rétrécissait par à-coups).
 * La mise en page prend AUSSITÔT la hauteur d'arrivée ; ce qui se voit glisse sur le fil de l'affichage
 * (useNativeDriver), jamais sur celui de JavaScript, occupé au même instant à monter le bas « entourée » : le cadre, mis
 * à l'échelle depuis son bord haut (`scale`), et ce qui est dessous, décalé pour rester collé sous lui (`shift`). Les
 * deux finissent à l'identique (échelle 1, décalage 0) : rien ne change au dernier instant. Une nouvelle hauteur en
 * plein mouvement repart d'où le cadre est vraiment (la valeur suivie depuis le fil de l'affichage). Aussitôt sous
 * « Réduire les animations ». */
function useStageGlide(target: number, reduceMotion: boolean): { scale: Animated.AnimatedDivision<number>; shift: Animated.AnimatedAddition<number> } {
  const shown = useRef(new Animated.Value(target)).current;
  useEffect(() => {
    const id = shown.addListener(() => undefined);
    return () => shown.removeListener(id);
  }, [shown]);
  useEffect(() => {
    if (reduceMotion) {
      shown.stopAnimation();
      shown.setValue(target);
      return;
    }
    Animated.timing(shown, { toValue: target, duration: GLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [target, reduceMotion, shown]);
  return useMemo(() => ({ scale: Animated.divide(shown, Math.max(1, target)), shift: Animated.add(shown, -target) }), [shown, target]);
}

/** L'image posée : un JPEG du cache (dossier vidé à chaque lancement), sa taille, l'arrêt et l'instant où elle a été
 * prise, la photo montrée. `early` : la copie du moment spotté, posée avant que le lecteur soit prêt. */
interface Posed {
  uri: string;
  width: number;
  height: number;
  still: number;
  seconds: number;
  photoIndex: number;
  early?: true;
  /** Build 10, pause tenue : cette image est venue avec la vue figée posée sur le lecteur ; tant qu'elle vit, la vue
   * figée est l'image de la pause (elle part avec la lecture, qui efface d'abord cette image). */
  held?: true;
  /** Build 10 : l'image de l'ÉCRAN (le lecteur tel qu'il jouait, comme la vue figée) et non le redessin de la page de
   * TikTok en pause : une zone tracée sur la vue figée s'y rapporte telle quelle, sans le facteur ×1,05. */
  screen?: true;
}
type FrameState = { status: "idle" | "capturing" | "failed" } | { status: "ready"; draft: SpotDraft; key: number; size: Size };

/** Le lecteur officiel de TikTok (player/v1) dans l'écran commun. */
export function OfficialSpot({ videoId, kind, startAt, onFallback, ...rest }: OfficialSpotProps) {
  // Lu une fois, à l'ouverture : la lecture d'arrivée est une affaire de premier chargement. Une vidéo rouverte avec la
  // copie de son moment (entourable tout de suite) n'est pas lancée sous elle : l'écran la lance une fois prête, sauf si
  // une pièce est déjà entourée sur la copie (plus bas, « La lecture d'arrivée »).
  const autoplay = useRef(rest.playWhenReady === true && (kind === "photos" || !rest.momentImage)).current;
  const fallback = useOnce(onFallback);
  const platformName = t.spotter.platformName.tiktok;
  const driver = useTikTokDriver({
    videoId,
    kind,
    startAt: startAt?.seconds,
    photoIndex: startAt?.photoIndex,
    // Le titre de la page suit le lien (pas la machine) : la page ne se recharge pas quand des photos se révèlent.
    title: kind === "photos" ? t.player.photos.photosTitle(platformName) : t.player.frameTitle(platformName),
    baseUrl: BASE_URL,
    onFallback: fallback,
    autoplay,
  });
  return <OfficialSpotView driver={driver} openKind={kind} startAt={startAt} onFallback={fallback} {...rest} />;
}

/** La carte officielle d'Instagram, son en-tête gardé, pilotée par nos commandes, dans l'écran commun. */
export function OfficialInstagramSpot({ html, kind, controlsAllowed, startAt, onFallback, onSaid, onReopen, onCrash, onLost, onBusy, silenced = false, starting = false, ...rest }: OfficialInstagramSpotProps) {
  const { keptRef } = rest;
  const fallback = useOnce(onFallback);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // L'écran sûr, pas un cadre : le pilote en tire le cadre MONTRÉ avec sa propre sorte (photos, carrousel mêlé), comme
  // l'écran, pour que « Toute l'image » soit rapportée au bon cadre.
  const safe = { width: windowWidth - insets.left - insets.right, height: windowHeight - insets.top - insets.bottom };
  // Build 10 : la sorte lue par la pré-lecture dès qu'elle arrive ; avant, celle du lien (« /p/ » : le plus souvent des
  // photos ; « /reel/ » : une vidéo).
  const known = useContext(IgKnownKindContext);
  const guess = known ?? (rest.url && isInstagramPost(rest.url) ? "photos" : null);
  // Build 11 : le format lu par la pré-lecture ; le pilote ne garde que celui de l'ouverture (le cadre ne change plus).
  const { aspect } = useContext(IgPreReadContext);
  // La vue web arrêtée par iOS : rouverte dès que le membre n'a plus rien en cours sur l'image posée.
  const [crashed, setCrashed] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFront = useIsFocused();
  // Ce que le membre voit, tant que la page tient. Pas encore lue une seule fois : sa lecture d'arrivée reste à faire.
  const played = useRef(rest.playWhenReady !== true);
  // Et tant qu'elle n'est pas arrivée au moment demandé, c'est lui : arrêtée en chemin, elle se rouvrait au début.
  const shown = useRef<OfficialResume>({ item: startAt?.photoIndex ?? 0, seconds: startAt?.seconds ?? 0, play: !played.current, silenced });
  const arrived = useRef(false);
  const show = useCallback(
    (next: OfficialResume) => {
      shown.current = next;
      keptRef.current.at = next;
    },
    [keptRef]
  );
  const onPlayWanted = useCallback(() => show({ ...shown.current, play: true }), [show]);
  const onBusyHere = useCallback(
    (value: boolean, playWanted: boolean) => {
      if (!value && playWanted) show({ ...shown.current, play: true });
      setBusy(value);
      onBusy?.(value, playWanted);
    },
    [onBusy, show]
  );
  const driver = useInstagramDriver({ html, baseUrl: BASE_URL, kind, guess, aspect, startAt: startAt?.seconds, startItem: startAt?.photoIndex, allowed: controlsAllowed, reel: !!rest.url && !isInstagramPost(rest.url), silenced, safe, onFallback: () => fallback("webview_error"), onCrash: onCrash ? () => setCrashed(true) : undefined });
  // Les oui/non de la page, dès que le script les lit (une fois par page) : la porte les compte avec les autres lectures.
  const said = useRef(onSaid);
  useEffect(() => {
    said.current = onSaid;
  });
  const { flags } = driver;
  useEffect(() => {
    if (flags !== null && flags.playable !== "unknown") said.current(flags);
  }, [flags]);
  const reopen = useOnce(onReopen ?? noop);
  const resume = useOnce((from: OfficialResume) => (crashed ? onCrash : onLost)?.(from));
  // Assez rouverte : la carte d'Instagram telle quelle, mais jamais sous le doigt du membre (sa pièce entourée disparaissait).
  // Une fois montrée, elle le reste : « Figer cette image » puis un tracé la couvraient de nouveau, et l'image se perdait.
  const bare = useRef(false);
  if (driver.card && driver.cardReason === "lost" && onLost === undefined && !busy) bare.current = true;
  const lost = (driver.card && driver.cardReason === "lost" && !bare.current && (onLost !== undefined || busy)) || crashed;
  const { photoIndex, currentTime, playing, itemPlays } = driver.state;
  const { revealed } = driver;
  const soundOff = driver.silenced;
  // Une autre recherche choisie sans quitter ce lecteur (« Une autre pièce ») : son moment, en pause.
  const momentKey = startAt?.key;
  const seenMoment = useRef(momentKey);
  useEffect(() => {
    if (seenMoment.current === momentKey) return show(shown.current);
    seenMoment.current = momentKey;
    arrived.current = false;
    played.current = true;
    show({ ...shown.current, item: startAt?.photoIndex ?? shown.current.item, seconds: startAt?.seconds ?? shown.current.seconds, play: false });
    // Seulement quand la recherche rouverte change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [momentKey]);
  useEffect(() => {
    if (driver.card || crashed) return;
    // Un élément demandé qui ne démarre pas n'est pas ce que le membre voit : rouverte sur lui, la page échouait à chaque
    // fois, et toute la publication avec elle.
    const there = photoIndex === shown.current.item && (!itemPlays || Math.abs(currentTime - shown.current.seconds) < 1);
    if (!revealed || !(arrived.current || playing || there)) return show({ ...shown.current, silenced: soundOff });
    arrived.current = true;
    // Un autre élément : sa lecture d'arrivée est à faire.
    if (photoIndex !== shown.current.item) played.current = false;
    if (playing) played.current = true;
    show({ item: photoIndex, seconds: itemPlays ? currentTime : 0, play: playing || !played.current, silenced: soundOff });
  }, [driver.card, crashed, revealed, photoIndex, currentTime, playing, itemPlays, soundOff, show]);
  // Retour du fondateur sur le build 15 (« quand on tape réessayer, la plupart du temps ça refonctionne ») : avant toute carte,
  // la page est rouverte toute seule (la porte compte : lib/player-patience.ts) ; le voile reste baissé jusqu'à la suivante.
  const reopening = onReopen !== undefined && driver.card && worthReopening(driver.cardReason);
  // 1er janvier 2027 : le voile reste baissé tant que la porte cherche encore, même après toutes les réouvertures. Avant, une
  // page arrivée deux fois sans la vidéo se montrait telle quelle : la porte la croyait prête, remettait ses essais à zéro, et
  // la capture n'était jamais proposée. « not_playable » : la porte relit, puis met sa carte, ou rouvre.
  const veiled = reopening || lost || (driver.card && EMPTY_PAGE.includes(driver.cardReason));
  useEffect(() => {
    if (reopening) {
      // La page a dit que la vidéo se lit : elle a déjà été attendue, rien à laisser souffler.
      const timer = setTimeout(reopen, driver.cardReason === "no_video" && flags?.playable !== true ? REOPEN_AFTER_NO_VIDEO_MS : 0);
      return () => clearTimeout(timer);
    }
    // Une pièce entourée, une recherche partie, ses résultats par-dessus : le lecteur attend sous l'image posée, et ne se
    // rouvre qu'ensuite.
    if (lost) return busy || !inFront || starting ? undefined : resume(shown.current);
    if (!driver.card) return;
    // Une page vide ou muette est passagère : la porte la rouvre. « not_playable » : sa lecture est déjà partie (onSaid).
    if (driver.cardReason === "no_video") fallback("embed_busy");
    else if (driver.cardReason === "no_answer" || driver.cardReason === "not_found") fallback("no_answer");
  }, [reopening, reopen, lost, busy, inFront, starting, resume, driver.card, driver.cardReason, flags, fallback]);
  // La page s'est arrêtée là sans la vidéo : la porte le compte avec les autres lectures (une page de connexion ne dit rien
  // de la publication, comme une page muette).
  const ended = driver.card && !lost && driver.cardReason !== "not_playable" && driver.cardReason !== "script_off" ? driver.cardReason : null;
  useEffect(() => {
    if (ended === null) return;
    const elsewhere = flags?.playable === "unknown" && flags.reason !== "page_changed";
    said.current({ playable: "unknown", reason: ended === "no_video" && !elsewhere ? "page_changed" : "timeout" });
    // Une fois par page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);
  // Le lecteur sera rouvert : la carte sans script que la machine recharge d'elle-même ne part pas (une page de moins chez
  // Instagram, et rien ne bouge sous l'image posée).
  const page = useRef({ generation: driver.generation, frameScript: driver.frameScript, frameScriptAtStart: driver.frameScriptAtStart });
  if (!lost) page.current = { generation: driver.generation, frameScript: driver.frameScript, frameScriptAtStart: driver.frameScriptAtStart };
  return <OfficialSpotView driver={veiled ? { ...driver, ...page.current, card: false, revealed: false, layersShown: true } : driver} openKind={kind} startAt={startAt} onFallback={fallback} onBusy={onBusyHere} onPlayWanted={onPlayWanted} {...rest} />;
}

interface ViewProps extends CommonProps {
  driver: OfficialDriver;
  /** La sorte connue à l'ouverture (le lien) ; le pilote peut la changer sous le voile. */
  openKind: OfficialKind;
  /** Une lecture demandée avant que le lecteur soit prêt : rouvert, il la fait. */
  onPlayWanted?: () => void;
}

function OfficialSpotView({ driver, openKind, url, creatorHandle, startAt, momentImage, keptRef, playWhenReady, onFallback, onBack, onShot, onKind, onReady, onBusy, onPlayWanted, found = null, onOpenOwn = noop, nothingFound, waitingSince }: ViewProps) {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  // Build 10 (décision du fondateur) : « Toute l'image » n'est plus montrée dans le lecteur ; VoiceOver, qui ne peut pas
  // entourer, la garde.
  const screenReader = useScreenReader();
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const mountedAt = useRef(waitingSince ?? Date.now()).current;
  const fallback = useOnce(onFallback);
  const platform: PlayerPlatform = driver.platform;
  const platformName = t.spotter.platformName[platform];
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    []
  );

  const hook = driver;
  const tk = hook.state;
  const tkRef = useRef(tk);
  tkRef.current = tk;
  // La sorte vient du pilote : un lien « /video/ » qui mène à des photos (premier onImageChange, sous le voile), ou un
  // carrousel d'Instagram, devient des photos ici aussi (cadre, « ‹ 3 / 8 › », toucher, contexte de la recherche).
  const isPhotos = tk.kind === "photos";
  // L'élément montré se lit (une vidéo, ou l'élément vidéo d'un carrousel d'Instagram) : toucher = lecture/pause.
  const canPlay = tk.itemPlays;
  // Une photo est montrée (diaporama TikTok, photo d'un carrousel) : ni instant, ni barre. L'élément vidéo d'un carrousel
  // garde notre barre et son instant, comme au build 8.
  const stillPhoto = isPhotos && !canPlay;
  // La carte d'Instagram telle quelle (script coupé par le serveur, ou en échec) : la personne lit la vidéo dans la carte,
  // l'app n'en connaît ni l'instant ni l'élément. Jamais « 0:00 » ni « 1 » inventés : rien n'est écrit, envoyé ni gardé.
  const momentUnknown = stillPhoto || hook.card;

  const [state, dispatch] = useReducer(viewerReducer, openKind === "photos" ? "photo" : "video", viewerStart);
  useEffect(() => {
    if (tk.kind === "photos" && openKind === "video") dispatch({ type: "item", kind: "photo" });
  }, [tk.kind, openKind]);
  const onKindRef = useRef(onKind);
  onKindRef.current = onKind;
  useEffect(() => {
    onKindRef.current?.(tk.kind);
  }, [tk.kind]);
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  const [scrubbing, setScrubbing] = useState(false);
  const [tracing, setTracing] = useState(false);
  const [zoomResetKey, setZoomResetKey] = useState(0);
  // Build 11 (croquis 23) : après « Autre moment », la consigne « Glissez la barre, puis entourez la pièce » sur le cadre,
  // jusqu'à la pièce entourée, la lecture ou un autre élément.
  const [momentHint, setMomentHint] = useState(false);
  // Recette du build 12 dans le simulateur (17 décembre 2026, point 48 : « depuis la vidéo rouverte par « Une autre
  // pièce », ‹ mène à Spotter au lieu de revenir au résultat ») : la recherche dont la page des résultats a été quittée
  // pour revenir à CE lecteur (« Une autre pièce de cette vidéo › », lib/spot-return.ts) ; « ‹ » et le geste depuis le
  // bord gauche la rouvrent (l'étape d'avant). null : « ‹ » quitte le lecteur, comme avant.
  const [resultBehind, setResultBehind] = useState<string | null>(keptRef.current.resultBehind);
  // Un lecteur rouvert garde la recherche du précédent (lue une fois, à son premier passage au premier plan).
  const reopenedBehind = useRef(resultBehind);
  useEffect(() => {
    keptRef.current.resultBehind = resultBehind;
  }, [keptRef, resultBehind]);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  // La carte d'Instagram telle quelle, figée par « Figer cette image » : nos couches reviennent sur l'image posée.
  const [frozen, setFrozen] = useState(false);
  // Nos couches couvrent le lecteur, sauf quand le doigt doit toucher la page (3002 de TikTok, refus de lecture
  // d'Instagram, carte d'Instagram telle quelle non figée) ; le voile ne le cache pas.
  const layersShown = hook.layersShown || frozen;
  const revealed = hook.revealed || !hook.layersShown;
  const settled = revealed || hook.notice !== null;
  const raw = hook.card;
  useEffect(() => {
    if (settled) onReady?.(raw);
  }, [settled, raw, onReady]);
  // Publication Instagram, d'une vidéo à une autre (~0,3 s d'amorçage) : le script garde l'élément quitté à l'écran. Le
  // voile « Préparation… » ne se repose que si la vidéo rejointe tarde ; il clignotait à chaque changement, depuis que
  // chaque vidéo se lit toute seule (plus d'image de pause à garder en pont). Rien n'est entourable pendant ce temps.
  const openedOnce = useRef(false);
  if (hook.revealed) openedOnce.current = true;
  const rejoining = platform === "instagram" && isPhotos && !revealed && openedOnce.current;
  // `since` : l'attente dite par le voile part de l'ouverture du lien, puis de la demande de l'élément qui tarde.
  const [veil, setVeil] = useState({ since: mountedAt, late: false });
  useEffect(() => {
    if (!rejoining) return setVeil((current) => (current.late ? { ...current, late: false } : current));
    const since = Date.now();
    const timer = setTimeout(() => setVeil({ since, late: true }), IG_ITEM_VEIL_AFTER_MS);
    return () => clearTimeout(timer);
  }, [rejoining]);

  // ---- L'image posée ----
  // Un preneur d'images par écran (lib/player-capture.ts) : redessin, puis script (si la vue web le porte), puis le
  // guide ; une seule image posée non cherchée à la fois ; player_capture (méthode, issue, durée).
  const capturer = useMemo(() => createPlayerCapturer(), []);
  // Une copie cherchée appartient au brouillon : remplacé (une capture choisie dans le guide), il l'a effacée.
  const initialPosed: Posed | null = momentImage && !erasedCopies.has(momentImage.uri)
    && (!keptRef.current.searched.has(momentImage.uri) || getDraft()?.localImageUri === momentImage.uri)
    ? { ...momentImage, still: -1, seconds: startAt?.seconds ?? 0, photoIndex: startAt?.photoIndex ?? 0, early: true }
    : null;
  const [posed, setPosed] = useState<Posed | null>(initialPosed);
  const posedRef = useRef<Posed | null>(initialPosed);
  const inflight = useRef<Promise<Posed | null> | null>(null);
  const captureToken = useRef(0);
  const [captureFailed, setCaptureFailed] = useState(false);
  const arrivingRef = useRef(hook.arriving);
  arrivingRef.current = hook.arriving;
  // Instagram : l'arrêt pour lequel une seconde prise a déjà été tentée.
  const retriedStill = useRef<number | null>(null);
  // L'arrêt pendant lequel l'image a été jetée : pas de prise avant l'arrêt suivant (rien avant le premier arrêt).
  const droppedStill = useRef<number | null>(tk.still);

  /** La copie du moment spotté (posée avant le lecteur) n'est pas dans le preneur : effacée ici dès qu'elle ne sert plus,
   * sauf si cherchée. Un lecteur seulement remplacé la laisse au suivant (la porte l'efface au départ). */
  const forgetEarly = useCallback((keep?: string) => {
    const current = posedRef.current;
    if (current?.early && current.uri !== keep) forgetMomentCopy(current.uri, keptRef.current);
  }, [keptRef]);

  // Pause tenue : les reprises d'image demandées pour cet arrêt sans qu'aucune image n'arrive (jamais sans fin).
  const refreshTries = useRef(0);
  // Recette du build 12 dans le simulateur (17 décembre 2026, point 43 : « TikTok en pause : l'écran « More videos on
  // TikTok » du lecteur peut recouvrir l'image au bout d'un moment ; la prise d'image échoue alors. En entourant tout de
  // suite après la pause, ça marche ») : l'image d'un arrêt refusée (noire, floue), la reprise n'attendait que le doigt
  // du membre — parfois bien plus tard, quand la page de TikTok porte déjà ses vidéos suggérées : la reprise les prenait
  // et échouait. Elle est désormais demandée AUSSITÔT après l'arrêt (le même nombre borné de reprises, la même courte
  // lecture muette sous la vue figée : aucun réglage validé ne change) ; entourer plus tard trouve l'image de l'arrêt.
  const [retakeAsked, setRetakeAsked] = useState(0);
  const retakeDone = useRef(0);

  // Build 10, photos Instagram (enregistrement d'écran du fondateur du 13 décembre 2026 : des cadres vides pendant les
  // changements de photo) : pendant un changement, l'image de la photo d'avant reste à l'écran (`bridge`) jusqu'à celle
  // de la nouvelle. Elle n'est qu'affichée : ni entourable, ni cherchée. Son fichier reste l'image posée du preneur, qui
  // l'efface dès que la suivante est écrite (ou à la sortie de l'écran).
  const [bridge, setBridge] = useState<{ uri: string } | null>(null);
  const bridgeRef = useRef<{ uri: string } | null>(null);
  bridgeRef.current = bridge;

  /** L'image posée ne vaut plus (lecture, saut, autre photo) : effacée, et toute prise en cours ne sert plus. */
  const dropPosed = useCallback(() => {
    refreshTries.current = 0;
    droppedStill.current = tkRef.current.still;
    captureToken.current += 1;
    inflight.current = null;
    capturer.clear();
    forgetEarly();
    if (posedRef.current) {
      posedRef.current = null;
      setPosed(null);
    }
    setBridge(null);
    setCaptureFailed(false);
  }, [capturer, forgetEarly]);

  /** Photos Instagram, une autre photo demandée : l'image posée ne vaut plus pour entourer, mais reste affichée en pont
   * (son fichier n'est pas effacé ici). Un pont déjà là (le doigt glisse sur plusieurs points) reste jusqu'à la dernière
   * photo. Ni image prise ni pont (copie du moment spotté, rien encore) : comme dropPosed. */
  const bridgePosed = useCallback(() => {
    const kept = posedRef.current;
    if (kept?.early || (!kept && !bridgeRef.current)) return dropPosed();
    refreshTries.current = 0;
    droppedStill.current = tkRef.current.still;
    captureToken.current += 1;
    inflight.current = null;
    if (kept) {
      posedRef.current = null;
      setPosed(null);
      setBridge({ uri: kept.uri });
    }
    setCaptureFailed(false);
  }, [dropPosed]);

  // ---- Build 10 : la pause tenue (vidéo TikTok) ----
  // Le lecteur de TikTok dessine ses vidéos suggérées moins de 4 ms après tout arrêt : la vidéo n'est plus jamais
  // arrêtée par le message « pause ». Le téléphone l'arrête, prend l'image nette au même instant et pose la vue figée
  // sur le lecteur (lib/tiktok-official.ts, « pause tenue ») ; cet écran fournit de quoi figer (l'image devient
  // l'image posée) et relâcher. Sans le module natif du build 10 : tout se passe comme au build 9.
  const tenu = hook.holds && canPlay;
  const playerRef = hook.frameRef;
  const peek = hook.peek;
  const refresh = hook.refresh;
  const setHolder = hook.setHolder;
  const freezeHeld = useCallback(async (): Promise<{ ok: boolean; held: boolean }> => {
    if (!playerRef.current) return { ok: false, held: false };
    // App en retrait (capture d'écran d'iOS, Centre de contrôle, écran recouvert) : aucune image n'est prise, mais la
    // vue figée est posée quand même ; la pause du build 9 suit, et ses vidéos suggérées restent dessous.
    if (!captureAllowed({ appState: AppState.currentState, focused: focusedRef.current })) return { ok: false, held: await holdFrame(playerRef) };
    const token = ++captureToken.current;
    const result = await freezeFrame({ viewRef: playerRef, platform }, capturer);
    if (!alive.current) return { ok: false, held: false };
    if ("error" in result) {
      if (result.error === "inactive") return { ok: false, held: await holdFrame(playerRef) };
      // Aucune vue figée n'a été posée (prise annulée, lecteur pas encore à l'écran) : elle est posée seule, pour que
      // la page de TikTok en pause (ses vidéos suggérées) ne se voie jamais ; la machine reprendra une image dessous.
      if (!result.held) return { ok: false, held: await holdFrame(playerRef) };
      // La vidéo est arrêtée et cachée par la vue figée, mais son image ne vaut rien : « Faire une capture à la place ».
      // Point 43 : une reprise part aussitôt (plus bas), avant que TikTok ne pose ses vidéos suggérées dans sa page.
      if (result.error === "needs_screenshot") {
        droppedStill.current = peek().still;
        setCaptureFailed(true);
        setRetakeAsked((value) => value + 1);
      }
      return { ok: true, held: true };
    }
    if (token !== captureToken.current) {
      // La vidéo est repartie, ou un saut est parti, pendant la prise : cette image ne sert pas.
      capturer.clear();
      return { ok: true, held: result.held };
    }
    const at = peek();
    forgetEarly(result.uri);
    const next: Posed = { uri: result.uri, width: result.width, height: result.height, still: at.still, seconds: at.seconds, photoIndex: tkRef.current.photoIndex, ...(result.held ? { held: true as const } : {}), ...(result.screen ? { screen: true as const } : {}) };
    posedRef.current = next;
    setPosed(next);
    setCaptureFailed(false);
    refreshTries.current = 0;
    return { ok: true, held: result.held };
  }, [playerRef, peek, platform, capturer, forgetEarly]);
  useEffect(() => {
    if (!tenu) return;
    setHolder({ freeze: freezeHeld, release: (fadeMs) => releaseHeldFrame(playerRef, fadeMs) });
    return () => setHolder(null);
  }, [tenu, setHolder, playerRef, freezeHeld]);
  /** Pause tenue : l'image propre redemandée à la machine, attendue un instant. */
  const waitForPosed = useCallback(async (): Promise<Posed | null> => {
    for (let waited = 0; waited < 1_600 && !posedRef.current; waited += 80) {
      await new Promise<void>((resolve) => setTimeout(resolve, 80));
      if (!alive.current) return null;
    }
    return posedRef.current;
  }, []);

  /** Une prise (une seule à la fois) : seulement l'app au premier plan et l'écran visible. */
  const captureNow = useCallback((): Promise<Posed | null> => {
    if (inflight.current) return inflight.current;
    if (tenu) {
      // Point 43 : l'image de cet arrêt existe (celle de la vue figée, prise à l'arrêt) : c'est elle, jamais une reprise.
      const kept = posedRef.current;
      if (kept && !kept.early) return Promise.resolve(kept);
      // Pause tenue : jamais de prise après l'arrêt (elle montrerait les vidéos suggérées) ; la machine en reprend une,
      // un nombre borné de fois par arrêt (un téléphone qui ne peut pas figer ne relance pas la vidéo sans fin).
      if (refreshTries.current >= HOLD_REFRESH_TRIES) {
        setCaptureFailed(true);
        return Promise.resolve(null);
      }
      refreshTries.current += 1;
      refresh();
      return waitForPosed();
    }
    if (!hook.frameRef.current || !captureAllowed({ appState: AppState.currentState, focused: focusedRef.current })) return Promise.resolve(null);
    const token = ++captureToken.current;
    const at = tkRef.current;
    const holder: { task: Promise<Posed | null> | null } = { task: null };
    holder.task = (async () => {
      // Publication Instagram mêlée : la photo rejointe n'est encore montrée que par sa copie, la vidéo d'avant autour
      // d'elle. Une pièce entourée aussitôt attend que la photo soit calée (et sa copie partie), au lieu de garder cette
      // mauvaise image. Pas une seconde fois quand l'arrêt est déjà confirmé (l'attente a eu lieu avant lui).
      if (arrivingRef.current && at.still === droppedStill.current) {
        for (let waited = 0; waited < IG_ARRIVAL_WAIT_MS && arrivingRef.current; waited += 40) {
          await new Promise<void>((resolve) => setTimeout(resolve, 40));
          if (!alive.current || token !== captureToken.current) return null;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, IG_STILL_AFTER_MS));
        if (!alive.current || token !== captureToken.current) return null;
      }
      // La musique d'un diaporama joue (lancée par le membre) : la photo est prise sans l'arrêter. Photos TikTok : il
      // les fait GLISSER et annonce la nouvelle dès le départ ; l'image n'est gardée que lorsqu'il ne bouge plus.
      const result = await captureFrame(
        // Photos TikTok : toujours sans arrêter les médias (relecture du build 10) ; une musique lancée par le membre
        // pendant les reprises « au repos » n'est plus arrêtée par la prise suivante.
        { viewRef: hook.frameRef, platform, kind: isPhotos && !canPlay ? "photo" : "video", canvas: hook.captureChannel, live: (platform === "tiktok" && isPhotos) || tkRef.current.music === true, settle: platform === "tiktok" && isPhotos },
        capturer
      );
      if (inflight.current === holder.task) inflight.current = null;
      if (token !== captureToken.current || !alive.current) {
        // La vidéo est repartie, la photo a changé (ou l'écran est parti) : cette image ne sert pas (le preneur l'a
        // déjà effacée, ou l'effacera à la prochaine prise).
        if (!("error" in result)) capturer.clear();
        return null;
      }
      if ("error" in result) {
        // Rien n'est pris hors du premier plan (« inactive ») : une seule prise au retour. Toutes les méthodes ont
        // échoué : « L'image n'a pas pu être prise » et « Faire une capture à la place ».
        if (result.error === "needs_screenshot") {
          // Instagram : la page peut ne pas avoir encore dessiné l'élément (une photo à l'ouverture, une copie neuve) ;
          // une seconde prise, un instant plus tard, avant de dire l'échec (une fois par arrêt).
          if (platform === "instagram" && retriedStill.current !== at.still) {
            retriedStill.current = at.still;
            // Relecture du build 10 : celui qui attendait cette prise (le cadre entouré, « Figer cette image ») attend
            // la seconde, au lieu de recevoir un échec tout de suite alors qu'elle va réussir.
            return await new Promise<Posed | null>((resolve) => {
              setTimeout(() => {
                resolve(alive.current && token === captureToken.current ? captureNowRef.current() : null);
              }, CAPTURE_RETRY_MS);
            });
          }
          setCaptureFailed(true);
          setBridge(null);
        }
        return null;
      }
      forgetEarly(result.uri);
      const next: Posed = { uri: result.uri, width: result.width, height: result.height, still: at.still, seconds: at.currentTime, photoIndex: at.photoIndex };
      posedRef.current = next;
      setPosed(next);
      setBridge(null);
      setCaptureFailed(false);
      return next;
    })();
    inflight.current = holder.task;
    return holder.task;
  }, [capturer, hook.frameRef, hook.captureChannel, platform, isPhotos, canPlay, forgetEarly, tenu, refresh, waitForPosed]);
  const captureNowRef = useRef(captureNow);
  captureNowRef.current = captureNow;

  // Point 43 : la reprise demandée par un arrêt dont l'image a été refusée part dès que la machine a fini son geste (plus
  // rien ne se fige), tant que l'écran est toujours en pause sans image, au premier plan. Une lecture, un saut, une pièce
  // entourée entre-temps l'annulent. Bornée par HOLD_REFRESH_TRIES, comme avant : ensuite, « L'image n'a pas pu être
  // prise » et « Faire une capture à la place ».
  const holdBusy = hook.busy;
  useEffect(() => {
    if (retakeAsked === retakeDone.current) return;
    const decision = heldRetake({ busy: holdBusy, phase: state.phase, tenu, hasImage: posedRef.current !== null, visible: appActive && focused });
    if (decision === "wait") return;
    retakeDone.current = retakeAsked;
    if (decision === "retake") void captureNowRef.current();
  }, [retakeAsked, holdBusy, tenu, state.phase, appActive, focused]);

  // À chaque arrêt confirmé (prête, pause, fin d'un glissé, photo montrée), une prise ; au retour au premier plan, une
  // seule, si l'arrêt n'a pas encore son image. Jamais avant l'arrêt confirmé : au lâcher de la barre ou à la pause,
  // l'image peinte est encore l'ancienne (le dernier saut peut attendre son tour). Instagram : seulement l'image
  // confirmée par le script (saut suivi, image affichée).
  useEffect(() => {
    if (!hook.revealed || tk.playing || state.phase !== "paused" || scrubbing || !appActive || !focused || hook.card || !hook.frameConfirmed) return;
    if (!stillWantsImage({ still: tk.still, posedStill: posedRef.current?.still ?? null, droppedStill: droppedStill.current })) return;
    // Vidéo Instagram rouverte au moment spotté (« Une autre pièce », historique) : sa copie reste l'image de la pause
    // jusqu'à la lecture. Avant toute lecture, la carte d'Instagram ne peint que le début de la vidéo ; une prise
    // remplaçait le bon moment par lui (retour du fondateur du 14 décembre 2026). Lecture, saut : la copie s'en va.
    if (platform === "instagram" && canPlay && posedRef.current?.early) return;
    void captureNow();
  }, [tk.still, tk.playing, hook.revealed, hook.card, hook.frameConfirmed, state.phase, scrubbing, appActive, focused, captureNow, platform, canPlay]);

  // Ce lecteur part : l'image qu'il a prise, non cherchée, est effacée. L'image de la recherche et la copie du moment
  // suivent le membre (leaveOfficialSpot, forgetMomentCopy : la porte).
  useEffect(() => () => capturer.clear(), [capturer]);

  // ---- L'état de l'écran suit le lecteur ----
  // La lecture d'arrivée. Retour du fondateur sur le build 14 (26 décembre 2026 : « pour toutes les vidéos (Instagram et
  // TikTok compris), je veux qu'elle se lise par défaut dès qu'elle est chargée, ensuite la personne met pause ») : la
  // vidéo joue dès qu'elle est prête, une fois par élément rejoint (chaque vidéo d'une publication mêlée).
  // `playedItem` : l'élément dont la lecture d'arrivée a eu lieu, ou à laquelle on renonce (null : à faire).
  const arrivalStart = platform === "instagram" ? (startAt?.photoIndex ?? 0) : 0;
  const playedItem = useRef<number | null>(playWhenReady ? null : arrivalStart);
  // Une recherche rouverte sur un élément précis : rien ne joue avant lui.
  const awaitedItem = useRef<number | null>(arrivalStart > 0 ? arrivalStart : null);
  // Et le moment gardé dans une vidéo qui n'est pas le premier élément d'une publication : le script d'Instagram ne prend
  // l'instant de départ que pour le premier ; il lui est demandé une fois la vidéo rejointe (plus bas). null : aucun.
  const keptMoment = (start: typeof startAt) =>
    platform === "instagram" && start?.photoIndex !== undefined && start.photoIndex > 0 && start.seconds !== undefined && start.seconds > 0 ? { item: start.photoIndex, seconds: start.seconds, sent: false } : null;
  const [momentToSeek, setMomentToSeek] = useState(() => keptMoment(startAt));
  const lastItem = useRef(tk.photoIndex);
  useEffect(() => {
    if (lastItem.current === tk.photoIndex) return;
    lastItem.current = tk.photoIndex;
    if (awaitedItem.current === tk.photoIndex) awaitedItem.current = null;
    // Un autre élément est montré : sa lecture d'arrivée est à faire (sauf celui où l'on revient sans rien charger).
    if (playedItem.current !== tk.photoIndex) playedItem.current = null;
  }, [tk.photoIndex]);
  useEffect(() => {
    // La copie du moment spotté est entourable tout de suite, avant que le lecteur soit prêt.
    if (!(revealed || posedRef.current?.early) || phaseRef.current !== "opening") return;
    dispatch({ type: "ready" });
    // Build 10, lecture d'arrivée : le voile se lève sur la vidéo qui joue déjà (lib/tiktok-official.ts) ; l'écran passe
    // droit à « lecture », sans montrer la pause, et ne relancera pas la vidéo à la première pause.
    // Prête alors que l'écran est recouvert, ou l'app au second plan : elle est arrêtée (plus bas), et sa lecture d'arrivée
    // a lieu au retour.
    if (tkRef.current.playing) {
      if (focusedRef.current && appActive) playedItem.current = tkRef.current.photoIndex;
      dispatch({ type: "play" });
    }
  }, [revealed]);
  useEffect(() => {
    if (tk.playing && (phaseRef.current === "paused" || phaseRef.current === "circled")) {
      // La vidéo joue (après un refus de lecture, le toucher du membre dans la page) : plus d'image posée.
      dropPosed();
      dispatch({ type: "play" });
    } else if (!tk.playing && phaseRef.current === "playing") {
      // Arrêtée par le lecteur lui-même (appel, fin de la vidéo) : l'écran suit.
      dispatch({ type: "pause" });
    }
  }, [tk.playing, dropPosed]);

  // Relecture du build 10 : la page du lecteur est rechargée (plantage de la vue web, en arrière-plan le plus souvent) :
  // la vue figée native est partie avec l'ancienne vue web ; l'image TENUE d'une pause non entourée ne vaut plus et ne
  // doit pas garder le voile levé : elle est effacée, et « Préparation… » couvre le rechargement jusqu'au nouvel arrêt.
  // Une pièce entourée, une image non tenue et la copie du moment spotté restent, et couvrent le rechargement.
  const loadedGeneration = useRef(hook.generation);
  useEffect(() => {
    if (loadedGeneration.current === hook.generation) return;
    loadedGeneration.current = hook.generation;
    if (posedRef.current?.held === true && phaseRef.current !== "circled") dropPosed();
  }, [hook.generation, dropPosed]);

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
  // Relecture des retours du build 14. Écran quitté pendant « Préparation… » (une pièce déjà trouvée ici, touchée) : la
  // pause d'au-dessus tombe sur un lecteur qui n'écoute pas encore, et TikTok, dont la lecture d'arrivée est dans sa
  // machine, partait ensuite, avec le son, derrière l'autre écran : il est arrêté dès qu'il part. (Instagram n'est lancé
  // que par cet écran, visible.) Pareil quand l'app n'est plus au premier plan (relecture du build 15 : Centre de contrôle
  // ouvert pendant « Préparation… », la vidéo partait dessous avec le son). De même, la musique d'une recherche rouverte ne
  // part pas toute seule sous une pièce déjà entourée sur la copie du moment.
  // `musicOwed` : la musique d'un diaporama, partie puis arrêtée pendant que la personne n'était pas devant ; elle part à
  // son retour, une fois, comme la lecture d'arrivée d'une vidéo.
  const musicStarted = useRef(false);
  const musicOwed = useRef(false);
  const toggleMusic = hook.toggleMusic;
  useEffect(() => {
    if (platform !== "tiktok") return;
    const away = !focused || !appActive;
    const first = tk.music === true && !musicStarted.current;
    if (first) {
      musicStarted.current = true;
      musicOwed.current = away;
    }
    if ((away && (tk.playing || tk.music === true)) || (first && phaseRef.current === "circled")) pauseRef.current();
    if (away || !musicOwed.current) return;
    musicOwed.current = false;
    if (tk.music === false && phaseRef.current !== "circled") toggleMusic();
  }, [platform, tk.playing, tk.music, focused, appActive, toggleMusic]);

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

  const onShotRef = useRef(onShot);
  onShotRef.current = onShot;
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
    capturer.searched(shot.uri);
    keptRef.current.searched.add(shot.uri);
    const seconds = momentUnknown ? null : momentOfFrame(shot.seconds);
    const draft = beginFromPhoto(
      shot.uri,
      { width: shot.width, height: shot.height },
      {
        video: { url, platform, creatorHandle, source: platform === "tiktok" ? "tiktok_player" : "instagram_player", momentSeconds: seconds },
        discardImageAfterSearch: true,
      }
    );
    onShotRef.current?.({ itemIndex: shot.photoIndex, seconds: momentUnknown ? null : shot.seconds, kind: isPhotos ? "photos" : "video" });
    setFrame({ status: "ready", draft, key: token, size: { width: shot.width, height: shot.height } });
  }, [captureNow, capturer, url, platform, creatorHandle, isPhotos, momentUnknown, keptRef]);

  // ---- Les gestes ----
  // Un toucher reçu pendant qu'une image se fige : la relance attend la fin de la prise (plus bas). Retenu avec la phase
  // de la demande (relecture du build 10 : « Reprendre la vidéo » se touche en phase « entourée ») ; null : aucune.
  const resumeWanted = useRef<typeof state.phase | null>(null);
  const play = useCallback(() => {
    if (!canPlay || !hook.revealed || phaseRef.current === "opening" || phaseRef.current === "failed") return;
    Keyboard.dismiss();
    invalidateFrame();
    dropPosed();
    setZoomResetKey((value) => value + 1);
    setMomentHint(false);
    dispatch({ type: "play" });
    hook.play();
  }, [canPlay, hook, invalidateFrame, dropPosed]);

  const pause = useCallback(() => {
    resumeWanted.current = null;
    hook.pause();
    dispatch({ type: "pause" });
  }, [hook]);

  const seek = useCallback(
    (seconds: number) => {
      invalidateFrame();
      // Toujours : même sans image posée (prise refusée), ce saut n'est pas encore peint.
      dropPosed();
      dispatch({ type: "seek" });
      // La barre ou un pas, avant la lecture d'arrivée (le moment gardé est encore en route) : le membre a pris la main ;
      // la vidéo ne part pas toute seule de l'image qu'il vient de choisir.
      if (hook.layersShown) {
        playedItem.current = tkRef.current.photoIndex;
        setMomentToSeek(null);
      }
      hook.seek(seconds);
    },
    [hook, invalidateFrame, dropPosed]
  );

  // Retour du fondateur du 13 décembre 2026 (« beaucoup de latence ») : un toucher sur le lecteur pendant qu'une image
  // se fige n'est plus perdu ; la vidéo repart dès que l'image est là. Un second toucher l'annule (c'était un double
  // toucher : la vidéo ne doit pas repartir).
  const busy = hook.busy;
  // Le moment gardé d'une vidéo de publication est en route (plus bas) : une lecture demandée ici attend son image, comme
  // celle d'arrivée ; lancée tout de suite, sur un réseau lent, elle finissait arrêtée. S'il bute (« Image en
  // chargement… »), la lecture part sans l'attendre.
  const landing = momentToSeek !== null && momentToSeek.sent && !hook.frameConfirmed && !hook.loadingFrame;
  const playOnceLanded = useCallback(() => {
    Keyboard.dismiss();
    invalidateFrame();
    // La page rechargée sous une pièce entourée : l'image d'une pause tenue ne vaut plus une fois la zone effacée (cachée,
    // elle laissait un cadre vide) ; « Préparation… » revient, comme pour un rechargement sans pièce entourée (plus haut).
    if (posedRef.current?.held === true) dropPosed();
    dispatch({ type: "clear" });
    playedItem.current = null;
    onPlayWanted?.();
  }, [invalidateFrame, dropPosed, onPlayWanted]);
  const tapPaused = useCallback(() => {
    // Touchée avant que le lecteur soit prêt (sur la copie du moment) : la vidéo partira dès qu'il l'est. Une pièce déjà
    // entourée est effacée tout de suite (relecture du build 15) : elle retenait la lecture, et la demande était perdue.
    if (!hook.revealed || landing) return playOnceLanded();
    if (!busy) return play();
    resumeWanted.current = resumeWanted.current === null ? phaseRef.current : null;
  }, [busy, play, hook.revealed, landing, playOnceLanded]);
  // Relecture du build 10 : le bouton Lecture et « Reprendre la vidéo » attendent eux aussi la fin de l'image en cours
  // (sinon la vue figée restait jusqu'à 1,2 s pendant que la vidéo repartait dessous, sans le son) ; un appui ici
  // demande la reprise, il ne l'annule jamais. Avant que le lecteur soit prêt, la demande est retenue comme plus haut.
  const playWhenFree = useCallback(() => {
    if (!hook.revealed || landing) return playOnceLanded();
    if (!busy) return play();
    resumeWanted.current = phaseRef.current;
  }, [busy, play, hook.revealed, landing, playOnceLanded]);
  // La relance part si l'écran est toujours dans la phase de la demande (en pause, ou entourée pour « Reprendre la
  // vidéo ») : une pièce entourée après un toucher sur la vidéo l'annule.
  useEffect(() => {
    const wanted = resumeWanted.current;
    if (busy || wanted === null) return;
    resumeWanted.current = null;
    if ((wanted === "paused" || wanted === "circled") && phaseRef.current === wanted) play();
  }, [busy, play]);

  // Build 10, les points : une photo demandée pendant qu'une autre est en route (le doigt glisse le long des points)
  // attend son tour ; la dernière demandée gagne.
  const wantedPhoto = useRef<number | null>(null);

  // La lecture d'arrivée, quand la machine du lecteur ne l'a pas faite elle-même (Instagram, vidéo rouverte à son moment,
  // téléphone sans le module du build 10) : la vidéo, prête et en pause, est lancée. Jamais sous un doigt qui trace ou
  // glisse la barre, ni écran recouvert ; une pièce déjà entourée (sur la copie du moment) y fait renoncer, une lecture
  // lancée autrement (le toucher du membre) en tient lieu : sa première pause n'est jamais suivie d'une relance.
  // D'abord, la vidéo d'une publication rouverte à son moment : le saut part en pause, la copie du moment devant (aucune
  // prise tant qu'elle est là), et la lecture d'arrivée attend que SON image soit là : lancée avec un saut encore en route
  // (réseau lent), la vidéo finissait arrêtée, sans rien à entourer. Une lecture demandée par le membre l'attend aussi.
  const seekMoment = hook.seek;
  useEffect(() => {
    if (momentToSeek === null || !hook.revealed || !hook.layersShown || !canPlay || tk.pendingPhoto !== null || tk.photoIndex !== momentToSeek.item) return;
    if (momentToSeek.sent) {
      if (hook.frameConfirmed || tk.playing) setMomentToSeek(null);
      return;
    }
    setMomentToSeek({ ...momentToSeek, sent: true });
    seekMoment(momentToSeek.seconds);
  }, [momentToSeek, hook.revealed, hook.layersShown, hook.frameConfirmed, canPlay, tk.playing, tk.pendingPhoto, tk.photoIndex, seekMoment]);
  useEffect(() => {
    if ((state.phase === "playing" && focused && appActive) || state.phase === "circled") playedItem.current = tk.photoIndex;
    if (momentToSeek !== null) return;
    if (playedItem.current === tk.photoIndex || awaitedItem.current !== null || tk.pendingPhoto !== null) return;
    if (wantedPhoto.current !== null && wantedPhoto.current !== tk.photoIndex) return;
    // La photo quittée (le pont) part d'abord, une fois la vidéo peinte : jamais le fond entre les deux.
    if (bridge) return;
    if (!hook.revealed || !hook.layersShown || !canPlay || state.phase !== "paused" || busy || tracing || scrubbing || !appActive || !focused) return;
    playedItem.current = tk.photoIndex;
    play();
  }, [momentToSeek, hook.revealed, hook.layersShown, canPlay, state.phase, tk.photoIndex, tk.pendingPhoto, bridge, busy, tracing, scrubbing, appActive, focused, play]);

  const chooseZone = useCallback(
    (zone: PieceZone) => {
      if (phaseRef.current !== "paused" && phaseRef.current !== "circled") return;
      // « Toute l'image » (VoiceOver) ne passe pas par le doigt : la photo entourée est gardée elle aussi.
      if (tkRef.current.music === true) hook.keepPhoto();
      setMomentHint(false);
      dispatch({ type: "zone", zone });
      if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.player.native.zoneChosen);
      void ensureFrame();
    },
    [ensureFrame, hook]
  );

  /** « Toute l'image » : TikTok, la zone sans la colonne ni l'en-tête qu'il dessine sur l'image (à l'échelle du lecteur) ;
   * Instagram, l'image sous son en-tête. */
  const chooseWhole = useCallback(() => chooseZone(zoneFromCrop(hook.wholeCrop)), [chooseZone, hook.wholeCrop]);

  /** Photos : une autre photo (la zone s'efface, l'image posée aussi). */
  const goTo = useCallback(
    (next: number) => {
      const current = tkRef.current;
      // Build 14 : demandée pendant l'amorçage de la vidéo que l'on vient de rejoindre, une photo était perdue (la vidéo
      // restait) ; elle attend elle aussi son tour.
      if (next >= 0 && (hook.revealed ? current.pendingPhoto !== null : openedOnce.current)) {
        wantedPhoto.current = next;
        awaitedItem.current = null;
        setMomentToSeek(null);
        return;
      }
      wantedPhoto.current = null;
      if (!hook.revealed || next < 0) return;
      awaitedItem.current = null;
      setMomentToSeek(null);
      // Retours du build 11 (point 26 : « quand on choisit une photo, elle reste figée ») et du build 14 (« dès que je
      // change de photo, le son se coupe ») : le point de la photo montrée, touché pendant que la musique fait défiler le
      // diaporama TikTok, la garde, et la musique continue. Une autre photo choisie est gardée de même
      // (lib/tiktok-official.ts, `pinned`).
      if (next === current.photoIndex) {
        if (current.music === true) hook.keepPhoto();
        return;
      }
      if (current.photoCount !== null ? next >= current.photoCount : next > current.photoIndex && !hook.canGoForward) return;
      Keyboard.dismiss();
      invalidateFrame();
      if (platform === "instagram") bridgePosed();
      else dropPosed();
      setZoomResetKey((value) => value + 1);
      setMomentHint(false);
      dispatch({ type: "item", kind: "photo" });
      hook.goToPhoto(next);
      if (Platform.OS !== "web") {
        AccessibilityInfo.announceForAccessibility(current.photoCount !== null ? t.player.official.photoPosition(next + 1, current.photoCount) : t.player.official.photoPositionUnknown(next + 1));
      }
    },
    [hook, invalidateFrame, dropPosed, bridgePosed, platform]
  );

  /** Le point de la photo montrée, touché pendant que la musique fait défiler le diaporama : cette photo est gardée. */
  const holdShown = useCallback(() => {
    if (tkRef.current.music === true) hook.keepPhoto();
  }, [hook]);

  // La musique joue : TikTok fait défiler les photos lui-même. L'image posée de la photo d'avant s'efface dès qu'il en
  // annonce une autre (on voit sa photo glisser, comme les points) ; la nouvelle est prise à l'arrêt.
  useEffect(() => {
    const kept = posedRef.current;
    if (isPhotos && kept && !kept.early && kept.photoIndex !== tk.photoIndex) dropPosed();
  }, [isPhotos, tk.photoIndex, dropPosed]);

  // Le pont part dès que la nouvelle photo est calée par le script (retour du fondateur du 13 décembre 2026 : « presque
  // une seconde quand je tape un des points ») : le lecteur la montre déjà ; son image posée, prise ensuite, est la
  // même. Le temps d'une image peinte par la vue web, pour ne jamais voir le fond entre les deux.
  // Une fois lancé, ce retrait n'est pas annulé par le point suivant (doigt qui glisse vite : retour du fondateur du 13
  // décembre 2026, « je ne vois pas les images qui défilent » — l'image de la photo d'avant restait devant elles).
  const bridgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!bridge) {
      if (bridgeTimer.current) clearTimeout(bridgeTimer.current);
      bridgeTimer.current = null;
      return;
    }
    if (bridgeTimer.current || !hook.frameConfirmed || tk.pendingPhoto !== null) return;
    bridgeTimer.current = setTimeout(() => {
      bridgeTimer.current = null;
      setBridge(null);
    }, BRIDGE_AFTER_MS);
  }, [bridge, hook.frameConfirmed, tk.pendingPhoto]);
  useEffect(
    () => () => {
      if (bridgeTimer.current) clearTimeout(bridgeTimer.current);
    },
    []
  );

  // La photo en route est arrivée : la dernière demandée entre-temps part à son tour.
  useEffect(() => {
    if (!hook.revealed || tk.pendingPhoto !== null || wantedPhoto.current === null) return;
    const wanted = wantedPhoto.current;
    wantedPhoto.current = null;
    if (wanted !== tk.photoIndex) goTo(wanted);
  }, [hook.revealed, tk.pendingPhoto, tk.photoIndex, goTo]);

  /** « Effacer » (build 11, croquis 22 : l'ancien « ‹ Changer de photo », qui ne changeait pas de photo) : la zone
   * s'efface, la photo reste, la rangée revient. */
  const clearZone = useCallback(() => {
    Keyboard.dismiss();
    invalidateFrame();
    dispatch({ type: "clear" });
  }, [invalidateFrame]);

  /** Build 11 (croquis 22) : « ‹ » « › » de la rangée « entourée » : l'élément d'avant ou d'après, par la MÊME navigation
   * que les points (`goTo` : la zone et l'image posée s'effacent, l'élément demandé est montré ; une photo est
   * entourable aussitôt). Dans une publication mêlée, l'élément peut être une vidéo. Au bout : rien (flèche éteinte). */
  const goToNeighbour = useCallback(
    (direction: -1 | 1) => {
      const current = tkRef.current;
      const target = arrowTarget(itemArrows({ index: current.photoIndex, count: current.photoCount, canGoForward: hook.canGoForward }), direction);
      if (target !== null) goTo(target);
    },
    [goTo, hook.canGoForward]
  );

  /** Build 11 (croquis 23) : « Autre moment » : la zone s'efface SANS relancer la vidéo ; le cadre reprend sa taille,
   * notre barre revient (elle se glisse en pause, avec ses pas « ‹ » « › » de 0,05 s) et la consigne se pose sur le cadre. Une
   * relance demandée pendant qu'une image se figeait est oubliée. L'image posée reste : c'est toujours celle de ce
   * moment (entourer de nouveau sans bouger la barre la cherche). */
  const otherMoment = useCallback(() => {
    resumeWanted.current = null;
    clearZone();
    setMomentHint(true);
    if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.player.native.slideThenCircle);
  }, [clearZone]);

  // « Une autre pièce de cette vidéo » revient à CE lecteur pour une autre recherche (router.dismissTo) : la zone
  // s'efface, la copie du moment est posée aussitôt, et le lecteur se remet à l'instant (ou à la photo) gardé.
  const startKey = startAt?.key;
  const seenKey = useRef(startKey);
  const momentRef = useRef(momentImage);
  momentRef.current = momentImage;
  useEffect(() => {
    if (startKey === seenKey.current) return;
    seenKey.current = startKey;
    Keyboard.dismiss();
    invalidateFrame();
    dispatch({ type: "clear" });
    setZoomResetKey((value) => value + 1);
    setMomentHint(false);
    // Point 48 : revenu ici depuis la page des résultats de cette recherche (retirée par router.dismissTo) : « ‹ » la
    // rouvrira.
    if (startKey) setResultBehind(startKey);
    // Revenu ici avec une AUTRE recherche (router.dismissTo) : l'élément gardé reste en pause à son moment (rien ne se
    // charge, la copie du moment est posée dessus) ; la personne relance quand elle veut. « Une autre pièce » depuis les
    // résultats de cette recherche-ci ne passe pas par là : la vidéo reprend où elle était (resumeFromResults, plus bas).
    playedItem.current = startAt?.photoIndex ?? tkRef.current.photoIndex;
    if (isPhotos && startAt?.photoIndex !== undefined) {
      goTo(startAt.photoIndex);
      setMomentToSeek(keptMoment(startAt));
    }
    else if (!isPhotos && startAt?.seconds !== undefined) seek(startAt.seconds);
    const image = momentRef.current && !erasedCopies.has(momentRef.current.uri) ? momentRef.current : null;
    if (image) {
      const early: Posed = { ...image, still: -1, seconds: startAt?.seconds ?? 0, photoIndex: startAt?.photoIndex ?? 0, early: true };
      posedRef.current = early;
      setPosed(early);
    }
    // Seulement quand la recherche rouverte change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startKey]);

  /** La carte d'Instagram telle quelle : « Figer cette image » (l'image de la carte, prise sur le téléphone), puis on
   * entoure dessus ; un toucher sur l'image (ou « Revenir à la carte ») la rend. */
  const freeze = useCallback(async () => {
    const shot = await captureNow();
    if (!shot || !alive.current) return;
    setMomentHint(false);
    setFrozen(true);
  }, [captureNow]);
  const unfreeze = useCallback(() => {
    Keyboard.dismiss();
    invalidateFrame();
    dropPosed();
    dispatch({ type: "clear" });
    setZoomResetKey((value) => value + 1);
    setFrozen(false);
  }, [invalidateFrame, dropPosed]);
  useEffect(() => {
    if (!hook.card && frozen) setFrozen(false);
  }, [hook.card, frozen]);

  // Les messages de la plateforme (TikTok : 3002, publication introuvable, serveurs ; Instagram : lecture refusée) :
  // VoiceOver les entend.
  const notice = hook.notice?.text ?? null;
  useEffect(() => {
    if (notice && Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  // ---- Le bloc « question » : il ne connaît la zone qu'une fois l'image prise ----
  const frameReady = frame.status === "ready" ? frame : null;
  const [words] = useState(() => ({ query: keptRef.current.words }));
  const question = useSpotQuestion({
    media: { draft: frameReady?.draft ?? null },
    params: words,
    zone: frameReady && state.phase === "circled" ? state.zone : null,
    imageSize: frameReady?.size ?? null,
  });
  const { query } = question;
  useEffect(() => {
    keptRef.current.words = query;
  }, [keptRef, query]);

  // ---- Les hauteurs ----
  const available = windowHeight - insets.top - insets.bottom;
  // Build 11 : une publication mêlée au format connu à l'ouverture a un cadre à son format (le même pour chaque élément).
  const open = officialFrame(windowWidth - insets.left - insets.right, available, tk.kind, tk.mixed, tk.postAspect);
  const circled = state.phase === "circled";
  // Seule l'image posée rétrécit (la vue web ne change jamais de taille) : sans elle, le cadre garde sa place.
  // Le bas « entourée » mesuré d'abord (sa première mise en page donne les hauteurs du bloc « question ») : le cadre
  // rétrécit ensuite d'un seul mouvement, vers sa hauteur définitive (retours du build 10).
  const [panelPlaced, setPanelPlaced] = useState(false);
  if (!circled && panelPlaced) setPanelPlaced(false);
  const shrink = circled && posed !== null && panelPlaced;
  const target = shrink ? circledHeight({ questionPhotoHeight: question.photoTarget, openHeight: open.height, available }) : open.height;
  const stageHeight = target;
  const glide = useStageGlide(target, reduceMotion);
  // Retours du fondateur sur le build 11 (ecran-21) : la pastille du compte Instagram coupée en haut du cadre. Pour
  // toucher « Autre moment » (ou « Entourer à nouveau »), on descend la page sous le cadre rétréci ; la zone effacée, le
  // cadre reprend toute sa hauteur mais la page restait descendue : le haut du cadre (et la pastille) passait sous la
  // barre du haut. Quand la pièce n'est plus entourée, la page remonte en haut, cadre entier visible.
  const wasCircled = useRef(circled);
  useEffect(() => {
    if (wasCircled.current && !circled) question.scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
    wasCircled.current = circled;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circled]);

  // Les pièces déjà repérées ici, un étage plus bas (components/found-floor.tsx). « Une autre pièce » revient à ce lecteur :
  // il se montre, à son nouveau moment (`startKey`), ou au même (`resumeFromResults`, plus bas).
  const floors = useFloors(found !== null, circled, startKey);
  // L'onglet ne paraît en douceur qu'une fois : revenu de « entourée », il est là d'emblée.
  const [tabSeen, setTabSeen] = useState(false);
  if (circled && found !== null && !tabSeen) setTabSeen(true);

  // Le bas d'écran « entourée » apparaît en fondu (les fondus restent sous « Réduire les animations »).
  // Recette du build 12 (point 40) : remis à 0 en quittant « entourée », pendant que sa vue native est encore attachée
  // à cette valeur ; sans conséquence désormais, cette vue-là est démontée (clé `below`, lib/viewer-state.ts belowFrame).
  const panel = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!circled) return panel.setValue(0);
    // La courbe commune (theme/motion.ts), celle du glissé du cadre qu'il accompagne.
    Animated.timing(panel, { toValue: 1, duration: GLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [circled, panel]);

  // La recherche est partie : l'attente prend tout l'écran (le bloc « question » la rend), en CALQUE par-dessus. L'écran
  // reste monté dessous, avec la vue web du lecteur, pendant l'attente et les résultats (plan 2.3, « Retour des
  // résultats ») : au retour, la vidéo est toujours en pause au moment spotté ; aucun rechargement chez la plateforme.
  const working = question.flow.phase.kind === "working";
  // Le champ reste monté sous l'attente : le clavier ne doit pas rester ouvert par-dessus elle.
  // La musique d'un diaporama non plus : elle continue pendant qu'on entoure, et s'arrête quand la recherche part (l'attente
  // couvre son bouton).
  useEffect(() => {
    if (!working) return;
    Keyboard.dismiss();
    if (tkRef.current.music === true) pauseRef.current();
  }, [working]);
  // Build 11, troisième vague (lib/back-gesture.ts) : glisser depuis le bord gauche revient en arrière, comme « Retour »
  // (la barre de lecture et le tracé, plus à l'intérieur, gardent leurs gestes) ; coupé pendant la recherche et son
  // attente, qui couvre le lecteur. Aucun réglage du lecteur ne change.
  useBackGesture(!searchUnderway(question.flow));
  // Rien ne recharge ni ne recouvre ce lecteur pendant que le membre trace, garde une pièce entourée, attend sa recherche ou
  // regarde les pièces trouvées, à l'étage du dessous (une réouverture l'en chassait).
  const occupied = tracing || circled || searchUnderway(question.flow) || floors.floor === "pieces";
  useEffect(() => {
    onBusy?.(occupied, playedItem.current === null);
  }, [occupied, onBusy]);
  useEffect(() => () => onBusy?.(false, false), [onBusy]);

  // Retours du fondateur sur le build 11 (16 décembre 2026, point 19 : « Flèche retour… sur l'écran d'entourage : ramène
  // à l'accueil de Spotter au lieu de l'étape d'avant (la vidéo) ») : ici, la vidéo et le tracé sont le même écran. La
  // pièce entourée, « ‹ » et le geste depuis le bord gauche reviennent d'abord à l'étape d'avant, sur place : la vidéo au
  // même moment (« Autre moment » : la zone s'efface sans relancer, notre barre revient), la photo sans sa zone, la
  // carte d'Instagram telle quelle ; rien d'entouré, ils quittent l'écran comme avant. « Fermer » quitte toujours tout.
  const circledNow = state.phase === "circled";
  const stepBack = useCallback(() => {
    if (hook.card) return unfreeze();
    if (canPlay) return otherMoment();
    clearZone();
  }, [hook.card, canPlay, unfreeze, otherMoment, clearZone]);
  // Point 48 : revenu par « Une autre pièce », « ‹ » et le geste rouvrent la page des résultats quittée (relue en
  // mémoire ou sur le serveur, comme depuis l'historique) ; de là, « ‹ » revient ici, la vidéo en pause au même moment.
  const reopenResult = useCallback((searchId: string) => router.push({ pathname: "/spot/result", params: { searchId } }), [router]);
  const backKind = playerBack({ circled: circledNow, resultBehind });
  const backOne = () => {
    if (backKind === "step") return stepBack();
    if (resultBehind) reopenResult(resultBehind);
  };
  useBackStep(backKind !== "leave" && !searchUnderway(question.flow), backOne);
  const goBack = () => {
    if (circledNow) return stepBack();
    if (resultBehind) return reopenResult(resultBehind);
    (onBack ?? (() => router.back()))();
  };

  // Points 17 et 20 (« Reprendre la vidéo : on retombe sur une image, pas sur la vidéo ») : revenu des résultats par
  // « Une autre pièce de cette vidéo › » (lib/spot-return.ts, sans rouvrir ni recharger le lecteur), la zone s'efface et
  // la vidéo reprend là où elle était, comme « Reprendre la vidéo » ; des photos, la photo reste, sans sa zone. Un simple
  // retour (« ‹ », le geste) la retrouve en pause au même moment. Après les autres retours sur l'écran (plus haut).
  // Point 48 : la recherche de la page quittée est retenue (« ‹ » la rouvrira) ; revenu par un simple retour (une page
  // posée par-dessus vient d'être quittée), elle est oubliée : « ‹ » quitte alors le lecteur, sans aller-retour sans fin.
  const resumeFromResults = useRef(() => {});
  resumeFromResults.current = () => {
    // Relecture du build 15 : parti d'une de ses pièces, à l'étage du dessous, on y revenait, la vidéo jouant hors de vue.
    floors.show();
    if (hook.card) return unfreeze();
    if (canPlay) return playWhenFree();
    clearZone();
  };
  // Relecture finale (point 48) : revenu ici par « dismissTo » avec une autre recherche, l'écran repasse au premier
  // plan APRÈS l'effet de `startKey` ; la clé vue au dernier passage au premier plan départage (lib/spot-return.ts,
  // resultBehindOnFocus) : la recherche retenue par cet effet n'est plus effacée.
  const startKeyNow = useRef(startKey);
  startKeyNow.current = startKey;
  const focusedKey = useRef(startKey);
  useFocusEffect(
    useCallback(() => {
      const back = takeVideoReturnFrom("spot/lecteur");
      const key = startKeyNow.current;
      setResultBehind(resultBehindOnFocus({ request: back, startKey: key, focusedKey: focusedKey.current }));
      focusedKey.current = key;
      if (back) resumeFromResults.current();
      // Rouvert tout seul : « ‹ » mène toujours à la recherche quittée avant la réouverture.
      if (!back && reopenedBehind.current) setResultBehind(reopenedBehind.current);
      reopenedBehind.current = null;
    }, [])
  );

  const openUrl = videoOpenUrl(url, platform, null);
  const openInApp = () => {
    if (openUrl) void Linking.openURL(openUrl).catch(() => {});
  };
  const paused = state.phase === "paused";
  const card = hook.card && !frozen;
  const wholeShown = screenReader && paused && revealed && layersShown && !card;
  // Le compte : celui du lien ou du serveur ; sinon, pour la ligne seulement, celui de l'en-tête d'Instagram.
  const shownHandle = creatorHandle ?? hook.pageAuthor;
  const caption = isPhotos
    ? shownHandle
      ? t.player.photos.photosBy(platformName, shownHandle)
      : t.player.photos.photosTitle(platformName)
    : shownHandle
      ? t.player.videoBy(platformName, shownHandle)
      : t.player.frameTitle(platformName);
  // Tailles d'accessibilité : l'onglet des pièces déjà trouvées a sa propre ligne.
  const tabWrapped = found !== null && fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const position = photoPositionText(tk.photoIndex, tk.photoCount);
  const contextLabel = isPhotos ? t.player.photos.attachedPhotos(platformName, hook.card ? null : position) : undefined;
  const zoomEnabled = paused && revealed && layersShown && posed !== null && !scrubbing;
  // VoiceOver : des photos sont « réglables » (balayer haut/bas = photo suivante/précédente).
  const adjustable = isPhotos && hook.revealed && !hook.card && Platform.OS !== "web";
  const zoneValue = !state.zone ? t.crop.none : state.zone.trace ? t.crop.value(Math.round(state.zone.crop.width * 100), Math.round(state.zone.crop.height * 100)) : t.crop.whole;
  const stepLabel = tk.photoCount !== null ? t.player.official.photoPosition(tk.photoIndex + 1, tk.photoCount) : t.player.official.photoPositionUnknown(tk.photoIndex + 1);
  const terminal = hook.notice?.terminal === true;
  // Une photo, la carte figée : un toucher court ne fait rien (le tracé seul compte, deux touchers agrandissent) ; la
  // carte figée revient à la carte d'Instagram.
  // Une vidéo d'Instagram n'est connue pour telle qu'une fois sa page chargée : touchée avant, elle partira dès qu'elle est
  // prête, comme une vidéo TikTok (relecture du build 15 : le doigt posé la retenait, et rien ne la relançait).
  const onTapPaused = hook.card ? unfreeze : canPlay || (!hook.revealed && !isPhotos) ? tapPaused : noop;
  // Sous le cadre, à la même hauteur quoi qu'il s'affiche (rien ne saute) : notre barre (vidéo), la rangée (photos), ou
  // la rangée puis notre barre (carrousel dont un élément est une vidéo).
  const controlsHeight = isPhotos ? STEPPER_HEIGHT + (tk.mixed ? CONTROLS_HEIGHT : 0) : CONTROLS_HEIGHT;
  const playerControls = (
    <PlayerControls
      key={isPhotos ? tk.photoIndex : undefined}
      duration={tk.duration}
      currentTime={tk.currentTime}
      playing={tk.playing}
      sound={tk.muted ? "muted" : "on"}
      onPlay={playWhenFree}
      onPause={pause}
      onSeek={seek}
      onSound={hook.toggleSound}
      onSettled={hook.settle}
      // Retours du fondateur sur le build 11 (16 décembre 2026, point 16 : « les pas −1 s / +1 s ne vont pas. Voulu : pas
      // de 0,05 s ») : « ‹ » « › » de part et d'autre de Lecture, au pas de 0,05 s, le temps au centième.
      step={FINE_STEP_SECONDS}
      fineSteps
      hint={t.player.scrub.hint}
      locked={!hook.revealed}
      onDraggingChange={setScrubbing}
      seekSpacingMs={hook.seekSpacingMs}
    />
  );
  // Build 11 (croquis 22) : les flèches de la rangée « entourée » (des photos seulement ; une seule photo : rien).
  const arrows = itemArrows({ index: tk.photoIndex, count: tk.photoCount, canGoForward: hook.canGoForward });
  const arrowsShown = isPhotos && arrows.shown;
  // Publication mêlée : l'élément d'à côté peut être une vidéo (« Élément précédent ») ; sinon « Photo précédente ».
  const previousLabel = tk.mixed ? t.player.photos.previous : t.player.photos.previousPhoto;
  const nextLabel = tk.mixed ? t.player.photos.next : t.player.photos.nextPhoto;
  const counterText = arrows.count !== null ? t.player.photos.counter(arrows.position, arrows.count) : t.player.official.photoPositionUnknown(arrows.position);
  // Build 11 (croquis 23) : la consigne sur le cadre après « Autre moment » ; jamais pendant le glissé (la bulle du temps
  // déborde sur le bas du cadre) ni pendant le tracé.
  const momentHintShown = momentHint && paused && canPlay && revealed && layersShown && !card && !scrubbing && !tracing;
  // Recette du build 12 (point 40, BLOQUANT) : le bloc sous le cadre a une clé par état (« entourée » ou « commandes ») :
  // jamais la même vue native pour les deux, l'opacité du fondu de « entourée » ne peut plus rester sur les commandes.
  const below = belowFrame(state.phase);

  return (
    <View style={styles.root}>
      {/* Build 10 (enregistrements d'écran du fondateur du 13 décembre 2026 : « une espèce de sursaut » à l'ouverture) :
          les marges de l'écran posées dès la première image (le conteneur natif ne les posait qu'à la suivante : toute la
          page remontait d'une barre d'état, le temps d'une image). */}
      <View
        style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}
        pointerEvents={working ? "none" : "auto"}
        accessibilityElementsHidden={working}
        importantForAccessibility={working ? "no-hide-descendants" : "auto"}
      >
        {/* Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter. */}
        <SpotFlowHeader onBack={goBack} onClose={question.flow.close} />
        <FloorStack floors={floors} found={found} onOpenOwn={onOpenOwn}>
        <ScrollView
          ref={question.scrollRef}
          contentContainerStyle={styles.content}
          scrollEnabled={!scrubbing && !tracing && !floors.locked}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          onScroll={(event) => {
            question.onScroll(event);
            floors.onScroll(event);
          }}
          scrollEventThrottle={32}
          onContentSizeChange={question.onContentSizeChange}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          <Animated.View
            style={[styles.stageGlide, { transform: [{ scale: glide.scale }] }]}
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
              frameScript={hook.frameScript}
              frameScriptAtStart={hook.frameScriptAtStart}
              startScript={hook.startScript}
              captureChannel={hook.captureChannel ?? undefined}
              scrollable={card}
              onMessage={hook.onMessage}
              onLeave={noop}
              onLoadFailure={hook.onLoadFailure}
              onCrash={hook.onCrash}
              phase={state.phase}
              zone={question.shownZone ?? state.zone}
              revealed={revealed || (rejoining && !veil.late)}
              // La page rend la main au doigt (« Touchez la vidéo… », la carte) : pas sur une pièce qu'il entoure ou a entourée.
              layersShown={layersShown || (posed !== null && (tracing || circled))}
              traceAllowed={hook.frameConfirmed || posed !== null}
              posed={posed ?? bridge}
              // Instagram : le compte et « Instagram » écrits sur le cadre (jamais sur la carte d'Instagram telle quelle).
              badge={platform === "instagram" && !hook.card ? { account: shownHandle } : null}
              // Pause tenue : la vue figée est l'image de la pause ; l'image posée venue avec elle reste cachée à ×1
              // (dès son premier rendu : jamais un instant à l'écran), et la zone tracée dessus lui est rapportée.
              heldVisual={tenu && posed?.held === true}
              restZone={tenu && posed?.screen !== true ? heldZone : undefined}
              preparingSince={veil.since}
              preparingKind={stillPhoto ? "photos" : "video"}
              currentTime={tk.currentTime}
              isPhoto={!canPlay}
              scrubbing={scrubbing}
              zoomEnabled={zoomEnabled}
              zoomResetKey={zoomResetKey}
              onZone={chooseZone}
              onTapPaused={onTapPaused}
              onTapPlaying={pause}
              onDragChange={(dragging) => {
                setTracing(dragging);
                // La musique d'un diaporama joue : TikTok fait défiler les photos ; celle que le membre touche, pour
                // entourer ou agrandir, est gardée (elle ne change pas sous son doigt) et la musique continue.
                if (dragging && tkRef.current.music === true) hook.keepPhoto();
                // Le doigt posé sur la copie du moment, avant que la vidéo soit prête : elle ne partira pas sous lui.
                if (dragging && posedRef.current?.early) playedItem.current = tkRef.current.photoIndex;
              }}
              onZoom={(gesture) => track("player_zoom", { gesture })}
              // Build 11 (croquis 23) : « Glissez la barre, puis entourez la pièce », en bas au centre du cadre (annoncée à
              // VoiceOver par « Autre moment »). Retours du fondateur sur le build 11 (point 28, ecran-19/20) : elle se
              // posait PAR-DESSUS la consigne de la couche de tracé (« Entourez la pièce avec votre doigt »), deux textes
              // mêlés dans la capsule ; elle prend désormais la place de cette consigne, dans la même capsule : une seule
              // consigne à la fois.
              instruction={momentHintShown ? t.player.native.slideThenCircle : undefined}
            />
          </Animated.View>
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
            <Animated.View key={below} style={{ opacity: panel, transform: [{ translateY: glide.shift }] }} onLayout={() => setPanelPlaced(true)}>
              <View style={styles.zoneRow}>
                {hook.card ? (
                  <Pressable onPress={unfreeze} style={styles.resume} accessibilityRole="button">
                    <ChevronIcon back stroke={color.encre} />
                    <Text style={styles.link}>{t.player.officialCard.unfreeze(platformName)}</Text>
                  </Pressable>
                ) : !canPlay ? (
                  // Build 11 (croquis 22) : « ‹ Photo 3/8 › » change VRAIMENT de photo (une seule photo : ni flèches ni
                  // compteur) ; « Effacer » à droite efface la zone et garde la photo. Aucune hauteur de plus.
                  <>
                    {arrowsShown ? (
                      <View style={styles.itemNav}>
                        <Pressable
                          onPress={() => goToNeighbour(-1)}
                          disabled={!arrows.back}
                          style={styles.arrow}
                          accessibilityRole="button"
                          accessibilityLabel={previousLabel}
                          accessibilityState={{ disabled: !arrows.back }}
                        >
                          <View style={arrows.back ? null : styles.arrowOff}>
                            <ChevronIcon back stroke={arrows.back ? color.encre : color.acier} />
                          </View>
                        </Pressable>
                        <Text style={styles.counter} numberOfLines={1} maxFontSizeMultiplier={1.4} accessibilityLabel={stepLabel}>
                          {counterText}
                        </Text>
                        <Pressable
                          onPress={() => goToNeighbour(1)}
                          disabled={!arrows.forward}
                          style={styles.arrow}
                          accessibilityRole="button"
                          accessibilityLabel={nextLabel}
                          accessibilityState={{ disabled: !arrows.forward }}
                        >
                          <View style={arrows.forward ? null : styles.arrowOff}>
                            <ChevronIcon back={false} stroke={arrows.forward ? color.encre : color.acier} />
                          </View>
                        </Pressable>
                      </View>
                    ) : null}
                    <Pressable onPress={clearZone} style={styles.clear} accessibilityRole="button" accessibilityLabel={t.player.photos.clearZoneLabel}>
                      <Text style={styles.clearLabel}>{t.player.photos.clearZone}</Text>
                    </Pressable>
                  </>
                ) : (
                  // Build 11 (croquis 23) : « Reprendre la vidéo » reste ; « Autre moment » efface la zone sans relancer.
                  <>
                    <Pressable onPress={playWhenFree} style={styles.resume} accessibilityRole="button" accessibilityLabel={t.player.native.resume}>
                      <PlayIcon size={14} fill={color.encre} />
                      <Text style={styles.link}>{t.player.native.resume}</Text>
                    </Pressable>
                    <Pressable onPress={otherMoment} style={styles.clear} accessibilityRole="button" accessibilityHint={t.player.native.otherMomentHint}>
                      <Text style={styles.link}>{t.player.native.otherMoment}</Text>
                    </Pressable>
                  </>
                )}
                {screenReader ? (
                  <Pressable onPress={chooseWhole} style={styles.wholeRight} accessibilityRole="button">
                    <Text style={styles.link}>{t.targeting.wholeImage}</Text>
                  </Pressable>
                ) : null}
              </View>
              {frame.status === "failed" ? (
                <View style={styles.failedBlock}>
                  <Text style={styles.frameFailed} accessibilityLiveRegion="polite">
                    {t.player.native.frameFailed}
                  </Text>
                  <Pressable onPress={() => fallback("snapshot_failed")} style={styles.inlineAction} accessibilityRole="button">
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
                      preview={{ url, platform, creatorHandle, source: platform === "tiktok" ? "tiktok_player" : "instagram_player", momentSeconds: momentUnknown ? null : momentOfFrame(tk.currentTime) }}
                    />
                  </View>
                  <SpotQuestion key="pending" question={{ ...question, ask: { ...question.ask, canLaunch: false, frameHint: !isAdjustedCrop(state.zone?.crop ?? null) } }} photoShown={false} />
                </>
              )}
            </Animated.View>
          ) : (
            // Collé sous le cadre quand il glisse (la mise en page est déjà à l'arrivée). Sa propre vue (clé `below`), sans
            // opacité animée : toujours visible au retour de « entourée » (point 40).
            <Animated.View key={below} style={{ transform: [{ translateY: glide.shift }] }} onLayout={floors.onFoldLayout}>
              {notice ? (
                // À la place de la barre, à la même hauteur (rien ne saute) : le message de la plateforme et son action.
                <View style={[styles.noticeBlock, { minHeight: controlsHeight }]} accessibilityLiveRegion="polite">
                  <Text style={styles.noticeText}>{notice}</Text>
                  {hook.notice?.action === "open" && openUrl ? (
                    <Pressable onPress={openInApp} style={styles.inlineAction} accessibilityRole="link">
                      <Text style={styles.link}>{t.player.openIn(platformName)}</Text>
                    </Pressable>
                  ) : null}
                  {terminal ? (
                    <Pressable onPress={() => fallback("player_error")} style={styles.inlineAction} accessibilityRole="button">
                      <Text style={styles.link}>{t.player.official.screenshotInstead}</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : hook.card ? (
                // La carte d'Instagram telle quelle (script coupé ou en échec) : ses propres commandes ; à la place de
                // notre barre, « Figer cette image » pour entourer sur l'image de la carte.
                <View style={[styles.noticeBlock, { minHeight: controlsHeight }]}>
                  {frozen ? (
                    <Pressable onPress={unfreeze} style={styles.inlineAction} accessibilityRole="button">
                      <Text style={styles.link}>{t.player.officialCard.unfreeze(platformName)}</Text>
                    </Pressable>
                  ) : (
                    <Button variant="secondary" label={t.player.officialCard.freeze} onPress={() => void freeze()} accessibilityHint={t.player.officialCard.freezeHint} fullWidth />
                  )}
                  <Pressable onPress={openInApp} style={styles.inlineAction} accessibilityRole="link" accessibilityLabel={`${t.videoLink.elsewhere.notStartingLead} ${t.videoLink.elsewhere.notStartingLink}`}>
                    <Text style={styles.noticeText}>
                      {t.videoLink.elsewhere.notStartingLead} <Text style={styles.sentenceLink}>{t.videoLink.elsewhere.notStartingLink}</Text>
                    </Text>
                  </Pressable>
                </View>
              ) : isPhotos ? (
                <View style={styles.controls}>
                  <View>
                    <PhotoDots index={tk.photoIndex} count={tk.photoCount} onGo={goTo} onHold={holdShown} forwardDisabled={!hook.canGoForward} />
                    {/* La musique d'un diaporama TikTok, à la demande du membre : dans la rangée des points, à gauche, là
                        où se trouve le son sous une vidéo (retour du fondateur : la rangée ajoutée rétrécissait les photos). */}
                    {tk.music !== null ? (
                      <Pressable
                        onPress={hook.toggleMusic}
                        style={styles.musicButton}
                        accessibilityRole="button"
                        // Une seule convention : le nom dit l'action (« Couper le son » / « Activer le son »), sans un
                        // « sélectionné » qui la contredisait (analyse VoiceOver du 16 décembre 2026).
                        accessibilityLabel={tk.music ? t.player.controls.mute : t.player.controls.unmute}
                      >
                        <SoundIcon stroke={tk.music ? color.encre : color.acier} muted={!tk.music} />
                      </Pressable>
                    ) : null}
                  </View>
                  {/* L'élément vidéo d'un carrousel : notre barre (seek, pas de 0,05 s, son) sous la rangée, comme au build 8 ;
                      sous une photo du même carrousel, sa place reste réservée. */}
                  {canPlay ? playerControls : tk.mixed ? <View style={styles.reserved} /> : null}
                </View>
              ) : (
                <View style={styles.controls}>{playerControls}</View>
              )}
              {/* La ligne de 44 pt : l'attribution (le compte, « Ouvrir dans … ») et « Toute l'image », en pause
                  seulement, avec VoiceOver (sa place reste en lecture : rien ne saute). À droite, l'onglet des pièces déjà
                  repérées, loin des commandes de la vidéo (validé par le fondateur le 26 décembre 2026). */}
              <View style={[styles.line, insets.bottom > 0 ? null : styles.lineAtEdge, tabWrapped ? styles.lineWrapped : null]}>
                <View style={styles.attribution}>
                  {/* À côté de l'onglet, le compte seul : « Ouvrir dans … » dit déjà la plateforme. VoiceOver garde la phrase. */}
                  <Text style={styles.caption} numberOfLines={1} accessibilityLabel={caption}>
                    {found && shownHandle ? `@${shownHandle}` : caption}
                  </Text>
                  {openUrl ? (
                    <Pressable onPress={openInApp} hitSlop={HIT_SLOP} style={styles.openLink} accessibilityRole="link" accessibilityLabel={t.player.openIn(platformName)}>
                      <Text style={styles.link} numberOfLines={1}>
                        {t.player.openIn(platformName)}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                {screenReader ? (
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
                ) : null}
                {found ? <FoundTab found={found} arriving={!tabSeen} wrapped={tabWrapped} atEdge={insets.bottom === 0} onPress={floors.goDown} /> : null}
              </View>
              {/* Instagram : un saut pas encore suivi par l'image ; on ne peut pas entourer tant qu'elle n'est pas là. */}
              {hook.loadingFrame && paused && !card ? (
                <Text style={styles.frameFailed} accessibilityLiveRegion="polite">
                  {t.player.igPilot.frameLoading}
                </Text>
              ) : null}
              {/* L'image de cet arrêt n'a pas pu être prise (noire, floue) : on peut encore entourer (une nouvelle prise
                  part alors), ou passer par une capture d'écran. Sous la ligne : rien au-dessus ne bouge. */}
              {captureFailed && (paused || card) && revealed ? (
                <View style={styles.failedBlock}>
                  <Text style={styles.frameFailed} accessibilityLiveRegion="polite">
                    {t.player.native.frameFailed}
                  </Text>
                  <Pressable onPress={() => fallback("snapshot_failed")} style={styles.inlineAction} accessibilityRole="button">
                    <Text style={styles.link}>{t.player.official.screenshotInstead}</Text>
                  </Pressable>
                </View>
              ) : null}
            </Animated.View>
          )}
          {!circled && !found && nothingFound && floors.room >= NOTHING_FOUND_ROOM * fontScale ? nothingFound : null}
        </ScrollView>
        </FloorStack>
      </View>
      {working ? (
        <View style={StyleSheet.absoluteFill}>
          <SpotQuestionWaiting question={question} />
        </View>
      ) : null}
    </View>
  );
}

const noop = () => {};
/** « Pas encore de pièce à montrer… » : sa marge et ses deux lignes. */
const NOTHING_FOUND_ROOM = space.lg + 2 * lineHeight.caption;
const HIT_SLOP = { top: 6, bottom: 10, left: 8, right: 8 };

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: color.porcelaine },
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Le cadre glisse depuis son bord haut (useStageGlide).
  stageGlide: { transformOrigin: "top" },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: sizes.contentMaxWidth, alignSelf: "center", width: "100%" },
  controls: { marginTop: OFFICIAL_GAP },
  reserved: { height: CONTROLS_HEIGHT },
  // Posé sur la rangée des points, à gauche (les points restent au centre) : 44 pt à toucher, centré dans les 52 pt.
  musicButton: { position: "absolute", left: 0, top: (STEPPER_HEIGHT - 44) / 2, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: OFFICIAL_LINE_HEIGHT },
  lineAtEdge: { marginTop: -OFFICIAL_LINE_LIFT },
  // Tailles d'accessibilité : l'onglet passe sous l'attribution plutôt que de la couper.
  lineWrapped: { flexWrap: "wrap", rowGap: space.sm },
  attribution: { flexShrink: 1, minWidth: 0, maxWidth: "100%" },
  caption: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  openLink: { alignSelf: "flex-start", maxWidth: "100%" },
  link: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  wholeSlot: { flexShrink: 0 },
  wholeButton: { minHeight: sizes.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  hidden: { opacity: 0 },
  // Build 11 : une seule rangée de 44 pt (croquis 22 et 23) ; en très grand texte, elle passe à la ligne plutôt que de
  // couper un bouton.
  zoneRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm, minHeight: sizes.touchTarget, marginTop: 4 },
  resume: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: sizes.touchTarget, flexShrink: 1 },
  wholeRight: { minHeight: sizes.touchTarget, justifyContent: "center", alignItems: "flex-end", flexShrink: 1 },
  // Build 11 (croquis 22) : « ‹ Photo 3/8 › » à gauche (les flèches font 44 pt, leur chevron est centré).
  itemNav: { flexDirection: "row", alignItems: "center", gap: space.xs, flexShrink: 1 },
  arrow: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: "center", justifyContent: "center" },
  arrowOff: { opacity: 0.45 },
  counter: { minWidth: 74, textAlign: "center", fontSize: font.secondary, fontWeight: "600", color: color.encre, fontVariant: ["tabular-nums"] },
  // « Effacer » (photos) et « Autre moment » (vidéo) : à droite de la rangée.
  clear: { minHeight: sizes.touchTarget, minWidth: sizes.touchTarget, justifyContent: "center", alignItems: "flex-end", marginLeft: "auto", flexShrink: 1 },
  clearLabel: { fontSize: font.secondary, fontWeight: "500", color: color.acier },
  // Build 11 (croquis 23) : la consigne sur le cadre, en bas au centre, sur le voile des images (lisible sur toute image).
  failedBlock: { marginTop: space.xs },
  frameFailed: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  inlineAction: { minHeight: sizes.touchTarget, justifyContent: "center", alignSelf: "flex-start" },
  noticeBlock: { marginTop: OFFICIAL_GAP, justifyContent: "center" },
  noticeText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  sentenceLink: { ...lienDansUnePhrase, color: color.vert },
  limits: { marginTop: space.sm, marginBottom: 0 },
  shield: { position: "absolute", top: 0, left: space.md, right: space.md },
}));
