// Le bloc « question » de « Entourez la pièce » (lot « socle » du build 7) : tout ce qui est SOUS l'image — la
// pastille du lien, « Plusieurs pièces dans la zone ? Précisez laquelle. », le champ facultatif et ses notes, l'accord
// de l'IA, les limites, « Spotter cette pièce » et le lancement (useSpotLaunch) — sorti de app/(app)/spot/lancer.tsx
// pour qu'un autre écran puisse l'afficher sous un autre média. Rien n'a changé de ce qu'il fait.
//
// La règle dure du build 6 reste ici, entière : s'il manque de la place, c'est l'image qui rétrécit (photoHeight),
// jamais « Spotter cette pièce » qui sort de l'écran (keepButtonInView, la page descendue au clavier).
// L'écran qui s'en sert : appelle useSpotQuestion, donne `photoHeight` à son image, `measureHint`/`measureCaption` au
// cadre de l'image, `scrollRef`/`onScroll`/`onContentSizeChange` à sa ScrollView, et rend <SpotQuestion> dessous ;
// pendant la recherche, il rend <SpotQuestionWaiting> à la place de tout l'écran (components/spot-question.tsx).
//
// Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique d'une vidéo par l'IA est retirée. Plus
// de vidéo sous ce bloc (ni son aperçu, ni « Que cherchez-vous ? », ni l'accord de l'IA, ni « Activer l'analyse
// automatique ») : une vidéo passe par le choix du moment (spot/video.tsx), et l'image choisie arrive ici comme une
// photo — la zone à entourer, « Plusieurs pièces dans la zone ? Précisez laquelle. » et le champ des mots, « Spotter
// cette pièce ».
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Keyboard, Platform, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { duration, easing } from "../theme/motion";
import { reduceMotionNow } from "./use-reduce-motion";
import { t } from "../i18n";
import { isAdjustedCrop, zoneLooksWide, type Size } from "./crop-geometry";
import { zoneReady, type PieceZone } from "./piece-trace";
import { draftImageUri, type SpotDraft } from "./spot-draft";
import { blocksLaunch } from "./search-limits";
import { SPOT_WORDS_FIELD, SPOT_WORDS_WHEN_WIDE } from "./spot-flags";
import { largePhotoHeight, pageForButton, photoFrameHeight, photoLevel, photoWordsMode, photoWordsNoteShown, SMALL_SCREEN_EXTRA, SMALL_SCREEN_HEIGHT, type PhotoWordsMode } from "./words-outcome";
import { useSearchLimits } from "./use-search-limits";
import { useNamedPieceAi } from "./use-named-piece-ai";
import { namedPieceAiAsked, namedPieceConsentShown } from "./named-piece-ai";
import { namedStatus } from "./named-piece-zone";
import { useNamedPieceZone } from "./use-named-piece-zone";
import { useSpotLaunch } from "./use-spot-launch";
import type { AskProps } from "../components/spot-launch-views";

/** Ce que l'on cherche : une photo, une capture ou l'image du moment d'une vidéo (son brouillon). */
export interface SpotQuestionMedia {
  draft: SpotDraft | null;
}

export interface SpotQuestionInput {
  media: SpotQuestionMedia;
  /** Paramètres de l'adresse : `query` (mots tapés sur l'accueil), `auto: "1"` (lancement automatique, retiré de
   * l'adresse juste après). Un écran qui n'en a pas passe {}. */
  params: { query?: string | string[]; auto?: string };
  /** La zone choisie sur l'image (null tant que rien n'est entouré). */
  zone: PieceZone | null;
  /** Taille réelle de l'image (règle « silhouette » de la zone large). */
  imageSize: Size | null;
  /** Version 8, l'écran « Entourez la pièce » : la photo en grand tant que rien n'est entouré (largePhotoHeight). Absent
   * (le lecteur) : la taille d'avant, réglée par le lecteur lui-même. */
  largePhoto?: boolean;
}

/** Mots de départ : ceux de l'adresse (mots tapés sur l'accueil), sinon
 * ceux du brouillon — la description d'un lien vidéo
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
function initialQuery(param: string | string[] | undefined, media: SpotQuestionMedia): string {
  if (!SPOT_WORDS_FIELD && !SPOT_WORDS_WHEN_WIDE && media.draft?.textSearchIfNoPrice !== true) return "";
  if (typeof param === "string") return param;
  return media.draft?.words ?? "";
}

/** La consigne sous le titre : sa hauteur au-delà de ce que PHOTO_FIXED_HEIGHT compte déjà (une ligne de 18 ; deux sur
 * petit écran, SMALL_SCREEN_EXTRA). */
function captionExtra(measured: number, available: number): number {
  return Math.max(0, measured - CAPTION_LINE - (available < SMALL_SCREEN_HEIGHT ? SMALL_SCREEN_EXTRA : 0));
}
const CAPTION_LINE = 18;

/** La lumière vient de passer sur la pièce écrite : le temps de la voir, puis la recherche part d'elle-même. */
const PIECE_SHOWN_MS = 2000;

/** Le changement de taille de la photo quand la note apparaît : un seul mouvement doux (lot 7A, correction du tour 1). */
const PHOTO_RESIZE_MS = duration.standard;

/** La hauteur affichée de la photo : suit `target` aussitôt (premier affichage, fenêtre qui change, mesures), sauf
 * quand `smoothKey` change (le champ apparaît) : alors UN mouvement doux (Animated), jamais un saut. Mouvements
 * réduits demandés : aussitôt. */
function useSmoothHeight(target: number, smoothKey: string): number {
  const [shown, setShown] = useState(target);
  const value = useRef(new Animated.Value(target)).current;
  const lastKey = useRef(smoothKey);
  useEffect(() => {
    const id = value.addListener(({ value: next }) => setShown(Math.round(next)));
    return () => value.removeListener(id);
  }, [value]);
  useEffect(() => {
    // « Réduire les animations » : le réglage commun, lu à cet instant (suivi en direct, lib/use-reduce-motion.ts).
    const smooth = lastKey.current !== smoothKey && !reduceMotionNow();
    lastKey.current = smoothKey;
    value.stopAnimation();
    if (!smooth) {
      value.setValue(target);
      setShown(target);
      return;
    }
    Animated.timing(value, { toValue: target, duration: PHOTO_RESIZE_MS, easing: easing.standard, useNativeDriver: false }).start();
  }, [target, smoothKey, value]);
  return shown;
}

/** La question : les mots facultatifs (préciser la pièce), « Spotter cette pièce » et ce qu'il attend. */
function useAsk(
  media: SpotQuestionMedia,
  query: string,
  setQuery: (value: string) => void,
  flow: ReturnType<typeof useSpotLaunch>,
  zone: PieceZone | null,
  wordsPrompt: AskProps["wordsPrompt"]
): AskProps {
  // Des mots facultatifs, qui trient les propositions (petit lot 2, 2026-10-27) ou précisent la pièce (lots 7A et 7B).
  return {
    // Moment d'un lien vidéo : la description, envoyée à Google Shopping si rien n'a de prix (lien vidéo sans prix).
    linkWords: media.draft?.textSearchIfNoPrice === true,
    // Tant que la pièce n'est pas entourée, avec ou sans mots (lots « premier essai » et « entourer la pièce »).
    frameHint: !isAdjustedCrop(zone?.crop ?? null),
    query,
    onQuery: setQuery,
    onLaunch: flow.launch,
    // Croquis 48 « Un seul verbe » (validé par le fondateur le 16 décembre 2026) : « Spotter cette pièce » partout (photo,
    // capture, image du moment d'une vidéo, lecteur).
    launchLabel: t.launch.searchPiece,
    // « Spotter cette pièce » attend la zone, dont le résultat dépend (lot entourer la pièce).
    canLaunch: zoneReady(zone),
    ...(wordsPrompt ? { wordsPrompt } : {}),
  };
}

/** Le bloc « question » : son état, et ce que l'écran doit brancher (voir l'en-tête du fichier). */
export function useSpotQuestion({ media, params, zone, imageSize, largePhoto = false }: SpotQuestionInput) {
  const router = useRouter();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Photo : hauteurs mesurées de la pastille de la vidéo associée, de la note des mots, du conseil « Zone large »,
  // des deux lignes « Plusieurs pièces… » (lot 7A) et de la demande d'accord de l'IA (retours du build 5).
  // Croquis 48 : et la ligne des recherches restantes, juste au-dessus du bouton (`limits`).
  const [contextHeights, setContextHeights] = useState({ context: 0, note: 0, hint: 0, question: 0, consent: 0, caption: 0, limits: 0 });
  const measureAsk = useCallback((part: "context" | "note" | "hint" | "question" | "consent" | "caption" | "limits", height: number) => {
    setContextHeights((previous) => (Math.abs(previous[part] - height) < 1 ? previous : { ...previous, [part]: height }));
  }, []);
  const measureHint = useCallback((height: number) => measureAsk("hint", height), [measureAsk]);
  // La consigne sous le titre : sa place ne diminue jamais sur cet écran (celle de l'IA ou de la capture large, sur deux
  // lignes, cède la place à la consigne habituelle au lever du doigt : la photo ne doit pas changer de taille).
  const measureCaption = useCallback((height: number) => {
    setContextHeights((previous) => (height <= previous.caption + 1 ? previous : { ...previous, caption: height }));
  }, []);
  const [query, setQuery] = useState(() => initialQuery(params.query, media));
  // Retours du build 5 : le champ des mots est touché (la note s'affiche, un toucher sur la photo ferme le clavier).
  const [wordsFocused, setWordsFocused] = useState(false);
  // Version 8 : l'image agrandie d'un toucher, sa zone gardée ; un nouveau tracé (ou un autre toucher) la réduit.
  const [enlarged, setEnlarged] = useState(false);
  useEffect(() => setEnlarged(false), [zone]);
  const circling = largePhoto && (zone === null || enlarged);
  // Lot limites annoncées : Spotter en pause ou part du jour épuisée — le
  // serveur refuserait : « Lancer » est désactivé et l'écran dit pourquoi
  // (jamais de lancement automatique non plus). Compteur inconnu : rien ne change.
  const limits = useSearchLimits();
  const blocked = blocksLaunch(limits.notice);
  // Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : le nombre de recherches
  // restantes, toujours dit juste avant « Spotter cette pièce » (lib/search-limits.ts, remainingNotice) ; quand les
  // limites bloquent, l'encadré au-dessus de l'image le dit à sa place (SpotQuestionLimits). Sa hauteur est comptée
  // (la photo rétrécit d'autant) ; partie, sa place revient à la photo.
  const remaining = blocked ? null : limits.remaining;
  const remainingShown = remaining !== null;
  useEffect(() => {
    if (!remainingShown) measureAsk("limits", 0);
  }, [remainingShown, measureAsk]);
  // Formules (croquis « limite » validé par le fondateur le 30 décembre 2026) : la part du mois utilisée ne grise rien ;
  // « Spotter cette pièce » ouvre alors la feuille (components/limit-sheet.tsx), jamais d'elle-même pendant qu'on entoure ou
  // qu'on écrit. La photo, la pièce entourée et les mots restent sur l'écran dessous.
  const [limitSheet, setLimitSheet] = useState<{ open: boolean; resumesOn: string | null }>({ open: false, resumesOn: null });
  const showLimit = useCallback((resumesOn: string | null) => {
    Keyboard.dismiss();
    setLimitSheet({ open: true, resumesOn });
  }, []);
  const closeLimit = useCallback(() => setLimitSheet((sheet) => ({ ...sheet, open: false })), []);
  const month = limits.month;
  // Préciser la pièce (lot 7A, refait aux retours du build 5, option A) : sur une photo, une capture ou l'image du moment
  // d'une vidéo, les deux lignes et le champ toujours là sous l'image, quelle que soit la zone (plus de lien « Préciser
  // la pièce »). La zone large du membre ne sert plus qu'à annoncer la question à VoiceOver.
  const wordsWhenWide = !SPOT_WORDS_FIELD && SPOT_WORDS_WHEN_WIDE;
  const memberZone = zone !== null && zone.trace !== null;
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
  // La pièce écrite, montrée avant la recherche (demande du fondateur du 30 décembre 2026) : repérée quand le champ est
  // quitté, ou au toucher de « Spotter cette pièce ». Un seul appel à l'IA : la recherche porte sur la zone montrée.
  const pieceAi = namedPieceAiAsked(namedPieceState);
  const named = useNamedPieceZone({ uri: media.draft ? draftImageUri(media.draft) : null, zone, words: query });
  const shownZone = (pieceAi ? named.answer?.zone : null) ?? zone;
  // Mode « none » compris : rien d'affiché, mais la question et la note sont mesurées d'avance (taille de la photo).
  const wordsPrompt: AskProps["wordsPrompt"] = wordsWhenWide
    ? {
        // On entoure : la question et le champ attendent (mesurés d'avance, pour un seul mouvement).
        ...{ mode: circling ? "none" : wordsMode, wide: zoneWide, noteShown, onFocusChange: setWordsFocused, shopsNote: limits.wordsShop },
        aiNote: limits.namedPieceAi,
        status: namedStatus(pieceAi, named.answer, named.locating),
        consent: namedPieceConsentShown(namedPieceState)
          ? {
              saving: namedPiece.saving,
              // « Accepter » : l'accord enregistré, la pièce est repérée puis cherchée (sans l'IA, si l'enregistrement échoue).
              // Seulement si l'écran est encore là, au premier plan, et la question encore posée quand l'enregistrement répond
              // (« ‹ Retour » touché entre-temps : aucune recherche, aucun crédit, aucun saut vers le résultat).
              onAccept: () => void namedPiece.accept().then((granted) => stillAsking.current() && (granted ? void launchNamed() : flow.launchPhotoWith(false))),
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
  const flow = useSpotLaunch({ draft: media.draft, query, crop: zone?.crop ?? null, auto: params.auto === "1" && !blocked && month?.reached !== true, shopsNoteShown, pieceAi, monthLimit: month ? { reached: month.reached, show: showLimit } : null });
  // Lot 7B : les boutons de l'accord ne lancent que ce que « Spotter cette pièce » lancerait (zone prête, rien de bloqué).
  const canLaunchPhoto = !blocked && zoneReady(zone) && flow.phase.kind === "ask";
  // Lot 7B : lu au retour de l'enregistrement de l'accord (pas au toucher) — écran monté, au premier plan, lançable.
  const focused = useRef(true);
  const stillAsking = useRef<() => boolean>(() => false);
  stillAsking.current = () => focused.current && canLaunchPhoto;
  // Le départ en cours (pièce repérée, montrée, puis cherchée) : changer la zone ou les mots, ou quitter l'écran,
  // l'arrête avant la recherche.
  const departure = useRef(0);
  const [finding, setFinding] = useState(false);
  const stopDeparture = useCallback(() => {
    departure.current += 1;
    setFinding(false);
  }, []);
  useEffect(() => stopDeparture, [stopDeparture, zone, query]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
        stopDeparture();
      };
    }, [stopDeparture])
  );
  /** « Spotter cette pièce » avec la pièce écrite : la lumière passe dessus, puis la recherche part sur elle. Déjà
   * montrée : aussitôt. Pas reconnue avec certitude : la zone du membre, comme sans l'IA. */
  async function launchNamed() {
    departure.current += 1;
    const mine = departure.current;
    const going = () => departure.current === mine && stillAsking.current();
    setFinding(true);
    Keyboard.dismiss();
    scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotionNow() });
    const outcome = await named.locate();
    if (going() && outcome.kind === "found" && outcome.isNew) await new Promise<void>((resolve) => setTimeout(resolve, PIECE_SHOWN_MS));
    if (!going()) return;
    setFinding(false);
    if (outcome.kind === "found") flow.launchPhotoWith("shown", outcome.zone.crop);
    else flow.launchPhotoWith(outcome.kind === "failed");
  }
  // Le champ quitté avec des mots écrits : la pièce est repérée sans attendre le bouton.
  const wasTyping = useRef(false);
  const locateNow = useRef(() => {});
  locateNow.current = () => {
    if (pieceAi && stillAsking.current()) void named.locate();
  };
  useEffect(() => {
    if (wasTyping.current && !wordsFocused) locateNow.current();
    wasTyping.current = wordsFocused;
  }, [wordsFocused]);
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
  // Règle du fondateur : s'il manque de la place, c'est la photo qui rétrécit, jamais « Spotter cette pièce » qui sort.
  // Le champ quitte l'écran (attente, accord, résultat) sans prévenir de son départ : il n'est plus touché, sinon le
  // voile resterait sur la photo au retour à la question (correction après relecture).
  useEffect(() => {
    if (flow.phase.kind !== "ask") setWordsFocused(false);
  }, [flow.phase.kind]);
  // Formules : une recherche annulée ou refusée a pu compter ; le compteur est relu dès le retour à la question.
  const reread = limits.reread;
  const counted = month !== null && flow.phase.kind === "ask";
  useEffect(() => {
    if (counted) reread();
  }, [counted, reread]);
  const level = photoLevel({ fieldAlways: SPOT_WORDS_FIELD, whenWide: wordsWhenWide, noteShown });
  // La demande d'accord de l'IA pourra apparaître au premier mot : sa place est comptée avec la note (un seul mouvement).
  const consentPossible = namedPieceConsentShown({ ...namedPieceState, typed: true });
  const photoInput = {
    available: windowHeight - insets.top - insets.bottom,
    level,
    // Retours du build 5 : la consigne sous le titre au-delà de sa ligne comptée (18 ; 38 sur petit écran) — celle de
    // l'IA ou de la capture large passe souvent sur deux lignes.
    context: contextHeights.context + captionExtra(contextHeights.caption, windowHeight - insets.top - insets.bottom) + contextHeights.limits,
    hint: contextHeights.hint,
    // Description d'un lien analysé, ou champ du build 4 : pas les deux lignes.
    lines: wordsWhenWide && media.draft?.textSearchIfNoPrice !== true ? contextHeights.question : 0,
    note: level === "noted" ? contextHeights.note : 0,
    consent: level === "noted" && consentPossible ? contextHeights.consent : 0,
  };
  const photoTarget = largePhoto ? largePhotoHeight({ ...photoInput, circling, waiting: contextHeights.context + contextHeights.limits }) : photoFrameHeight(photoInput);
  const photoHeight = useSmoothHeight(photoTarget, circling ? "circling" : level);
  const asked = { ...useAsk(media, query, setQuery, flow, zone, wordsPrompt), launching: finding, ...(pieceAi ? { onLaunch: () => void launchNamed() } : {}) };
  // Image agrandie avec des mots déjà écrits : le bouton les remontre d'abord (jamais des mots envoyés sans être vus).
  const ask = circling ? { ...asked, circling, onLaunch: query.trim() === "" ? asked.onLaunch : () => setEnlarged(false) } : asked;
  // Photo : l'image occupe le haut de l'écran ; quand le clavier s'ouvre, on
  // descend jusqu'à « Lancer », sinon caché dessous (constaté sur iPhone).
  // Retours du build 5 (règle du fondateur) : clavier ouvert, si la page grandit (la note, la demande d'accord), on
  // redescend jusqu'au bouton — il ne passe jamais sous le clavier.
  // Build 11 (revue des champs, décision du fondateur du 14 décembre 2026 : « un seul mouvement ») : sur iPhone, la
  // descente part dès que le clavier commence à monter, avec lui (la liste remontait d'abord le champ avec le clavier,
  // puis repartait vers « Lancer » une fois le clavier arrivé : deux sauts). Android n'a que « keyboardDidShow ».
  const scrollRef = useRef<ScrollView>(null);
  const keyboardShown = useRef(false);
  useEffect(() => {
    const shown = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => {
      keyboardShown.current = true;
      // « Réduire les animations » (le réglage commun, lu à cet instant) : l'écran saute d'un coup au lieu de défiler.
      scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() });
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => (keyboardShown.current = false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  // Lot 7B : la demande d'accord apparaît sous le champ (souvent clavier ouvert) — l'écran descend une fois jusqu'à elle
  // et « Spotter cette pièce », comme à l'ouverture du clavier ; la photo garde sa taille.
  const consentShown = namedPieceConsentShown(namedPieceState);
  useEffect(() => {
    if (!consentShown) return;
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() }));
    return () => cancelAnimationFrame(frame);
  }, [consentShown]);
  // Lot 7A, refait aux retours du build 5 (règle du fondateur) : malgré la photo réduite jusqu'à son plancher (très
  // grand texte, accord de l'IA sur un petit écran), le bas de « Spotter cette pièce » sortirait de l'écran (à
  // l'ouverture, quand la note ou l'accord apparaissent) : une fois la page posée (après le changement de taille de la
  // photo), l'écran descend juste assez pour le montrer en entier. Jamais si le bouton est déjà visible (le titre reste
  // en haut) ; clavier ouvert, la descente jusqu'au bout s'en charge.
  const contentHeight = useRef(0);
  const launchButton = useRef<View>(null);
  const scrollY = useRef(0);
  const screenBottom = windowHeight - insets.bottom;
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // La page descendue d'elle-même pour le bouton : elle remonte dès que tout tient de nouveau (lib/words-outcome.ts).
  const movedForButton = useRef(false);
  const keepButtonInView = useCallback(() => {
    if (!wordsWhenWide) return;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      if (keyboardShown.current) return;
      // Le bas du bouton dans la fenêtre, comparé au bas de la page (au-dessus de la marge du bas de l'écran).
      launchButton.current?.measureInWindow((_x, y, _width, height) => {
        if (!(height > 0)) return;
        const next = pageForButton({ overflow: y + height - screenBottom, scrollY: scrollY.current, moved: movedForButton.current });
        if (next === null) return;
        movedForButton.current = next > 0;
        scrollRef.current?.scrollTo({ y: next, animated: !reduceMotionNow() });
      });
    }, PHOTO_RESIZE_MS + 60);
  }, [wordsWhenWide, screenBottom]);
  useEffect(() => {
    keepButtonInView();
  }, [keepButtonInView, level, circling]);
  useEffect(() => () => void (settleTimer.current && clearTimeout(settleTimer.current)), []);
  // La ScrollView de l'écran : sa position suivie, et quand la page grandit clavier ouvert, on redescend au bouton.
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = event.nativeEvent.contentOffset.y;
  }, []);
  const onContentSizeChange = (_width: number, height: number) => {
    const grew = height > contentHeight.current + 1;
    contentHeight.current = height;
    if (grew && keyboardShown.current) scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() });
    keepButtonInView();
  };

  return {
    media,
    query,
    flow,
    /** La question, avant le blocage des limites (SpotQuestion l'applique). */
    ask,
    limits,
    /** Spotter en pause ou part du jour épuisée : « Spotter cette pièce » désactivé, l'avis affiché. */
    blocked,
    /** Croquis 48 : la ligne « Il vous reste N recherches aujourd'hui. », juste au-dessus du bouton (null : rien). */
    remaining,
    /** Formules : la feuille de la limite, posée par SpotQuestion. */
    limitSheet,
    closeLimit,
    /** La hauteur de l'image : elle rétrécit pour que « Spotter cette pièce » reste entièrement visible. */
    photoHeight,
    /** La même, sans le mouvement doux : l'écran du lecteur fait glisser son cadre lui-même (useStageGlide). */
    photoTarget,
    /** La zone à éclairer : celle de la pièce écrite une fois repérée, sinon celle du membre. */
    shownZone,
    /** Version 8 : l'image en grand (rien d'entouré, ou agrandie d'un toucher). */
    circling,
    /** Un toucher sur l'image déjà entourée : elle s'agrandit, ou reprend sa taille. */
    toggleEnlarged: () => setEnlarged((on) => !on),
    measureAsk,
    measureHint,
    measureCaption,
    /** Photo avec la précision par écrit (lot 7A) : la question « Plusieurs pièces… » remplace le conseil « Zone large ». */
    wordsWhenWide,
    /** Le champ des mots est touché : un voile sur l'image ferme seulement le clavier. */
    wordsFocused,
    setWordsFocused,
    scrollRef,
    onScroll,
    onContentSizeChange,
    launchButton,
  };
}

export type SpotQuestionState = ReturnType<typeof useSpotQuestion>;
