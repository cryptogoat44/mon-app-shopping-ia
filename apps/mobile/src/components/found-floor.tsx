import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { t } from "@/i18n";
import { moveAccessibilityFocus } from "@/lib/accessibility";
import { foldLocked, pulledUp, tabThumbs } from "@/lib/found-floor";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { ArrowUpIcon, ChevronIcon } from "@/components/icons";
import { Rise } from "@/components/rise";
import { SpotImage } from "@/components/spot-image";
import { FoundList, type FoundPieces } from "@/components/video-products";
import { easing, floors, water } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";

// Sous le lecteur, les pièces déjà repérées (idée du fondateur, validée le 26 décembre 2026 : « un petit onglet en bas à droite […]
// que la personne ne puisse pas descendre sans cliquer ce bouton », « que ça nous envoie en dessous, délicatement, pour qu'on
// puisse regarder librement, avec la possibilité de remonter directement tout en haut »). Deux étages de la hauteur de l'écran :
// - le lecteur, qui ne bouge plus sous le doigt (tant que tout tient à l'écran : sinon il défile comme avant) ;
// - dessous, les pièces, dans leur propre page : elle défile librement et n'emmène jamais le lecteur.
// L'onglet, à droite de l'attribution, loin des commandes de la vidéo, fait glisser d'un étage à l'autre ; « Remonter », ou tirer
// la page du dessous vers le bas, ramène en haut. Aucune pièce : aucun onglet. Le lecteur lui-même n'est ni touché ni arrêté.

const useNativeDriver = Platform.OS !== "web";
const MAX_SCALE = 1.4;
/** Dans la ligne de 44 pt, l'onglet garde sa hauteur : ses deux lignes grandissent un peu moins que le reste. */
const TAB_MAX_SCALE = 1.2;

/** Où l'on est, et ce qu'il faut pour savoir si le haut tient à l'écran. `below` : il y a des pièces ; `moment` : change quand ce
 * lecteur est rouvert à un autre moment (« Une autre pièce de cette vidéo ») : il se montre aussitôt. */
export function useFloors(below: boolean, circled: boolean, moment: string | undefined) {
  const screenReader = useScreenReader();
  const [slide] = useState(() => new Animated.Value(0));
  const [floor, setFloor] = useState<"player" | "pieces">("player");
  const [height, setHeight] = useState(0);
  const [fold, setFold] = useState(0);
  const [atTop, setAtTop] = useState(true);
  const title = useRef<View>(null);
  const list = useRef<ScrollView>(null);

  const go = (to: "player" | "pieces", glide = true) => {
    setFloor(to);
    const end = to === "pieces" ? 1 : 0;
    const arrived = () => {
      if (to === "pieces") moveAccessibilityFocus(title);
      // Remonté : la page du dessous se rouvrira à son début.
      else list.current?.scrollTo({ y: 0, animated: false });
    };
    if (!glide || reduceMotionNow()) {
      slide.setValue(end);
      return arrived();
    }
    Animated.timing(slide, { toValue: end, duration: floors.glide, easing: easing.loop, useNativeDriver }).start(({ finished }) => finished && arrived());
  };
  // Plus rien dessous : on ne reste pas devant une page vide.
  const lost = floor === "pieces" && !below;
  useEffect(() => {
    if (lost) go("player", false);
  }, [lost]);
  const shownMoment = useRef(moment);
  useEffect(() => {
    if (shownMoment.current !== moment) go("player", false);
    shownMoment.current = moment;
  }, [moment]);

  return {
    floor,
    height,
    slide,
    title,
    list,
    /** Le lecteur ne défile plus : tout tient, il est à sa place, rien n'est entouré. VoiceOver garde le défilement. */
    locked: foldLocked({ height, fold, atTop, circled, screenReader }),
    /** Ce qui reste libre sous l'attribution. */
    room: height > 0 && fold > 0 ? height - fold : 0,
    goDown: () => go("pieces"),
    goUp: () => go("player"),
    /** Le lecteur, tout de suite, sans glisser (revenu par « Une autre pièce de cette vidéo »). */
    show: () => go("player", false),
    onLayout: (event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height),
    onFoldLayout: (event: LayoutChangeEvent) => setFold(event.nativeEvent.layout.y + event.nativeEvent.layout.height),
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => setAtTop(event.nativeEvent.contentOffset.y <= 0.5),
  };
}

export type Floors = ReturnType<typeof useFloors>;

/** Les deux étages. `children` : celui du lecteur. */
export function FloorStack({ floors: at, found, onOpenOwn, children }: { floors: Floors; found: FoundPieces | null; onOpenOwn: (searchId: string) => void; children: ReactNode }) {
  const { height, slide } = at;
  const below = at.floor === "pieces";
  // Les pièces ne sont montées qu'à la première descente, puis restent : elles ne montent à leur place qu'une fois.
  const [visited, setVisited] = useState(false);
  if (below && !visited) setVisited(true);
  const move = { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }] };
  return (
    <View style={styles.stack} onLayout={at.onLayout}>
      <Animated.View style={[StyleSheet.absoluteFill, move]} pointerEvents={below ? "none" : "auto"} accessibilityElementsHidden={below} importantForAccessibility={below ? "no-hide-descendants" : "auto"}>
        {children}
      </Animated.View>
      {found && visited && height > 0 ? (
        <Animated.View
          style={[styles.floor, { top: height, height }, move]}
          pointerEvents={below ? "auto" : "none"}
          accessibilityElementsHidden={!below}
          importantForAccessibility={below ? "auto" : "no-hide-descendants"}
          testID="pieces-reperees"
        >
          <ScrollView
            ref={at.list}
            contentContainerStyle={styles.content}
            onScrollEndDrag={(event) => pulledUp(event.nativeEvent.contentOffset.y) && at.goUp()}
            alwaysBounceVertical
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
          >
            <View ref={at.title} accessible accessibilityRole="header" accessibilityLabel={`${t.videoLink.hereTitle(found.thumbs.length)}, ${found.lead}`}>
              <Text style={styles.title}>{t.videoLink.hereTitle(found.thumbs.length)}</Text>
              <Text style={styles.lead}>{found.lead}</Text>
            </View>
            <FoundList found={found} onOpenOwn={onOpenOwn} rise={floors.tiles} />
          </ScrollView>
          {/* Posé sur un fond plein : touché, il pâlit sans laisser voir les pièces au travers. */}
          <View style={styles.upPlace}>
            <Pressable onPress={at.goUp} style={withPressed(styles.up)} accessibilityRole="button" accessibilityHint={t.videoLink.backUpHint} testID="remonter">
              <ArrowUpIcon size={17} tint={color.encre} />
              <Text style={styles.upLabel} maxFontSizeMultiplier={MAX_SCALE}>
                {t.videoLink.backUp}
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** L'onglet : deux vignettes, « 9 pièces » sur « déjà trouvées », la flèche vers le bas (retour du fondateur sur le build 14 : « il
 * faudrait que les gens comprennent ce que cela signifie » ; croquis validé le 27 décembre 2026). Il paraît une fois, doucement
 * (`arriving`). `wrapped` : très grand texte, il est seul sur sa ligne. `atEdge` : sa ligne finit près du bord de l'écran (iPhone
 * sans barre d'accueil) ; un peu moins haut, il s'en détache. */
export function FoundTab({ found, arriving, wrapped, atEdge, onPress }: { found: FoundPieces; arriving: boolean; wrapped: boolean; atEdge: boolean; onPress: () => void }) {
  const screen = useWindowDimensions();
  const count = found.thumbs.length;
  const thumbs = found.thumbs.slice(0, tabThumbs(screen, wrapped));
  const low = atEdge && !wrapped;
  const cap = wrapped ? MAX_SCALE : low ? TAB_LOW_MAX_SCALE : TAB_MAX_SCALE;
  return (
    <Rise active={arriving} style={low ? styles.tabPlaceLow : styles.tabPlace}>
      <Pressable onPress={onPress} hitSlop={low ? LOW_HIT_SLOP : undefined} style={withPressed(low ? [styles.tab, styles.tabLow] : styles.tab)} accessibilityRole="button" accessibilityLabel={t.videoLink.peekLabel(count, found.lead)} accessibilityHint={t.videoLink.tabHint} testID="onglet-pieces">
        <View style={styles.thumbs} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {thumbs.map((thumb, index) => (
            <Rise key={thumb.key} active={arriving} order={index} delay={water.step} shift={space.sm} style={[styles.thumb, index > 0 ? styles.thumbOverlap : null, { zIndex: thumbs.length - index }]}>
              <SpotImage fallbackUri={thumb.uri} style={styles.fill} fit="cover" size="small" />
            </Rise>
          ))}
        </View>
        <View style={styles.words}>
          <Text style={styles.count} maxFontSizeMultiplier={cap} numberOfLines={1}>
            {t.videoLink.tabCount(count)}
          </Text>
          <Text style={styles.already} maxFontSizeMultiplier={cap} numberOfLines={1}>
            {t.videoLink.tabFound(count)}
          </Text>
        </View>
        <ChevronIcon direction="down" size={15} tint={color.acier} />
      </Pressable>
    </Rise>
  );
}

const TAB_HEIGHT = 46;
/** Près du bord de l'écran : 40, et toujours 44 sous le doigt, vers le bas (au-dessus, c'est « Lecture »). */
const TAB_LOW_HEIGHT = 40;
/** Là, ses mots grandissent jusqu'où ils y tiennent encore. */
const TAB_LOW_MAX_SCALE = 1.1;
const LOW_HIT_SLOP = { bottom: 4 };
const THUMB = 26;

const styles = themedStyles(() => ({
  stack: { flex: 1, overflow: "hidden" },
  floor: { position: "absolute", left: 0, right: 0, backgroundColor: color.porcelaine },
  // La place de « Remonter » sous la dernière pièce : il n'en cache jamais une.
  content: { paddingHorizontal: space.md, paddingTop: space.lg, paddingBottom: space.lg + size.touchTarget + space.lg, gap: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  lead: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  upPlace: { position: "absolute", right: space.md, bottom: space.lg, borderRadius: size.touchTarget / 2, borderCurve: "continuous", backgroundColor: color.porcelaine },
  up: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingLeft: 13,
    paddingRight: 18,
    borderRadius: size.touchTarget / 2,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
  },
  upLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // Deux points de plus que la ligne (44) : il déborde d'un point en haut et en bas, rien ne bouge autour.
  tabPlace: { marginLeft: "auto", flexShrink: 0, marginVertical: (size.touchTarget - TAB_HEIGHT) / 2 },
  tabPlaceLow: { marginLeft: "auto", flexShrink: 0 },
  tabLow: { minHeight: TAB_LOW_HEIGHT },
  tab: {
    minHeight: TAB_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 9,
    paddingRight: 13,
    borderRadius: TAB_HEIGHT / 2,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
  },
  words: { marginLeft: space.sm, marginRight: 5 },
  thumbs: { flexDirection: "row" },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe, borderWidth: 1.5, borderColor: color.surface },
  thumbOverlap: { marginLeft: -11 },
  fill: { width: "100%", height: "100%" },
  count: { fontSize: font.secondary, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  already: { fontSize: font.label, lineHeight: lineHeight.label, color: color.acier },
}));
