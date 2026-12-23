import { useEffect, useState } from "react";
import { Animated, Platform, View, type LayoutChangeEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useIsFocused } from "expo-router";
import { Image } from "expo-image";
import { color, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { wallColumns, wallPosition, wallVeil, type WallMemory, type WallVeil } from "@/lib/welcome-wall";

// Le mur du premier écran, la vitrine de l'app (version 6) :
// - trois colonnes de photos noir et blanc, arrondies comme les affiches, qui montent jusqu'en haut de l'écran ; rien n'est lu
//   par VoiceOver (purement décoratif) ;
// - chaque colonne défile lentement et sans fin (les colonnes extérieures montent, celle du milieu descend), au fil de
//   l'affichage (pilote natif) ; la colonne est écrite deux fois : la boucle ne se voit pas ;
// - immobile avec « Réduire les animations » ; arrêtée quand l'écran n'est plus au premier plan (connexion ouverte
//   par-dessus), elle reprend où elle en était ;
// - un voile de la couleur du fond : léger sous l'heure, rien sur les photos, plein juste au-dessus du nom : le texte ne se
//   pose jamais sur une photo. Texte très grand (la page défile) : un voile presque plein partout (lib/welcome-wall.ts).

/** Les photos du mur, dans l'app : aucune attente, aucun réseau. */
const PHOTOS: readonly number[] = [
  require("../../assets/images/mur/01.webp") as number,
  require("../../assets/images/mur/02.webp") as number,
  require("../../assets/images/mur/03.webp") as number,
  require("../../assets/images/mur/04.webp") as number,
  require("../../assets/images/mur/05.webp") as number,
  require("../../assets/images/mur/06.webp") as number,
  require("../../assets/images/mur/07.webp") as number,
  require("../../assets/images/mur/08.webp") as number,
  require("../../assets/images/mur/09.webp") as number,
  require("../../assets/images/mur/10.webp") as number,
  require("../../assets/images/mur/11.webp") as number,
  require("../../assets/images/mur/12.webp") as number,
  require("../../assets/images/mur/13.webp") as number,
  require("../../assets/images/mur/14.webp") as number,
  require("../../assets/images/mur/15.webp") as number,
  require("../../assets/images/mur/16.webp") as number,
  require("../../assets/images/mur/17.webp") as number,
  require("../../assets/images/mur/18.webp") as number,
];

const useNativeDriver = Platform.OS !== "web";
/** Un défilement régulier, sans accélération : le mur ne s'arrête jamais. */
const linear = (value: number) => value;
const VEIL_ID = "voile-mur-bienvenue";

// Retour du fondateur sur le build 12 : changer la langue reconstruit tout l'écran (lib/preferences-context.tsx) ; le mur
// se souvient de sa taille et de la place de ses colonnes, hors de l'écran, et continue sans à-coup.
let lastBox = { width: 0, height: 0 };
const columnMemory = new Map<number, WallMemory>();

/** `clearFrom` : le bas de l'heure ; `solidFrom` : un peu au-dessus du nom (en points depuis le haut de
 * l'écran, mesurés par le premier écran) ; `dense` : la page défile (texte très grand). */
export function WelcomeWall({ clearFrom, solidFrom, dense }: { clearFrom: number; solidFrom: number; dense: boolean }) {
  const reduceMotion = useReduceMotion();
  const focused = useIsFocused();
  // La taille d'avant dès la première image : jamais un écran sans mur le temps de le mesurer à nouveau.
  const [box, setBox] = useState(() => lastBox);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    lastBox = { width, height };
    setBox((current) => (current.width === width && current.height === height ? current : { width, height }));
  };
  // Sur le site, le mur garde la largeur du contenu (R19) ; sur l'iPhone, tout l'écran.
  const wallWidth = Math.min(box.width, size.contentMaxWidth);
  const columns = wallWidth > 0 && box.height > 0 ? wallColumns(wallWidth, box.height, PHOTOS.length) : null;
  return (
    <View style={styles.wall} onLayout={onLayout} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {columns ? (
        <View style={[styles.columns, { width: wallWidth }]}>
          {columns.list.map((column) => (
            <WallColumn
              key={column.index}
              index={column.index}
              tiles={column.tiles}
              tileWidth={columns.tileWidth}
              tileHeight={columns.tileHeight}
              cycle={column.cycle}
              durationMs={column.durationMs}
              up={column.up}
              offset={column.offset}
              moving={focused && !reduceMotion}
            />
          ))}
        </View>
      ) : null}
      {box.height > 0 ? <Veil veil={wallVeil({ height: box.height, clearFrom, solidFrom, dense })} width={box.width} height={box.height} /> : null}
    </View>
  );
}

/** Une colonne : ses tuiles écrites deux fois, qui glissent d'un tour (`cycle`) puis recommencent, sans à-coup. */
function WallColumn({
  index: columnIndex,
  tiles,
  tileWidth,
  tileHeight,
  cycle,
  durationMs,
  up,
  offset,
  moving,
}: {
  index: number;
  tiles: readonly number[];
  tileWidth: number;
  tileHeight: number;
  cycle: number;
  durationMs: number;
  up: boolean;
  offset: number;
  moving: boolean;
}) {
  // La place où la colonne se trouve à cet instant (écran reconstruit par un changement de langue ou de thème), ou 0.
  const [progress] = useState(() => new Animated.Value(wallPosition(columnMemory.get(columnIndex), Date.now(), durationMs)));
  useEffect(() => {
    if (!moving) {
      progress.stopAnimation();
      return;
    }
    // Reprendre où il en était (retour de la connexion, langue changée) : la fin du tour en cours, puis les suivants.
    let stopped = false;
    let running: Animated.CompositeAnimation | null = null;
    progress.stopAnimation((from) => {
      if (stopped) return;
      columnMemory.set(columnIndex, { from, at: Date.now(), moving: true });
      const rest = Animated.timing(progress, { toValue: 1, duration: Math.max(0, 1 - from) * durationMs, easing: linear, useNativeDriver });
      running = rest;
      rest.start(({ finished }) => {
        if (!finished || stopped) return;
        progress.setValue(0);
        running = Animated.loop(Animated.timing(progress, { toValue: 1, duration: durationMs, easing: linear, useNativeDriver }));
        running.start();
      });
    });
    return () => {
      stopped = true;
      running?.stop();
      const now = Date.now();
      columnMemory.set(columnIndex, { from: wallPosition(columnMemory.get(columnIndex), now, durationMs), at: now, moving: false });
    };
  }, [columnIndex, moving, durationMs, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: up ? [0, -cycle] : [-cycle, 0] });
  return (
    <Animated.View style={[styles.column, { width: tileWidth, marginTop: offset, transform: [{ translateY }] }]}>
      {[...tiles, ...tiles].map((photo, index) => (
        <View key={index} style={[styles.tile, { height: tileHeight }]}>
          <Image source={PHOTOS[photo] ?? PHOTOS[0]} style={styles.photo} contentFit="cover" />
        </View>
      ))}
    </Animated.View>
  );
}

/** Le voile, de la couleur du fond : léger sous l'heure, rien sur les photos, plein au-dessus du texte. */
function Veil({ veil, width, height }: { veil: WallVeil; width: number; height: number }) {
  return (
    <Svg style={styles.veil} width={width} height={height}>
      <Defs>
        <LinearGradient id={VEIL_ID} x1="0" y1="0" x2="0" y2="1">
          {veil.map((stop, index) => (
            <Stop key={index} offset={stop.offset} stopColor={color.porcelaine} stopOpacity={stop.opacity} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill={`url(#${VEIL_ID})`} />
    </Svg>
  );
}

const styles = themedStyles(() => ({
  wall: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden", backgroundColor: color.porcelaine },
  // Les trois colonnes, à 20 pt des bords, 8 pt entre elles.
  columns: { flex: 1, alignSelf: "center", flexDirection: "row", gap: space.sm, paddingHorizontal: space.page },
  column: { gap: space.sm },
  tile: { borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.pose },
  photo: { width: "100%", height: "100%" },
  veil: { position: "absolute", top: 0, left: 0 },
}));
