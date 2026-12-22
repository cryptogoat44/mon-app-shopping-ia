import { memo, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { Animated, BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { surtitre } from "@/theme/surtitre";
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
// Le verre de l'iPhone et sa version pleine, déjà réglés pour la messagerie (même règle : thème de l'app, « Réduire la transparence »).
import { recentDayLabel, recentDayShort } from "@/lib/recent-searches";
import { useDayStart } from "@/lib/use-clock";
import { SEARCH_HEADER, searchTravel } from "@/lib/history-search-travel";
import { HISTORY_ROW, historyRowTextWidth, historyRowWidth } from "@/lib/cell-width";
import { contentWidth, overlineMaxScale } from "@/lib/text-fit";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import type { HistoryEntry, useSearchHistory } from "@/lib/use-search-history";

// Build 11 (croquis « Taper dans une recherche », validé par le fondateur le
// 14 décembre 2026) : toucher le champ « Une pièce, une marque, une boutique »
// de l'accueil de Spotter ouvre une recherche. Le champ monte en haut de
// l'écran, dans un en-tête (verre de l'iPhone, ou plein) qui couvre la barre
// d'état, « Annuler » à sa droite ; le reste de l'accueil glisse vers le haut
// et s'efface, en UN seul mouvement ; dessous, l'historique filtré en liste
// compacte (vignette de 52 pt, nom, boutique · jour), entre le champ et le
// clavier. « Annuler » efface les mots et rend l'accueil, par le même
// mouvement à l'envers. « Réduire les animations » : rien ne glisse, la
// recherche paraît en fondu. iPhone et Android ; le site garde le champ
// accroché d'avant (aucun clavier à côté duquel se ranger).

const useNativeDriver = Platform.OS !== "web";
/** Le mouvement, et le fondu seul de « Réduire les animations » : ceux de toutes les recherches qui montent en haut
 * (theme/motion.ts ; le Fil, les Envies et « Envoyer à… » ont la même durée et le même fondu). */
const MOVE_MS = duration.large;
const FADE_MS = REDUCED_FADE_MS;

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

/** Une ligne de la liste compacte : vignette de 52 pt, nom sur une ligne, boutique · jour, chevron.
 * Retours du fondateur sur le build 11 (16 décembre 2026, point 3 : « certaines lignes ont une petite flèche ›,
 * d'autres un titre interminable qui dépasse l'écran ») : CHAQUE ligne garde sa vignette, son nom sur UNE ligne
 * (coupé, points de suspension), boutique · jour dessous et le « › » au bout, à toutes les tailles de texte. Le nom
 * débordait parce que la ligne, posée dans le menu d'appui long d'iOS, se mesurait sans largeur : celle-ci lui est
 * maintenant donnée (components/native-menu.ios.tsx). Ici : le « › » ne rétrécit jamais, et en grand texte c'est la
 * boutique qui se raccourcit, jamais le jour (comme les cases de l'accueil). */
// Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : la ligne est mémorisée (React.memo) et reçoit une fonction
// stable qui prend la ligne (`onOpen(entry)`) : une frappe ne redessine plus les lignes (ni leur menu d'iOS) déjà là.
const CompactRow = memo(function CompactRow({ entry, onOpen }: { entry: HistoryEntry; onOpen: (entry: HistoryEntry) => void }) {
  const { piece } = entry;
  // Lot « effacer l'historique » : l'appui long, comme sur les cases de l'accueil (clavier fermé : l'alerte reste visible).
  const askOne = useContext(HistoryEraseContext).askOne;
  const onErase = askOne
    ? () => {
        Keyboard.dismiss();
        askOne(entry.searchId);
      }
    : undefined;
  // Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : le même menu d'appui long
  // que les cases de l'accueil (R4) — « Rouvrir », « Garder », « Envoyer », « Supprimer » — clavier rangé d'abord.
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
    // Retours du fondateur sur le build 11 (point 7) : comme sur les cases de l'accueil, une pièce gardée se retire d'ici.
    unkeep: pieceActions.unkeep && (state?.kind === "kept" || state?.kind === "drop") ? () => pieceActions.unkeep?.(entry) : undefined,
    send: pieceActions.send
      ? () => {
          Keyboard.dismiss();
          pieceActions.send?.(entry);
        }
      : undefined,
    erase: onErase,
  });
  // Point 70, puis point 74 des retours du build 12 (au vrai passage de minuit, la case gardait « Aujourd'hui », même au
  // retour sur l'écran) : le jour de l'horloge commune (lib/use-clock.ts, useDayStart), qui PRÉVIENT la case : passé
  // minuit, « Aujourd'hui » devient « Hier », écran ouvert, au retour sur l'écran et sur l'app ; la case (memo) ne se
  // redessine que ce jour-là.
  const dayStart = useDayStart();
  const today = new Date(dayStart);
  const spoken = [recentDayLabel(entry.createdAt, getActiveLocale(), today), piece.merchantName].filter(Boolean).join(", ");
  const day = recentDayShort(entry.createdAt, getActiveLocale(), today);
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : sur l'iPhone, un titre long sortait de
  // l'écran avec la date, et la flèche « › » disparaissait. La largeur de la ligne et celle de son texte sont calculées
  // (la fenêtre, les marges, la vignette, la flèche et leurs écarts : lib/cell-width.ts), jamais mesurées : la ligne
  // les a dès le premier rendu ; le texte (flex: 1, minWidth: 0, et cette largeur maximale) se coupe, la vignette et la
  // flèche ne rétrécissent jamais.
  const { width: windowWidth } = useWindowDimensions();
  return (
    <ActionContextMenu actions={actions} width={historyRowWidth(windowWidth)}>
      {(menu) => (
        <Pressable
          {...listRowPress}
          {...menu}
          style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={`${piece.name}, ${spoken}`}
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
            <View style={styles.metaRow}>
              {piece.merchantName ? (
                <Text style={[styles.meta, styles.metaShop]} numberOfLines={1}>
                  {piece.merchantName}
                </Text>
              ) : null}
              <Text style={[styles.meta, styles.metaDay]} numberOfLines={1}>
                {piece.merchantName ? `\u00a0·\u00a0${day}` : day}
              </Text>
            </View>
          </View>
          <View style={styles.chevron}>
            <ChevronIcon direction="right" size={HISTORY_ROW.chevron} tint={color.acier} strokeWidth={1.8} />
          </View>
          <View style={styles.separator} />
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
  const { width: windowWidth } = useWindowDimensions();
  const { progress, travel } = mode;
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

  // Mots tapés et liste complète (toutes les pages lues) : le nombre de pièces trouvées.
  const count = history.query !== null && history.status === "idle" && history.ended ? history.entries.length : null;

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      {/* Revue des champs (build 11, 14 décembre 2026) : l'accueil glisse vers le haut pendant que le fond n'est pas
          encore plein ; ce fond plein, à la hauteur de la barre d'état, empêche qu'il passe visible sous l'heure. */}
      <View pointerEvents="none" style={[styles.statusBarBackdrop, { height: insets.top }]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: veil }]} />
      <Animated.FlatList
        style={[StyleSheet.absoluteFill, { opacity: listIn, transform: [{ translateY: listRise }] }]}
        data={history.entries}
        keyExtractor={(entry: HistoryEntry) => entry.searchId}
        renderItem={({ item }: { item: HistoryEntry }) => <CompactRow entry={item} onOpen={openRow} />}
        ListHeaderComponent={
          // Plus grande taille du texte (recette AX5) : le surtitre ne grandit que tant que chacun de ses mots, en capitales
          // espacées, tient sur la largeur de la liste (lib/text-fit.ts).
          <Text style={styles.section} accessibilityRole="header" accessibilityLabel={count === null ? undefined : t.retrouverPieces.historySearchCountLabel(count)} maxFontSizeMultiplier={overlineMaxScale(count === null ? t.spotter.recentlySpotted : t.retrouverPieces.historySearchCount(count), contentWidth(windowWidth))}>
            {count === null ? t.spotter.recentlySpotted : t.retrouverPieces.historySearchCount(count)}
          </Text>
        }
        ListFooterComponent={footer}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + space.md, paddingBottom: tabBarSpace }]}
        scrollIndicatorInsets={{ top: headerHeight, bottom: tabBarSpace }}
        onEndReached={history.loadMore}
        onEndReachedThreshold={0.5}
        // Le premier toucher ouvre la pièce, clavier levé ; glisser la liste range le clavier.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
      {/* L'en-tête couvre la barre d'état : la liste passe dessous. Charte d'homogénéité (règle R15 ; décision du fondateur :
          « menu en verre sur les messages seulement ») : un fond plein et un filet, comme la recherche de profils du Fil ;
          le verre reste à la barre du bas et à la messagerie. */}
      <Animated.View pointerEvents="none" style={[styles.headerBack, styles.headerSolid, { height: headerHeight, opacity: veil }]}>
        <View style={styles.headerEdge} />
      </Animated.View>
      <Animated.View style={[styles.headerRow, { top: insets.top + SEARCH_HEADER.top, transform: [{ translateY: rise }] }]}>
        <View style={styles.headerInner}>
          <Animated.View style={[styles.field, { opacity: fieldIn }]}>
            <HistorySearchField inHeader value={history.text} onChangeText={onChangeText} onClear={onClear} />
          </Animated.View>
          <Animated.View style={{ opacity: cancelIn, transform: [{ translateX: cancelShift }] }}>
            <Pressable onPress={onCancel} style={({ pressed }) => [styles.cancel, pressed ? pressedStyle : null]} accessibilityRole="button" testID="recherche-historique-annuler">
              <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
            </Pressable>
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
  list: { paddingHorizontal: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  section: { ...surtitre, color: color.acier, paddingBottom: space.sm },
  // Vignette, écarts et flèche : les valeurs de lib/cell-width.ts (HISTORY_ROW), d'où la largeur du texte est calculée.
  row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: HISTORY_ROW.gap, paddingVertical: space.sm },
  thumb: { width: HISTORY_ROW.thumb, flexShrink: 0 },
  thumbEmpty: { height: 52, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "500", color: color.encre },
  meta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Boutique · jour : la boutique se raccourcit d'abord ; le jour reste entier (au plus la largeur de la ligne).
  metaRow: { flexDirection: "row" },
  metaShop: { flexShrink: 1 },
  metaDay: { flexShrink: 0, maxWidth: "100%" },
  // Le « › » de chaque ligne : jamais poussé ni écrasé par le nom.
  chevron: { flexShrink: 0 },
  // Filet fin, décalé après la vignette (52 + 12).
  separator: { position: "absolute", left: 64, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  headerBack: { position: "absolute", top: 0, left: 0, right: 0 },
  headerSolid: { backgroundColor: color.porcelaine },
  headerEdge: { position: "absolute", left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  // Le champ et « Annuler », à la largeur de l'accueil (480 au plus, centrés).
  headerRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  headerInner: { width: "100%", maxWidth: size.contentMaxWidth, minHeight: SEARCH_HEADER.field, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.md },
  field: { flex: 1, minWidth: 0 },
  cancel: { minHeight: size.touchTarget, justifyContent: "center" },
  cancelLabel: { fontSize: font.body, color: color.encre },
}));
