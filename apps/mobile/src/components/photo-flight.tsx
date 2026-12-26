import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Animated, PixelRatio, Platform, StyleSheet, View } from "react-native";
import { useFocusEffect, useNavigation } from "expo-router";
import { Image, type ImageRef } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { aimFlight, checkLanding, currentFlight, dropFlight, endFlight, flightLanded, flightPath, flightTo, landFlight, subscribeFlight, takeOff, type Flight, type FlightPath, type Place } from "@/lib/photo-flight";
import { HD_FADE_MS, imageSources } from "@/lib/piece-image";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { duration, easing, photoFlight } from "@/theme/motion";
import { radius } from "@/theme/tokens";

// La copie de la photo qui voyage (lib/photo-flight.ts), au-dessus de tous les écrans : transform et opacité seulement, sur le
// fil de l'affichage. Décorative : VoiceOver la saute, le doigt passe au travers.

/** Faux : chaque case s'ouvre par le glissement habituel, partout. */
export const PHOTO_FLIGHT_ENABLED: boolean = true;

const useNativeDriver = Platform.OS !== "web";

export function flightAllowed(): boolean {
  return PHOTO_FLIGHT_ENABLED && Platform.OS === "ios" && !reduceMotionNow();
}

/** La photo touchée est-elle prête à partir ? Oui : sa copie est posée sur elle, et la page doit s'ouvrir avec PHOTO_ENTRY. Non
 * (image pas encore sur le téléphone, « Réduire les animations », site) : ouverture habituelle. Jamais plus de
 * `photoFlight.read` d'attente sous le doigt. */
export async function liftPhoto(tile: () => Place | null, piece: { imageHdUrl?: string | null; imageUrl?: string | null; edgeColor?: string | null }): Promise<boolean> {
  if (!piece.imageUrl || !flightAllowed()) return false;
  const image = await photoInTime(imageSources("large", piece.imageHdUrl, piece.imageUrl));
  const place = image && tile();
  if (!place) return false;
  takeOff({ image, tile: place, hdUri: piece.imageHdUrl, fallbackUri: piece.imageUrl, edgeColor: piece.edgeColor });
  return true;
}

/** L'image d'une de ces adresses, si elle vient en `photoFlight.read` ; sinon null : on n'attend pas sous le doigt. */
export function photoInTime(uris: string[]): Promise<ImageRef | null> {
  return Promise.race([readPhoto(uris), new Promise<null>((resolve) => setTimeout(() => resolve(null), photoFlight.read))]);
}

async function readPhoto(uris: string[]): Promise<ImageRef | null> {
  for (const uri of uris) {
    const image = await Image.loadAsync({ uri }, { maxWidth: photoFlight.pixels, maxHeight: photoFlight.pixels }).catch(() => null);
    if (image) return image;
  }
  return null;
}

/** La place d'une vue dans la fenêtre. */
export function placeOf(view: View): Place | null {
  let place: Place | null = null;
  view.measureInWindow((x, y, width, height) => {
    if (width > 0 && height > 0) place = { x, y, width, height };
  });
  return place;
}

/** Côté page des résultats (`page` : ce qu'elle montre, lib/result-tab-bar.ts). `bar` : sa barre du haut ; `hero` : la place de la
 * grande image pendant le chargement, puis la vraie ; `placed` : elle ne bougera plus (sinon, la photo attend sur sa case). */
export function useLanding(active: boolean, page: string, placed: boolean): { bar: RefObject<View | null>; hero: RefObject<View | null> } {
  const bar = useRef<View>(null);
  const hero = useRef<View>(null);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  useLayoutEffect(() => {
    if (!active || !placed) return;
    const top = bar.current && placeOf(bar.current);
    const place = hero.current && placeOf(hero.current);
    // Rien trouvé, page en échec : aucune grande image où se poser.
    if (!top || !place) return dropFlight();
    // Compté depuis la barre du haut, qui commence sous l'heure : juste, que la page glisse encore ou soit déjà arrivée.
    const frame = { ...place, y: insets.top + place.y - top.y };
    if (page === "loading") aimFlight(frame);
    else checkLanding(frame);
  }, [active, page, placed]);
  useFocusEffect(
    useCallback(() => {
      if (active) return dropFlight;
    }, [active])
  );
  useEffect(() => {
    if (!active) return;
    let here = true;
    // Seule l'entrée change : ensuite, la page glisse pour s'en aller, comme partout ailleurs.
    void flightLanded().then(() => here && navigation.setOptions({ animation: "default" } as object));
    // Le geste de retour commence : la copie ne reste pas au-dessus d'une page qui s'en va.
    const stop = navigation.addListener("transitionStart" as never, ((event: { data?: { closing?: boolean } }) => {
      if (event.data?.closing) dropFlight();
    }) as never);
    return () => {
      here = false;
      stop();
    };
  }, [active, navigation]);
  return { bar, hero };
}

/** À poser une fois, au-dessus de la pile des écrans. */
export function PhotoFlight() {
  const flight = useSyncExternalStore(subscribeFlight, currentFlight, currentFlight);
  return flight ? <Copy key={flight.id} flight={flight} /> : null;
}

function Copy({ flight }: { flight: Flight }) {
  const { id, photo, frame, stage } = flight;
  const [progress] = useState(() => new Animated.Value(0));
  const [shown] = useState(() => new Animated.Value(1));
  // Au repos sur sa case, le trajet va d'elle à elle-même : la même image, jamais remontée, du toucher à l'arrivée.
  const aimed = frame ? flightTo(frame, photo, PixelRatio.get()) : null;
  const path = aimed ?? flightPath(photo.tile, photo.tile);
  const lost = frame !== null && aimed === null;
  const flying = stage === "flying" && aimed !== null;
  const leaving = stage === "leaving";

  useEffect(() => {
    if (lost) dropFlight();
  }, [lost]);
  // La page n'a jamais donné sa place : la copie ne reste pas.
  useEffect(() => {
    if (stage !== "tile") return;
    const guard = setTimeout(dropFlight, photoFlight.guard);
    return () => clearTimeout(guard);
  }, [stage]);
  useLayoutEffect(() => {
    if (!flying) return;
    Animated.timing(progress, { toValue: 1, duration: photoFlight.fly, easing: easing.standard, useNativeDriver }).start(() => landFlight(id));
  }, [flying]);
  useEffect(() => {
    if (!leaving) return;
    // La vraie photo paraît d'abord entièrement dessous, puis la copie s'efface.
    Animated.timing(shown, { toValue: 0, delay: HD_FADE_MS, duration: duration.quick, easing: easing.standard, useNativeDriver }).start(() => endFlight(id));
  }, [leaving]);

  return (
    <View style={styles.sky} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <FlyingPhoto image={photo.image} path={path} aimed={aimed !== null} progress={progress} shown={shown} />
    </View>
  );
}

/** La photo en route, de sa case (`progress` 0) à sa place (1), découpée et arrondie en chemin. */
export function FlyingPhoto({ image, path, aimed, progress, shown }: { image: ImageRef; path: FlightPath; aimed: boolean; progress: Animated.Value; shown: Animated.Value }) {
  const from = (value: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [value, 0] });
  // Deux cadres qui s'écartent en sens inverse découvrent ce que la case coupait, et gardent les coins ronds.
  const move = (part: number) => ({ transform: [{ translateX: from(part * path.crop.x) }, { translateY: from(part * path.crop.y) }] });
  const box = { width: path.photo.width, height: path.photo.height };
  const rounded = { borderRadius: !aimed ? radius.tile : path.fills ? radius.photo : radius.tileSmall };
  return (
    <Animated.View
      style={[
        styles.place,
        { left: path.photo.x, top: path.photo.y, opacity: shown },
        { transform: [{ translateX: from(path.shift.x) }, { translateY: from(path.shift.y) }, { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [path.scale, 1] }) }] },
      ]}
    >
      <Animated.View style={[styles.photo, box, rounded, move(1)]}>
        <Animated.View style={[styles.photo, box, rounded, move(-2)]}>
          <Animated.View style={[box, move(1)]}>
            <Image source={image} style={box} contentFit="cover" transition={0} accessible={false} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sky: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  place: { position: "absolute" },
  photo: { overflow: "hidden", borderCurve: "continuous" },
});
