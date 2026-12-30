import { startTransition, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, PanResponder, Platform, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent, type LayoutChangeEvent, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { color, font, radius, space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { t } from "@/i18n";
import { containBox, type Size } from "@/lib/crop-geometry";
import { classifyStroke, extendTrace, toTracePoint, traceSurface, zoneFromTrace, type PieceZone, type TracePoint } from "@/lib/piece-trace";
import type { PieceOutline } from "@/lib/piece-outline-types";
import { MESSAGE_PILL, WHOLE_LINE } from "@/lib/trace-light";
import { usePieceLight } from "@/lib/use-piece-light";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useAnnounce } from "@/lib/accessibility";
import { currentDevice } from "@/components/link-notice";
import { PieceLights } from "@/components/piece-light";
import { TraceTrail, type TraceTrailHandle } from "@/components/trace-trail";
import { themedStyles } from "@/theme/themed-styles";

/** La pastille est dans le cadre, aussi bas que l'image : avec les grandes
 * tailles de texte de l'iPhone, au-delà de 1,6 fois, elle dépasserait le
 * cadre d'une photo en largeur (288 × 162 pt sur 320 pt) et cacherait
 * l'image à entourer. */
const MESSAGE_MAX_FONT_SIZE_MULTIPLIER = 1.6;
/** Essai du build 16 (30 décembre 2026, iPhone SE) : sur une photo étroite, « Faites un tour complet… » passait sur cinq ou six
 * lignes, et sa capsule devenait un gros rond posé sur la pièce. Sous cette largeur d'image (points), le message dépasse
 * l'image, au même endroit (en bas) : deux lignes, comme sur une image large. */
const MESSAGE_MIN_WIDTH = 200;
const MESSAGE_WIDTH = 264;
/** Le trait paraît quand le doigt a bougé d'autant (points) : un simple toucher, qui relance une vidéo ou agrandit une
 * photo, n'allume rien. */
const TRAIL_FROM = 4;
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
  /** L'image montrée sous la couche : au lâcher, la lumière suit le vrai contour de la pièce, calculé sur l'appareil
   * (lib/piece-outline). null : pas encore là, la lumière l'attend. Absente : la pastille seule. */
  image?: string | null;
  /** Une lumière déjà prête pour la zone choisie (l'exemple guidé, dont le dessin est à nous). */
  prepared?: PieceOutline | null;
  /** Une pastille du « S » plus petite, pour une toute petite pièce (l'exemple guidé) ; absente : celle du croquis. */
  badgeScale?: number;
  /** Vrai tant que l'image n'est pas à sa place (retour du zoom ×2) : la lumière attend. */
  holdLight?: boolean;
  /** Le média, dessiné sous la couche, à la taille du cadre (StyleSheet.absoluteFill, contain). */
  children: ReactNode;
  /** Avant la première mesure du cadre : un fond de plinthe sur toute la largeur (par défaut, l'écran où l'on entoure
   * une photo). false (le lecteur, posé sur la vue web) : rien n'est dessiné tant que la couche n'est pas mesurée ;
   * sinon ce fond, plus large que le cadre de la vidéo, clignotait de part et d'autre de l'écran pendant la préparation
   * (enregistrement du fondateur du 14 décembre 2026, 00:56, à 6,0 s). */
  placeholder?: boolean;
}

// La couche où l'on entoure la pièce (sortie de PieceTracer au build 7), posée
// sur le média qu'on lui donne dessous : une photo, ou une vidéo en pause.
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
// Le dessin (croquis n° 3, validé le 29 décembre 2026) : le cadre prend la
// forme de l'image (coins de 14 pt, plus de bandes) ; pendant le geste, un
// trait de lumière qui passe de l'ivoire au bronze et s'éteint
// (components/trace-trail.tsx) ; au lâcher, la lumière se resserre sur le vrai
// contour de la pièce et la pastille du « S » s'y pose
// (components/piece-light.tsx) ; jamais le rectangle envoyé, ni voile sombre.
// Le dessin ne change rien à ce qui est envoyé : le tracé reste sur le
// téléphone.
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
  image,
  prepared,
  badgeScale,
  holdLight = false,
  children,
  placeholder = true,
}: TraceLayerProps) {
  const [container, setContainer] = useState<Size>({ width: 0, height });
  // Le doigt trace : la consigne et la lumière d'avant s'effacent.
  const [drawing, setDrawing] = useState(false);
  const [rejected, setRejected] = useState(false);
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  // Le trait : monté en tâche de fond une fois l'image mesurée, puis commandé directement (aucun rendu pendant le geste).
  const trail = useRef<TraceTrailHandle>(null);
  const [trailMounted, setTrailMounted] = useState(false);
  // La taille du cadre quand le doigt s'est levé : la photo rétrécit au lâcher, le trait qui s'éteint la suit.
  const [traced, setTraced] = useState<Size | null>(null);
  // La lumière de la zone choisie : elle s'efface dès qu'un nouveau tracé commence, et revient s'il est refusé.
  const lit = useRef(new Animated.Value(1)).current;
  // Vrai entre un tracé retenu et l'arrivée de sa zone : sa lumière arrive en se resserrant.
  const released = useRef(false);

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

  // Les gestionnaires de geste sont créés une fois ; ils lisent les valeurs
  // à jour via ces références.
  const latest = useRef({ imageBox, surface, onChange, onDragChange, active, onTap, yieldToPinch, holdLight });
  latest.current = { imageBox, surface, onChange, onDragChange, active, onTap, yieldToPinch, holdLight };
  // `travel` : le plus grand éloignement du doigt depuis son départ, en points écran, sans le ramener au bord de l'image
  // (classifyStroke : un glissé vers l'extérieur n'est pas un toucher).
  // `shown` : le trait a commencé à paraître.
  // `twoFingers` : un second doigt s'est posé pendant le geste.
  const stroke = useRef<{ start: { x: number; y: number }; startedAt: number; trace: readonly TracePoint[]; travel: number; shown: boolean; twoFingers: boolean } | null>(null);

  const frameWidth = imageBox?.width ?? 0;
  const frameHeightShown = imageBox?.height ?? 0;
  const measured = frameWidth > 0;
  useEffect(() => {
    if (measured) startTransition(() => setTrailMounted(true));
  }, [measured]);

  // Zone choisie : le message s'efface, sa lumière est entière.
  useEffect(() => {
    setRejected(false);
    lit.stopAnimation();
    lit.setValue(1);
  }, [zone, lit]);
  const light = usePieceLight({ zone, image, prepared, hold: holdLight, pointsWide: frameWidth, released });

  const gesture = useMemo(() => {
    const light = (toValue: number) => Animated.timing(lit, { toValue, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
    function finish(keep: boolean) {
      const current = stroke.current;
      const box = latest.current.imageBox;
      stroke.current = null;
      setDrawing(false);
      if (current?.shown && box) setTraced({ width: box.width, height: box.height });
      if (LOCKS_SCROLL) latest.current.onDragChange?.(false);
      // Toucher, boucle retenue ou trait refusé (lib/piece-trace.ts) ; la zone reste celle de zoneFromTrace.
      const kind = current && box && keep ? classifyStroke({ trace: current.trace, durationMs: Date.now() - current.startedAt, display: box, travel: current.travel }) : "rejected";
      const crop = current && box && kind === "loop" ? zoneFromTrace(current.trace, box) : null;
      if (current && crop) {
        // Retenu : le trait finit de s'éteindre, la lumière de la nouvelle zone arrive avec elle.
        released.current = true;
        trail.current?.end(latest.current.holdLight);
        if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
        latest.current.onChange({ crop, trace: current.trace });
        return;
      }
      if (current?.shown) light(1);
      // Un simple toucher, quand l'écran en fait quelque chose (onTap) : ni trait, ni message.
      const tap = latest.current.onTap;
      if (kind === "tap" && tap) {
        if (current?.shown) trail.current?.end(true);
        // Essai du build 16 sur Mac (point 4) : un pincement bref, dont le milieu bouge à peine, passait pour un toucher et
        // relançait la vidéo entourée. À deux doigts, ce n'est jamais un toucher : rien ne se passe.
        if (current?.twoFingers) return;
        // Build 9 : la place du toucher, dans le cadre de l'image (un toucher n'est décidé qu'avec un tracé et l'image).
        tap(current && box ? { x: current.start.x - box.left, y: current.start.y - box.top } : { x: 0, y: 0 });
        return;
      }
      // Refusé : le trait s'éteint seul, la zone d'avant reste et sa lumière revient. Interrompu (un second doigt agrandit
      // l'image, la vidéo repart) : il s'efface vite, l'image bouge dessous.
      if (current?.shown) trail.current?.end(!keep);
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
        stroke.current = { start, startedAt: Date.now(), trace: [toTracePoint(start.x, start.y, box)], travel: 0, shown: false, twoFingers: false };
        setRejected(false);
        if (LOCKS_SCROLL) latest.current.onDragChange?.(true);
      },
      // Appelé à chaque doigt posé pendant le geste.
      onPanResponderStart: (_event, gesture) => {
        if (stroke.current && gesture.numberActiveTouches >= 2) stroke.current.twoFingers = true;
      },
      onPanResponderMove: (_event, gesture) => {
        const current = stroke.current;
        const box = latest.current.imageBox;
        if (!current || !box) return;
        current.travel = Math.max(current.travel, Math.hypot(gesture.dx, gesture.dy));
        // Le trait suit le doigt lui-même, dans le cadre de l'image (qui le coupe à ses bords).
        const at = { x: current.start.x - box.left, y: current.start.y - box.top };
        if (current.shown) trail.current?.move(at.x + gesture.dx, at.y + gesture.dy);
        else if (current.travel >= TRAIL_FROM && trail.current) {
          current.shown = true;
          setDrawing(true);
          light(0);
          trail.current.begin(at.x, at.y);
          trail.current.move(at.x + gesture.dx, at.y + gesture.dy);
        }
        const trace = extendTrace(current.trace, toTracePoint(current.start.x + gesture.dx, current.start.y + gesture.dy, box), box);
        if (trace === current.trace) return;
        current.trace = trace;
      },
      onPanResponderRelease: () => finish(true),
      // Geste interrompu (appel, menu du clic droit sur le site) : le tracé
      // partiel est abandonné, la zone d'avant reste.
      onPanResponderTerminate: () => finish(false),
    });
    return { responder, finish };
  }, [lit]);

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

  // Le trait garde ses points d'origine ; si la photo rétrécit pendant qu'il s'éteint, il rétrécit avec elle. Pendant le
  // geste, il est toujours à l'échelle du cadre : sous le doigt, même si la photo finit de changer de taille.
  const follow = !drawing && traced && measured && traced.width !== frameWidth ? { x: frameWidth / traced.width, y: frameHeightShown / traced.height } : null;
  const trailPlace: ViewStyle =
    traced && follow
      ? {
          position: "absolute",
          left: (frameWidth - traced.width) / 2,
          top: (frameHeightShown - traced.height) / 2,
          width: traced.width,
          height: traced.height,
          transform: [{ scaleX: follow.x }, { scaleY: follow.y }],
        }
      : StyleSheet.absoluteFill;

  const instruction = givenInstruction ?? (currentDevice() === "computer" ? t.targeting.instruction.mouse : t.targeting.instruction.finger);
  const message = drawing || !active ? null : rejected ? t.targeting.tooSmall : zone ? null : instruction;
  // Un tracé trop petit, dit aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026) ; la consigne, elle, est déjà
  // dite par l'écran qui ouvre le cadre.
  useAnnounce(message === t.targeting.tooSmall ? message : null);
  const value = !zone ? t.crop.none : zone.trace ? t.crop.value(percent(zone.crop.width), percent(zone.crop.height)) : t.crop.whole;
  // Image étroite : le message est posé sur la couche, pas dans le cadre de l'image (il y serait coupé).
  const messageInFrame = imageBox !== null && imageBox.width >= MESSAGE_MIN_WIDTH;
  const messageView = message ? (
    <View pointerEvents="none" style={[styles.messageRow, imageBox && !messageInFrame ? { bottom: frameHeight - imageBox.top - imageBox.height + space.md } : null]}>
      <View style={[styles.message, imageBox && !messageInFrame ? { maxWidth: MESSAGE_WIDTH * Math.min(fontScale, MESSAGE_MAX_FONT_SIZE_MULTIPLIER) } : null]}>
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

        {measured ? (
          // Dessin seulement : le doigt le traverse.
          <>
            {/* 1. La lumière sur la pièce, et la pastille du « S ». */}
            {light ? (
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: lit }]}>
                <PieceLights light={light} reduceMotion={reduceMotion} badgeScale={badgeScale} />
              </Animated.View>
            ) : null}
            {/* « Utiliser toute l'image » : un filet ivoire juste à l'intérieur des bords. */}
            {zone && !zone.trace && !drawing ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.whole]} /> : null}
            {/* 2. Le trait sous le doigt, par-dessus. */}
            {trailMounted ? (
              <View pointerEvents="none" style={trailPlace}>
                <TraceTrail ref={trail} />
              </View>
            ) : null}
          </>
        ) : null}

        {messageInFrame ? messageView : null}
      </View>

      {messageInFrame ? null : messageView}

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
  whole: { borderWidth: WHOLE_LINE.width, borderColor: WHOLE_LINE.color, borderRadius: radius.piece, ...(Platform.OS === "ios" ? { borderCurve: "continuous" as const } : null) },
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
