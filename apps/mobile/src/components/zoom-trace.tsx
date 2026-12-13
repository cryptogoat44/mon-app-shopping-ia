// Build 9, lot « TikTok officiel » (croquis v3, planche 1 e et planche 4 3, sur tous les iPhone) : la couche de tracé
// (components/trace-layer.tsx), avec l'agrandissement ×2 de l'image posée en pause.
// - deux touchers (à moins de 250 ms et 24 pt) : ×1 ↔ ×2, le point touché amené au centre ; un pincement à deux doigts
//   (il ne prend la main qu'à deux doigts) : entre ×1 et ×2, le point sous les doigts reste sous les doigts ;
// - un toucher simple attend 250 ms (pour le distinguer de deux touchers) : à ×1, il fait ce que l'écran veut (relancer
//   la vidéo) ; à ×2, rien ;
// - on entoure sur l'image agrandie : la couche de tracé reste à l'échelle de l'écran (la poudre et la lueur gardent
//   leur taille en points), seule l'image posée est agrandie ; la zone est rapportée à l'image ENTIÈRE avant d'être
//   rendue (lib/zoom-view.ts, zoneToImage) — l'image envoyée n'est jamais agrandie ;
// - retour à ×1 quand la zone est retenue, à la lecture, au changement de photo (resetKey), et dès que l'agrandissement
//   n'est plus permis : un mouvement de 240 ms, aucun sous « Réduire les animations » ;
// - pastille « ×2 · touchez deux fois pour revenir » en haut du cadre. VoiceOver n'agrandit pas : il passe par
//   « Utiliser toute l'image » ;
// - build 10, pause tenue d'une vidéo TikTok (`restHidden`) : à ×1, l'image posée reste cachée (opacité 0, toujours
//   montée) ; c'est la vue figée du lecteur, dessous, qui est l'image de la pause — rien ne bouge. L'image posée se
//   montre dès le premier instant d'un agrandissement et jusqu'à la FIN du retour à ×1. Une zone tracée à ×1, donc sur
//   la vue figée, est rapportée à l'image posée par `restZone` avant d'être rendue.
// Gestes : PanResponder et Animated seulement. Statistique : player_zoom (le geste seulement), par l'appelant (onZoom).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, PanResponder, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import { font, radius } from "@/theme/tokens";
import { t } from "@/i18n";
import type { Size } from "@/lib/crop-geometry";
import type { PieceZone } from "@/lib/piece-trace";
import { MESSAGE_PILL } from "@/lib/powder-trace";
import {
  DOUBLE_TAP_MS,
  ZOOM_IDENTITY,
  isZoomed,
  pinchUpdate,
  registerTap,
  singleTapRelaunches,
  toggleZoom,
  viewTransform,
  zoneToImage,
  type PinchStart,
  type ZoomPoint,
  type ZoomTap,
  type ZoomTransform,
} from "@/lib/zoom-view";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { TraceLayer } from "@/components/trace-layer";
import { themedStyles } from "@/theme/themed-styles";

/** Retour du fondateur du 14 décembre 2026 : un pincement n'est qu'un coup d'œil. Quand les deux doigts sont levés (pas
 * un seul), l'image revient à ×1 toute seule, d'un mouvement progressif et rapide : le même ressort que les photos des
 * résultats (components/image-viewer.tsx). Le double toucher (photos) garde son ×2 tenu, pour entourer agrandi. */
export const PINCH_RETURN_SPRING = { stiffness: 260, damping: 26, mass: 1 } as const;
/** Filet : un doigt resté posé dont la levée n'arrive jamais ; l'image revient quand même à ×1 après ce délai. */
const PINCH_LIFT_BACKSTOP_MS = 4_000;

/** Le retour à ×1 et l'agrandissement par deux touchers : le même mouvement que le rétrécissement « entourée ». */
const ZOOM_MS = 240;
/** La pastille ne s'agrandit pas au-delà (elle tient dans le cadre de l'iPhone SE). */
const PILL_MAX_FONT_SIZE_MULTIPLIER = 1.4;

export interface ZoomTraceProps {
  /** L'image à ×1 : la taille du cadre (l'image posée le remplit exactement). */
  frame: Size;
  /** Hauteur maximale du cadre de la couche (elle glisse quand la zone est choisie). */
  height: number;
  zone: PieceZone | null;
  /** La couche prend le doigt (en pause, ou une fois entourée). */
  active: boolean;
  /** L'agrandissement est permis : en pause, l'image posée là, voile levé, pas de glissé. */
  zoomEnabled: boolean;
  /** Chaque changement ramène à ×1 (lecture, autre photo). */
  resetKey: number;
  /** La zone retenue, en proportions de l'image ENTIÈRE. */
  onZone: (zone: PieceZone) => void;
  /** Un toucher simple à ×1 (ou tout toucher quand l'agrandissement n'est pas permis). */
  onTap: () => void;
  /** Le toucher simple à ×1 part aussitôt, sans attendre un éventuel second toucher (une vidéo en pause : il la
   * relance ; retour du fondateur, « encore de la latence » à la reprise). À ×1, on agrandit alors en pinçant ; agrandie,
   * deux touchers la ramènent à ×1 comme avant. */
  tapAtOnce?: boolean;
  onDragChange: (dragging: boolean) => void;
  onZoom?: (gesture: "double_tap" | "pinch") => void;
  accessibilityRole?: "image" | "button";
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Ce qui s'agrandit : l'image posée (à la taille du cadre). */
  zoomed: ReactNode;
  /** Build 10 : posé par-dessus, à ×1 seulement (le compte et la plateforme écrits sur le cadre d'Instagram) : retiré
   * dès qu'on agrandit, comme tout ce qui n'est pas l'image. */
  restOverlay?: ReactNode;
  /** Build 10 : à ×1, l'image posée n'est pas montrée (la vue figée du lecteur, dessous, est l'image de la pause). */
  restHidden?: boolean;
  /** Build 10 : une zone tracée à ×1 pendant que l'image posée est cachée → la même zone dans l'image posée. */
  restZone?: (zone: PieceZone) => PieceZone;
  /** Ce qui ne s'agrandit pas, par-dessus (la surface « toucher = pause » en lecture). */
  children?: ReactNode;
}

const distance = (event: GestureResponderEvent) => {
  const [a, b] = event.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
};
const middle = (event: GestureResponderEvent): ZoomPoint => {
  const [a, b] = event.nativeEvent.touches;
  return a && b ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 } : { x: 0, y: 0 };
};

export function ZoomTrace(p: ZoomTraceProps) {
  const reduceMotion = useReduceMotion();
  const transform = useRef<ZoomTransform>(ZOOM_IDENTITY);
  const [zoomedNow, setZoomedNow] = useState(false);
  // L'image posée est à montrer parce qu'elle est agrandie, ou revient à ×1 (jusqu'à la fin du mouvement).
  const [zoomShown, setZoomShown] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  // Le coin du cadre dans la fenêtre (mesuré à chaque toucher) : le milieu des doigts y est rapporté.
  const originView = useRef<View>(null);
  const origin = useRef<ZoomPoint>({ x: 0, y: 0 });
  const pendingTap = useRef<ZoomTap | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(p);
  latest.current = p;
  const motion = useRef(reduceMotion);
  motion.current = reduceMotion;

  /** Montre `next` : d'un mouvement de 240 ms (ou aussitôt : pincement, « Réduire les animations »). */
  const show = useCallback(
    (next: ZoomTransform, animate: boolean) => {
      transform.current = next;
      const zoomed = isZoomed(next);
      setZoomedNow(zoomed);
      if (zoomed) setZoomShown(true);
      const values = viewTransform(next, latest.current.frame);
      const pairs: [Animated.Value, number][] = [
        [scale, values.scale],
        [tx, values.translateX],
        [ty, values.translateY],
      ];
      for (const [value] of pairs) value.stopAnimation();
      if (!animate || motion.current) {
        for (const [value, to] of pairs) value.setValue(to);
        if (!zoomed) setZoomShown(false);
        return;
      }
      Animated.parallel(pairs.map(([value, toValue]) => Animated.timing(value, { toValue, duration: ZOOM_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }))).start(({ finished }) => {
        // Revenue à ×1 (et aucun agrandissement reparti entre-temps) : l'image posée peut se cacher de nouveau.
        if (finished && !isZoomed(transform.current)) setZoomShown(false);
      });
    },
    [scale, tx, ty]
  );

  /** Le pincement fini (deux doigts levés) : retour à ×1 par le ressort des photos des résultats. */
  const springHome = useCallback(() => {
    transform.current = ZOOM_IDENTITY;
    setZoomedNow(false);
    const pairs: [Animated.Value, number][] = [
      [scale, 1],
      [tx, 0],
      [ty, 0],
    ];
    for (const [value] of pairs) value.stopAnimation();
    if (motion.current) {
      for (const [value, to] of pairs) value.setValue(to);
      setZoomShown(false);
      return;
    }
    Animated.parallel(pairs.map(([value, toValue]) => Animated.spring(value, { toValue, useNativeDriver: true, ...PINCH_RETURN_SPRING }))).start(({ finished }) => {
      if (finished && !isZoomed(transform.current)) setZoomShown(false);
    });
  }, [scale, tx, ty]);
  // Un doigt encore posé après la fin annoncée du pincement (React Native l'annonce dès le PREMIER doigt levé) : le
  // retour attend le dernier.
  const [pinching, setPinching] = useState(false);
  const awaitingLift = useRef(false);
  const liftBackstop = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishPinch = useRef<() => void>(() => undefined);
  const liftEnded = (event: GestureResponderEvent) => {
    if (awaitingLift.current && event.nativeEvent.touches.length === 0) finishPinch.current();
  };
  useEffect(
    () => () => {
      if (liftBackstop.current) clearTimeout(liftBackstop.current);
    },
    []
  );

  const backToOne = useCallback(() => {
    if (isZoomed(transform.current)) show(ZOOM_IDENTITY, true);
  }, [show]);

  const clearTap = () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = null;
    pendingTap.current = null;
  };

  // Lecture, autre photo, agrandissement plus permis : retour à ×1 ; un toucher en attente est oublié.
  useEffect(() => {
    clearTap();
    backToOne();
  }, [p.resetKey, backToOne]);
  useEffect(() => {
    if (p.zoomEnabled) return;
    clearTap();
    backToOne();
  }, [p.zoomEnabled, backToOne]);
  useEffect(() => () => clearTap(), []);

  /** Un toucher simple resté seul : à ×1 il relance, à ×2 il ne fait rien. */
  const single = () => {
    if (singleTapRelaunches(transform.current)) latest.current.onTap();
  };

  const handleTap = (point: ZoomPoint) => {
    if (!latest.current.zoomEnabled || (latest.current.tapAtOnce === true && !isZoomed(transform.current))) {
      clearTap();
      return latest.current.onTap();
    }
    const outcome = registerTap(pendingTap.current, { at: Date.now(), x: point.x, y: point.y });
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = null;
    pendingTap.current = outcome.pending;
    if (outcome.single) single();
    if (outcome.double) {
      const next = toggleZoom(transform.current, outcome.double, latest.current.frame);
      if (isZoomed(next)) latest.current.onZoom?.("double_tap");
      show(next, true);
      return;
    }
    if (outcome.pending) {
      tapTimer.current = setTimeout(() => {
        tapTimer.current = null;
        pendingTap.current = null;
        single();
      }, DOUBLE_TAP_MS);
    }
  };

  /** La zone tracée (proportions du cadre, peut-être agrandi) → l'image entière ; puis retour à ×1. */
  const handleZone = (zone: PieceZone) => {
    clearTap();
    // Tracée à ×1 pendant que l'image posée est cachée : elle l'a été sur la vue figée du lecteur.
    const onHeld = !isZoomed(transform.current) && latest.current.restHidden === true;
    const whole = zoneToImage(zone, transform.current, latest.current.frame);
    backToOne();
    latest.current.onZone(onHeld && latest.current.restZone ? latest.current.restZone(whole) : whole);
  };

  const measure = () => {
    originView.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  };

  // Le pincement : seulement à deux doigts (un doigt reste le tracé) ; il garde la main jusqu'au dernier doigt levé.
  const pinch = useMemo(() => {
    let start: PinchStart | null = null;
    let count = 0;
    let startedZoomed = false;
    let zoomedDuring = false;
    const finish = () => {
      awaitingLift.current = false;
      if (liftBackstop.current) clearTimeout(liftBackstop.current);
      liftBackstop.current = null;
      setPinching(false);
      springHome();
      if (!startedZoomed && zoomedDuring) latest.current.onZoom?.("pinch");
      latest.current.onDragChange(false);
    };
    finishPinch.current = finish;
    const local = (event: GestureResponderEvent): ZoomPoint => {
      const mid = middle(event);
      return { x: mid.x - origin.current.x, y: mid.y - origin.current.y };
    };
    const begin = (event: GestureResponderEvent) => {
      start = { transform: transform.current, center: local(event), distance: distance(event) };
      count = event.nativeEvent.touches.length;
    };
    const end = (event: GestureResponderEvent) => {
      if (start === null) return;
      start = null;
      count = 0;
      // Un doigt reste posé : l'image reste agrandie jusqu'à ce qu'il se lève (onTouchEnd de la vue, ou le filet).
      if (event.nativeEvent.touches.length > 0) {
        awaitingLift.current = true;
        if (liftBackstop.current) clearTimeout(liftBackstop.current);
        liftBackstop.current = setTimeout(() => finishPinch.current(), PINCH_LIFT_BACKSTOP_MS);
        return;
      }
      finish();
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (event) => latest.current.zoomEnabled && event.nativeEvent.touches.length >= 2,
      onMoveShouldSetPanResponderCapture: (event) => latest.current.zoomEnabled && event.nativeEvent.touches.length >= 2,
      onPanResponderGrant: (event) => {
        clearTap();
        awaitingLift.current = false;
        if (liftBackstop.current) clearTimeout(liftBackstop.current);
        liftBackstop.current = null;
        setPinching(true);
        startedZoomed = isZoomed(transform.current);
        zoomedDuring = false;
        begin(event);
        latest.current.onDragChange(true);
      },
      onPanResponderMove: (event) => {
        if (start === null || event.nativeEvent.touches.length < 2) return;
        // Un doigt levé puis reposé : on repart de l'image telle qu'elle est (jamais d'un ancien écart).
        if (event.nativeEvent.touches.length !== count) return begin(event);
        const next = pinchUpdate(start, { center: local(event), distance: distance(event) }, latest.current.frame);
        if (isZoomed(next)) zoomedDuring = true;
        show(next, false);
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
      onPanResponderTerminationRequest: () => false,
    });
  }, [show, springHome]);

  return (
    <View {...pinch.panHandlers} onTouchStart={measure} onTouchEnd={liftEnded} onTouchCancel={liftEnded}>
      <TraceLayer
        mediaSize={p.frame}
        zone={p.zone}
        onChange={handleZone}
        onDragChange={p.onDragChange}
        height={p.height}
        active={p.active}
        onTap={handleTap}
        yieldToPinch={p.zoomEnabled}
        accessibilityRole={p.accessibilityRole}
        accessibilityLabel={p.accessibilityLabel}
        accessibilityHint={p.accessibilityHint}
      >
        <View ref={originView} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }, p.restHidden === true && !zoomShown ? styles.rest : null]}>
            {p.zoomed}
          </Animated.View>
        </View>
        {p.children}
        {zoomedNow ? null : p.restOverlay}
        {/* La pastille « ×2 · touchez deux fois pour revenir » : le zoom tenu du double toucher, jamais un pincement
            (il revient seul). */}
        {zoomedNow && !pinching ? (
          <View pointerEvents="none" style={styles.pillRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.pill}>
              <Text style={styles.pillText} numberOfLines={1} maxFontSizeMultiplier={PILL_MAX_FONT_SIZE_MULTIPLIER}>
                {t.player.official.zoomPill}
              </Text>
            </View>
          </View>
        ) : null}
      </TraceLayer>
    </View>
  );
}

const styles = themedStyles(() => ({
  pillRow: { position: "absolute", top: 10, left: 8, right: 8, alignItems: "center" },
  // Posée sur l'image : la même dans les deux thèmes, sombre et translucide (comme la consigne de la couche de tracé).
  pill: {
    backgroundColor: MESSAGE_PILL.background,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: MESSAGE_PILL.border,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  pillText: { color: MESSAGE_PILL.text, fontSize: font.caption - 1, fontWeight: "500" },
  // L'image posée cachée à ×1 (pause tenue) : toujours montée, donc déjà décodée quand on agrandit.
  rest: { opacity: 0 },
}));
