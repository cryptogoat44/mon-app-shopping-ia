import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import Svg, { Circle, Defs, Mask, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { containBox, cropToBox, type Box, type Size } from "@/lib/crop-geometry";
import {
  classifyStroke,
  extendTrace,
  framePoints,
  isFrameTrace,
  roundedRectPath,
  smoothPath,
  toTracePoint,
  traceShape,
  traceSurface,
  zoneFromTrace,
  type PieceZone,
  type TracePoint,
} from "@/lib/piece-trace";
import {
  FRAME_LINE,
  HEAD_GLOW_STOPS,
  INSIDE_VEIL,
  MASK,
  MESSAGE_PILL,
  OUTSIDE_VEIL,
  POWDER,
  SHAPE_EDGE,
  maskGray,
  powderTrail,
  type PowderPath,
} from "@/lib/powder-trace";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useAnnounce } from "@/lib/accessibility";
import { currentDevice } from "@/components/link-notice";
import { themedStyles } from "@/theme/themed-styles";
import { TraceRipple } from "@/components/trace-ripple";

/** Fondu du voile au lâcher, de la lueur, d'un tracé refusé. */
const FADE_MS = 240;
/** La pastille est dans le cadre, aussi bas que l'image : avec les grandes
 * tailles de texte de l'iPhone, au-delà de 1,6 fois, elle dépasserait le
 * cadre d'une photo en largeur (288 × 162 pt sur 320 pt) et cacherait
 * l'image à entourer. */
const MESSAGE_MAX_FONT_SIZE_MULTIPLIER = 1.6;
const useNativeDriver = Platform.OS !== "web";

// Site : ni défilement ni zoom du navigateur sous le doigt, aucun texte
// sélectionné à la souris (Safari veut aussi le préfixe -webkit-, que
// react-native-web n'ajoute pas aux styles en ligne), et un curseur de dessin.
// Seulement sur l'image et sa marge : à côté, le doigt fait défiler la page.
const WEB_SURFACE =
  Platform.OS === "web" ? ({ touchAction: "none", userSelect: "none", WebkitUserSelect: "none", cursor: "crosshair" } as unknown as ViewStyle) : null;
// iPhone : le parent coupe son défilement pendant le tracé. Sur le site,
// touch-action suffit ; couper le défilement y retirerait la barre de
// défilement d'un ordinateur, et l'image se décalerait sous la souris.
const LOCKS_SCROLL = Platform.OS !== "web";

/** Site : le menu du clic droit, ouvert pendant un tracé, l'abandonne (sinon
 * le tracé suivait la souris sans bouton appuyé). react-native-web ne donne
 * pas les boutons de la souris, seulement le type d'événement. iPhone : le
 * tracé ne se laisse jamais prendre par le défilement. */
function yieldsGesture(event: GestureResponderEvent): boolean {
  return Platform.OS === "web" && (event.nativeEvent as { type?: string }).type === "contextmenu";
}

const percent = (value: number) => Math.round(value * 100);

/** Contour de l'image entière, un filet juste à l'intérieur de ses bords. */
const insideEdge = (image: Box) => {
  const inset = FRAME_LINE.wholeWidth / 2;
  return { x: image.left + inset, y: image.top + inset, width: image.width - FRAME_LINE.wholeWidth, height: image.height - FRAME_LINE.wholeWidth };
};

/** Une couche de la traînée de poudre : quelques chemins, chacun sa couleur et son opacité. */
function PowderLayerPaths({ paths }: { paths: readonly PowderPath[] }) {
  return (
    <>
      {paths.map((path, index) => (
        <Path key={index} d={path.d} fill={path.color} fillOpacity={path.opacity} />
      ))}
    </>
  );
}

export interface TraceLayerProps {
  /** Taille réelle du média posé dessous (image, vidéo en pause), une fois connue ; null avant. */
  mediaSize: Size | null;
  /** Zone choisie (entourée, ou l'image entière) ; null tant que rien n'est choisi. */
  zone: PieceZone | null;
  /** Un tracé retenu : sa zone remplace la précédente. */
  onChange: (zone: PieceZone) => void;
  /** Vrai pendant le tracé (iPhone) — le parent coupe alors son défilement. */
  onDragChange?: (dragging: boolean) => void;
  /** Hauteur maximale du cadre ; il prend la forme du média, jamais plus haut. */
  height: number;
  /** Faux : la couche ne prend aucun geste (le doigt passe au-dessous), ne montre aucune consigne, et un
   * tracé en cours est abandonné. Vrai par défaut. */
  active?: boolean;
  /** Un simple toucher (classifyStroke) : appelé, sans traînée ni message. Sans lui, un toucher est un
   * tracé refusé, comme avant le lot « socle ». Build 9 : avec la place du toucher, en points, dans le cadre de
   * l'image (deux touchers agrandissent l'image au point touché, components/zoom-trace.tsx). */
  onTap?: (point: { x: number; y: number }) => void;
  /** Build 9 (components/zoom-trace.tsx) : un second doigt posé pendant un tracé laisse la main au pincement (le tracé
   * en cours est abandonné). Absent : le tracé ne se laisse jamais prendre sur iPhone, comme avant. */
  yieldToPinch?: boolean;
  /** VoiceOver (lot « lecteur ») : un média qui n'est pas une image (la vidéo en pause, dont un double-toucher relance la
   * lecture) dit ce qu'il est. Sans ces props : l'image « Zone analysée » et l'aide pour entourer, comme avant. */
  accessibilityRole?: "image" | "button";
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** La consigne à montrer à la place de « Entourez la pièce avec votre doigt », dans la même capsule (une seule consigne
   * à la fois sur le cadre). Retours du fondateur sur le build 11 (point 28, ecran-19/20) : après « Autre moment », le
   * lecteur posait « Glissez la barre, puis entourez la pièce » PAR-DESSUS la consigne de la couche, deux textes l'un sur
   * l'autre ; il la donne ici. Absente : la consigne habituelle. */
  instruction?: string;
  /** Le média, dessiné sous la couche, à la taille du cadre (StyleSheet.absoluteFill, contain). */
  children: ReactNode;
  /** Avant la première mesure du cadre : un fond de plinthe sur toute la largeur (par défaut, l'écran où l'on entoure
   * une photo). false (le lecteur, posé sur la vue web) : rien n'est dessiné tant que la couche n'est pas mesurée ;
   * sinon ce fond, plus large que le cadre de la vidéo, clignotait de part et d'autre de l'écran pendant la préparation
   * (enregistrement du fondateur du 14 décembre 2026, 00:56, à 6,0 s). */
  placeholder?: boolean;
}

// La couche « poudre » où l'on entoure la pièce (lot « socle » du build 7 : sortie
// de PieceTracer, posée sur le média qu'on lui donne dessous — une image
// aujourd'hui, une vidéo en pause demain). Rien n'a changé de ce qu'elle dessine
// ni de ce qu'elle retient ; `active` et `onTap` s'y ajoutent.
//
// « Entourez la pièce » (lot entourer la pièce) : l'image entière, jamais
// rognée ; la personne en fait le tour au doigt (à la souris ou au doigt sur
// le site). Au lâcher, la zone est le rectangle qui l'englobe
// (lib/piece-trace.ts) ; retracer remplace le tout. Un toucher, un trait ou un
// balayage pour faire défiler la page n'entoure rien : il n'est pas retenu.
// Seuls l'image et une petite marge prennent le doigt ; à côté d'une capture
// verticale, le doigt fait défiler la page. PanResponder fonctionne au doigt
// (iPhone) comme à la souris (web). VoiceOver : la zone est décrite, et le
// bouton « Utiliser toute l'image », sous l'image, remplace le tracé.
//
// Le dessin (lot entourer en poudre, maquette 3-entourer-poudre) : le cadre
// prend la forme de l'image (coins de 14 pt, plus de bandes) ; pendant le
// geste, une traînée de poudre de lumière (épaisse, presque transparente,
// lumineuse au bout du doigt, qui s'estompe derrière) ; au lâcher, la lumière
// suit la forme tracée (masque aux bords adoucis, dedans éclairé, bord
// lumineux), jamais le rectangle envoyé, et la poudre retombe en souvenir. Le dessin ne
// change rien à ce qui est envoyé : le tracé reste sur le téléphone.
export function TraceLayer({
  mediaSize: imageSize,
  zone,
  onChange,
  onDragChange,
  height,
  active = true,
  onTap,
  yieldToPinch = false,
  accessibilityRole = "image",
  accessibilityLabel = t.crop.label,
  accessibilityHint,
  instruction: givenInstruction,
  children,
  placeholder = true,
}: TraceLayerProps) {
  const [container, setContainer] = useState<Size>({ width: 0, height });
  // Tracé en cours, affiché pendant le geste.
  const [drawing, setDrawing] = useState<readonly TracePoint[] | null>(null);
  // Tracé refusé, qui s'efface en fondu.
  const [fading, setFading] = useState<readonly TracePoint[] | null>(null);
  const [rejected, setRejected] = useState(false);
  const reduceMotion = useReduceMotion();
  // Identifiant du masque, unique par instance ; sans « : » (url(#…) sur le site).
  const maskId = `voile${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const litId = `${maskId}dedans`;
  const glowId = `${maskId}tete`;

  // Le voile en forme (fondu au lâcher), la lueur du bout du doigt, la
  // traînée d'un tracé refusé : trois opacités de vues, jamais d'attribut SVG
  // animé (iPhone et site, sans reanimated).
  const veil = useRef(new Animated.Value(1)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const trailFade = useRef(new Animated.Value(1)).current;
  // Vrai entre un tracé retenu et l'arrivée de sa zone : elle s'allume en fondu.
  const released = useRef(false);
  // Version 9 : l'onde qui quitte la pièce entourée, une par tracé retenu (0 : aucune encore).
  const [ripple, setRipple] = useState(0);

  // Une fois l'image mesurée, le cadre prend sa forme : pour une photo en
  // largeur, il perd aussi sa hauteur vide (jamais plus haut que `height`).
  const frameHeight = imageSize && container.width ? Math.min(height, (container.width * imageSize.height) / imageSize.width) : height;
  // Où l'image s'affiche ; null tant que l'image et son cadre ne sont pas mesurés. La hauteur est celle que le cadre
  // reçoit dans CE rendu (pas la dernière mesurée) : quand `height` change, l'image suit dans la même image d'écran,
  // jamais une image trop grande ou trop petite le temps que la mesure revienne (retours du build 10, tracé).
  const placed = { width: container.width, height: frameHeight };
  const shownBox = imageSize ? containBox(placed, imageSize) : null;
  const imageBox = shownBox && shownBox.width > 0 && shownBox.height > 0 ? shownBox : null;
  // Ce qui prend le doigt : l'image et une petite marge autour.
  const surface = imageBox ? traceSurface(imageBox, placed) : null;
  const duration = reduceMotion ? 0 : FADE_MS;

  // Les gestionnaires de geste sont créés une fois ; ils lisent les valeurs
  // à jour via ces références.
  const latest = useRef({ imageBox, surface, onChange, onDragChange, duration, active, onTap, yieldToPinch });
  latest.current = { imageBox, surface, onChange, onDragChange, duration, active, onTap, yieldToPinch };
  // `travel` : le plus grand éloignement du doigt depuis son départ, en points écran, sans le ramener au bord de l'image
  // (classifyStroke : un glissé vers l'extérieur n'est pas un toucher).
  const stroke = useRef<{ start: { x: number; y: number }; startedAt: number; trace: readonly TracePoint[]; travel: number } | null>(null);

  // Zone choisie : le message s'efface. Après un tracé retenu, le voile en
  // forme apparaît en fondu et la lueur s'éteint ; une zone arrivée autrement
  // (« Utiliser toute l'image », cadre de l'IA, retour sur l'écran) s'affiche
  // d'emblée.
  useEffect(() => {
    setRejected(false);
    if (released.current) {
      released.current = false;
      if (latest.current.duration > 0) setRipple((count) => count + 1);
      const fade = { duration: latest.current.duration, easing: Easing.out(Easing.cubic), useNativeDriver };
      Animated.parallel([Animated.timing(veil, { ...fade, toValue: 1 }), Animated.timing(glow, { ...fade, toValue: 0 })]).start();
    } else {
      veil.setValue(1);
      glow.setValue(0);
    }
  }, [zone, veil, glow]);

  const gesture = useMemo(() => {
    const fade = (value: Animated.Value, toValue: number, done?: Animated.EndCallback) =>
      Animated.timing(value, { toValue, duration: latest.current.duration, easing: Easing.out(Easing.cubic), useNativeDriver }).start(done);
    function finish(keep: boolean) {
      const current = stroke.current;
      const box = latest.current.imageBox;
      stroke.current = null;
      setDrawing(null);
      if (LOCKS_SCROLL) latest.current.onDragChange?.(false);
      // Toucher, boucle retenue ou trait refusé (lib/piece-trace.ts) ; la zone reste celle de zoneFromTrace.
      const kind = current && box && keep ? classifyStroke({ trace: current.trace, durationMs: Date.now() - current.startedAt, display: box, travel: current.travel }) : "rejected";
      const crop = current && box && kind === "loop" ? zoneFromTrace(current.trace, box) : null;
      if (current && crop) {
        // Retenu : le voile repart de zéro (aucun éclair de l'ancienne zone),
        // puis s'allume en fondu quand la zone arrive.
        released.current = true;
        veil.setValue(0);
        if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
        latest.current.onChange({ crop, trace: current.trace });
        return;
      }
      // Un simple toucher, quand l'écran en fait quelque chose (onTap) : ni traînée, ni lueur, ni message.
      const tap = latest.current.onTap;
      if (kind === "tap" && tap) {
        glow.setValue(0);
        setFading(null);
        // Build 9 : la place du toucher, dans le cadre de l'image (un toucher n'est décidé qu'avec un tracé et l'image).
        tap(current && box ? { x: current.start.x - box.left, y: current.start.y - box.top } : { x: 0, y: 0 });
        return;
      }
      // Refusé ou interrompu : la traînée s'efface en fondu, la zone d'avant reste.
      // Un simple toucher (un point) ne laisse aucune traînée : la lueur
      // s'éteint d'un coup, sinon elle s'effacerait au bout de l'ancien tracé.
      if (!current || current.trace.length <= 1) glow.setValue(0);
      else fade(glow, 0);
      if (current && current.trace.length > 1) {
        setFading(current.trace);
        trailFade.setValue(1);
        fade(trailFade, 0, ({ finished }) => {
          if (finished) setFading(null);
        });
      }
      if (current && box && keep) setRejected(true);
    }
    const responder = PanResponder.create({
      // Seulement un geste qui commence sur l'image (ou sa marge), une fois
      // l'image mesurée, couche active ; jamais pris en cours de route : un
      // défilement commencé ailleurs continue.
      onStartShouldSetPanResponder: () => latest.current.surface !== null && latest.current.active,
      onMoveShouldSetPanResponder: () => false,
      onPanResponderTerminationRequest: (event) => yieldsGesture(event) || (latest.current.yieldToPinch && event.nativeEvent.touches.length >= 2),
      onPanResponderGrant: (event) => {
        const box = latest.current.imageBox;
        const surface = latest.current.surface;
        if (!box || !surface) return;
        // Le point de départ dans le cadre (la surface y est décalée), puis
        // les déplacements depuis lui : le doigt reste suivi hors de la surface.
        const start = { x: surface.left + event.nativeEvent.locationX, y: surface.top + event.nativeEvent.locationY };
        stroke.current = { start, startedAt: Date.now(), trace: [toTracePoint(start.x, start.y, box)], travel: 0 };
        trailFade.stopAnimation();
        glow.stopAnimation();
        glow.setValue(1);
        setFading(null);
        setDrawing(stroke.current.trace);
        setRejected(false);
        if (LOCKS_SCROLL) latest.current.onDragChange?.(true);
      },
      onPanResponderMove: (_event, gesture) => {
        const current = stroke.current;
        const box = latest.current.imageBox;
        if (!current || !box) return;
        current.travel = Math.max(current.travel, Math.hypot(gesture.dx, gesture.dy));
        const trace = extendTrace(current.trace, toTracePoint(current.start.x + gesture.dx, current.start.y + gesture.dy, box), box);
        if (trace === current.trace) return;
        current.trace = trace;
        setDrawing(trace);
      },
      onPanResponderRelease: () => finish(true),
      // Geste interrompu (appel, menu du clic droit sur le site) : le tracé
      // partiel est abandonné, la zone d'avant reste.
      onPanResponderTerminate: () => finish(false),
    });
    return { responder, finish };
  }, [veil, glow, trailFade]);

  // Couche rendue inactive (la vidéo repart, par exemple) : un tracé en cours est abandonné comme un geste
  // interrompu, et le message d'un tracé refusé s'efface.
  useEffect(() => {
    if (active) return;
    if (stroke.current) gesture.finish(false);
    setRejected(false);
  }, [active, gesture]);

  function handleLayout(event: LayoutChangeEvent) {
    const { width, height: measured } = event.nativeEvent.layout;
    setContainer({ width, height: measured });
  }

  // Le dessin se fait dans le cadre de l'image (son coin en 0, 0).
  const frameWidth = imageBox?.width ?? 0;
  const frameHeightShown = imageBox?.height ?? 0;
  const frame = useMemo<Box | null>(
    () => (frameWidth && frameHeightShown ? { left: 0, top: 0, width: frameWidth, height: frameHeightShown } : null),
    [frameWidth, frameHeightShown]
  );
  const zoneTrace = zone?.trace ?? null;
  const aiFrame = zoneTrace !== null && isFrameTrace(zoneTrace);
  // La forme éclairée (tracé retenu, ou cadre de l'IA aux coins arrondis).
  const shapePath = useMemo(() => {
    if (!frame || !zone || !zoneTrace) return null;
    if (isFrameTrace(zoneTrace)) return roundedRectPath(cropToBox(zone.crop, frame), FRAME_LINE.frameRadius);
    const shape = traceShape(zoneTrace, frame);
    return shape ? smoothPath(shape, true) : null;
  }, [zone, zoneTrace, frame]);
  // La traînée : le geste en cours, sinon celle du tracé retenu (statique).
  const liveTrace = drawing ?? fading;
  const live = useMemo(() => (liveTrace && frame ? powderTrail(framePoints(liveTrace, frame)) : null), [liveTrace, frame]);
  // Après le lâcher, la poudre retombe : il en reste un souvenir.
  const kept = useMemo(
    () => (zoneTrace && !aiFrame && frame ? powderTrail(framePoints(zoneTrace, frame), POWDER.settledShare) : null),
    [zoneTrace, aiFrame, frame]
  );
  // La lueur suit la tête du geste (ou du tracé refusé, pendant son fondu).
  const headTrail = liveTrace ? live : kept;

  const instruction = givenInstruction ?? (currentDevice() === "computer" ? t.targeting.instruction.mouse : t.targeting.instruction.finger);
  const message = drawing || !active ? null : rejected ? t.targeting.tooSmall : zone ? null : instruction;
  // Un tracé trop petit, dit aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026) ; la consigne, elle, est déjà
  // dite par l'écran qui ouvre le cadre.
  useAnnounce(message === t.targeting.tooSmall ? message : null);
  const value = !zone ? t.crop.none : zone.trace ? t.crop.value(percent(zone.crop.width), percent(zone.crop.height)) : t.crop.whole;
  const messageView = message ? (
    <View pointerEvents="none" style={styles.messageRow}>
      <View style={styles.message}>
        <Text style={styles.messageLabel} maxFontSizeMultiplier={MESSAGE_MAX_FONT_SIZE_MULTIPLIER} accessibilityLiveRegion="polite">
          {message}
        </Text>
      </View>
    </View>
  ) : null;

  return (
    <View style={[styles.container, { height: frameHeight }, imageBox || !placeholder ? null : styles.waiting]} onLayout={handleLayout}>
      <View
        style={[
          styles.frame,
          imageBox ? { left: imageBox.left, top: imageBox.top, width: imageBox.width, height: imageBox.height } : StyleSheet.absoluteFill,
          imageBox || placeholder ? null : styles.unmeasured,
        ]}
      >
        {children}

        {frame ? (
          // Dessin seulement : le doigt le traverse.
          <>
            {/* 1. Le voile qui suit la forme : sombre dehors, éclairé dedans, bords adoucis. Pas pendant le geste. */}
            {shapePath && !drawing ? (
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: veil }]}>
                <Svg width={frame.width} height={frame.height} style={StyleSheet.absoluteFill}>
                  <Defs>
                    {/* Un masque et non « evenodd » : un tour qui se croise reste clair partout. Les anneaux,
                        du plus large au plus fin, adoucissent le bord vers l'extérieur. */}
                    <Mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={frame.width} height={frame.height}>
                      <Rect x={0} y={0} width={frame.width} height={frame.height} fill={MASK.veiled} />
                      {MASK.rings.map((ring) => (
                        <Path key={ring.width} d={shapePath} fill="none" stroke={maskGray(ring.level)} strokeWidth={ring.width} strokeLinejoin="round" />
                      ))}
                      <Path d={shapePath} fill={MASK.clear} />
                    </Mask>
                    {/* Le même, inversé : la lumière du dedans s'éteint en douceur au-delà du bord. */}
                    <Mask id={litId} maskUnits="userSpaceOnUse" x={0} y={0} width={frame.width} height={frame.height}>
                      <Rect x={0} y={0} width={frame.width} height={frame.height} fill={MASK.clear} />
                      {MASK.rings.map((ring) => (
                        <Path key={ring.width} d={shapePath} fill="none" stroke={maskGray(1 - ring.level)} strokeWidth={ring.width} strokeLinejoin="round" />
                      ))}
                      <Path d={shapePath} fill={MASK.veiled} />
                    </Mask>
                  </Defs>
                  <Rect x={0} y={0} width={frame.width} height={frame.height} fill={OUTSIDE_VEIL.color} opacity={OUTSIDE_VEIL.opacity} mask={`url(#${maskId})`} />
                  <Rect x={0} y={0} width={frame.width} height={frame.height} fill={INSIDE_VEIL.color} opacity={INSIDE_VEIL.opacity} mask={`url(#${litId})`} />
                  {/* Cadre de l'IA : un filet ivoire aux coins arrondis (pas de poudre : il n'y a pas eu de geste).
                      Tracé retenu : un bord lumineux doux, quelques filets empilés. */}
                  {aiFrame ? (
                    <Path d={shapePath} fill="none" stroke={FRAME_LINE.color} strokeWidth={FRAME_LINE.frameWidth} />
                  ) : (
                    SHAPE_EDGE.lines.map((line) => (
                      <Path
                        key={line.width}
                        d={shapePath}
                        fill="none"
                        stroke={SHAPE_EDGE.color}
                        strokeOpacity={line.opacity}
                        strokeWidth={line.width}
                        strokeLinejoin="round"
                      />
                    ))
                  )}
                </Svg>
              </Animated.View>
            ) : null}

            {/* 2. La traînée du tracé retenu, retombée (un souvenir de la poudre), statique. */}
            {kept && !drawing ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Svg width={frame.width} height={frame.height} style={StyleSheet.absoluteFill}>
                  <PowderLayerPaths paths={kept.layers} />
                  <PowderLayerPaths paths={kept.grains} />
                </Svg>
              </View>
            ) : null}

            {/* 3. La traînée du geste en cours, ou d'un tracé refusé qui s'efface. */}
            {live ? (
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: drawing ? 1 : trailFade }]}>
                <Svg width={frame.width} height={frame.height} style={StyleSheet.absoluteFill}>
                  <PowderLayerPaths paths={live.layers} />
                  <PowderLayerPaths paths={live.grains} />
                </Svg>
              </Animated.View>
            ) : null}

            {/* L'onde : deux anneaux qui s'éloignent de la forme et s'effacent (components/trace-ripple.tsx). */}
            {ripple > 0 && shapePath && zone && !aiFrame && !drawing ? <TraceRipple key={ripple} shape={shapePath} box={cropToBox(zone.crop, frame)} width={frame.width} height={frame.height} onDone={() => setRipple((current) => (current === ripple ? 0 : current))} /> : null}

            {/* 4. La lueur ronde au bout du doigt ; elle s'éteint en fondu au lâcher. */}
            {headTrail?.head ? (
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glow }]}>
                <Svg width={frame.width} height={frame.height} style={StyleSheet.absoluteFill}>
                  <Defs>
                    <RadialGradient id={glowId} cx="50%" cy="50%" r="50%">
                      {HEAD_GLOW_STOPS.map((stop) => (
                        <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} stopOpacity={stop.opacity} />
                      ))}
                    </RadialGradient>
                  </Defs>
                  <Circle cx={headTrail.head.x} cy={headTrail.head.y} r={POWDER.headGlow} fill={`url(#${glowId})`} />
                </Svg>
              </Animated.View>
            ) : null}

            {/* « Utiliser toute l'image » : un filet ivoire juste à l'intérieur des bords, aucun voile. */}
            {zone && !zoneTrace && !drawing ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Svg width={frame.width} height={frame.height} style={StyleSheet.absoluteFill}>
                  <Rect {...insideEdge(frame)} rx={radius.piece} fill="none" stroke={FRAME_LINE.color} strokeWidth={FRAME_LINE.wholeWidth} />
                </Svg>
              </View>
            ) : null}
          </>
        ) : null}

        {imageBox ? messageView : null}
      </View>

      {imageBox ? null : messageView}

      {/* Au-dessus de tout : reçoit le doigt ou la souris, sur l'image et sa
          marge seulement. Avant que l'image soit mesurée, il couvre le cadre
          (pour VoiceOver) sans prendre le doigt. */}
      <View
        {...gesture.responder.panHandlers}
        style={surface ? [styles.surface, surface, WEB_SURFACE] : StyleSheet.absoluteFill}
        // Inactive : le doigt (et VoiceOver) passe au média ou à l'écran dessous.
        pointerEvents={active ? undefined : "none"}
        accessible={active}
        accessibilityRole={accessibilityRole}
        // Site : l'état de la zone est dit dans le nom (un lecteur d'écran n'y
        // lit pas aria-valuetext sur une image, et l'aide n'y existe pas).
        accessibilityLabel={Platform.OS === "web" ? `${accessibilityLabel}, ${value}` : accessibilityLabel}
        // iPhone : VoiceOver lit l'état (aria-valuetext), puis l'aide.
        aria-valuetext={value}
        accessibilityHint={accessibilityHint ?? t.crop.hint(instruction, t.targeting.wholeImage)}
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  container: { width: "100%" },
  // Avant la mesure de l'image : la place entière, sur la plinthe.
  waiting: { backgroundColor: color.plinthe, borderRadius: radius.piece, overflow: "hidden" },
  // Sans fond d'attente : rien ne se voit avant la mesure (pas même une image étirée sur toute la largeur).
  unmeasured: { opacity: 0 },
  // Le cadre à la forme de l'image : plus de bandes autour.
  // Coins « continus » d'iOS (comme les icônes) ; le site ne connaît pas ce style.
  frame: { position: "absolute", borderRadius: radius.piece, overflow: "hidden", ...(Platform.OS === "ios" ? { borderCurve: "continuous" as const } : null) },
  surface: { position: "absolute" },
  messageRow: { position: "absolute", left: space.sm, right: space.sm, bottom: space.md, alignItems: "center" },
  // Posée sur la photo : la même dans les deux thèmes, sombre et translucide.
  message: {
    backgroundColor: MESSAGE_PILL.background,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: MESSAGE_PILL.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  messageLabel: { color: MESSAGE_PILL.text, fontSize: font.caption, fontWeight: "500", textAlign: "center" },
}));
