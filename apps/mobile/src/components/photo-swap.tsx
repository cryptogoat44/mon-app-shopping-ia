import { useEffect, useRef, useState, type RefObject } from "react";
import { Animated, PixelRatio, Platform, StyleSheet, View } from "react-native";
import { FlyingPhoto, flightAllowed, photoInTime, placeOf } from "@/components/photo-flight";
import { flightTo, fromPlace, samePlace, type FlightPath, type FlyingPhoto as FlyingImage, type Place } from "@/lib/photo-flight";
import { HD_FADE_MS, imageSources } from "@/lib/piece-image";
import { duration, easing, photoFlight, swap } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";
import { color } from "@/theme/tokens";

// « L'autre proposition monte » (idée validée par le fondateur, 26 décembre 2026) : dans les résultats, la photo touchée quitte sa
// carte et grandit jusqu'à la grande image, pendant que la page d'avant s'efface et que la nouvelle paraît. Un voile de la couleur
// de l'écran passe sur la page : dessous, elle change d'un coup, à sa place, sans qu'on voie rien sauter. Seule la grande image
// attend la photo, qui se pose sur elle.
// Le moindre imprévu (image pas prête, « Réduire les animations », site, geste) : la page change tout de suite, comme avant.
// Aucun toucher perdu (simulateur du fondateur sur 5e8f1b9, 26 décembre 2026 : une carte touchée pendant que la photo d'avant
// finissait de se poser ne faisait rien) : la photo d'avant se pose d'un coup, et celle-ci part.

const useNativeDriver = Platform.OS !== "web";

interface Trip {
  id: number;
  photo: FlyingImage;
  path: FlightPath;
  /** Sous la rangée collée en haut : la photo passe derrière elle. */
  top: number;
}

/** Le trajet en cours, pour la pièce `id` ; `waiting` : son image n'est pas encore lue, rien ne bouge. */
interface Underway {
  id: string;
  waiting: boolean;
  /** La page change et la grande image est là, tout de suite. */
  settle: () => void;
}

/** `hero` : la place de la grande image. */
export function usePhotoSwap(hero: RefObject<View | null>) {
  const page = useRef<View>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const [shown] = useState(() => new Animated.Value(1));
  const [veil] = useState(() => new Animated.Value(0));
  const [heroShown] = useState(() => new Animated.Value(1));
  const count = useRef(0);
  const guard = useRef<ReturnType<typeof setTimeout> | null>(null);
  const underway = useRef<Underway | null>(null);
  useEffect(() => () => void (guard.current && clearTimeout(guard.current)), []);

  /** `tile` : la photo de la carte touchée ; `where` : ce que la rangée collée cache en haut, et de combien la page va remonter en
   * changeant ; `change` : elle change. */
  async function run(piece: { id: string; imageHdUrl?: string | null; imageUrl?: string | null; edgeColor?: string | null }, tile: (() => Place | null) | null, where: () => { top: number; rise: number }, change: (still: boolean) => void) {
    // Deux touchers sur la même carte n'en font qu'un ; sur une autre, c'est la dernière touchée qui compte.
    if (underway.current?.id === piece.id) return;
    if (underway.current && !underway.current.waiting) underway.current.settle();
    underway.current = null;
    if (!tile || !piece.imageUrl || !flightAllowed()) return change(false);
    // Rien n'a encore bougé : la page change comme avant.
    const changeNow = () => {
      underway.current = null;
      change(false);
    };
    const mine: Underway = { id: piece.id, waiting: true, settle: changeNow };
    underway.current = mine;
    // Ce que la carte montre déjà : sa vignette, sinon l'originale. La grande image fait ensuite venir l'originale elle-même.
    const image = await photoInTime(imageSources("card", piece.imageHdUrl, piece.imageUrl));
    // Pendant la lecture, une autre carte a été touchée, ou la page a défilé (elle a déjà changé).
    if (underway.current !== mine) return;
    const { top, rise } = where();
    const from = image && tile();
    const origin = page.current && placeOf(page.current);
    const frame = hero.current && placeOf(hero.current);
    const photo = from && origin ? { image: image!, tile: fromPlace(from, origin, top), hdUri: piece.imageHdUrl, fallbackUri: piece.imageUrl, edgeColor: piece.edgeColor } : null;
    const target = origin && frame ? fromPlace({ ...frame, y: frame.y + rise }, origin, top) : null;
    const path = photo && target ? flightTo(target, photo, PixelRatio.get()) : null;
    if (!photo || !target || !path) return changeNow();
    const id = ++count.current;
    progress.setValue(0);
    shown.setValue(1);
    veil.setValue(0);
    setTrip({ id, photo, path, top });

    let changed = false;
    const swapPage = () => {
      if (changed) return;
      changed = true;
      heroShown.setValue(0);
      change(true);
      // La nouvelle page est écrite dessous : le voile se lève.
      requestAnimationFrame(() => Animated.timing(veil, { toValue: 0, duration: swap.in, easing: easing.standard, useNativeDriver }).start());
    };
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (guard.current) clearTimeout(guard.current);
      heroShown.setValue(1);
      setTrip((current) => (current?.id === id ? null : current));
      if (underway.current === mine) underway.current = null;
    };
    mine.waiting = false;
    mine.settle = () => {
      swapPage();
      finish();
    };
    const land = () => {
      // Déjà posée (une autre carte, un défilement) : le trajet suivant se sert des mêmes valeurs.
      if (done) return;
      swapPage();
      const at = page.current && hero.current && placeOf(hero.current);
      const base = page.current && placeOf(page.current);
      // La grande image n'est pas là où la photo s'est posée (la page a bougé) : la copie s'en va d'un coup.
      if (!at || !base || !samePlace(fromPlace(at, base, top), target)) return finish();
      Animated.timing(heroShown, { toValue: 1, duration: duration.quick, easing: easing.standard, useNativeDriver }).start(() => {
        if (!done) Animated.timing(shown, { toValue: 0, delay: HD_FADE_MS, duration: duration.quick, easing: easing.standard, useNativeDriver }).start(finish);
      });
    };
    // Quoi qu'il arrive, la page et sa grande image finissent visibles.
    guard.current = setTimeout(mine.settle, 2 * photoFlight.guard);
    // Une image plus tard : la copie est posée sur la carte avant de partir.
    requestAnimationFrame(() => {
      if (done) return;
      Animated.timing(veil, { toValue: 1, duration: swap.out, easing: easing.standard, useNativeDriver }).start(swapPage);
      Animated.timing(progress, { toValue: 1, duration: photoFlight.fly + swap.out / 2, easing: easing.standard, useNativeDriver }).start(land);
    });
  }

  /** À poser au-dessus de la page, sous la barre du bas. */
  const layer = (
    <View ref={page} collapsable={false} style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {trip ? (
        <View key={trip.id} style={[styles.sky, { top: trip.top }]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.veil, { opacity: veil }]} />
          <FlyingPhoto image={trip.photo.image} path={trip.path} aimed progress={progress} shown={shown} />
        </View>
      ) : null}
    </View>
  );
  /** Le doigt fait défiler la page : la photo ne reste pas au-dessus. */
  const drop = () => underway.current?.settle();
  return { run, drop, layer, heroShown };
}

const styles = themedStyles(() => ({
  sky: { position: "absolute", left: 0, right: 0, bottom: 0, overflow: "hidden" },
  veil: { backgroundColor: color.porcelaine },
}));
