// Notre barre de lecture, sous la vidéo TikTok (retours du build 3 ; grande
// barre précise, retours du build 4, lot 4b : « que la personne puisse plus
// facilement arriver vers le moment visé avec l'endroit pour défiler un peu
// plus gros » ; maquettes validées : « fluide et précis »).
// Deux rangées sur toute la largeur de la colonne (108 pt en tout, la carte du
// moment de l'écran prend exactement cette place) :
// - la barre : zone tactile de 56 pt, trait de 6 pt (piste `filet`, partie lue
//   `encre`), rond de 24 pt, 32 pt pendant le glissé. Toucher le rond (à 22 pt
//   près) l'attrape SANS saut (glissé relatif) ; toucher ailleurs sur le trait
//   fait sauter la vidéo là. Pendant le glissé, une bulle au-dessus du rond dit
//   le temps au dixième ; elle déborde sur le bas de la vidéo tant que le doigt
//   est posé (la seule vue de cette barre posée sur la vidéo, décision 12 du
//   lot 4b). Sous le trait, la consigne « Glissez jusqu'au bon moment » tant
//   que la barre n'a pas servi une fois depuis le lancement de l'app (variable
//   du module, aucun stockage) ; sa disparition ne change aucune hauteur.
// - la rangée : son à gauche ; « ‹ » Lecture/Pause « › » ; le temps au dixième
//   à droite. Les pas reculent ou avancent d'un dixième de seconde ; maintenus,
//   ils répètent après 400 ms, toutes les 100 ms.
// FLUIDITÉ : pendant le glissé et les pas, rien ne re-dessine l'écran. Le rond,
// la partie lue et la bulle suivent des valeurs Animated (transformations
// seulement : aucune mise en page à refaire), le temps affiché est un petit composant à part qui
// ne change que quand le dixième change, et les positions demandées au lecteur
// partent au plus toutes les 250 ms (glissé) ou 150 ms (pas), la dernière
// toujours (au lâcher, ou par une minuterie de fin). L'écran n'apprend la
// position finale qu'à la fin du geste (onSettled).
// - Tant qu'aucune durée n'est arrivée (le lecteur ne construit sa vidéo qu'au
//   premier lancement) : barre et pas éteints ; lecture/pause, lui, marche (il
//   relance une lecture automatique refusée, erreur 3002). `locked` (voile de
//   l'amorçage) : tout est inactif.
// - Après une position demandée, les temps du lecteur plus anciens sont
//   ignorés 400 ms (sinon le rond revient en arrière).
// - Entre deux temps du lecteur : avance linéaire ; « Réduire les animations » :
//   saut direct.
// - PanResponder + Animated de React Native seulement (ni gesture-handler ni
//   Reanimated, non initialisés dans l'app ; comme tab-bar.tsx). Pas de
//   « réglage fin » caché (glissé ralenti) : invisible, en conflit avec le
//   défilement, absent pour VoiceOver ; les pas le remplacent.
// - Pendant le glissé, onDraggingChange bloque le défilement de l'écran ; si
//   le geste est quand même repris, la dernière position part quand même.
// La carte du moment (MomentCard) prend exactement la place de ces deux
// rangées après « Spotter ce moment » (lot 4b, maquette 3).
// Retours du build 5 (la pellicule) : `stops`, les instants des images fixes
// de la vidéo. La barre s'aimante sur elles (un cran fin par image sur le
// trait), « ‹ » « › » passent à l'image d'avant ou d'après, et la rangée n'a
// ni Lecture ni son (il n'y a rien à lire). Sans `stops` : rien ne change.
// Build 11 (croquis 23, « Croquis 22 23 validés » par le fondateur le 15 décembre 2026) : sous une vidéo du lecteur
// officiel, la rangée du croquis : le temps à gauche, Lecture au centre exact, le son à droite. En pause, la barre et les
// pas changent le moment sans relancer la vidéo (l'écran fait le saut en pause). Un pas qui ne mènerait nulle part (bout
// de la vidéo) ne demande aucun saut.
// Retours du fondateur sur le build 11 (16 décembre 2026, point 16 : « les pas −1 s / +1 s ne vont pas. Voulu : pas de
// 0,05 s ; si la place manque, simplement ‹ › ») : `fineSteps` remplace les capsules « −1 s » « +1 s » : « ‹ » et « › »
// (44 pt à toucher) de part et d'autre de Lecture, au pas fin (`step` : 0,05 s, lib/circled-row.ts), le temps au
// centième (au dixième, un pas sur deux ne changeait pas le temps montré). Maintenus, ils répètent comme les pas. Même
// hauteur de rangée qu'avant : rien ne saute.
// Recette du build 12 dans le simulateur (17 décembre 2026, point 47) : un pas qui défait le dernier (« ‹ » puis « › »)
// redemande au lecteur EXACTEMENT l'instant d'où il partait (lib/circled-row.ts, trailBack), jamais un instant recalculé.
// Même recette, point 56 (« Instagram, en pause en fin de vidéo : 0:13,30 / 0:13 ») : le temps montré n'est jamais après
// la durée (lib/player-state.ts, timeWithinDuration), et la durée s'écrit à la même précision que lui (au centième sous
// les pas fins, au dixième ailleurs ; rangée et VoiceOver) : « 0:13,30 / 0:13,30 », jamais un temps plus grand qu'elle.
// Couleurs : jetons seulement (tests/couleurs-et-logo.test.ts).
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Animated, Easing, Image, PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type AccessibilityActionEvent, type LayoutChangeEvent, type StyleProp, type TextStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { getActiveLocale, t } from "@/i18n";
import { CONTROLS_HEIGHT, CONTROLS_ROW_HEIGHT, PLAYER_TIMINGS, SCRUB_ZONE_HEIGHT, SEEK_SETTLE_MS, dragSeconds, formatFineTime, formatPreciseTime, progressFraction, seekSeconds, stepSeconds, timeWithinDuration } from "@/lib/player-state";
import { reduceMotionNow, useReduceMotion } from "@/lib/use-reduce-motion";
import { duration as motion, easing } from "@/theme/motion";
import { pressedStyle } from "@/theme/pressed";
import { usePressAtOnce } from "@/lib/use-press-at-once";
import { adjacentStop, snapToStop } from "@/lib/filmstrip";
import { stepBase, stepMoves, trailAfter, trailBack, type StepTrailEntry } from "@/lib/circled-row";
import { themedStyles } from "@/theme/themed-styles";

export type PlayerSound = "unknown" | "on" | "muted";

/** Les mouvements de la barre sur le fil de l'affichage (le site n'en a pas). */
const useNativeDriver = Platform.OS !== "web";
/** Une position demandée au plus toutes les 250 ms pendant le glissé. */
const SEEK_THROTTLE_MS = 250;
/** Pas « ‹ » « › » : une position demandée au plus toutes les 150 ms (la dernière toujours). */
const STEP_THROTTLE_MS = 150;
/** Pas maintenu : répétition après 400 ms, toutes les 100 ms. */
const STEP_REPEAT_DELAY_MS = 400;
const STEP_REPEAT_MS = 100;
/** VoiceOver : balayer haut/bas sur la barre avance ou recule d'une seconde (les pas font le dixième). */
const ACCESSIBILITY_STEP_S = 1;
const ICON = 20;
/** Le temps grandit avec le texte, au plus de 40 % (charte d'homogénéité, R20, 16 décembre 2026 : un plafond seulement là où
 * la rangée ne peut pas grandir, et alors jamais sous 1,4). */
export const TIME_MAX_FONT_SCALE = 1.4;
/** Rond au repos et pendant le glissé ; le toucher l'attrape à 22 pt près. */
const KNOB = 24;
const KNOB_DRAGGING = 32;
const KNOB_GRAB_SLOP = 22;
/** Centre du trait (6 pt) depuis le haut de la zone de 56 pt ; consigne à 34 pt (maquette 1). */
const TRACK_Y = 19;
const TRACK_HEIGHT = 6;
const HINT_TOP = 34;
/** Bulle du temps, au-dessus du rond grossi. */
const BUBBLE_WIDTH = 84;
const BUBBLE_HEIGHT = 30;
const BUBBLE_TOP = TRACK_Y - KNOB_DRAGGING / 2 - 2 - BUBBLE_HEIGHT;
/** La pellicule : cran d'une image sur le trait (2 × 12 pt). */
const TICK_WIDTH = 2;
const TICK_HEIGHT = 12;

/** La barre a-t-elle déjà servi depuis le lancement de l'app ? (consigne ; aucun stockage) */
let usedSinceLaunch = false;

export interface PlayerControlsProps {
  /** Durée de la vidéo (onCurrentTime) ; null tant qu'elle n'est pas arrivée. */
  duration: number | null;
  currentTime: number | null;
  playing: boolean;
  sound: PlayerSound;
  onPlay: () => void;
  onPause: () => void;
  /** Position à demander au lecteur (déjà espacée par la barre). */
  onSeek: (seconds: number) => void;
  onSound: () => void;
  /** Fin d'un glissé, d'une série de pas ou d'un réglage VoiceOver : la position finale. */
  onSettled?: (seconds: number) => void;
  /** Le membre a visé : par la barre (« drag ») ou par les pas (« step »). */
  onScrubbed?: (how: "drag" | "step") => void;
  /** Pas des boutons « ‹ » « › », en secondes. */
  step: number;
  /** Consigne sous le trait (tant que la barre n'a pas servi depuis le lancement de l'app). */
  hint?: string | null;
  /** La toute première fois (bouton Lecture = accord) : la rangée au repos, son bouton son éteint. */
  idle?: boolean;
  /** Voile de l'amorçage : barre, pas, lecture et son inactifs. */
  locked?: boolean;
  /** Glissé en cours (true) ou fini (false) : l'écran bloque son défilement pendant ce temps. */
  onDraggingChange?: (dragging: boolean) => void;
  /** Retours du build 5, la pellicule : les instants des images (dans l'ordre) ; crans, pas d'image en image,
   * ni Lecture ni son. */
  stops?: readonly number[];
  /** Build 7 (lecteur de Spotto) : écart minimal entre deux positions demandées pendant le glissé, en ms. Sans lui :
   * 250 ms, la barre du lecteur officiel telle quelle. Le lecteur de Spotto (saut exact, mode « glissé » natif) suit
   * le doigt image par image avec ≈ 33 ms. */
  seekSpacingMs?: number;
  /** Retours du build 11 (point 16) : la rangée du croquis 23 avec « ‹ » « › » de part et d'autre de Lecture, au pas fin
   * (`step` : 0,05 s), le temps au centième. */
  fineSteps?: boolean;
}

export function PlayIcon({ size = ICON, fill }: { size?: number; fill: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7.5 5.2v13.6L18.8 12z" fill={fill} />
    </Svg>
  );
}

function PauseIcon({ stroke }: { stroke: string }) {
  return (
    <Svg width={ICON} height={ICON} viewBox="0 0 24 24">
      <Path d="M8 5.5v13M16 5.5v13" stroke={stroke} strokeWidth={2.4} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

export function ChevronIcon({ back, stroke }: { back: boolean; stroke: string }) {
  return (
    <Svg width={ICON} height={ICON} viewBox="0 0 24 24">
      <Path d={back ? "M14.5 6l-6 6 6 6" : "M9.5 6l6 6-6 6"} stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function SoundIcon({ stroke, muted }: { stroke: string; muted: boolean }) {
  return (
    <Svg width={ICON} height={ICON} viewBox="0 0 24 24">
      <Path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" stroke={stroke} strokeWidth={1.8} strokeLinejoin="round" fill="none" />
      {muted ? (
        <Path d="M16 9.5l5 5M21 9.5l-5 5" stroke={stroke} strokeWidth={1.8} strokeLinecap="round" fill="none" />
      ) : (
        <Path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" stroke={stroke} strokeWidth={1.8} strokeLinecap="round" fill="none" />
      )}
    </Svg>
  );
}

interface LiveTimeHandle {
  set: (seconds: number) => void;
}

/** Le temps montré : au dixième, ou au centième sous les pas fins (retours du build 11, point 16). */
function timeLabel(seconds: number, fine: boolean): string {
  return fine ? formatFineTime(seconds, getActiveLocale()) : formatPreciseTime(seconds, getActiveLocale());
}

/** Temps au dixième (au centième avec `fine`), re-dessiné seul et seulement quand ce qu'il montre change (jamais toute
 * la barre). `maxFontSizeMultiplier` : seul (la bulle), le temps est plafonné comme les autres ; dans la rangée, c'est
 * le texte qui l'entoure qui le plafonne. `fit` (la bulle, de largeur fixe) : rapetisse plutôt que d'être coupé. */
const LiveTime = forwardRef<LiveTimeHandle, { initial: number; style: StyleProp<TextStyle>; maxFontSizeMultiplier?: number; fine?: boolean; fit?: boolean }>(function LiveTime({ initial, style, maxFontSizeMultiplier, fine = false, fit = false }, ref) {
  const [text, setText] = useState(() => timeLabel(initial, fine));
  const fineRef = useRef(fine);
  fineRef.current = fine;
  useImperativeHandle(
    ref,
    () => ({
      set: (seconds: number) => {
        const next = timeLabel(seconds, fineRef.current);
        setText((current) => (current === next ? current : next));
      },
    }),
    []
  );
  return (
    <Text style={style} maxFontSizeMultiplier={maxFontSizeMultiplier} numberOfLines={fit ? 1 : undefined} adjustsFontSizeToFit={fit} minimumFontScale={fit ? 0.75 : undefined}>
      {text}
    </Text>
  );
});

/** Abscisse de la bulle (bord gauche) pour chaque position : centrée sur le rond, jamais hors de la zone. */
function bubbleRange(zoneWidth: number, trackWidth: number): { inputRange: number[]; outputRange: number[] } {
  const maxX = Math.max(0, zoneWidth - BUBBLE_WIDTH);
  if (trackWidth <= 0) return { inputRange: [0, 1], outputRange: [0, 0] };
  const offset = KNOB / 2 - BUBBLE_WIDTH / 2;
  const f1 = Math.min(1, Math.max(0, -offset / trackWidth));
  const f2 = Math.min(1, Math.max(f1, (maxX - offset) / trackWidth));
  return { inputRange: [0, f1, f2, 1], outputRange: [0, 0, maxX, maxX] };
}

export function PlayerControls(p: PlayerControlsProps) {
  const reduceMotion = useReduceMotion();
  // Lecture et pause dès que le doigt se pose (retour du fondateur : « encore de la latence »).
  // Relecture du build 10 : la barre de l'écran d'accord (`idle`, la toute première fois) agit au lever du doigt : un
  // doigt posé sur Lecture pour faire défiler la page ne donne pas l'accord.
  const playPause = usePressAtOnce(() => (p.playing ? p.onPause : p.onPlay)(), !p.idle);
  const [zoneWidth, setZoneWidth] = useState(0);
  const [hintGone, setHintGone] = useState(usedSinceLaunch);
  const trackWidth = Math.max(0, zoneWidth - KNOB);
  // Position affichée (fraction de la durée), échelle du rond, bulle : pilotées hors des rendus, sur le fil de
  // l'affichage (analyse « mouvement » du 16 décembre 2026) : elles ne font bouger que des décalages, une échelle et une
  // opacité, et le fil JavaScript est occupé par les messages du lecteur pendant la lecture (le rond saccadait).
  // `setValue` du glissé agit toujours sur ces valeurs natives.
  const position = useRef(new Animated.Value(0)).current;
  const knobScale = useRef(new Animated.Value(1)).current;
  const bubbleOpacity = useRef(new Animated.Value(0)).current;
  const shown = useRef(timeWithinDuration(p.currentTime ?? 0, p.duration));
  const rowTime = useRef<LiveTimeHandle>(null);
  const bubbleTime = useRef<LiveTimeHandle>(null);
  const lastUpdate = useRef<number | null>(null);
  const lastSeekAt = useRef(0);
  const lastSeekSent = useRef(0);
  const pendingSeek = useRef<number | null>(null);
  const trailingSeek = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStart = useRef(0);
  const lastTarget = useRef(0);
  // Retours du build 11 (point 16) : l'instant demandé par le dernier pas fait en pause (null après une lecture, un
  // glissé, VoiceOver) ; `playingNow` : la lecture à cet instant (lue par les pas, hors des rendus).
  const stepFrom = useRef<number | null>(null);
  // Recette du build 12 (point 47) : la piste des pas faits en pause (lib/circled-row.ts) ; un pas dans l'autre sens
  // revient exactement à l'instant d'où partait le dernier. Effacée avec `stepFrom` (lecture, glissé, VoiceOver).
  const trail = useRef<StepTrailEntry[]>([]);
  const playingNow = useRef(p.playing);
  playingNow.current = p.playing;
  const stepPressed = useRef(false);
  const holdingStep = useRef(false);
  const repeatDelay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const fraction = progressFraction(p.currentTime, p.duration);
  const enabled = fraction !== null && !p.idle && !p.locked;

  // Le PanResponder est créé une fois : il lit l'état du moment ici.
  const seekSpacing = p.seekSpacingMs ?? SEEK_THROTTLE_MS;
  const live = useRef({ duration: p.duration, trackWidth, enabled, step: p.step, stops: p.stops, seekSpacing, onSeek: p.onSeek, onSettled: p.onSettled, onScrubbed: p.onScrubbed, onDraggingChange: p.onDraggingChange });
  live.current = { duration: p.duration, trackWidth, enabled, step: p.step, stops: p.stops, seekSpacing, onSeek: p.onSeek, onSettled: p.onSettled, onScrubbed: p.onScrubbed, onDraggingChange: p.onDraggingChange };
  /** La pellicule : un instant ramené à l'image la plus proche (sans `stops` : tel quel). */
  const snap = (seconds: number) => (live.current.stops ? snapToStop(live.current.stops, seconds) : seconds);
  // Trait encore sans largeur : il ne prend pas le doigt (un toucher ramènerait sinon à 0:00).
  const canDrag = () => live.current.enabled && live.current.trackWidth > 0;
  // Rangée retirée en plein glissé (carte du moment, repli sur les commandes de TikTok) : le défilement de l'écran revient.
  const draggingNow = useRef(false);
  function reportDragging(value: boolean) {
    draggingNow.current = value;
    live.current.onDraggingChange?.(value);
  }

  useEffect(
    () => () => {
      if (draggingNow.current) live.current.onDraggingChange?.(false);
      if (trailingSeek.current) clearTimeout(trailingSeek.current);
      if (repeatDelay.current) clearTimeout(repeatDelay.current);
      if (repeatTimer.current) clearInterval(repeatTimer.current);
    },
    []
  );

  /** Affiche une position (secondes) : rond, partie lue, temps de la rangée et de la bulle (jamais après la durée, point 56). */
  function show(seconds: number) {
    const duration = live.current.duration;
    const at = timeWithinDuration(seconds, duration);
    shown.current = at;
    position.setValue(duration !== null && duration > 0 ? Math.min(1, Math.max(0, at / duration)) : 0);
    rowTime.current?.set(at);
    if (draggingNow.current) bubbleTime.current?.set(at);
  }

  // Temps du lecteur (jamais pendant le glissé ou les pas, ni un temps d'avant la dernière position demandée).
  useEffect(() => {
    if (fraction === null) {
      position.setValue(0);
      shown.current = 0;
      return;
    }
    if (draggingNow.current || holdingStep.current) return;
    const now = Date.now();
    // Point 56 : en fin de vidéo, le lecteur peut annoncer un temps un rien plus long que la durée ; jamais montré.
    const current = timeWithinDuration(p.currentTime ?? 0, p.duration);
    if (now - lastSeekAt.current < SEEK_SETTLE_MS && Math.abs(current - lastTarget.current) > 0.25) return;
    shown.current = current;
    rowTime.current?.set(current);
    const since = lastUpdate.current === null ? 0 : Math.min(1000, now - lastUpdate.current);
    lastUpdate.current = now;
    if (reduceMotion || since === 0 || !p.playing) {
      position.setValue(fraction);
      return;
    }
    const animation = Animated.timing(position, { toValue: fraction, duration: since, easing: Easing.linear, useNativeDriver });
    animation.start();
    return () => animation.stop();
    // Seulement quand le lecteur donne un autre temps (ou une autre durée).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fraction, reduceMotion]);

  // Une lecture : le pas suivant repartira de l'instant montré (lib/circled-row.ts, `stepBase`).
  useEffect(() => {
    if (p.playing) stepFrom.current = null;
  }, [p.playing]);
  // Recette du build 12 (point 47) : une lecture efface aussi la piste des pas.
  useEffect(() => {
    if (p.playing) trail.current = [];
  }, [p.playing]);

  function sendPending() {
    if (trailingSeek.current) clearTimeout(trailingSeek.current);
    trailingSeek.current = null;
    const target = pendingSeek.current;
    if (target === null) return;
    pendingSeek.current = null;
    const now = Date.now();
    lastSeekSent.current = now;
    lastSeekAt.current = now;
    live.current.onSeek(target);
  }

  /** Position demandée au lecteur : tout de suite si l'écart est passé (ou `force`), sinon à la fin de l'écart (la dernière gagne). */
  function seekTo(target: number, force: boolean, spacing = live.current.seekSpacing) {
    const { duration } = live.current;
    if (duration === null || duration <= 0) return;
    pendingSeek.current = target;
    lastSeekAt.current = Date.now();
    const wait = spacing - (Date.now() - lastSeekSent.current);
    if (force || wait <= 0) return sendPending();
    if (!trailingSeek.current) trailingSeek.current = setTimeout(sendPending, wait);
  }

  function markUsed(how: "drag" | "step") {
    if (!usedSinceLaunch) usedSinceLaunch = true;
    setHintGone(true);
    live.current.onScrubbed?.(how);
  }

  function endDrag(target: number) {
    lastTarget.current = target;
    show(target);
    seekTo(target, true);
    lastUpdate.current = null;
    if (reduceMotion) {
      knobScale.setValue(1);
      bubbleOpacity.setValue(0);
    } else {
      Animated.timing(knobScale, { toValue: 1, duration: motion.quick, easing: easing.standard, useNativeDriver }).start();
      Animated.timing(bubbleOpacity, { toValue: 0, duration: motion.quick, easing: easing.standard, useNativeDriver }).start();
    }
    reportDragging(false);
    live.current.onSettled?.(target);
  }

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: canDrag,
      onMoveShouldSetPanResponder: canDrag,
      // Le défilement de l'écran ne prend pas le geste en cours.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const { duration, trackWidth: width } = live.current;
        if (duration === null || width <= 0) return;
        const x = event.nativeEvent.locationX;
        const knobX = KNOB / 2 + (shown.current / duration) * width;
        // Sur le rond : on l'attrape là où il est (aucun saut) ; ailleurs sur le trait : la vidéo saute là.
        const grabbed = Math.abs(x - knobX) <= KNOB_GRAB_SLOP;
        dragStart.current = grabbed ? shown.current : snap(seekSeconds((x - KNOB / 2) / width, duration));
        lastTarget.current = dragStart.current;
        stepFrom.current = null;
        trail.current = [];
        reportDragging(true);
        markUsed("drag");
        knobScale.setValue(KNOB_DRAGGING / KNOB);
        bubbleTime.current?.set(dragStart.current);
        bubbleOpacity.setValue(1);
        show(dragStart.current);
        if (!grabbed) seekTo(dragStart.current, false);
      },
      onPanResponderMove: (_event, gesture) => {
        const { duration, trackWidth: width } = live.current;
        if (duration === null) return;
        const target = snap(dragSeconds(dragStart.current, gesture.dx, width, duration));
        lastTarget.current = target;
        show(target);
        seekTo(target, false);
      },
      onPanResponderRelease: (_event, gesture) => {
        const { duration, trackWidth: width } = live.current;
        endDrag(duration === null ? lastTarget.current : snap(dragSeconds(dragStart.current, gesture.dx, width, duration)));
      },
      // Geste repris (défilement, appel…) : le dernier endroit atteint part quand même.
      onPanResponderTerminate: () => {
        endDrag(lastTarget.current);
      },
    })
  ).current;

  function stepOnce(direction: 1 | -1): boolean {
    const stops = live.current.stops;
    // Retours du build 11 (point 16) : un pas part de l'instant demandé par le pas d'avant tant que le lecteur montre
    // l'image la plus proche de lui (Instagram dit l'instant de l'image, pas celui demandé) : au pas de 0,05 s, chaque
    // pas avance, même sur une vidéo de peu d'images par seconde (lib/circled-row.ts, `stepBase`).
    const from = stops ? shown.current : stepBase(shown.current, stepFrom.current);
    // Recette du build 12 (point 47) : un pas qui défait le dernier (« ‹ » puis « › ») redemande EXACTEMENT l'instant d'où
    // il partait (le même qu'à l'aller), jamais un instant recalculé qui pouvait montrer l'image voisine.
    const undone = stops ? null : trailBack(trail.current, from, direction);
    const next = stops ? adjacentStop(stops, from, direction) : (undone ?? stepSeconds(from, direction * live.current.step, live.current.duration));
    if (!stepMoves(from, next)) return false;
    trail.current = stops || playingNow.current ? [] : trailAfter(trail.current, from, next, direction);
    stepFrom.current = playingNow.current ? null : next;
    lastTarget.current = next;
    show(next);
    seekTo(next, false, STEP_THROTTLE_MS);
    return true;
  }

  function stopRepeat() {
    if (repeatDelay.current) clearTimeout(repeatDelay.current);
    if (repeatTimer.current) clearInterval(repeatTimer.current);
    repeatDelay.current = null;
    repeatTimer.current = null;
  }

  function onStepPressIn(direction: 1 | -1) {
    if (!enabled) return;
    stepPressed.current = true;
    markUsed("step");
    stopRepeat();
    // Build 11 : au bout de la vidéo, le pas ne mène nulle part : ni saut, ni fin de pas annoncée (elle donnerait à
    // l'écran l'instant d'un geste plus ancien).
    if (!stepOnce(direction)) return;
    holdingStep.current = true;
    repeatDelay.current = setTimeout(() => {
      repeatTimer.current = setInterval(() => {
        if (!stepOnce(direction)) stopRepeat();
      }, STEP_REPEAT_MS);
    }, STEP_REPEAT_DELAY_MS);
  }

  function onStepPressOut() {
    stopRepeat();
    if (!holdingStep.current) return;
    holdingStep.current = false;
    sendPending();
    live.current.onSettled?.(lastTarget.current);
  }

  /** Activation sans doigt posé (VoiceOver, clavier) : un pas. Après un appui du doigt, déjà fait. */
  function onStepPress(direction: 1 | -1) {
    if (stepPressed.current) {
      stepPressed.current = false;
      return;
    }
    if (!enabled) return;
    markUsed("step");
    if (stepOnce(direction)) {
      sendPending();
      live.current.onSettled?.(lastTarget.current);
    }
  }

  function onAccessibilityAction(event: AccessibilityActionEvent) {
    if (!enabled || p.duration === null) return;
    const delta = event.nativeEvent.actionName === "increment" ? ACCESSIBILITY_STEP_S : event.nativeEvent.actionName === "decrement" ? -ACCESSIBILITY_STEP_S : 0;
    const target = delta === 0 ? null : p.stops ? adjacentStop(p.stops, shown.current, delta > 0 ? 1 : -1) : stepSeconds(shown.current, delta, p.duration);
    if (target === null) return;
    markUsed("drag");
    stepFrom.current = null;
    trail.current = [];
    lastTarget.current = target;
    show(target);
    seekTo(target, true);
    p.onSettled?.(target);
  }

  const locale = getActiveLocale();
  // Les pas fins : le temps au centième (rangée, bulle, VoiceOver).
  const fine = p.fineSteps === true;
  const total = p.duration ?? 0;
  const narrow = zoneWidth > 0 && zoneWidth < 340;
  const stepWidth = narrow ? 44 : 52;
  const fillX = position.interpolate({ inputRange: [0, 1], outputRange: [-trackWidth, 0], extrapolate: "clamp" });
  const knobX = position.interpolate({ inputRange: [0, 1], outputRange: [0, trackWidth], extrapolate: "clamp" });
  const tailX = position.interpolate({ inputRange: [0, 1], outputRange: [KNOB / 2 - 5, KNOB / 2 - 5 + trackWidth], extrapolate: "clamp" });
  const bubbleX = position.interpolate({ ...bubbleRange(zoneWidth, trackWidth), extrapolate: "clamp" });
  const soundLabel = p.sound === "on" ? t.player.controls.mute : p.sound === "muted" ? t.player.controls.unmute : t.player.controls.sound;
  const soundOff = Boolean(p.idle || p.locked);
  const showHint = Boolean(p.hint) && !hintGone && enabled;
  // La pellicule : un cran par image sur le trait, ni Lecture ni son.
  const stills = p.stops !== undefined;
  const ticks = stills && p.duration !== null && p.duration > 0 && trackWidth > 0 ? p.stops!.map((time) => KNOB / 2 + Math.min(1, Math.max(0, time / p.duration!)) * trackWidth) : [];
  const soundButton = (
    <Pressable onPress={p.onSound} disabled={soundOff} style={styles.sound} accessibilityRole="button" accessibilityLabel={soundLabel} accessibilityState={{ disabled: soundOff }}>
      <SoundIcon stroke={color.acier} muted={p.sound === "muted"} />
    </Pressable>
  );
  const playDisc = (
    <Pressable
      onPressIn={playPause.onPressIn}
      onPressOut={playPause.onPressOut}
      onPress={playPause.onPress}
      disabled={Boolean(p.locked)}
      style={[styles.playDisc, p.locked ? styles.playDiscLocked : null]}
      accessibilityRole="button"
      accessibilityLabel={p.playing ? t.player.controls.pause : t.player.controls.play}
      accessibilityState={{ disabled: Boolean(p.locked) }}
    >
      {p.playing ? <PauseIcon stroke={color.blanc} /> : <PlayIcon fill={color.blanc} />}
    </Pressable>
  );
  const timeText =
    fraction !== null && !p.idle ? (
      // Point 56 : la durée à la même précision que le temps ; au centième, la rangée est plus longue : elle rapetisse un
      // peu plus (grand texte) plutôt que d'être coupée.
      <Text style={[styles.time, narrow ? styles.timeNarrow : null, fine ? styles.timeBeside : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={fine ? 0.6 : 0.75} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
        <LiveTime ref={rowTime} initial={shown.current} style={styles.timeNow} fine={fine} />
        {` / ${timeLabel(total, fine)}`}
      </Text>
    ) : null;
  /** Retours du build 11 (point 16) : « ‹ » ou « › » au pas fin, de part et d'autre de Lecture (44 pt à toucher, sans
   * cadre, comme les flèches de « ‹ Photo 3/8 › ») ; la même mécanique que les pas (appui tenu qui répète, dernier saut
   * toujours envoyé). */
  const fineStep = (direction: 1 | -1) => (
    <Pressable
      onPressIn={() => onStepPressIn(direction)}
      onPressOut={onStepPressOut}
      onPress={() => onStepPress(direction)}
      disabled={!enabled}
      style={({ pressed }) => [styles.fineStep, pressed && enabled ? pressedStyle : null]}
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? t.player.scrub.fineBack : t.player.scrub.fineForward}
      accessibilityState={{ disabled: !enabled }}
    >
      <ChevronIcon back={direction < 0} stroke={enabled ? color.encre : color.acier} />
    </Pressable>
  );

  return (
    <View style={styles.root} pointerEvents={p.locked ? "none" : "auto"}>
      <View
        style={styles.zone}
        onLayout={(event: LayoutChangeEvent) => setZoneWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t.player.controls.position}
        accessibilityHint={showHint ? (p.hint ?? undefined) : undefined}
        accessibilityState={{ disabled: !enabled }}
        accessibilityValue={
          enabled && p.duration !== null
            ? { min: 0, max: Math.round(p.duration), now: Math.round(shown.current), text: t.player.scrub.value(fine ? formatFineTime(shown.current, locale) : formatPreciseTime(shown.current, locale), fine ? formatFineTime(p.duration, locale) : formatPreciseTime(p.duration, locale)) }
            : undefined
        }
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={onAccessibilityAction}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={styles.track}>
          <Animated.View style={[styles.fill, { width: trackWidth, transform: [{ translateX: fillX }] }]} />
        </View>
        {ticks.map((x, index) => (
          <View key={index} pointerEvents="none" style={[styles.tick, { left: x - TICK_WIDTH / 2 }]} />
        ))}
        {enabled ? <Animated.View pointerEvents="none" style={[styles.knob, { transform: [{ translateX: knobX }, { scale: knobScale }] }]} /> : null}
        {showHint ? (
          <Text pointerEvents="none" style={styles.hint} numberOfLines={1} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE} importantForAccessibility="no">
            {p.hint}
          </Text>
        ) : null}
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.tail, { opacity: bubbleOpacity, transform: [{ translateX: tailX }, { rotate: "45deg" }] }]} />
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.bubble, { opacity: bubbleOpacity, transform: [{ translateX: bubbleX }] }]}>
          <LiveTime ref={bubbleTime} initial={shown.current} style={styles.bubbleText} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE} fine={fine} fit />
        </Animated.View>
      </View>
      {fine ? (
        // Le croquis 23 sans ses capsules : le temps au bout gauche, « ‹ » contre Lecture, Lecture au centre exact (deux
        // côtés de même largeur), « › » contre Lecture, le son au bout droit. Même hauteur que les autres rangées.
        <View style={styles.row}>
          <View style={styles.side}>
            {timeText}
            <View style={styles.spacer} />
            {fineStep(-1)}
          </View>
          {playDisc}
          <View style={styles.side}>
            {fineStep(1)}
            <View style={styles.spacer} />
            {soundButton}
          </View>
        </View>
      ) : (
      <View style={styles.row}>
        {stills ? (
          <View style={styles.sound} />
        ) : (
          soundButton
        )}
        <View style={styles.spacer} />
        <View style={[styles.group, narrow ? styles.groupNarrow : null]}>
          <Pressable
            onPressIn={() => onStepPressIn(-1)}
            onPressOut={onStepPressOut}
            onPress={() => onStepPress(-1)}
            disabled={!enabled}
            style={[styles.stepButton, { width: stepWidth }]}
            accessibilityRole="button"
            accessibilityLabel={t.player.scrub.back}
            accessibilityState={{ disabled: !enabled }}
          >
            <ChevronIcon back stroke={enabled ? color.encre : color.acier} />
          </Pressable>
          {stills ? null : (
            playDisc
          )}
          <Pressable
            onPressIn={() => onStepPressIn(1)}
            onPressOut={onStepPressOut}
            onPress={() => onStepPress(1)}
            disabled={!enabled}
            style={[styles.stepButton, { width: stepWidth }]}
            accessibilityRole="button"
            accessibilityLabel={t.player.scrub.forward}
            accessibilityState={{ disabled: !enabled }}
          >
            <ChevronIcon back={false} stroke={enabled ? color.encre : color.acier} />
          </Pressable>
        </View>
        <View style={styles.spacer} />
        {/* Le temps dès que la durée est connue (même sous le voile) ; sans elle, une place de la largeur du son :
            la rangée « ‹ Lecture › » reste centrée, rien ne saute à l'arrivée de la durée. */}
        {timeText ?? <View style={styles.timeSlot} />}
      </View>
      )}
    </View>
  );
}

/** Fine barre d'attente au bas de la carte du moment : avance vers 90 % en 10 s, sans jamais finir seule. La partie
 * remplie est toute la barre, réduite depuis son bord gauche (une échelle, sur le fil de l'affichage) : avant, sa
 * largeur en % changeait sur le fil JavaScript, occupé à préparer l'image à ce moment-là (la barre saccadait).
 * « Réduire les animations » (le réglage commun, lu à cet instant) : fixe, au tiers. */
function MomentWait({ startedAt }: { startedAt: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotionNow()) {
      progress.setValue(0.3);
      return;
    }
    const animation = Animated.timing(progress, { toValue: 0.9, duration: PLAYER_TIMINGS.momentSlowMs, easing: easing.standard, useNativeDriver });
    animation.start();
    return () => animation.stop();
  }, [progress, startedAt]);
  return (
    <View pointerEvents="none" style={styles.momentWaitTrack}>
      <Animated.View style={[styles.momentWaitFill, { transform: [{ scaleX: progress }] }]} />
    </View>
  );
}

export interface MomentCardProps {
  /** « Moment 0:07,4 » (ou « Moment pris »). */
  title: string;
  /** « Image du moment en préparation… », « Préparation de l'image… » ou « Encore un instant… ». */
  line: string;
  /** Instantané contrôlé (vignette) ; null : la carte seule, jamais une image vide. */
  thumb: string | null;
  /** « Continuer avec l'image de l'écran » (après 10 s, instantané contrôlé seulement) ; null : absent. */
  onUseScreen: (() => void) | null;
  onCancel: () => void;
  startedAt: number;
}

/** La carte du moment (lot 4b, maquette 3) : après « Spotter ce moment », à la place EXACTE de la barre et de
 * sa rangée (même hauteur, 108 pt : la vidéo ne change pas de taille) ; vignette, « Moment 0:07,4 » en Bodoni,
 * l'attente, « Annuler », une fine barre d'attente. */
export function MomentCard(p: MomentCardProps) {
  // Grand texte et « Continuer… » affiché : titre + attente + lien sur deux lignes dépasseraient les 108 pt
  // (coupés en haut et en bas). La ligne d'attente s'efface alors : le lien reste entier, la barre d'attente aussi.
  const { fontScale } = useWindowDimensions();
  const showLine = !p.onUseScreen || fontScale <= 1;
  return (
    <View style={styles.momentCard}>
      {p.thumb ? <Image source={{ uri: p.thumb }} style={styles.momentThumb} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <View style={styles.momentText}>
        {/* Colonne étroite (320 pt avec la vignette, ou grand texte) : le titre rapetisse plutôt que de perdre
            l'instant ; la ligne d'attente et « Continuer… » passent sur deux lignes (la carte garde ses 108 pt). */}
        <Text style={styles.momentTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
          {p.title}
        </Text>
        {showLine ? (
          <Text style={styles.momentLine} numberOfLines={2} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
            {p.line}
          </Text>
        ) : null}
        {p.onUseScreen ? (
          <Pressable onPress={p.onUseScreen} hitSlop={{ top: 12, bottom: 12 }} style={styles.momentLinkBox} accessibilityRole="button">
            <Text style={styles.momentLink} numberOfLines={2} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
              {t.player.moment.useScreen}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Pressable onPress={p.onCancel} style={styles.momentCancel} accessibilityRole="button">
        <Text style={styles.momentCancelLabel} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>
          {t.player.moment.cancel}
        </Text>
      </Pressable>
      <MomentWait startedAt={p.startedAt} />
    </View>
  );
}

const styles = themedStyles(() => ({
  root: { alignSelf: "stretch", height: CONTROLS_HEIGHT, zIndex: 1 },
  zone: { height: SCRUB_ZONE_HEIGHT, alignSelf: "stretch" },
  track: { position: "absolute", top: TRACK_Y - TRACK_HEIGHT / 2, left: KNOB / 2, right: KNOB / 2, height: TRACK_HEIGHT, borderRadius: TRACK_HEIGHT / 2, backgroundColor: color.filet, overflow: "hidden" },
  fill: { height: "100%", borderRadius: TRACK_HEIGHT / 2, backgroundColor: color.encre },
  knob: { position: "absolute", top: TRACK_Y - KNOB / 2, left: 0, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: color.encre },
  tick: { position: "absolute", top: TRACK_Y - TICK_HEIGHT / 2, width: TICK_WIDTH, height: TICK_HEIGHT, borderRadius: TICK_WIDTH / 2, backgroundColor: color.acier },
  hint: { position: "absolute", top: HINT_TOP, left: 0, right: 0, textAlign: "center", fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  tail: { position: "absolute", top: BUBBLE_TOP + BUBBLE_HEIGHT - 7, left: 0, width: 10, height: 10, backgroundColor: color.encre },
  bubble: { position: "absolute", top: BUBBLE_TOP, left: 0, width: BUBBLE_WIDTH, height: BUBBLE_HEIGHT, borderRadius: BUBBLE_HEIGHT / 2, backgroundColor: color.encre, alignItems: "center", justifyContent: "center" },
  bubbleText: { fontSize: font.body, fontWeight: "600", color: color.blanc, fontVariant: ["tabular-nums"] },
  row: { height: CONTROLS_ROW_HEIGHT, flexDirection: "row", alignItems: "center", alignSelf: "stretch" },
  sound: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  spacer: { flex: 1, minWidth: space.xs },
  group: { flexDirection: "row", alignItems: "center", gap: space.sm },
  groupNarrow: { gap: space.xs },
  stepButton: { height: 44, borderRadius: 22, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  playDisc: { width: 52, height: 52, borderRadius: 26, backgroundColor: color.encre, alignItems: "center", justifyContent: "center", paddingLeft: 2 },
  // Sous le voile de l'amorçage, Lecture est inactif : il le montre (au plus 4 s).
  playDiscLocked: { opacity: 0.4 },
  timeSlot: { width: 44 },
  time: { fontSize: font.secondary, color: color.acier, fontVariant: ["tabular-nums"], flexShrink: 1, textAlign: "right" },
  // Colonne étroite (iPhone SE, 320 pt) : le temps en plus petit pour tenir sans être coupé.
  timeNarrow: { fontSize: font.caption },
  timeNow: { color: color.encre, fontWeight: "600" },
  // Build 11 (croquis 23) : les deux côtés de la rangée, de même largeur (Lecture au centre exact).
  side: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.xs },
  // Le temps au bout gauche : en légende, comme sur le croquis (il rapetisse plutôt que d'être coupé).
  timeBeside: { fontSize: font.caption, textAlign: "left" },
  // Retours du build 11 (point 16) : « ‹ » et « › » au pas fin, 44 pt à toucher, sans cadre (chevron centré).
  fineStep: { width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  // La carte du moment : exactement la place de la barre et de sa rangée (108 pt), rien ne saute.
  momentCard: {
    height: CONTROLS_HEIGHT,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingLeft: 10,
    paddingRight: space.xs,
    backgroundColor: color.surface,
    borderRadius: radius.piece,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  momentThumb: { width: 50, height: 88, borderRadius: radius.thumb, borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet },
  momentText: { flex: 1, justifyContent: "center", gap: 2 },
  momentTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  momentLine: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  momentLinkBox: { alignSelf: "flex-start", paddingTop: 2 },
  momentLink: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  momentCancel: { minHeight: 44, minWidth: 44, paddingHorizontal: space.sm, justifyContent: "center", alignItems: "center" },
  momentCancelLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert },
  momentWaitTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 2, backgroundColor: color.filet },
  momentWaitFill: { height: "100%", backgroundColor: color.acier, transformOrigin: "left" },
}));
