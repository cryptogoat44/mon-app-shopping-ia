// Le carrousel unique (croquis v3, planche 4 ; décisions du fondateur du 8 décembre 2026) : on change de photo SOUS la
// photo, jamais en glissant dessus (ce geste est celui du tracé). Le même pour TikTok et Instagram, sans vignettes
// (build 9 : la bande des vignettes du lecteur des builds 7-8, prises sur les fichiers téléchargés, est retirée).
// Build 10 (décision du fondateur du 10 décembre 2026 : « Points seuls, la personne n'a pas besoin de savoir le nombre
// de photo pour retrouver la photo ») : des POINTS à la place de « ‹ 3 / 8 › », sur la même hauteur (52 pt : rien ne
// saute). On glisse le doigt le long des points, ou l'on touche un point : la photo de ce point est demandée, avec un
// léger retour haptique ; le point suit le doigt tout de suite, la photo le rejoint. Plus de photos que de points : la
// rangée est une fenêtre (lib/photo-dots.ts), figée le temps du geste. VoiceOver ne passe pas par les points : le cadre
// des photos est « réglable » (balayer haut/bas, « Photo 3 sur 8 » : components/official-spot.tsx).
// Gestes : PanResponder seulement, comme le reste de l'écran.
import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Platform, View, type GestureResponderEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { color } from "@/theme/tokens";
import { STEPPER_HEIGHT } from "@/lib/viewer-state";
import { PHOTO_DOTS, photoDotAt, photoDots, type PhotoDot } from "@/lib/photo-dots";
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
  /** Nombre inconnu : pas de point « suivante » (la photo suivante n'a pas répondu). */
  forwardDisabled?: boolean;
}

export function PhotoDots({ index, count, onGo, forwardDisabled = false }: PhotoDotsProps) {
  const dots = photoDots({ index, count, canForward: !forwardDisabled });
  // Pendant le geste : la rangée telle qu'elle était au toucher (la fenêtre ne glisse pas sous le doigt).
  const [frozen, setFrozen] = useState<PhotoDot[] | null>(null);
  // Le point choisi par le doigt, montré tout de suite ; il s'efface quand sa photo est là.
  const [chosen, setChosen] = useState<number | null>(null);
  const width = useRef(0);
  const last = useRef<number | null>(null);
  const latest = useRef({ dots, index, onGo });
  latest.current = { dots, index, onGo };
  const row = useRef<PhotoDot[]>(dots);

  useEffect(() => {
    if (chosen === null || frozen !== null) return;
    if (chosen === index) return setChosen(null);
    const timer = setTimeout(() => setChosen(null), CHOSEN_MS);
    return () => clearTimeout(timer);
  }, [chosen, frozen, index]);

  const responder = useMemo(() => {
    const follow = (event: GestureResponderEvent) => {
      const target = photoDotAt(event.nativeEvent.locationX, width.current, row.current);
      if (target === null || target === last.current) return;
      last.current = target;
      setChosen(target);
      if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
      latest.current.onGo(target);
    };
    const end = () => {
      last.current = null;
      setFrozen(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        row.current = latest.current.dots;
        setFrozen(row.current);
        last.current = latest.current.index;
        follow(event);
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
      <View style={styles.dots} pointerEvents="none">
        {drawn.length > 1
          ? drawn.map((dot) => {
              const size = dot.index === lit ? PHOTO_DOTS.current : dot.size === "small" ? PHOTO_DOTS.small : PHOTO_DOTS.normal;
              return (
                <View key={dot.index} style={styles.slot}>
                  <View style={[dot.index === lit ? styles.current : styles.other, { width: size, height: size, borderRadius: size / 2 }]} />
                </View>
              );
            })
          : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Toute la largeur et toute la hauteur de la rangée prennent le doigt (52 pt, au-dessus des 44 pt demandés).
  row: { height: STEPPER_HEIGHT, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  slot: { width: PHOTO_DOTS.pitch, height: PHOTO_DOTS.pitch, alignItems: "center", justifyContent: "center" },
  current: { backgroundColor: color.encre },
  other: { backgroundColor: color.acier, opacity: 0.45 },
}));
