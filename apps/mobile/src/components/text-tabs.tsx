import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, PixelRatio, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { LARGE_TITLE_MAX_SCALE, RootTitlesRoom } from "@/components/screen-header";
import { textWidthEm } from "@/lib/letter-widths";
import { TAB_ROLE } from "@/lib/accessibility";
import { asOneWord, smallestCap, titlesMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { REDUCED_FADE_MS, TAB_SLIDE_MS, easing } from "@/theme/motion";
import { pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LES onglets de l'app (version 6) : le Profil, celui d'un ami, Enregistrements, Messages, la modération, et les deux
// titres du Fil. Un seul composant :
// - des mots de 15 serrés à gauche, 24 entre eux (20 ou 16 sur un iPhone étroit), 44 de haut ; l'onglet ouvert à
//   l'encre, en demi-gras, les autres en gris. La largeur du demi-gras est réservée (une copie invisible du mot) : changer d'onglet ne déplace rien ;
// - un trait de 1,5 sous le mot ouvert (et son nombre), qui glisse jusqu'au nouveau mot (pilote natif) ; « Réduire les
//   animations » : il paraît sous le nouveau mot en fondu ;
// - un nombre facultatif après le mot (`count`), en 13 gris ; une marque facultative (`badge`), cachée à VoiceOver :
//   le nom lu de l'onglet (`accessibilityLabel`) la dit ;
// - une seule rangée, qui défile sur le côté seulement quand elle ne tient pas (jamais un mot coupé, jamais un onglet
//   seul sur une deuxième ligne, où il se lirait comme un titre) ; l'onglet ouvert est amené à l'écran ;
// - `variant="titles"` : les deux titres du Fil, en police éditoriale de 20, sans trait ; le titre ouvert est lu comme le
//   titre de l'écran, l'autre comme un onglet ;
// - VoiceOver : une rangée d'onglets (« tablist »), chaque onglet un « tab » avec son état ; le petit toucher de la
//   barre du bas (R17), jamais sur l'onglet déjà ouvert.

const useNativeDriver = Platform.OS !== "web";
/** La moitié du vide entre deux mots : chaque onglet la prend de chaque côté, sa zone de toucher aussi. */
const HALF_GAP = { tabs: space.cell, titles: 10 } as const;
/** Un iPhone étroit : 20, puis 16 entre deux mots, tant que la rangée tient ainsi entre les marges. */
const TIGHTER_HALF_GAPS = [10, space.sm] as const;
/** Les deux titres du Fil sur un iPhone étroit : 16 entre eux, ils tiennent à côté de la loupe et du « + ». */
const TITLES_NARROW_BELOW = 375;
/** Le trait mesure 100 points ; `scaleX` le met à la largeur du mot (le pilote natif n'anime pas une largeur). */
const UNDERLINE_BASE = 100;
/** 1,5 pt, arrondi au pixel de l'écran : le trait est net sur toute sa hauteur. Le site ramènerait 1,5 à 1 : 2. */
const UNDERLINE_HEIGHT = Platform.OS === "web" ? 2 : PixelRatio.roundToNearestPixel(1.5);

/** La place d'une marque avant sa mesure : le point des nouveautés et son écart. */
const BADGE_ROOM = 10;
/** La largeur d'un onglet avant sa mesure (points) : le mot, son nombre, sa marque. Sans supplément pour le demi-gras : la
 * police du téléphone est plus étroite que celle qui a été mesurée. */
function estimatedWidth(option: TextTabOption<string>, scale: number): number {
  const count = option.count === undefined ? 0 : space.xs + textWidthEm(String(option.count)) * font.caption * scale;
  return textWidthEm(option.label) * font.secondary * scale + count + (option.badge ? BADGE_ROOM : 0);
}

type Line = { x: number; width: number };

/** Ce qu'une rangée a laissé derrière elle, par son nom : les largeurs de ses onglets et la place de son trait. Le Profil
 * redessine son en-tête, onglets compris, dans la liste de l'onglet choisi : la rangée qui paraît part de là où était
 * l'ancienne, et le trait glisse quand même. */
const remembered = new Map<string, { widths: Record<string, number>; line: Line }>();

export interface TextTabOption<V extends string> {
  value: V;
  label: string;
  /** Le nombre écrit après le mot (« Lifestyle 6 ») ; `variant="tabs"` seulement. */
  count?: number | string;
  /** Le nom lu par VoiceOver, quand le mot et son nombre ne suffisent pas. */
  accessibilityLabel?: string;
  /** Une petite marque après le mot (le point des nouveautés), cachée à VoiceOver. */
  badge?: ReactNode;
}

export interface TextTabsProps<V extends string> {
  /** Le nom de la rangée pour VoiceOver (« Sections du profil »). */
  label: string;
  options: readonly TextTabOption<V>[];
  value: V;
  onChange: (value: V) => void;
  /** « tabs » : les onglets d'une page ; « titles » : les deux titres du Fil. */
  variant?: "tabs" | "titles";
  /** La distance du bord de la rangée au premier mot : la marge de l'écran quand la rangée va d'un bord à l'autre (par
   * défaut), 0 quand son parent a déjà ses marges. */
  gutter?: number;
  /** Un nom, seulement pour une rangée redessinée à chaque changement d'onglet (son propre profil) : le trait part de
   * l'ancien onglet. Sans lui, aucun souvenir (une rangée qui reste en place glisse d'elle-même). */
  memory?: string | null;
  testID?: string;
  /** Placement seulement (marges). */
  style?: StyleProp<ViewStyle>;
}

export function TextTabs<V extends string>({ label, options, value, onChange, variant = "tabs", gutter = space.page, memory = null, testID, style }: TextTabsProps<V>) {
  const reduceMotion = useReduceMotion();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const titles = variant === "titles";
  // Les largeurs mesurées, sans le vide autour du mot : la place d'un onglet est la somme de celles d'avant (sur le site,
  // un onglet poussé par un autre, qui arrive ou dont le nombre change, n'est pas mesuré de nouveau).
  const [widths, setWidths] = useState<Record<string, number>>(() => (memory === null ? undefined : remembered.get(memory)?.widths) ?? {});
  const [viewport, setViewport] = useState(0);
  const scroller = useRef<ScrollView>(null);
  // Un mot ne grandit que tant qu'il tient sur l'écran (tous à la même taille). Les titres du Fil ne grandissent que tant
  // qu'ils tiennent TOUS LES DEUX à côté de la loupe et du « + » (la place dite par la barre, TabRootHeader).
  const room = useContext(RootTitlesRoom) ?? windowWidth - 2 * space.page;
  const measured = options.every((option) => widths[option.value] !== undefined);
  const wordsCap = smallestCap(...options.map((option) => wordSafeMaxScale(asOneWord(option.label), font.secondary, windowWidth - 2 * space.page)));
  // Le plus grand vide avec lequel la rangée tient entre les marges ; aucun (grand texte) : le vide habituel, et elle défile.
  // Avant la mesure, des largeurs estimées : la rangée s'ouvre avec son vrai vide, elle ne se resserre pas sous les yeux.
  const words = options.reduce((total, option) => total + (widths[option.value] ?? estimatedWidth(option, Math.min(fontScale, wordsCap))), 0);
  const fitting = [HALF_GAP.tabs, ...TIGHTER_HALF_GAPS].find((one) => words + 2 * one * (options.length - 1) <= room);
  const half = titles ? (windowWidth < TITLES_NARROW_BELOW ? space.sm : HALF_GAP.titles) : (fitting ?? HALF_GAP.tabs);
  const labelCap = titles ? titlesMaxScale(options.map((option) => option.label), room, 2 * half, LARGE_TITLE_MAX_SCALE) : wordsCap;

  const start = Math.max(0, gutter - half);
  const index = options.findIndex((option) => option.value === value);
  const placed = measured && index >= 0;
  const sum = (tabs: readonly TextTabOption<V>[]) => tabs.reduce((total, option) => total + Math.max(size.touchTarget, (widths[option.value] ?? 0) + 2 * half), start);
  const lineX = placed ? sum(options.slice(0, index)) + half : 0;
  const lineWidth = placed ? Math.max(0, widths[value] ?? 0) : 0;
  const [x] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  // L'onglet sous lequel le trait a été posé (null : pas encore posé).
  const under = useRef<string | null>(null);

  useEffect(() => {
    if (!placed) return;
    const line = { x: lineX, width: lineWidth };
    const before = memory === null ? undefined : remembered.get(memory)?.line;
    if (memory !== null) remembered.set(memory, { widths, line });
    const first = under.current === null;
    const moved = first ? before !== undefined && before.x !== lineX : under.current !== value;
    under.current = value;
    const toScale = lineWidth / UNDERLINE_BASE;
    if (!moved || reduceMotion) {
      // Même onglet (le texte ou la largeur de l'écran a changé) : le trait suit d'un coup.
      x.setValue(lineX);
      scale.setValue(toScale);
      if (!moved) return;
      opacity.setValue(0);
      Animated.timing(opacity, { toValue: 1, duration: REDUCED_FADE_MS, easing: easing.standard, useNativeDriver }).start();
      return;
    }
    if (first && before) {
      x.setValue(before.x);
      scale.setValue(before.width / UNDERLINE_BASE);
    }
    const slide = { duration: TAB_SLIDE_MS, easing: easing.standard, useNativeDriver };
    Animated.parallel([Animated.timing(x, { toValue: lineX, ...slide }), Animated.timing(scale, { toValue: toScale, ...slide })]).start();
  }, [placed, lineX, lineWidth, value, memory, widths, reduceMotion, x, scale, opacity]);

  // La rangée plus large que l'écran : l'onglet ouvert vient au milieu. Le demi-vide après le dernier mot ne compte pas.
  const overflow = viewport > 0 && measured ? sum(options) - half + gutter - viewport : 0;
  const scrollTarget = placed && overflow > 1 ? Math.round(Math.max(0, Math.min(overflow, lineX + lineWidth / 2 - viewport / 2))) : null;
  // À l'ouverture, la rangée est déjà à sa place ; elle ne glisse que pour un changement d'onglet.
  const scrollPlaced = useRef(false);
  useEffect(() => {
    if (scrollTarget === null) return;
    scroller.current?.scrollTo({ x: scrollTarget, animated: scrollPlaced.current && !reduceMotion });
    scrollPlaced.current = true;
  }, [scrollTarget, reduceMotion]);

  return (
    <View
      style={[styles.row, titles ? styles.rowTitles : null, { marginHorizontal: Math.min(0, gutter - half) }, style]}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      testID={testID}
    >
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        alwaysBounceHorizontal={false}
        // Le toucher de l'heure remonte la page, jamais cette rangée.
        scrollsToTop={false}
        // Clavier ouvert (une recherche en cours) : le premier toucher change d'onglet, il ne ferme pas seulement le clavier.
        keyboardShouldPersistTaps="handled"
        style={styles.scroller}
        contentContainerStyle={{ paddingHorizontal: start }}
        onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
      >
        {options.map((option) => {
          const selected = option.value === value;
          // Le titre ouvert du Fil est le titre de l'écran : VoiceOver le lit comme tel (« en-tête, sélectionné »).
          const heading = titles && selected;
          return (
            <Pressable
              key={option.value}
              accessibilityRole={heading ? "header" : TAB_ROLE}
              accessibilityState={{ selected }}
              aria-selected={heading ? undefined : selected}
              accessibilityLabel={option.accessibilityLabel ?? (option.count === undefined ? option.label : `${option.label}, ${option.count}`)}
              onPress={() => {
                if (selected) return;
                if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
                onChange(option.value);
              }}
              style={({ pressed }) => [styles.tab, titles ? styles.tabTitles : null, { paddingHorizontal: half }, pressed && !selected ? pressedStyle : null]}
            >
              <View
                style={styles.inside}
                onLayout={(event) => {
                  const { width } = event.nativeEvent.layout;
                  setWidths((known) => (known[option.value] === width ? known : { ...known, [option.value]: width }));
                }}
              >
                {titles ? (
                  <Text style={[styles.title, selected ? styles.active : null]} numberOfLines={1} maxFontSizeMultiplier={labelCap}>
                    {option.label}
                  </Text>
                ) : (
                  // Le mot et son nombre, plus petit, sur la même ligne d'écriture.
                  <View style={styles.words}>
                    <View>
                      <Text style={[styles.label, styles.over, selected ? [styles.labelBold, styles.active] : null]} numberOfLines={1} maxFontSizeMultiplier={labelCap}>
                        {option.label}
                      </Text>
                      {/* La place du demi-gras, toujours prise : rien ne bouge quand l'onglet s'ouvre. */}
                      <Text style={[styles.label, styles.labelBold, styles.reserve]} numberOfLines={1} maxFontSizeMultiplier={labelCap} aria-hidden importantForAccessibility="no">
                        {option.label}
                      </Text>
                    </View>
                    {option.count === undefined ? null : (
                      <Text style={styles.count} numberOfLines={1} maxFontSizeMultiplier={labelCap}>
                        {option.count}
                      </Text>
                    )}
                  </View>
                )}
                {option.badge ? (
                  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {option.badge}
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
        {titles || !placed ? null : <Animated.View pointerEvents="none" style={[styles.underline, { opacity, transform: [{ translateX: x }, { scaleX: scale }] }]} />}
      </ScrollView>
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { minHeight: size.touchTarget },
  // Les titres du Fil partagent leur ligne avec la loupe et le « + » : ils cèdent la place et défilent.
  rowTitles: { flexShrink: 1, minWidth: 0 },
  scroller: { flexGrow: 0 },
  tab: { minHeight: size.touchTarget, minWidth: size.touchTarget, flexDirection: "row", alignItems: "center", paddingVertical: 10 },
  // Le mot, son nombre et sa marque : ce que la rangée mesure.
  inside: { flexDirection: "row", alignItems: "center", gap: space.xs },
  // Une ligne de 30 dans la barre de 44 : à la même hauteur que le titre des autres onglets.
  tabTitles: { paddingVertical: (size.touchTarget - serifLineHeight.part) / 2 },
  label: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  labelBold: { fontWeight: weight.semibold },
  active: { color: color.encre },
  reserve: { opacity: 0 },
  over: { position: "absolute", left: 0, top: 0, zIndex: 1 },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.part, lineHeight: serifLineHeight.part, color: color.acier },
  words: { flexDirection: "row", alignItems: "baseline", gap: space.xs },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"] },
  underline: { position: "absolute", left: 0, bottom: 4, width: UNDERLINE_BASE, height: UNDERLINE_HEIGHT, transformOrigin: "left center", backgroundColor: color.signeMot },
}));
