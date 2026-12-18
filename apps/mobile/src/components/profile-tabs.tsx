import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { REDUCED_FADE_MS, duration, easing } from "@/theme/motion";
import { pressedStyle } from "@/theme/pressed";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";
import { ACCESSIBILITY_TEXT_SCALE_FROM, asOneWord, smallestCap, wordSafeMaxScale, wordWidth } from "@/lib/text-fit";

// Les onglets du Profil (croquis 34 « Profil : onglets et premier jour », validé par le fondateur le 16 décembre 2026) :
// Lifestyle · Mes achats · Envies (retours du build 11, point 11 : « du moins privé à gauche au plus privé à droite »),
// sur toute la largeur, comme sur Instagram :
// - chaque onglet prend sa part de la largeur, 44 pt de haut au moins (R13 ; le texte agrandi le fait grandir, R20) ;
//   l'onglet ouvert est à l'encre, en demi-gras ; les autres en acier ;
// - un trait de 2 pt sous l'onglet ouvert, qui GLISSE vers le nouvel onglet (pilote natif, la courbe commune
//   theme/motion.ts) ; avec « Réduire les animations », il ne glisse pas : il paraît sous le nouvel onglet en fondu ;
// - un filet fin sous la rangée ;
// - VoiceOver : une rangée d'onglets (« tablist »), chaque onglet un « tab » avec son état « sélectionné » ; le site
//   reçoit role="tab" et aria-selected ;
// - changer d'onglet donne le petit toucher de la barre du bas (R17), jamais sur l'onglet déjà ouvert.
// Une marque après un libellé (`badge`, la pastille des nouveautés des Envies) reste cachée à VoiceOver : le nom lu de
// l'onglet (`accessibilityLabel`) la dit.
// Vague 6 (16 décembre 2026) : le profil d'un ami prend ces mêmes onglets (Publications · Achats · Envies), pour que les
// deux profils se ressemblent. Texte agrandi (R13, R20) : tant que chaque libellé tient sur UNE ligne dans sa part de
// la largeur, rien ne change ; dès qu'un libellé ne tient plus (« Publications » au plus grand texte, sur un iPhone de
// 320 points), la rangée défile sur le côté : chaque onglet prend la largeur de son libellé, le trait le suit, et
// l'onglet ouvert est amené à l'écran. Jamais un onglet seul sur une deuxième ligne (il se lirait comme un titre),
// jamais un mot coupé. Le site (il ne mesure pas les lignes d'un texte) garde les parts égales.

/** Le trait commence et finit à 24 pt des bords de son onglet (croquis 34). */
const UNDERLINE_INSET = space.lg;
/** La rangée qui défile : 16 pt de chaque côté d'un libellé ; le trait va d'un bord à l'autre du libellé. */
const SCROLL_TAB_PADDING = space.md;
const useNativeDriver = Platform.OS !== "web";

/** Sous quel onglet était le trait de chaque rangée (par son nom). Le Profil redessine son en-tête, onglets compris,
 * dans la liste de l'onglet choisi (une liste par onglet) : la rangée qui paraît part de là où était l'ancienne, et le
 * trait glisse quand même jusqu'au nouvel onglet. */
const lastIndexOf = new Map<string, number>();

type TabFrame = { x: number; width: number };

export function ProfileTabs<V extends string>({
  label,
  options,
  value,
  onChange,
  testID,
  memory,
}: {
  /** Le nom de la rangée pour VoiceOver (« Sections du profil »). */
  label: string;
  options: readonly { value: V; label: string; accessibilityLabel?: string; badge?: ReactNode }[];
  value: V;
  onChange: (value: V) => void;
  testID?: string;
  /** Le nom sous lequel la rangée garde son dernier onglet (par défaut `testID`, sinon `label`) ; null : aucun souvenir
   * (le profil d'un ami : une seule rangée par écran, et deux profils ouverts l'un sur l'autre ne partagent rien). */
  memory?: string | null;
}) {
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  // La rangée défile-t-elle ? Décidé pour UNE largeur, UNE taille de texte et des libellés donnés : qu'un seul change
  // (iPhone tourné, texte agrandi dans les Réglages de l'iPhone), les onglets reprennent leur part, et on remesure.
  const fitKey = `${width}|${fontScale}|${options.map((option) => option.label).join("|")}`;
  const [overflowFor, setOverflowFor] = useState<string | null>(null);
  const tabWidth = options.length > 0 ? width / options.length : 0;
  // Recette à la plus grande taille du texte (point 69 : « Lifestyle » et « Mes achats » sortaient de leur part et se
  // chevauchaient sur le site, qui ne donne pas les lignes d'un texte). Aux tailles d'accessibilité, la rangée défile aussi
  // dès que l'estimation large d'un libellé, sur une ligne (lib/text-fit.ts), dépasse sa part : décidé avant de dessiner.
  // À la taille normale, seule la mesure des lignes décide, comme avant.
  // Un libellé ne grandit que tant qu'il tient sur l'écran, dans la rangée qui défile (tous à la même taille).
  const labelCap = width > 0 ? smallestCap(...options.map((option) => wordSafeMaxScale(asOneWord(option.label), font.secondary, width - 2 * SCROLL_TAB_PADDING))) : undefined;
  const labelScale = Math.min(fontScale, labelCap ?? fontScale);
  const estimatedOverflow =
    fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM && tabWidth > 0 && options.some((option) => wordWidth(asOneWord(option.label), font.secondary, labelScale) > tabWidth - 2 * space.xs);
  const scrolls = width > 0 && (overflowFor === fitKey || estimatedOverflow);
  // La rangée qui défile : la place et la largeur mesurées de chaque onglet (pour cette mesure-là seulement).
  const [measured, setMeasured] = useState<{ key: string; frames: Record<number, TabFrame> }>({ key: "", frames: {} });
  const scroller = useRef<ScrollView>(null);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const frames = options.map((_, at): TabFrame | undefined =>
    scrolls ? (measured.key === fitKey ? measured.frames[at] : undefined) : tabWidth > 0 ? { x: at * tabWidth, width: tabWidth } : undefined
  );
  const placed = frames.length > 0 && frames.every((frame) => frame !== undefined) ? (frames as TabFrame[]) : null;
  // Le trait : à 24 pt des bords de son onglet, ou aux bords du libellé dans la rangée qui défile.
  const inset = scrolls ? SCROLL_TAB_PADDING : UNDERLINE_INSET;
  // Le décalage du trait sous chaque onglet, en texte : l'effet ne repart que si ces places changent.
  const placesKey = placed ? placed.map((frame) => frame.x + inset - UNDERLINE_INSET).join(",") : "";
  const underlineWidth = placed ? Math.max(0, placed[index].width - 2 * inset) : 0;
  // Le trait : sa place (depuis le bord gauche de la rangée) et son opacité (le fondu de « Réduire les animations »).
  const x = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  // Les places pour lesquelles le trait a été posé : d'autres places (une autre largeur) le posent d'un coup.
  const placedFor = useRef("");
  // Où va le trait (ou où il est) ; null après une animation interrompue.
  const heading = useRef<number | null>(null);
  const key = memory === undefined ? (testID ?? label) : memory;

  useEffect(() => {
    if (!placesKey) return;
    const places = placesKey.split(",").map(Number);
    const to = places[index];
    const before = key === null ? undefined : lastIndexOf.get(key);
    if (key !== null) lastIndexOf.set(key, index);
    if (placedFor.current !== placesKey) {
      const fresh = placedFor.current === "";
      placedFor.current = placesKey;
      if (!fresh || before === undefined || before === index) {
        x.setValue(to);
        heading.current = to;
        return;
      }
      // Une rangée qui paraît juste après un changement d'onglet : le trait part de l'ancien onglet.
      x.setValue(places[before] ?? to);
    }
    if (heading.current === to) return;
    heading.current = to;
    let animation: Animated.CompositeAnimation;
    if (reduceMotion) {
      // « Réduire les animations » : le trait est posé sous le nouvel onglet, et paraît en fondu.
      x.setValue(to);
      opacity.setValue(0);
      animation = Animated.timing(opacity, { toValue: 1, duration: REDUCED_FADE_MS, easing: easing.standard, useNativeDriver });
    } else {
      animation = Animated.timing(x, { toValue: to, duration: duration.standard, easing: easing.standard, useNativeDriver });
    }
    animation.start();
    return () => {
      animation.stop();
      heading.current = null;
    };
  }, [index, placesKey, reduceMotion, x, opacity, key]);

  // La rangée qui défile : l'onglet ouvert vient au milieu de l'écran (sans glisser avec « Réduire les animations »).
  const selectedFrame = placed && scrolls ? placed[index] : null;
  const lastFrame = placed && scrolls ? placed[placed.length - 1] : null;
  const scrollTarget =
    selectedFrame && lastFrame ? Math.round(Math.max(0, Math.min(lastFrame.x + lastFrame.width - width, selectedFrame.x + selectedFrame.width / 2 - width / 2))) : null;
  useEffect(() => {
    if (scrollTarget === null) return;
    scroller.current?.scrollTo({ x: scrollTarget, animated: !reduceMotion });
  }, [scrollTarget, reduceMotion]);

  const tabs = options.map((option, at) => {
    const selected = option.value === value;
    return (
      <Pressable
        key={option.value}
        accessibilityRole="tab"
        accessibilityState={{ selected }}
        aria-selected={selected}
        accessibilityLabel={option.accessibilityLabel ?? option.label}
        onPress={() => {
          if (selected) return;
          if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
          onChange(option.value);
        }}
        onLayout={
          scrolls
            ? (event) => {
                const { x: left, width: tab } = event.nativeEvent.layout;
                setMeasured((current) => {
                  const known = current.key === fitKey ? current.frames : {};
                  if (known[at]?.x === left && known[at]?.width === tab) return current;
                  return { key: fitKey, frames: { ...known, [at]: { x: left, width: tab } } };
                });
              }
            : undefined
        }
        style={({ pressed }) => [scrolls ? styles.tabScrolling : styles.tab, pressed && !selected ? pressedStyle : null]}
      >
        <Text
          // Une nouvelle mesure (largeur, taille du texte, libellés) redonne ses lignes, même si rien n'a bougé à l'écran
          // (la première largeur connue, par exemple).
          key={fitKey}
          style={[styles.label, selected ? styles.labelActive : null]}
          numberOfLines={scrolls ? 1 : undefined}
          maxFontSizeMultiplier={labelCap}
          // Dans sa part de la largeur, un libellé qui passe sur deux lignes ne tient pas : la rangée défilera.
          onTextLayout={
            scrolls
              ? undefined
              : (event) => {
                  if (event.nativeEvent.lines.length > 1) setOverflowFor(fitKey);
                }
          }
        >
          {option.label}
        </Text>
        {option.badge ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {option.badge}
          </View>
        ) : null}
      </Pressable>
    );
  });
  const underline = placed ? (
    <Animated.View pointerEvents="none" style={[styles.underline, { width: underlineWidth, opacity, transform: [{ translateX: x }] }]} />
  ) : null;

  return (
    <View style={styles.row} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessibilityRole="tablist" accessibilityLabel={label} testID={testID}>
      {scrolls ? (
        // Une seule rangée, qui défile sur le côté seulement quand elle ne tient pas (jamais deux lignes).
        <ScrollView
          ref={scroller}
          horizontal
          showsHorizontalScrollIndicator={false}
          alwaysBounceHorizontal={false}
          // Le toucher de l'heure remonte la page, jamais cette rangée.
          scrollsToTop={false}
          style={styles.scroller}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {tabs}
          {underline}
        </ScrollView>
      ) : (
        <>
          {tabs}
          {underline}
        </>
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.filet },
  tab: { flex: 1, minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs, paddingVertical: space.xs },
  // La rangée qui défile : chaque onglet à la largeur de son libellé (jamais plus étroit), sur une seule ligne.
  tabScrolling: { flexGrow: 1, flexShrink: 0, minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: SCROLL_TAB_PADDING, paddingVertical: space.xs },
  scroller: { flex: 1 },
  scrollContent: { flexGrow: 1, flexDirection: "row" },
  label: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.medium, color: color.acier, textAlign: "center" },
  labelActive: { fontWeight: weight.semibold, color: color.encre },
  // Le trait de 2 pt, bouts arrondis, posé sur le filet ; il se déplace (translateX), sa largeur suit celle d'un onglet.
  underline: { position: "absolute", bottom: 0, left: UNDERLINE_INSET, height: 2, borderRadius: 1, backgroundColor: color.encre },
}));
