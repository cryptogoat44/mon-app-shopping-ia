import { memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Animated, BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { duration, easing, REDUCED_FADE_MS } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";
import { ChevronIcon, ClockIcon } from "@/components/icons";
import { PieceTile } from "@/components/piece-tile";
import { HistorySearchField } from "@/components/recent-searches";
import { HistoryEraseContext } from "@/components/history-erase-sheet";
import { ActionContextMenu } from "@/components/action-menu";
import { RecentSearchActionsContext } from "@/components/recent-search-actions";
import { recentSearchMenuActions } from "@/lib/native-menus";
import { markSearchOpened } from "@/lib/background-search";
import { recentTilePrice } from "@/lib/recent-search-state";
import { recentDayCompact, recentDayLabel } from "@/lib/recent-searches";
import { useDayStart } from "@/lib/use-clock";
import { SEARCH_HEADER, searchTravel } from "@/lib/history-search-travel";
import { HISTORY_ROW, historyRowTextWidth, historyRowWidth } from "@/lib/cell-width";
import { ACCESSIBILITY_TEXT_SCALE_FROM, priceFits, wordSafeMaxScale } from "@/lib/text-fit";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import type { HistoryEntry, useSearchHistory } from "@/lib/use-search-history";
import { HeaderHairline, useScrolledUnder } from "@/components/screen-header";
import { SearchCancel } from "@/components/search-field";

// Build 11 (croquis « Taper dans une recherche », validé par le fondateur le
// 14 décembre 2026) : la loupe de « Récemment spottées » ouvre une recherche.
// Le champ monte en haut de l'écran, dans un en-tête plein qui couvre la barre
// d'état, « Annuler » à sa droite ; le reste de l'accueil glisse vers le haut
// et s'efface, en UN seul mouvement ; dessous, l'historique filtré, en liste
// compacte (vignette de 52, nom, « boutique, jour », prix, « › »). « Annuler »
// efface les mots et rend l'accueil, par le même mouvement à l'envers.
// « Réduire les animations » : rien ne glisse, la recherche paraît en fondu.
// iPhone et Android ; le site met le champ à la place du titre collé.

const useNativeDriver = Platform.OS !== "web";
/** Le mouvement, et le fondu seul de « Réduire les animations » : ceux de toutes les recherches qui montent en haut
 * (theme/motion.ts ; le Fil, les Envies et « Envoyer à… » ont la même durée et le même fondu). */
const MOVE_MS = duration.large;
const FADE_MS = REDUCED_FADE_MS;
/** La part du texte de la ligne que le prix peut prendre, au plus : au-delà, le nom serait trop court. */
const PRICE_SHARE = 0.4;

/** L'état de la recherche de l'accueil et son mouvement (`progress` : 0 l'accueil, 1 la recherche). */
export function useHistorySearchMode() {
  // Le site garde le champ accroché d'avant.
  const available = Platform.OS !== "web";
  const reduceMotion = useReduceMotion();
  // Une seule valeur pour tout le mouvement, gardée d'un rendu à l'autre (lue au rendu : pas une référence).
  const [progress] = useState(() => new Animated.Value(0));
  const run = useRef(0);
  const [state, setState] = useState({ open: false, settled: false, travel: 0 });

  function animate(toValue: number, travel: number, done: () => void) {
    const id = ++run.current;
    Animated.timing(progress, {
      toValue,
      duration: travel === 0 ? FADE_MS : MOVE_MS,
      easing: easing.standard,
      useNativeDriver,
    }).start(({ finished }) => {
      if (finished && id === run.current) done();
    });
  }

  /** Toucher le champ de l'accueil. */
  function open(fieldTop: number | null) {
    if (!available) return;
    const travel = searchTravel(fieldTop, reduceMotion);
    progress.setValue(0);
    setState({ open: true, settled: false, travel });
    animate(1, travel, () => setState((current) => (current.open ? { ...current, settled: true } : current)));
  }

  /** « Annuler » (et le retour d'Android) : le chemin à l'envers, jusqu'au champ là où il est maintenant. */
  function close(fieldTop: number | null) {
    const travel = searchTravel(fieldTop, reduceMotion);
    Keyboard.dismiss();
    setState({ open: true, settled: false, travel });
    animate(0, travel, () => setState({ open: false, settled: false, travel: 0 }));
  }

  // L'accueil, pendant la recherche : il glisse vers le haut avec le champ (caché à VoiceOver une fois la recherche ouverte).
  // Le site n'a pas de recherche ouverte : rien sur sa liste.
  const restStyle = available ? { flex: 1, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -state.travel] }) }] } : { flex: 1 };
  return { available, isOpen: state.open, settled: state.settled, travel: state.travel, progress, open, close, restStyle };
}

export type HistorySearchMode = ReturnType<typeof useHistorySearchMode>;

/** Une ligne de l'historique cherché (retours du fondateur sur le build 11, points 3 et 41) : vignette de 52, nom sur UNE
 * ligne, « boutique, jour » dessous, le prix à droite quand la place le permet, puis « › », sur chaque ligne et à toutes
 * les tailles de texte. Trop longue, c'est la boutique qui se raccourcit, jamais le jour ; en grand texte, le jour passe à la ligne
 * et le prix se tait. Version 6 : ni filet ni point médian. Même menu d'appui long et mêmes gestes que les cases de
 * l'accueil (components/recent-searches.tsx). Mémorisée, avec une fonction stable (`onOpen(entry)`) : une frappe ne
 * redessine pas les lignes déjà là. */
export const CompactRow = memo(function CompactRow({ entry, onOpen }: { entry: HistoryEntry; onOpen: (entry: HistoryEntry) => void }) {
  const { piece } = entry;
  const askOne = useContext(HistoryEraseContext).askOne;
  const pieceActions = useContext(RecentSearchActionsContext);
  const state = pieceActions.stateOf(entry);
  const owned = state?.kind === "kept" || state?.kind === "bought" || state?.kind === "drop";
  const open = () => {
    markSearchOpened(entry.searchId);
    onOpen(entry);
  };
  const actions = recentSearchMenuActions({
    open,
    keep: pieceActions.keep && !owned ? () => pieceActions.keep?.(entry) : undefined,
    unkeep: pieceActions.unkeep && (state?.kind === "kept" || state?.kind === "drop") ? () => pieceActions.unkeep?.(entry) : undefined,
    send: pieceActions.send ? () => pieceActions.send?.(entry) : undefined,
    erase: askOne ? () => askOne(entry.searchId) : undefined,
  });
  // Le jour de l'horloge commune (lib/use-clock.ts) : passé minuit, « aujourd'hui » devient « hier », écran ouvert.
  const dayStart = useDayStart();
  const today = new Date(dayStart);
  const locale = getActiveLocale();
  const day = recentDayCompact(entry.createdAt, locale, today);
  const near = day === t.retrouverPieces.today || day === t.retrouverPieces.yesterday;
  const dayAfter = near ? day.charAt(0).toLowerCase() + day.slice(1) : day;
  const meta = piece.merchantName ? `${piece.merchantName}, ${dayAfter.replace(/ /g, "\u00a0")}` : day;
  // La largeur du texte est calculée (lib/cell-width.ts), jamais mesurée : la ligne l'a dès le premier rendu.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const textWidth = historyRowTextWidth(windowWidth);
  const largeText = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const price = recentTilePrice(piece, state, locale);
  const priceBeside = price !== null && !largeText && priceFits(price, font.secondary, fontScale, textWidth * PRICE_SHARE);
  return (
    <ActionContextMenu actions={actions} width={historyRowWidth(windowWidth)}>
      {(menu) => (
        <Pressable
          {...listRowPress}
          {...menu}
          style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={[piece.name, price, recentDayLabel(entry.createdAt, locale, today), piece.merchantName].filter(Boolean).join(", ")}
        >
          {piece.imageUrl ? (
            <PieceTile variant="grid" size="small" aspectRatio={1} corner="vignette" hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} recyclingKey={entry.searchId} style={styles.thumb} />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              <ClockIcon size={20} tint={color.acier} />
            </View>
          )}
          <View style={[styles.rowText, { maxWidth: historyRowTextWidth(windowWidth) }]}>
            <Text style={styles.name} numberOfLines={1}>
              {piece.name}
            </Text>
            {largeText || !piece.merchantName ? (
              <Text style={styles.meta} maxFontSizeMultiplier={wordSafeMaxScale(meta, font.caption, textWidth)}>
                {meta}
              </Text>
            ) : (
              <View style={styles.metaRow}>
                <Text style={[styles.meta, styles.metaShop]} numberOfLines={1}>
                  {`${piece.merchantName},`}
                </Text>
                <Text style={[styles.meta, styles.metaDay]} numberOfLines={1}>
                  {`\u00a0${dayAfter}`}
                </Text>
              </View>
            )}
          </View>
          {priceBeside ? (
            <Text style={styles.price} numberOfLines={1}>
              {price}
            </Text>
          ) : null}
          <View style={styles.chevron}>
            <ChevronIcon direction="right" size={HISTORY_ROW.chevron} tint={color.acier} />
          </View>
        </Pressable>
      )}
    </ActionContextMenu>
  );
});

type SearchModeProps = {
  mode: HistorySearchMode;
  history: ReturnType<typeof useSearchHistory>;
  onChangeText: (value: string) => void;
  onClear: () => void;
  onCancel: () => void;
  onOpen: (entry: HistoryEntry) => void;
  footer: ReactElement;
};

/** La recherche de l'accueil : rien tant qu'elle est fermée. */
export function HistorySearchMode(props: SearchModeProps) {
  return props.mode.isOpen ? <SearchOverlay {...props} /> : null;
}

function afterKeyboard(action: () => void) {
  Keyboard.dismiss();
  action();
}

/** La recherche ouverte, posée sur tout l'écran de Spotter (barre d'état comprise). */
function SearchOverlay({
  mode,
  history,
  onChangeText,
  onClear,
  onCancel,
  onOpen,
  footer,
}: SearchModeProps) {
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const { progress, travel } = mode;
  const { scrolled, scrollProps } = useScrolledUnder();
  const headerHeight = insets.top + SEARCH_HEADER.top + SEARCH_HEADER.field + SEARCH_HEADER.bottom;

  // Android : le bouton retour ferme la recherche (comme « Annuler »), seulement tant que Spotter est à l'écran
  // (relecture du build 11). La recherche reste ouverte sous la pièce ouverte, ou sous un autre onglet : là, le retour
  // fait son travail habituel, et la recherche est toujours là au retour, avec ses mots. Android appelle d'abord
  // l'écouteur inscrit en dernier : celui-ci, inscrit à chaque retour sur Spotter, passe avant celui d'expo-router.
  const cancelRef = useRef(onCancel);
  // Lot 7 (fluidité) : recopiée après chaque rendu, jamais pendant (le compilateur React laissait la recherche de côté).
  useLayoutEffect(() => {
    cancelRef.current = onCancel;
  });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        cancelRef.current();
        return true;
      });
      return () => subscription.remove();
    }, [])
  );

  // Le fond de la recherche et de l'en-tête arrive pendant que le champ monte ; la liste, à la fin du mouvement.
  const veil = progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] });
  const rise = progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });
  const fieldIn = progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] });
  const cancelIn = progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0, 1] });
  const cancelShift = progress.interpolate({ inputRange: [0, 1], outputRange: [travel === 0 ? 0 : space.md, 0] });
  const listIn = progress.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] });
  const listRise = progress.interpolate({ inputRange: [0, 1], outputRange: [travel === 0 ? 0 : space.lg, 0] });

  // La pièce s'ouvre clavier rangé ; au retour, la recherche est là, avec ses mots. Lot 7 : une seule fonction pour
  // toutes les lignes (mémorisées).
  const openRow = (entry: HistoryEntry) => {
    Keyboard.dismiss();
    onOpen(entry);
  };

  // Le menu d'appui long des lignes, clavier rangé d'abord : l'alerte et la feuille restent visibles.
  const erase = useContext(HistoryEraseContext);
  const pieceActions = useContext(RecentSearchActionsContext);
  const { askOne } = erase;
  const eraseHere = useMemo(() => (askOne ? { ...erase, askOne: (searchId: string) => afterKeyboard(() => askOne(searchId)) } : erase), [erase, askOne]);
  const { send } = pieceActions;
  const actionsHere = useMemo(() => (send ? { ...pieceActions, send: (entry: Parameters<typeof send>[0]) => afterKeyboard(() => send(entry)) } : pieceActions), [pieceActions, send]);

  // Mots tapés et liste complète (toutes les pages lues) : le nombre de pièces trouvées.
  const count = history.query !== null && history.status === "idle" && history.ended ? history.entries.length : null;

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      {/* Revue des champs (build 11, 14 décembre 2026) : l'accueil glisse vers le haut pendant que le fond n'est pas
          encore plein ; ce fond plein, à la hauteur de la barre d'état, empêche qu'il passe visible sous l'heure. */}
      <View pointerEvents="none" style={[styles.statusBarBackdrop, { height: insets.top }]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: veil }]} />
      <HistoryEraseContext.Provider value={eraseHere}>
      <RecentSearchActionsContext.Provider value={actionsHere}>
      <Animated.FlatList
        style={[StyleSheet.absoluteFill, { opacity: listIn, transform: [{ translateY: listRise }] }]}
        data={history.entries}
        keyExtractor={(entry: HistoryEntry) => entry.searchId}
        renderItem={({ item }: { item: HistoryEntry }) => <CompactRow entry={item} onOpen={openRow} />}
        ListHeaderComponent={
          // Rien trouvé : l'écran vide du pied le dit, une seule fois.
          count === 0 ? null : (
            <Text style={styles.section} accessibilityRole="header" accessibilityLabel={count === null ? undefined : t.retrouverPieces.historySearchCountLabel(count)}>
              {count === null ? t.spotter.recentlySpotted : t.retrouverPieces.historySearchCount(count)}
            </Text>
          )
        }
        ListFooterComponent={footer}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + (count === 0 ? 0 : space.md), paddingBottom: tabBarSpace }]}
        scrollIndicatorInsets={{ top: headerHeight, bottom: tabBarSpace }}
        {...scrollProps}
        onEndReached={history.loadMore}
        onEndReachedThreshold={0.5}
        // Le premier toucher ouvre la pièce, clavier levé ; glisser la liste range le clavier.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
      </RecentSearchActionsContext.Provider>
      </HistoryEraseContext.Provider>
      {/* L'en-tête couvre la barre d'état : la liste passe dessous. Charte d'homogénéité (règle R15 ; décision du fondateur :
          « menu en verre sur les messages seulement ») : un fond plein, et le filet commun quand la liste passe dessous ;
          le verre reste à la barre du bas et à la messagerie. */}
      <Animated.View pointerEvents="none" style={[styles.headerBack, styles.headerSolid, { height: headerHeight, opacity: veil }]}>
        <HeaderHairline scrolled={scrolled} />
      </Animated.View>
      <Animated.View style={[styles.headerRow, { top: insets.top + SEARCH_HEADER.top, transform: [{ translateY: rise }] }]}>
        <View style={styles.headerInner}>
          <Animated.View style={[styles.field, { opacity: fieldIn }]}>
            <HistorySearchField inHeader value={history.text} onChangeText={onChangeText} onClear={onClear} />
          </Animated.View>
          <Animated.View style={{ opacity: cancelIn, transform: [{ translateX: cancelShift }] }}>
            <SearchCancel onPress={onCancel} testID="recherche-historique-annuler" />
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  backdrop: { backgroundColor: color.porcelaine },
  statusBarBackdrop: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: color.porcelaine },
  // Même largeur que l'accueil (site et iPad : 480 au plus, centrée).
  list: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // « 3 pièces », en 13 gris au-dessus de la liste.
  section: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingBottom: space.xs },
  // Vignette, écarts et flèche : les valeurs de lib/cell-width.ts (HISTORY_ROW), d'où la largeur du texte est calculée.
  row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: HISTORY_ROW.gap, paddingVertical: space.sm },
  thumb: { width: HISTORY_ROW.thumb, flexShrink: 0 },
  thumbEmpty: { height: HISTORY_ROW.thumb, borderRadius: radius.vignette, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  meta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // La boutique se raccourcit d'abord ; le jour reste entier (au plus la largeur de la ligne).
  metaRow: { flexDirection: "row" },
  metaShop: { flexShrink: 1 },
  metaDay: { flexShrink: 0, maxWidth: "100%" },
  price: { flexShrink: 0, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  // Le « › » de chaque ligne : jamais poussé ni écrasé par le nom.
  chevron: { flexShrink: 0 },
  headerBack: { position: "absolute", top: 0, left: 0, right: 0 },
  headerSolid: { backgroundColor: color.porcelaine },
  // Le champ et « Annuler », à la largeur de l'accueil (480 au plus, centrés).
  headerRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  headerInner: { width: "100%", maxWidth: size.contentMaxWidth, minHeight: SEARCH_HEADER.field, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page },
  field: { flex: 1, minWidth: 0 },
}));
