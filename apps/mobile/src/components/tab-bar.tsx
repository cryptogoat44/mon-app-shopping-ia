import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, useWindowDimensions, type GestureResponderEvent, type GestureResponderHandlers, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import type { BottomTabBarProps } from "expo-router/tabs";
import { color, getActiveScheme, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { isSlide, liftedAbove, slideTarget, tabIndexAt } from "@/lib/tab-bar-gesture";
import { FLOATING_BAR, barBottom, barFrame } from "@/lib/tab-bar-metrics";
import { BEND, PILL, PILL_FADE, PILL_GLIDE_FADE_MS, barSurface, bendShift, pillEdges, pillSprings, type PillEdges } from "@/lib/tab-bar-motion";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useReduceTransparency } from "@/lib/use-reduce-transparency";
import { PlusIcon } from "@/components/icons";
import { Pop } from "@/components/pop";

// Barre d'onglets maison (retours du build 2, point 8 : « comme sur
// Instagram… on peut laisser son doigt et ça glisse d'un onglet à un
// autre »). Mêmes cinq places, icônes, pastilles et « + » rond que la barre
// d'expo-router, lus dans les options des écrans ((tabs)/_layout.tsx).
// - Toucher un onglet : comme avant (l'événement tabPress part, le « + »
//   l'intercepte et ouvre la publication).
// - Poser le doigt et glisser de côté (TAP_SLOP points ou plus) : la
//   pastille suit le doigt, une légère vibration à chaque nouvel onglet
//   (iPhone seulement) ; lever le doigt ouvre l'onglet dessous.
//   Le glissé saute le « + » : il ne s'ouvre qu'au toucher.
// Seulement PanResponder et Animated de React Native (ni gesture-handler,
// ni reanimated, ni pager : aucun n'est initialisé dans l'app). Avec
// « Réduire les animations », la pastille passe d'un onglet à l'autre en un
// fondu, sans glisser. VoiceOver : chaque bouton garde le rôle d'avant (« bouton » sur
// iPhone, comme la barre d'expo-router, « onglet » ailleurs), son état et
// son libellé ; le double-toucher l'ouvre, le glissé n'est qu'un plus.
//
// Retours du build 3, point 5 (« quelque chose comme Instagram… légèrement
// transparent mais très très légèrement et pas collé aux bords de
// l'iPhone ») : une pilule qui flotte au-dessus du contenu, détachée des
// bords (mesures dans lib/tab-bar-metrics.ts), fond à 94 % (plein avec
// « Réduire la transparence »), icônes seules (le nom de l'onglet reste pour
// VoiceOver et pour la loupe d'iOS du grand texte), et une pastille
// discrète, toujours là, derrière l'onglet ouvert. Aucune vue pleine
// largeur : à côté de la pilule, c'est le contenu qui reçoit le toucher.
// Les listes des onglets gardent la place qu'il faut en bas (lib/use-tab-bar-space.ts).
//
// Build 11 (décision du fondateur du 14 décembre 2026, croquis validés « Barre
// en verre » clair et sombre, « Sous le pouce », « Transparence et mouvements
// réduits » ; logique pure dans lib/tab-bar-motion.ts) :
// - Sur un iPhone sous iOS 26, la pilule est en verre (GlassView
//   d'expo-glass-effect, au thème de l'app), avec un bord du haut 1 point plus
//   clair et le même filet ; le contenu défile dessous, flouté. Ailleurs (site,
//   Android, iOS plus ancien) et avec « Réduire la transparence » : le fond
//   d'aujourd'hui (94 %, plein avec ce réglage).
// - Sous le pouce, la barre se creuse un peu vers lui, avec une légère
//   vibration, et reprend sa forme quand le doigt se lève (les deux barres).
// - En changeant d'onglet, la pastille s'étire comme une goutte vers le nouvel
//   onglet puis s'y resserre (deux ressorts, environ 0,35 s).
// - « Réduire les animations » : ni pli ni étirement, un fondu.

// Icône 25 dans un cadre de 31 × 28 (mêmes mesures que la barre d'expo-router).
const ICON_SIZE = 25;
const useNativeDriver = Platform.OS !== "web";

// Le verre d'iOS 26, lu une fois : l'iPhone l'a ou ne l'a pas (iOS 26 et appli construite avec Xcode 26 ;
// isGlassEffectAPIAvailable écarte les premières bêtas d'iOS 26, où il plantait). Le site et Android n'en ont pas ;
// une erreur du module natif laisse le fond d'aujourd'hui.
function liquidGlassAvailable(): boolean {
  if (Platform.OS !== "ios") return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}
const LIQUID_GLASS = liquidGlassAvailable();

// Les bouts du verre : un demi-cercle exact, dans le filet. React Native ramène `radius.full` à la moitié de la hauteur ;
// rien ne dit que le verre natif le fasse, il reçoit donc le rayon juste. Le verre n'existe que sur l'iPhone : 60 de haut.
const GLASS_RADIUS = (FLOATING_BAR.height - 2 * StyleSheet.hairlineWidth) / 2;

type Measure = { x: number; y: number; width: number };

// Décision du fondateur du 16 décembre 2026 : le « + » ouvre un menu natif (components/plus-menu.tsx). `menuButtons` :
// les places dessinées par l'écran (un bouton à menu), à la place de leur bouton d'onglet, dans la même part de la
// barre ; elles restent hors du glissé (tapOnlyRoutes) et n'envoient pas tabPress (le menu s'ouvre au toucher).
export function TabBar({
  state,
  descriptors,
  navigation,
  insets,
  tapOnlyRoutes,
  menuButtons,
}: BottomTabBarProps & { tapOnlyRoutes: readonly string[]; menuButtons?: Readonly<Partial<Record<string, ReactNode>>> }) {
  const reduceMotion = useReduceMotion();
  const routes = state.routes;
  const count = routes.length;
  // Les places qui ne s'ouvrent qu'au toucher, jamais au glissé (le « + » de la publication).
  const tapOnly = new Set(routes.flatMap((route, index) => (tapOnlyRoutes.includes(route.name) ? [index] : [])));

  const rowRef = useRef<View>(null);
  const measure = useRef<Measure>({ x: 0, y: 0, width: 0 });
  const [rowWidth, setRowWidth] = useState(0);
  // La pastille : ses bords gauche et droit (comptés depuis le bord gauche de la rangée), et son opacité.
  const pillLead = useRef(new Animated.Value(0)).current;
  const pillTrail = useRef(new Animated.Value(0)).current;
  const pillOpacity = useRef(new Animated.Value(0)).current;
  // Où la pastille est posée (ou va, pendant les ressorts) : le bord qui part devant en dépend.
  const pillAt = useRef<PillEdges>({ lead: 0, trail: 0 });
  // La pastille a-t-elle déjà été posée une première fois (sans glisser depuis le bord) ?
  const pillPlaced = useRef(false);
  // Onglet sous le doigt pendant un glissé (null : pas de glissé en cours).
  const hovered = useRef<number | null>(null);
  // Site : le clic du navigateur arrive aussi après un glissé à la souris ;
  // jusqu'à cette heure, un appui sur un bouton est la fin d'un glissé et n'ouvre rien.
  const slidUntil = useRef(0);

  // Le PanResponder est créé une fois : il lit l'état du moment ici.
  const latest = useRef({ state, navigation, count, tapOnly, reduceMotion });
  latest.current = { state, navigation, count, tapOnly, reduceMotion };

  function remeasure() {
    rowRef.current?.measureInWindow((x, y, width) => {
      // Build 11 : la largeur reste celle de la mise en page (onRowLayout). Mesurée pendant que la barre est creusée
      // sous le pouce, elle paraîtrait un peu plus étroite et la pastille, qui se place dans la barre, se décalerait.
      if (width > 0) measure.current = { ...measure.current, x, y };
    });
  }

  function onRowLayout(event: LayoutChangeEvent) {
    const width = event.nativeEvent.layout.width;
    measure.current = { ...measure.current, width };
    setRowWidth(width);
    remeasure();
  }

  function openTab(index: number) {
    const { state: current, navigation: nav } = latest.current;
    const route = current.routes[index];
    if (!route) return;
    const focused = index === current.index;
    const event = nav.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) nav.navigate(route.name, route.params);
  }

  // Pose la pastille d'un coup, sans ressort, derrière la place `index`.
  function placePill(index: number) {
    const at = pillEdges(index, measure.current.width, latest.current.count);
    pillLead.setValue(at.lead);
    pillTrail.setValue(at.trail);
    pillAt.current = at;
  }

  function showPill(index: number) {
    const { count: n, tapOnly: skip, reduceMotion: still } = latest.current;
    const to = pillEdges(index, measure.current.width, n);
    // Sur le « + », la pastille s'efface : lever le doigt là n'ouvre rien.
    const opacity = skip.has(index) ? 0 : 1;
    const from = pillAt.current;
    if (still) {
      // « Réduire les animations » (croquis « Transparence et mouvements réduits ») : ni ressort ni étirement, la
      // pastille s'efface puis réapparaît sous le nouvel onglet. Déjà là : le fondu seul.
      if (from.lead === to.lead && from.trail === to.trail) {
        Animated.timing(pillOpacity, { toValue: opacity, duration: PILL_FADE.in, useNativeDriver }).start();
        return;
      }
      Animated.timing(pillOpacity, { toValue: 0, duration: PILL_FADE.out, useNativeDriver }).start(({ finished }) => {
        // Un autre onglet entre-temps : la pastille n'a pas bougé, le fondu suivant décide.
        if (!finished) return;
        pillLead.setValue(to.lead);
        pillTrail.setValue(to.trail);
        pillAt.current = to;
        Animated.timing(pillOpacity, { toValue: opacity, duration: PILL_FADE.in, useNativeDriver }).start();
      });
      return;
    }
    // La goutte (croquis « Sous le pouce ») : le bord du côté où elle va part devant (ressort ferme), l'autre suit
    // (ressort doux) ; elle s'étire vers le nouvel onglet puis s'y resserre.
    const springs = pillSprings(from, to);
    pillAt.current = to;
    Animated.parallel([
      Animated.spring(pillLead, { toValue: to.lead, ...springs.lead, useNativeDriver }),
      Animated.spring(pillTrail, { toValue: to.trail, ...springs.trail, useNativeDriver }),
      Animated.timing(pillOpacity, { toValue: opacity, duration: PILL_GLIDE_FADE_MS, useNativeDriver }),
    ]).start();
  }

  function follow(pageX: number) {
    const { count: n, tapOnly: skip } = latest.current;
    const index = tabIndexAt(pageX - measure.current.x, measure.current.width, n);
    if (index === hovered.current) return;
    const first = hovered.current === null;
    hovered.current = index;
    if (first) placePill(index);
    showPill(index);
    // Une légère vibration à chaque nouvel onglet (jamais sur le « + » ni sur le site).
    if (!first && !skip.has(index) && Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
  }

  function finish(open: boolean, releaseY?: number) {
    const index = hovered.current;
    hovered.current = null;
    slidUntil.current = Date.now() + 300;
    // Retours du build 3 : la pastille ne s'efface plus, elle revient derrière l'onglet ouvert
    // (puis suit le nouvel onglet s'il s'ouvre, voir plus bas).
    showPill(latest.current.state.index);
    if (!open || index === null) return;
    // Doigt levé bien au-dessus de la barre, dans le contenu : rien ne s'ouvre.
    if (releaseY !== undefined && liftedAbove(releaseY, measure.current.y)) return;
    const target = slideTarget(index, latest.current.tapOnly);
    if (target !== null && target !== latest.current.state.index) openTab(target);
  }

  const responder = useRef(
    PanResponder.create({
      // Un toucher reste aux boutons ; seul un déplacement de côté prend la main.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_event, gesture) => isSlide(gesture.dx, gesture.dy),
      onMoveShouldSetPanResponder: (_event, gesture) => isSlide(gesture.dx, gesture.dy),
      onPanResponderGrant: (_event, gesture) => {
        slidUntil.current = Number.MAX_SAFE_INTEGER;
        remeasure();
        follow(gesture.moveX || gesture.x0);
      },
      onPanResponderMove: (_event, gesture) => follow(gesture.moveX),
      onPanResponderRelease: (_event, gesture) => finish(true, gesture.moveY),
      onPanResponderTerminate: () => finish(false),
      onPanResponderTerminationRequest: () => false,
    })
  ).current;

  // La pastille permanente : derrière l'onglet ouvert, hors glissé. Posée d'un coup la
  // première fois, puis elle suit l'onglet ouvert (la goutte, ou un fondu avec « Réduire
  // les animations ») ; jamais sur le « + ».
  useEffect(() => {
    if (rowWidth <= 0 || hovered.current !== null) return;
    if (!pillPlaced.current) {
      pillPlaced.current = true;
      placePill(state.index);
      pillOpacity.setValue(tapOnly.has(state.index) ? 0 : 1);
      return;
    }
    showPill(state.index);
    // placePill, showPill et tapOnly sont relus à chaque rendu (latest) ; seuls l'onglet ouvert et la largeur comptent ici.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.index, rowWidth, count, pillLead, pillTrail, pillOpacity]);

  return (
    <FloatingBarShell insets={insets} rowRef={rowRef} onRowLayout={onRowLayout} rowHandlers={responder.panHandlers}>
      {rowWidth > 0 ? <TabBarPill lead={pillLead} trail={pillTrail} opacity={pillOpacity} /> : null}
      {routes.map((route, index) => {
        const menu = menuButtons?.[route.name];
        if (menu) return <Fragment key={route.key}>{menu}</Fragment>;
        const options = descriptors[route.key]?.options ?? {};
        const focused = index === state.index;
        const tint = String(focused ? (options.tabBarActiveTintColor ?? color.encre) : (options.tabBarInactiveTintColor ?? color.acier));
        // Plus de libellé affiché (icônes seules) : le nom de l'onglet sert à VoiceOver
        // (tabBarAccessibilityLabel) et à la loupe d'iOS du grand texte (appui long).
        const title = typeof options.tabBarLabel === "string" ? options.tabBarLabel : (options.title ?? route.name);
        return (
          <TabBarButton
            key={route.key}
            focused={focused}
            onPress={() => {
              if (Date.now() < slidUntil.current) return;
              openTab(index);
            }}
            onLongPress={() => navigation.emit({ type: "tabLongPress", target: route.key })}
            accessibilityLabel={options.tabBarAccessibilityLabel}
            title={title}
            testID={options.tabBarButtonTestID}
            icon={options.tabBarIcon?.({ focused, color: tint, size: ICON_SIZE })}
            badge={options.tabBarBadge !== undefined}
            badgeStyle={options.tabBarBadgeStyle as StyleProp<ViewStyle>}
          />
        );
      })}
    </FloatingBarShell>
  );
}

// ---- La partie purement visuelle de la barre ----
// Retours du build 4 (lot « résultats », barre du bas) : la même pilule est dessinée sur l'écran des résultats
// (components/result-tab-bar.tsx), qui n'est pas un onglet. Ces trois morceaux sont ceux de la barre des onglets,
// sortis tels quels : la pilule flottante et sa rangée, la pastille de l'onglet ouvert, un bouton d'onglet.

/** La pilule flottante (forme, fond ou verre, filet, place, pli sous le pouce) et sa rangée de boutons. `rowHandlers` :
 * le glissé entre onglets de la barre des onglets ; l'écran des résultats n'en donne pas (des touchers seulement). */
export function FloatingBarShell({
  insets,
  rowRef,
  onRowLayout,
  rowHandlers,
  children,
}: {
  /** Zones sûres de l'écran (bas ; côtés, iPhone couché). */
  insets: { bottom: number; left: number; right: number };
  rowRef?: RefObject<View | null>;
  onRowLayout?: (event: LayoutChangeEvent) => void;
  rowHandlers?: GestureResponderHandlers;
  children: ReactNode;
}) {
  const reduceTransparency = useReduceTransparency();
  const reduceMotion = useReduceMotion();
  const window = useWindowDimensions();
  const frame = barFrame(window.width, Math.max(insets.left, insets.right));
  // Le verre : iPhone sous iOS 26, sauf avec « Réduire la transparence » (alors la pilule pleine d'aujourd'hui).
  const glass = barSurface(LIQUID_GLASS, reduceTransparency) === "glass";

  // Sous le pouce (croquis « Sous le pouce ») : `bend` vaut 0 au repos et 1 la barre creusée ; `bendOffset` la fait
  // plier autour du pouce plutôt qu'autour de son centre (lib/tab-bar-motion.ts, bendShift).
  const bend = useRef(new Animated.Value(0)).current;
  const bendOffset = useRef(new Animated.Value(0)).current;
  const bendTransform = useMemo(
    () => [
      { translateX: Animated.multiply(bend, bendOffset) },
      { scaleX: bend.interpolate({ inputRange: [0, 1], outputRange: [1, BEND.scaleX] }) },
      { scaleY: bend.interpolate({ inputRange: [0, 1], outputRange: [1, BEND.scaleY] }) },
    ],
    [bend, bendOffset]
  );

  // Le pouce se pose : une légère vibration (jamais sur le site ; une erreur ne casse rien) et, sauf avec « Réduire
  // les animations », la barre se creuse un peu vers lui. Le glissé entre onglets et sa vibration restent à la
  // barre des onglets (PanResponder) : ces touchers-ci ne prennent la main à personne.
  function pressIn(event: GestureResponderEvent) {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (reduceMotion) return;
    bendOffset.setValue(bendShift(event.nativeEvent.pageX, frame));
    Animated.spring(bend, { toValue: 1, ...BEND.press, useNativeDriver }).start();
  }
  // Pendant un glissé, le creux suit le pouce.
  function pressMove(event: GestureResponderEvent) {
    if (!reduceMotion) bendOffset.setValue(bendShift(event.nativeEvent.pageX, frame));
  }
  // Le doigt se lève (ou le toucher s'interrompt) : la barre reprend sa forme, avec un ressort souple.
  function release() {
    if (reduceMotion) bend.setValue(0);
    else Animated.spring(bend, { toValue: 0, ...BEND.release, useNativeDriver }).start();
  }

  return (
    <Animated.View
      onTouchStart={pressIn}
      onTouchMove={pressMove}
      onTouchEnd={release}
      onTouchCancel={release}
      style={[
        styles.bar,
        glass ? styles.barGlass : null,
        reduceTransparency ? styles.barSolid : null,
        {
          bottom: barBottom(insets.bottom),
          height: Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height,
          left: frame.left,
          width: frame.width,
          transform: bendTransform,
        },
      ]}
    >
      {glass ? (
        <>
          {/* Le verre : il floute ce qui défile dessous. Au thème de l'app (réglage clair / sombre de l'app), jamais
              à celui du téléphone (« auto »). */}
          <GlassView pointerEvents="none" style={styles.glass} glassEffectStyle="regular" tintColor={color.barreVerre} colorScheme={getActiveScheme()} />
          {/* Le bord du haut, 1 point plus clair : la matière du verre. */}
          <View pointerEvents="none" style={styles.glassEdge} />
        </>
      ) : null}
      <View ref={rowRef} style={styles.row} onLayout={onRowLayout} accessibilityRole="tablist" {...rowHandlers}>
        {children}
      </View>
    </Animated.View>
  );
}

/** Pastille ronde, sans chiffre (Activité, partage qui attend le Spotter) ; couleur lue à l'affichage, selon le thème
 * en cours. Une seule pour les onglets ((tabs)/_layout.tsx) et la barre des résultats (components/result-tab-bar.tsx). */
export const tabBadgeDot = () => ({ minWidth: 9, maxHeight: 9, borderRadius: 5, backgroundColor: color.vert, top: 2 });

/** Le « + » de la barre du bas. Lot « couleurs et logo » : la seule touche de couleur de l'app, aux couleurs du logo
 * et la même dans les deux thèmes — disque vert anglais, cercle fin et « + » dorés. Retours du build 3 : disque de
 * 46 points (maquettes « Écrin »), centré dans la pilule. Un seul composant pour les onglets et la barre des résultats
 * (assemblage 5 : il était recopié). */
export function PublishDisk() {
  return (
    <View
      style={{
        width: 46,
        height: 46,
        borderRadius: radius.full,
        backgroundColor: color.vertAnglais,
        borderWidth: 1.5,
        borderColor: color.dorure,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <PlusIcon size={18} tint={color.dorure} />
    </View>
  );
}

/** La pastille discrète derrière l'onglet ouvert : ses bords gauche (`lead`) et droit (`trail`), comptés depuis le bord
 * gauche de la rangée (lib/tab-bar-motion.ts, pillEdges), la placent et l'étirent. Build 11 : trois morceaux de la
 * même couleur, un rond à chaque bout et un milieu qui s'allonge, pour que les bouts restent ronds quand elle s'étire
 * (une pastille étirée d'un bloc aurait des bouts ovales) ; étirée, elle s'amincit un peu. Rien que des déplacements
 * et des échelles : l'animation reste native. */
export function TabBarPill({ lead, trail, opacity }: { lead: Animated.Value | number; trail: Animated.Value | number; opacity: Animated.Value | number }) {
  const shape = useMemo(() => {
    const width = Animated.subtract(trail, lead);
    return {
      // Posés côte à côte au départ (rond, milieu, rond : 44 chacun), puis déplacés.
      leadCap: Animated.add(lead, 0),
      middle: Animated.add(Animated.multiply(Animated.add(lead, trail), 0.5), -1.5 * PILL.height),
      stretch: width.interpolate({ inputRange: [PILL.height, 2 * PILL.height], outputRange: [0, 1], extrapolateLeft: "clamp" }),
      trailCap: Animated.add(trail, -3 * PILL.height),
      thin: width.interpolate({ inputRange: [PILL.width, 2 * PILL.width], outputRange: [1, PILL.stretchedHeight / PILL.height], extrapolate: "clamp" }),
    };
  }, [lead, trail]);
  return (
    <Animated.View pointerEvents="none" style={[styles.pillTrack, { opacity, transform: [{ scaleY: shape.thin }] }]}>
      <Animated.View style={[styles.pillCap, { transform: [{ translateX: shape.leadCap }] }]} />
      <Animated.View style={[styles.pillMiddle, { transform: [{ translateX: shape.middle }, { scaleX: shape.stretch }] }]} />
      <Animated.View style={[styles.pillCap, { transform: [{ translateX: shape.trailCap }] }]} />
    </Animated.View>
  );
}

/** Un bouton d'onglet : icône seule (et sa pastille ronde), rôle « bouton » sur iPhone et « onglet » ailleurs,
 * état choisi, libellé VoiceOver, nom pour la loupe d'iOS du grand texte. `badge` : la pastille est due. */
export function TabBarButton({
  focused,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
  title,
  testID,
  icon,
  badge,
  badgeStyle,
}: {
  focused: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  title: string;
  testID?: string;
  icon: ReactNode;
  badge: boolean;
  badgeStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      style={styles.item}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={Platform.OS === "ios" ? "button" : "tab"}
      accessibilityState={{ selected: focused }}
      aria-selected={focused}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityLargeContentTitle={title}
      accessibilityShowsLargeContentViewer
      testID={testID}
    >
      <View style={styles.icon}>
        {icon}
        {/* Pastille ronde, sans chiffre (Spotter qui attend un partage, Activité, Profil). Analyse « expérience » (n° 23) :
            elle paraît avec un petit ressort (components/pop.tsx ; rien sous « Réduire les animations »). */}
        {badge ? <Pop active atMount from={0.4} style={[styles.badge, badgeStyle]} /> : null}
      </View>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // La pilule : position absolue (left, width, bottom et hauteur calculés au rendu), bouts
  // entièrement arrondis, filet fin tout autour, fond très légèrement translucide (jeton `barre`).
  // Ombre douce en clair seulement (en sombre elle ne se verrait pas : le filet suffit). Rien
  // n'est coupé au bord (iOS couperait aussi l'ombre) : la pastille reste à l'intérieur.
  bar: {
    position: "absolute",
    flexDirection: "row",
    paddingHorizontal: 6,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    backgroundColor: color.barre,
    ...(getActiveScheme() === "light"
      ? { shadowColor: color.encre, shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 }
      : null),
  },
  // Build 11, le verre (iPhone sous iOS 26) : plus de fond, le verre prélève ce qui est derrière lui et un fond le
  // couvrirait ; plus l'ombre calculée sur l'image de la barre, mais une ombre douce tracée d'après sa forme, en clair
  // comme en sombre (croquis « Barre en verre »). Le filet reste.
  barGlass: { backgroundColor: "transparent", shadowOpacity: 0, boxShadow: [{ offsetX: 0, offsetY: 10, blurRadius: 30, color: color.barreOmbre }] },
  // « Réduire la transparence » (iPhone) : la pilule devient pleine.
  barSolid: { backgroundColor: color.surface },
  // Le verre remplit la pilule à l'intérieur du filet, sous la rangée (hors du flux : la rangée garde sa place).
  glass: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: GLASS_RADIUS },
  // Le bord du haut 1 point plus clair : une ombre intérieure claire décalée d'un point, sans flou, qui suit les bouts ronds.
  glassEdge: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderRadius: radius.full,
    boxShadow: [{ inset: true, offsetX: 0, offsetY: 1, blurRadius: 0, color: color.barreReflet }],
  },
  row: { flex: 1, flexDirection: "row" },
  // Toute la hauteur de la pilule (60) et au moins 57 de large : bien plus que 44 × 44.
  item: { flex: 1, alignItems: "center", justifyContent: "center" },
  // Au moins 31 × 28 ; le disque du « + » (46) y tient sans être coupé.
  icon: { minWidth: 31, minHeight: 28, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", end: -3, top: -3, width: 9, height: 9, borderRadius: radius.full },
  // La pastille de l'onglet ouvert (56 × 44 au repos, maquettes « Écrin » ; lib/tab-bar-motion.ts, PILL) : toujours là
  // hors glissé, elle suit le doigt pendant le glissé. Couleur du filet, pleine : discrète dans les deux thèmes, et les
  // morceaux qui se chevauchent ne se voient pas (une couleur translucide foncerait les chevauchements).
  pillTrack: { position: "absolute", top: 0, bottom: 0, left: 0, flexDirection: "row", alignItems: "center" },
  pillCap: { width: PILL.height, height: PILL.height, borderRadius: radius.full, backgroundColor: color.filet },
  pillMiddle: { width: PILL.height, height: PILL.height, backgroundColor: color.filet },
}));
