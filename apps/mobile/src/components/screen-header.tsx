import { createContext, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type TextStyle } from "react-native";
import { t } from "@/i18n";
import { ActionMenu } from "@/components/action-menu";
import { ChevronIcon, iconEdge, type EdgedIcon } from "@/components/icons";
import { useOnWater } from "@/lib/on-water";
import type { MenuAction } from "@/lib/native-menus";
import { contentWidth, TITLES_BELOW_FROM, wordSafeMaxScale } from "@/lib/text-fit";
import { duration, easing } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les barres du haut de toute l'app (charte d'homogénéité, règles R11, R18, R19 et R32 ; version 6). 44 pt sous l'heure,
// des icônes nues de 24 (jamais de rond ni de capsule derrière), 16 pt de marge :
// - TabRootHeader : la racine d'un onglet (Spotter, Fil, Messages, Activité, Profil) : le grand titre en police
//   éditoriale à gauche (ou les deux titres du Fil), et à droite ce que l'écran y pose (le crayon de Messages) ;
// - PushedHeader : un écran ouvert : « ‹ » (44 pt sous le doigt, nommé « Retour » pour VoiceOver), le titre en 17
//   demi-gras, toujours au milieu de l'écran, à droite une action ou rien. `titleMenu` : le titre porte « ⌄ » et ouvre un
//   menu (Résultat : l'ordre et les filtres), l'état du menu écrit dessous en 13 ;
// - HeaderButton : une action de barre, icône nue ou mot (« Modifier », « Fermer »), 44 pt sous le doigt ;
// - ScreenTitle : le grand titre posé dans le contenu d'un écran.
// - Un filet fin sous la barre SEULEMENT quand la page passe dessous (R32) : `useScrolledUnder` sur la liste. Rien ne se
//   redessine en défilant : le filet est une vue posée sur la place qui lui est gardée, son opacité une valeur animée.
// Le geste de retour (bord gauche) est celui de la pile (R6) ; rien ici ne le coupe.
// Site (revue « site web » du 16 décembre 2026) : `maxWidth` aligne la barre d'un écran poussé sur la colonne de son
// contenu (connexion, inscription, documents, aide) : sur un ordinateur, « ‹ » tombe au-dessus du texte, plus au bord
// de la fenêtre, à 400 px de la colonne. Sur l'iPhone, plus étroit que la colonne, rien ne change.

const useNativeDriver = Platform.OS !== "web";

/** Les icônes des barres (version 6). */
export const HEADER_ICON_SIZE = 24;
/** La hauteur d'une barre du haut, sans son filet ; le texte agrandi la fait grandir. */
export const HEADER_HEIGHT = size.touchTarget;
/** Le trait de « ‹ » commence à 8 pt du bord de son dessin de 24 : posé à 8, il tombe sur la marge de 16. */
const BACK_ICON_LEFT = space.page - 8;
/** Ce qui remplace le titre commence après « ‹ ». */
const OVER_LEFT = BACK_ICON_LEFT + HEADER_ICON_SIZE + space.sm;
/** Les icônes de droite, au milieu de leur zone de 44, tombent sur la marge de 16 quand la barre s'arrête à 8. */
const BAR_RIGHT = space.sm;

// Très grand texte (recette du build 12 dans le simulateur, point 51, 17 décembre 2026 : aux tailles d'accessibilité
// d'iOS, le titre de Spotter était tranché en haut, celui de Messages passait à la ligne au milieu du mot, « Message » /
// « s », et « N propositions » était coupé). Charte R20 : un titre de barre tient sur UNE ligne et rétrécit pour y
// tenir (jamais un mot coupé en deux), et ne grandit que jusqu'à un plafond, comme ceux d'iOS :
// - le grand titre (34 pt) suit celui d'iOS, qui passe de 34 à 60 points au plus grand texte d'accessibilité (60 / 34,
//   environ 1,76) pendant que le texte courant continue de grandir ;
// - le titre d'une barre de 44 pt et ses actions (« Fermer ») : 1,4 (le plancher de R20) ; la barre d'iOS, elle, ne
//   grandit pas du tout (sa loupe du grand texte montre le mot en grand).
// Le titre qui rétrécit garde sa hauteur de ligne (celle de la police éditoriale à la taille plafonnée) : rien ne bouge
// dessous, et la lettre la plus haute n'est jamais coupée (tokens.ts, serifLineHeight).
/** Plafond du grand titre en police éditoriale (racines d'onglet, haut d'un écran poussé). */
export const LARGE_TITLE_MAX_SCALE = 1.76;
/** Plafond des textes d'une barre du haut (titre d'un écran poussé, « Fermer »). */
export const BAR_TEXT_MAX_SCALE = 1.4;
/** Jusqu'où un titre rétrécit pour tenir sur sa ligne (au-delà, « … ») ; sur le site, la ligne se termine par « … ». */
export const TITLE_FIT_MIN_SCALE = 0.5;
/** Le filet d'une barre : 0 au repos, 1 quand la page passe dessous (une valeur animée, ou un calcul sur elle ; un booléen
 * reste accepté). */
export type ScrolledUnder = Animated.Value | Animated.AnimatedInterpolation<number> | boolean;
/** Ce que la liste d'un écran reçoit (`{...scrollProps}`). */
export type HeaderScrollProps = { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };

/** Le grand titre d'une racine d'onglet écrit à la main (Spotter, Fil : leur ligne porte aussi la loupe et le « + ») :
 * les mêmes réglages que TabRootHeader, une ligne, rétrécit pour tenir, plafonné comme le grand titre d'iOS. */
export const ONE_LINE_LARGE_TITLE = {
  numberOfLines: 1,
  adjustsFontSizeToFit: true,
  minimumFontScale: TITLE_FIT_MIN_SCALE,
  maxFontSizeMultiplier: LARGE_TITLE_MAX_SCALE,
} as const;

/** Le contenu est-il passé sous la barre ? `scrollProps` se pose sur la ScrollView ou la FlatList, `scrolled` sur la
 * barre. Aucun rendu en défilant : au passage du haut, l'opacité du filet part en fondu, et c'est tout. `reset` : une
 * autre liste vient de prendre la place, tout en haut. `stickyAt` : pour une ligne de la liste qui reste collée en haut
 * (le champ ou le titre de l'historique de Spotter), sa place dans la liste ; le filet paraît quand la page la dépasse. */
export function useScrolledUnder(stickyAt?: RefObject<number | null>): { scrolled: Animated.Value; scrollProps: HeaderScrollProps; reset: () => void } {
  const [scrolled] = useState(() => new Animated.Value(0));
  const under = useRef(false);
  const show = (next: boolean) => {
    if (next === under.current) return;
    under.current = next;
    Animated.timing(scrolled, { toValue: next ? 1 : 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
  };
  return {
    scrolled,
    scrollProps: {
      onScroll: (event) => {
        const from = stickyAt === undefined ? 0 : stickyAt.current;
        show(from !== null && event.nativeEvent.contentOffset.y > from);
      },
      scrollEventThrottle: 16,
    },
    reset: () => show(false),
  };
}

/** Le filet fin, posé au bas de la barre (ou d'une rangée d'onglets) ; son parent garde sa place. */
export function HeaderHairline({ scrolled }: { scrolled: ScrolledUnder }) {
  const onWater = useOnWater();
  if (scrolled === false) return null;
  return <Animated.View pointerEvents="none" style={[styles.hairline, onWater ? styles.hairlineOnWater : null, scrolled === true ? null : { opacity: scrolled }]} />;
}

/** Le grand titre (police éditoriale, 26 pt) : racine d'un onglet, ou haut du contenu d'un écran poussé.
 * Point 51 : une racine d'onglet en a UNE ligne (`oneLine`, un seul mot : « Messages »), et rétrécit pour y tenir au très
 * grand texte. Ailleurs il passe à la ligne entre ses mots, plafonné pour qu'aucun mot ne soit coupé, et ne rétrécit
 * jamais : sur plusieurs lignes, l'iPhone le réduisait de moitié sans raison (« Formule gratuite », minuscule sur
 * iPhone 17 et 17 Pro Max, normal sur SE ; rapport du Mac sur le build 17, 31 décembre 2026). */
export function ScreenTitle({ children, style, oneLine = false }: { children: string; style?: StyleProp<TextStyle>; oneLine?: boolean }) {
  const { width } = useWindowDimensions();
  const fit = oneLine
    ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: TITLE_FIT_MIN_SCALE, maxFontSizeMultiplier: LARGE_TITLE_MAX_SCALE }
    : { maxFontSizeMultiplier: wordSafeMaxScale(children, font.display, contentWidth(width), "serif", LARGE_TITLE_MAX_SCALE) };
  return (
    <Text style={[styles.title, style]} accessibilityRole="header" {...fit}>
      {children}
    </Text>
  );
}

/** À droite d'une barre, la dernière icône nue finit sur la marge de 16 par son DESSIN, pas par sa boîte
 * (components/icons.tsx, iconEdge). HeaderButton le fait avec `edge` ; un autre bouton (« ••• » et son menu) se pose dans
 * une vue qui porte ce style. */
export function barIconEdge(icon: EdgedIcon, iconSize: number = HEADER_ICON_SIZE): { marginRight: number } {
  return { marginRight: space.page - BAR_RIGHT - (size.touchTarget - iconSize) / 2 - iconEdge(icon, iconSize) };
}

/** Une action de barre : `icon` seule (nue, 24), ou le mot en 16. 44 pt sous le doigt ; `label` est lu par VoiceOver, et
 * montré en grand à l'appui long (la loupe d'iOS du grand texte). `edge` : le nom de l'icône, quand c'est la dernière à
 * droite (son dessin finit alors sur la marge). */
export function HeaderButton({
  label,
  accessibilityLabel = label,
  icon,
  edge,
  onPress,
  hint,
  disabled = false,
  testID,
}: {
  label: string;
  /** Le nom complet lu par VoiceOver, quand le mot dessiné est court (« Modifier » : « Modifier le profil »). */
  accessibilityLabel?: string;
  icon?: ReactNode;
  edge?: EdgedIcon;
  onPress: () => void;
  hint?: string;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={withPressed(icon ? [styles.side, edge ? barIconEdge(edge) : null] : styles.word)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      accessibilityLargeContentTitle={label}
      accessibilityShowsLargeContentViewer
      testID={testID}
    >
      {icon ?? (
        <Text style={[styles.wordLabel, disabled ? styles.wordDisabled : null]} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** La place des deux titres du Fil, en points, donnée à leur rangée (components/text-tabs.tsx) : leur taille se décide
 * avant de dessiner. */
export const RootTitlesRoom = createContext<number | null>(null);

/** La barre d'une racine d'onglet : le grand titre à gauche (`title` ; ou, pour le Fil, ses deux titres : `titles`),
 * `right` à droite (le crayon de Messages…).
 * Retours du fondateur sur le build 11 (point 9, 17 décembre 2026) : une racine d'onglet la pose EN TÊTE de sa liste
 * (ListHeaderComponent, ou premier enfant de sa ScrollView), pas au-dessus : elle défile avec le contenu, comme le titre de
 * Spotter ; quand on tire la liste, elle reste en place (components/pinned-title.tsx). Rien de fixe au-dessus de la liste : `scrolled` n'est plus passé (pas
 * de filet), et la barre garde toute la largeur (une liste à marges l'en fait sortir).
 * Avec `titles`, `rightIcons` dit combien d'icônes sont à droite (la place qu'il leur reste) ; aux tailles
 * d'accessibilité du texte, ces icônes passent sur leur propre ligne, dessous, et les titres ont toute la largeur. */
export function TabRootHeader({ title, titles, right, rightIcons = 2, scrolled = false }: { title: string; titles?: ReactNode; right?: ReactNode; rightIcons?: number; scrolled?: ScrolledUnder }) {
  const { width, fontScale } = useWindowDimensions();
  const below = titles !== undefined && right !== undefined && fontScale >= TITLES_BELOW_FROM;
  const beside = right === undefined || below ? space.page - BAR_RIGHT : space.sm + rightIcons * size.touchTarget;
  const room = Math.min(width, size.contentMaxWidth) - space.page - BAR_RIGHT - beside;
  return (
    <View style={[styles.rootBar, below ? styles.rootBarBelow : null]}>
      {titles ? (
        <RootTitlesRoom.Provider value={room}>
          <View style={[styles.rootTitles, below ? styles.rootTitlesAlone : null]}>{titles}</View>
        </RootTitlesRoom.Provider>
      ) : (
        <ScreenTitle style={styles.rootTitle} oneLine>
          {title}
        </ScreenTitle>
      )}
      {right ? <View style={styles.rootRight}>{right}</View> : null}
      <HeaderHairline scrolled={scrolled} />
    </View>
  );
}

/** Le menu ouvert par le titre d'une barre (Résultat, une collection). */
export interface HeaderTitleMenu {
  /** Le nom du bouton pour VoiceOver (« Trier et filtrer »). */
  label: string;
  /** L'en-tête du menu (iPhone) et le titre de la feuille (ailleurs). */
  title?: string;
  actions: readonly MenuAction[];
  /** L'état du menu, écrit sous le titre en 13 (« Prix croissant », « En stock seulement »). */
  detail?: string;
  testID?: string;
}

/** Ce qui remplace le titre et la droite d'une barre une fois la page descendue (Résultat : la capsule noire du prix).
 * `progress` : 0 le titre, 1 ceci ; `shown` : ce que VoiceOver et le doigt trouvent. */
export interface HeaderOver {
  shown: boolean;
  progress: Animated.Value;
  node: ReactNode;
}

/** La place de ce qui remplace le titre, entre « ‹ » et la marge. */
export function headerOverRoom(windowWidth: number): number {
  return windowWidth - OVER_LEFT - space.page;
}

/** La barre d'un écran poussé : « ‹ » qui revient, le titre (facultatif) au milieu de l'écran, une action à droite
 * (facultative). `ground` : le fond de la page dessous (« groups » : les Réglages, à peine plus gris). */
export function PushedHeader({
  onBack,
  title,
  titleMenu,
  right,
  over,
  scrolled = false,
  backLabel,
  backTestID,
  maxWidth,
  gutter = space.page,
  ground = "page",
}: {
  onBack: () => void;
  title?: string;
  titleMenu?: HeaderTitleMenu;
  right?: ReactNode;
  /** La page descendue : ce qui prend la place du titre et de la droite. */
  over?: HeaderOver;
  scrolled?: ScrolledUnder;
  /** Le nom du retour pour VoiceOver (« Retour » par défaut). */
  backLabel?: string;
  backTestID?: string;
  /** Site : la largeur de la colonne du contenu de l'écran ; la barre s'y aligne, centrée. */
  maxWidth?: number;
  /** La marge du contenu de l'écran (20 ; une autre si l'écran en a une) : « ‹ » et la droite s'y alignent. */
  gutter?: number;
  ground?: "page" | "groups";
}) {
  const onWater = useOnWater();
  // Le titre au milieu de l'écran, quelle que soit la droite : la même place gardée des deux côtés.
  const [rightWidth, setRightWidth] = useState(0);
  const shift = gutter - space.page;
  const sides = Math.max(BACK_ICON_LEFT + HEADER_ICON_SIZE, rightWidth + BAR_RIGHT) + shift + space.sm;
  // Le menu d'iOS veut une largeur en points dès le premier rendu (point 41) : sans elle, un titre long déborderait.
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const titleWidth = Math.max(0, Math.min(windowWidth, maxWidth ?? windowWidth) - 2 * sides);
  // Le titre et le filtre actif dessous : 39 pt, dans les 44 de la barre ; en texte agrandi, elle grandit avec eux.
  const twoLines = titleMenu?.detail ? Math.ceil((lineHeight.body + lineHeight.label) * Math.min(fontScale, BAR_TEXT_MAX_SCALE)) : 0;
  // La barre redite une fois la page descendue : le titre et la droite s'effacent, muets et sans toucher.
  const away = over
    ? ({ style: { opacity: over.progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }, pointerEvents: over.shown ? "none" : "box-none", accessibilityElementsHidden: over.shown, importantForAccessibility: over.shown ? "no-hide-descendants" : "auto" } as const)
    : null;
  const words = title ? (
    <Text
      style={styles.pushedTitle}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={TITLE_FIT_MIN_SCALE}
      maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}
      accessibilityRole="header"
    >
      {title}
    </Text>
  ) : null;
  return (
    <View style={[styles.pushedBar, twoLines > HEADER_HEIGHT ? { minHeight: twoLines } : null, ground === "groups" ? styles.groupsGround : onWater ? styles.waterGround : null, maxWidth !== undefined ? [styles.column, { maxWidth }] : null, shift ? { paddingRight: BAR_RIGHT + shift } : null]}>
      <Pressable
        onPress={onBack}
        style={withPressed(shift ? [styles.back, { paddingLeft: BACK_ICON_LEFT + shift }] : styles.back)}
        accessibilityRole="button"
        accessibilityLabel={backLabel ?? t.common.back}
        testID={backTestID}
      >
        <ChevronIcon direction="left" size={HEADER_ICON_SIZE} tint={color.encre} />
      </Pressable>
      {title ? (
        <Animated.View pointerEvents="box-none" {...away} style={[styles.titleLayer, { left: sides, right: sides }, away?.style]}>
          {titleMenu ? (
            // VoiceOver lit le titre et l'état du menu avec son nom : le menu d'iOS cache les mots dessinés.
            <ActionMenu
              label={[title, titleMenu.detail, titleMenu.label].filter(Boolean).join(", ")}
              title={titleMenu.title}
              actions={titleMenu.actions}
              testID={titleMenu.testID}
              style={[styles.titleMenu, { maxWidth: titleWidth }]}
            >
              <View style={[styles.titleRow, titleMenu.detail ? null : styles.titleRowAlone, { maxWidth: titleWidth }]}>
                {words}
                <ChevronIcon direction="down" size={14} tint={color.encre} />
              </View>
              {titleMenu.detail ? (
                <Text style={styles.titleDetail} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
                  {titleMenu.detail}
                </Text>
              ) : null}
            </ActionMenu>
          ) : (
            words
          )}
        </Animated.View>
      ) : null}
      {right ? (
        <Animated.View {...away} style={[styles.right, away?.style]} onLayout={title ? (event) => setRightWidth(Math.ceil(event.nativeEvent.layout.width)) : undefined}>
          {right}
        </Animated.View>
      ) : null}
      {over ? (
        <Animated.View
          pointerEvents={over.shown ? "box-none" : "none"}
          accessibilityElementsHidden={!over.shown}
          importantForAccessibility={over.shown ? "auto" : "no-hide-descendants"}
          style={[styles.over, { opacity: over.progress }]}
        >
          {/* Effacée, elle ne prend aucun toucher (le site rendrait le sien à la capsule avec « box-none »). */}
          <View style={styles.overNode} pointerEvents={over.shown ? "box-none" : "none"}>
            {over.node}
          </View>
        </Animated.View>
      ) : null}
      <HeaderHairline scrolled={scrolled} />
    </View>
  );
}

const styles = themedStyles(() => ({
  // La place du filet, toujours gardée (rien ne bouge quand il paraît, R32).
  rootBar: { minHeight: HEADER_HEIGHT + StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: space.sm, paddingLeft: space.page, paddingRight: BAR_RIGHT, paddingBottom: StyleSheet.hairlineWidth, backgroundColor: color.porcelaine },
  hairline: { position: "absolute", left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  hairlineOnWater: { backgroundColor: color.eauPose },
  // Site : la barre prend la largeur de la colonne du contenu, centrée comme elle.
  column: { width: "100%", alignSelf: "center" },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  // Point 51 : en très grand texte, le titre rétrécit sur sa ligne (ScreenTitle, oneLine) ; ce qui est à droite reste.
  rootTitle: { flexShrink: 1, marginRight: "auto" },
  rootTitles: { flexShrink: 1, minWidth: 0, marginRight: "auto" },
  rootRight: { flexDirection: "row", alignItems: "center", marginLeft: "auto" },
  rootBarBelow: { flexWrap: "wrap", rowGap: 0 },
  rootTitlesAlone: { width: "100%" },
  pushedBar: { minHeight: HEADER_HEIGHT + StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", paddingRight: BAR_RIGHT, paddingBottom: StyleSheet.hairlineWidth, backgroundColor: color.porcelaine },
  // Le petit « S » se voit derrière la barre (lib/on-water.ts) ; la page défile sous elle sans y passer.
  waterGround: { backgroundColor: "transparent" },
  groupsGround: { backgroundColor: color.fondGroupes },
  back: { minWidth: size.touchTarget, minHeight: size.touchTarget, paddingLeft: BACK_ICON_LEFT, alignItems: "flex-start", justifyContent: "center" },
  side: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  right: { marginLeft: "auto", minHeight: size.touchTarget, flexDirection: "row", alignItems: "center" },
  // Un mot (« Modifier », « Fermer ») : 8 pt de chaque côté, il finit sur la marge de 16.
  word: { minWidth: size.touchTarget, minHeight: size.touchTarget, paddingLeft: space.sm, paddingRight: space.page - BAR_RIGHT, alignItems: "flex-end", justifyContent: "center" },
  wordLabel: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  wordDisabled: { color: color.acier },
  titleLayer: { position: "absolute", top: 0, bottom: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  titleMenu: { flexDirection: "column" },
  // À droite de « ‹ », jusqu'à la marge : ce que l'écran pose, calé à droite.
  over: { position: "absolute", top: 0, bottom: StyleSheet.hairlineWidth, left: OVER_LEFT, right: space.page, flexDirection: "row", alignItems: "center" },
  overNode: { flex: 1, minWidth: 0, alignItems: "flex-end" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  // Un point plus bas : la même ligne d'écriture que « Fermer », à côté.
  titleRowAlone: { top: 1 },
  pushedTitle: { flexShrink: 1, fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  titleDetail: { fontSize: font.caption, lineHeight: lineHeight.label, color: color.acier, textAlign: "center" },
}));
