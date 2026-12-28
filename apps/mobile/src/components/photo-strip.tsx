// Le carrousel unique (croquis v3, planche 4 ; décisions du fondateur du 8 décembre 2026) : on change de photo SOUS la
// photo, jamais en glissant dessus (ce geste est celui du tracé). Le même pour TikTok et Instagram, sans vignettes
// (build 9 : la bande des vignettes du lecteur des builds 7-8, prises sur les fichiers téléchargés, est retirée).
// Build 10 (décision du fondateur du 10 décembre 2026 : « Points seuls, la personne n'a pas besoin de savoir le nombre
// de photo pour retrouver la photo ») : des POINTS à la place de « ‹ 3 / 8 › », sur la même hauteur (52 pt : rien ne
// saute). On glisse le doigt le long des points, ou l'on touche un point : la photo de ce point est demandée, avec un
// léger retour haptique ; le point suit le doigt tout de suite, la photo le rejoint. Plus de photos que de points : la
// rangée est une fenêtre (lib/photo-dots.ts), figée le temps du geste. VoiceOver ne passe pas par les points : le cadre
// des photos est « réglable » (balayer haut/bas, « Photo 3 sur 8 » : components/official-spot.tsx).
// Demande du fondateur du 13 décembre 2026 (longue publication : « on change de photo, mais on a l'impression qu'on ne
// change pas vraiment ») : le point de la photo montrée est le plus gros, ses voisins de plus en plus petits, et tout
// change EN DOUCEUR : le gros point passe d'un point au suivant, et quand il reste au milieu c'est la rangée qui glisse
// sous lui. Une seule valeur animée (la photo montrée) règle la taille et la couleur de chaque point ; une autre, le
// glissement de la rangée. « Réduire les animations » : tout change d'un coup.
// Gestes : PanResponder seulement, comme le reste de l'écran.
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Platform, View, type GestureResponderEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { color } from "@/theme/tokens";
import { STEPPER_HEIGHT } from "@/lib/viewer-state";
import { PHOTO_DOTS, PHOTO_DOTS_EDGE, photoDotAt, photoDots, photoDotsEdge, photoDotsShift, photoDotsSlide, photoDotsWindow, type PhotoDot } from "@/lib/photo-dots";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";

/** Le point choisi reste affiché au plus ce temps en attendant sa photo (elle n'est jamais venue : retour au vrai). */
const CHOSEN_MS = 3_000;

export interface PhotoDotsProps {
  /** La photo montrée. */
  index: number;
  /** Null quand le nombre de photos n'est pas connu (lecteur officiel de TikTok). */
  count: number | null;
  /** La photo d'un point est demandée (l'appelant garde la dernière demandée si une autre est en route). */
  onGo: (index: number) => void;
  /** Le doigt se pose sur le point de la photo déjà montrée : rien à demander, mais l'appelant peut la garder. */
  onHold?: () => void;
  /** Nombre inconnu : pas de point « suivante » (la photo suivante n'a pas répondu). */
  forwardDisabled?: boolean;
}

/** Le plus gros diamètre : chaque point est dessiné à cette taille, puis réduit selon son écart à la photo montrée. */
const DOT = PHOTO_DOTS.sizes[0];
/** L'écart à la photo montrée (en photos) → la taille du point, en part du plus gros : décroissante des deux côtés. */
const TAPER_AWAY = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
const TAPER_SCALE = TAPER_AWAY.map((away) => (PHOTO_DOTS.sizes[Math.abs(away)] ?? PHOTO_DOTS.far) / DOT);

/** Un point : sa taille et sa couleur suivent `position` (la photo montrée, qui glisse d'un point au suivant). */
function Dot({ index, position }: { index: number; position: Animated.Value }) {
  const scale = useMemo(() => position.interpolate({ inputRange: TAPER_AWAY.map((away) => index + away), outputRange: TAPER_SCALE, extrapolate: "clamp" }), [position, index]);
  const lit = useMemo(() => position.interpolate({ inputRange: [index - 1, index, index + 1], outputRange: [0, 1, 0], extrapolate: "clamp" }), [position, index]);
  return (
    <View style={styles.slot}>
      <Animated.View style={[styles.dot, { transform: [{ scale }] }]}>
        <View style={[styles.fill, styles.other]} />
        <Animated.View style={[styles.fill, styles.current, { opacity: lit }]} />
      </Animated.View>
    </View>
  );
}

export function PhotoDots({ index, count, onGo, onHold, forwardDisabled = false }: PhotoDotsProps) {
  const reduceMotion = useReduceMotion();
  // Pendant le geste : la rangée telle qu'elle était au toucher (la fenêtre ne glisse pas sous le doigt).
  const [frozen, setFrozen] = useState<PhotoDot[] | null>(null);
  // Le point choisi par le doigt, montré tout de suite ; il s'efface quand sa photo est là.
  const [chosen, setChosen] = useState<number | null>(null);
  // La fenêtre entoure le point choisi tant que sa photo n'est pas là (nombre connu) : au lâcher, la rangée ne revient
  // pas en arrière vers la photo encore affichée.
  const centre = count !== null && chosen !== null ? chosen : index;
  const dots = photoDots({ index: centre, count, canForward: !forwardDisabled });
  const view = photoDotsWindow({ index: centre, count, canForward: !forwardDisabled });
  const width = useRef(0);
  const last = useRef<number | null>(null);
  const latest = useRef({ dots, centre, total: view.total, onGo, onHold });
  latest.current = { dots, centre, total: view.total, onGo, onHold };
  const row = useRef<PhotoDot[]>(dots);
  // Le doigt tenu au bout de la rangée : elle avance d'un point à la fois (PHOTO_DOTS_EDGE).
  const edge = useRef<{ direction: -1 | 0 | 1; timer: ReturnType<typeof setTimeout> | null }>({ direction: 0, timer: null });

  useEffect(() => {
    if (chosen === null || frozen !== null) return;
    if (chosen === index) return setChosen(null);
    const timer = setTimeout(() => setChosen(null), CHOSEN_MS);
    return () => clearTimeout(timer);
  }, [chosen, frozen, index]);

  useEffect(
    () => () => {
      if (edge.current.timer) clearTimeout(edge.current.timer);
    },
    []
  );

  const responder = useMemo(() => {
    const choose = (target: number) => {
      if (target === last.current) return;
      last.current = target;
      setChosen(target);
      if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
      latest.current.onGo(target);
    };
    const stopEdge = () => {
      if (edge.current.timer) clearTimeout(edge.current.timer);
      edge.current = { direction: 0, timer: null };
    };
    // Le doigt est resté au bout : la fenêtre avance d'un point, la photo du bout est demandée, et ainsi de suite
    // jusqu'à la première ou la dernière photo (nombre inconnu : au fur et à mesure que TikTok confirme les photos).
    const advance = () => {
      const direction = edge.current.direction;
      if (direction === 0) return;
      const next = photoDotsSlide(row.current, direction, latest.current.total);
      if (next) {
        row.current = next;
        setFrozen(next);
        const target = direction > 0 ? next[next.length - 1] : next[0];
        if (target) choose(target.index);
      }
      edge.current.timer = setTimeout(advance, PHOTO_DOTS_EDGE.stepMs);
    };
    const follow = (event: GestureResponderEvent) => {
      const x = event.nativeEvent.locationX;
      const target = photoDotAt(x, width.current, row.current);
      if (target !== null) choose(target);
      const direction = photoDotsEdge(x, width.current, row.current.length);
      if (direction === edge.current.direction) return;
      stopEdge();
      if (direction !== 0) edge.current = { direction, timer: setTimeout(advance, PHOTO_DOTS_EDGE.holdMs) };
    };
    const end = () => {
      stopEdge();
      last.current = null;
      setFrozen(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        row.current = latest.current.dots;
        setFrozen(row.current);
        last.current = latest.current.centre;
        follow(event);
        if (photoDotAt(event.nativeEvent.locationX, width.current, row.current) === latest.current.centre) latest.current.onHold?.();
      },
      onPanResponderMove: follow,
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
      // Le défilement de la page ne reprend pas le doigt posé sur les points.
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  const drawn = frozen ?? dots;
  const lit = chosen ?? index;
  // La rangée entière (un point par photo connue) glisse derrière une fenêtre de la largeur des points montrés.
  const start = drawn[0]?.index ?? 0;
  const total = Math.max(view.total, start + drawn.length);
  const position = useRef(new Animated.Value(lit)).current;
  const shift = useRef(new Animated.Value(photoDotsShift(start))).current;
  const duration = reduceMotion ? 0 : PHOTO_DOTS.slideMs;
  useEffect(() => {
    Animated.timing(position, { toValue: lit, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [position, lit, duration]);
  useEffect(() => {
    Animated.timing(shift, { toValue: photoDotsShift(start), duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [shift, start, duration]);
  const all = useMemo(() => Array.from({ length: total }, (_, at) => at), [total]);
  return (
    <View
      style={styles.row}
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...responder.panHandlers}
    >
      {/* Une seule photo : aucun point, la place reste. Les points ne prennent pas le doigt : la rangée entière le suit. */}
      <View style={[styles.window, { width: drawn.length * PHOTO_DOTS.pitch }]} pointerEvents="none">
        {drawn.length > 1 ? (
          <Animated.View style={[styles.strip, { width: total * PHOTO_DOTS.pitch, transform: [{ translateX: shift }] }]}>
            {all.map((at) => (
              <Dot key={at} index={at} position={position} />
            ))}
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Toute la largeur et toute la hauteur de la rangée prennent le doigt (52 pt, au-dessus des 44 pt demandés).
  row: { height: STEPPER_HEIGHT, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  // La fenêtre : large des points montrés, elle cache le reste de la rangée qui glisse derrière elle.
  window: { height: PHOTO_DOTS.pitch, overflow: "hidden" },
  strip: { flexDirection: "row", height: PHOTO_DOTS.pitch },
  slot: { width: PHOTO_DOTS.pitch, height: PHOTO_DOTS.pitch, alignItems: "center", justifyContent: "center" },
  dot: { width: DOT, height: DOT },
  fill: { position: "absolute", left: 0, top: 0, width: DOT, height: DOT, borderRadius: DOT / 2 },
  current: { backgroundColor: color.encre },
  other: { backgroundColor: color.acier, opacity: 0.45 },
}));
