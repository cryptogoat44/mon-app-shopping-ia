import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, LayoutAnimation, Platform, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { searchFieldOpen, type WishlistSort } from "@/lib/wishlist-view";
import { scrollTargetToTop, type ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useStableHandlers } from "@/lib/use-stable-handlers";
// Le mouvement de la recherche de profils du Fil : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { ChevronIcon, SearchIcon } from "@/components/icons";
import { ActionMenu } from "@/components/action-menu";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { themedStyles } from "@/theme/themed-styles";
import { SearchCancel, SearchField } from "@/components/search-field";

// Les outils des Envies (lib/wishlist-view.ts) : la recherche par nom ou boutique, le tri et la ligne du total.
// Version 6 : à gauche « 7 envies, total 1 169 € » en gris, à droite le tri choisi et « ⌄ » (« Récentes ⌄ »), qui ouvre
// le menu d'iOS ; plus de pastille. La loupe est dans la barre du haut (Enregistrements), au bout du titre
// « Enregistrements › » (Profil), ou juste avant le tri (une collection ouverte). La recherche ouverte (règle « Instagram » validée par le fondateur le 15 décembre 2026) :
// le champ et « Annuler » en haut de l'écran, le reste effacé (wishlist-panel.tsx). Recherche sans résultat : l'écran vide
// commun (croquis 26).

/** La recherche des Envies ouverte en haut de l'écran (build 11, troisième vague) : un seul mouvement, celui de la
 * recherche de profils du Fil (LayoutAnimation : ce qui est au-dessus du champ s'efface, la ligne du champ monte, et la
 * grille remonte tout en haut en même temps) ; « Réduire les animations » : fondu seul. Le Profil suit l'état
 * (`onSearchChange`, appelé dans le même rendu pour que sa barre du haut parte avec le même mouvement). « Annuler » (et
 * le retour d'Android, seulement tant que le Profil est à l'écran) efface les mots et rend la page. Le site : la même
 * page, sans le mouvement. */
export function useWishlistSearch({
  available,
  query,
  setQuery,
  list,
  onSearchChange,
}: {
  /** Des envies à chercher : la loupe est là. */
  available: boolean;
  query: string;
  setQuery: (query: string) => void;
  /** La grille, remontée tout en haut à l'ouverture. */
  list: { current: ScrollTopTarget | null };
  onSearchChange?: (open: boolean) => void;
}) {
  const reduceMotion = useReduceMotion();
  const [searchOpened, setOpened] = useState(false);
  const searching = available && searchFieldOpen(searchOpened, query);

  function setSearchOpened(open: boolean) {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);
    if (open) scrollTargetToTop(list.current, !reduceMotion);
    setOpened(open);
    onSearchChange?.(open);
  }

  // Ce que voit le Profil suit l'état réel (plus d'envies à chercher : la page revient) ; quittées, sa barre revient.
  useEffect(() => {
    onSearchChange?.(searching);
  }, [searching, onSearchChange]);
  useEffect(() => () => onSearchChange?.(false), [onSearchChange]);

  // Fluidité (30 décembre 2026) : plus d'écriture d'une référence pendant le rendu (le compilateur React la refuse).
  const { cancel } = useStableHandlers({
    cancel: () => {
      setQuery("");
      setSearchOpened(false);
    },
  });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !searching) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        cancel();
        return true;
      });
      return () => subscription.remove();
    }, [searching, cancel])
  );

  return { searchOpened, setSearchOpened, searching };
}

function sortOptions(): { value: WishlistSort; label: string }[] {
  return [
    { value: "recent", label: t.wishlist.sortRecent },
    { value: "price_asc", label: t.wishlist.sortPriceAsc },
    { value: "price_desc", label: t.wishlist.sortPriceDesc },
  ];
}

export function WishlistTools({
  query,
  onQueryChange,
  sort,
  onSortChange,
  total,
  note,
  detail,
  first = false,
  searchOpened,
  setSearchOpened,
  searchHere,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  /** La recherche ouverte par la loupe (gardée par le panneau : il efface le reste de la page pendant ce temps). */
  searchOpened: boolean;
  setSearchOpened: (open: boolean) => void;
  /** Une collection ouverte : la loupe est ici, avant le tri (sa barre garde toute la place du nom) ; ce que VoiceOver lit. */
  searchHere?: string;
  sort: WishlistSort;
  onSortChange: (sort: WishlistSort) => void;
  /** Ligne du total et sa version lue par VoiceOver ; null : rien à afficher. */
  total: { text: string; label: string } | null;
  /** Total calculé sur une partie des envies seulement : le dire. */
  note: string | null;
  /** Une ligne grise sous le total : qui voit la collection ouverte. */
  detail?: string | null;
  /** Rien au-dessus : pas de vide avant la ligne. */
  first?: boolean;
}) {
  const searching = searchFieldOpen(searchOpened, query);
  const currentSort = sortOptions().find((option) => option.value === sort) ?? sortOptions()[0]!;

  const totalLine = total ? (
    // Change avec la recherche ou la puce : annoncée sans couper (site, Android).
    <Text style={[styles.total, searching ? styles.totalUnder : null]} accessibilityLabel={total.label} accessibilityLiveRegion="polite" testID="total-envies">
      {total.text}
    </Text>
  ) : null;

  return (
    <View style={[styles.tools, first || searching ? styles.toolsFirst : null]} testID="outils-envies">
      <View style={styles.row}>
        {searching ? (
          <>
            <SearchField
              value={query}
              onChangeText={onQueryChange}
              placeholder={t.wishlist.searchPlaceholder}
              placeholderShort={t.messages.search}
              accessibilityLabel={t.wishlist.searchLabel}
              // La croix efface les mots ; la recherche reste ouverte.
              clearTestID="effacer-recherche-envies"
              autoFocus={searchOpened}
              maxLength={80}
              style={styles.searchField}
              testID="recherche-envies"
            />
            {/* « Annuler » efface les mots et ferme la recherche : les Envies reviennent (le champ reste ouvert tant qu'un
                texte est là, jamais un filtre invisible). */}
            <SearchCancel
              onPress={() => {
                onQueryChange("");
                setSearchOpened(false);
              }}
              testID="fermer-recherche-envies"
            />
          </>
        ) : (
          <>
            <View style={[styles.totalSlot, searchHere ? null : styles.totalApart]}>
              {totalLine}
              {detail ? <Text style={styles.total}>{detail}</Text> : null}
            </View>
            {/* Le tri, hors de la recherche ouverte (sa ligne : le champ et « Annuler », rien d'autre). Le tri ne change
                que si le choix est nouveau ; VoiceOver lit le tri choisi en entier. */}
            <View style={styles.sortSide}>
              {searchHere ? (
                <Pressable onPress={() => setSearchOpened(true)} style={withPressed(styles.searchHere)} accessibilityRole="button" accessibilityLabel={searchHere} testID="ouvrir-recherche-envies">
                  <SearchIcon size={20} tint={color.encre} />
                </Pressable>
              ) : null}
              <ActionMenu
                label={t.wishlist.sortButtonLabel(currentSort.label)}
                title={t.wishlist.sortLabel}
                actions={sortOptions().map((option) => ({
                  key: option.value,
                  label: option.label,
                  checked: option.value === sort,
                  onPress: () => {
                    if (option.value !== sort) onSortChange(option.value);
                  },
                }))}
                style={styles.sortButton}
                testID="bouton-tri-envies"
              >
                <View style={styles.sort}>
                  <Text style={styles.sortLabel}>
                    {t.wishlist.sortShort[sort]}
                  </Text>
                  <ChevronIcon direction="down" size={14} tint={color.encre} />
                </View>
              </ActionMenu>
            </View>
          </>
        )}
      </View>
      {searching ? totalLine : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

/** Recherche sans résultat : le dire, et proposer de l'effacer (l'écran vide commun, croquis 26). */
export function WishlistSearchEmpty({ message, onClear }: { message: string; onClear: () => void }) {
  return (
    <EmptyState
      icon={<SearchIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
      title={t.wishlist.searchEmptyTitle}
      message={message}
      action={{ label: t.wishlist.clearSearch, onPress: onClear, variant: "tertiary" }}
      testID="recherche-envies-vide"
    />
  );
}

const styles = themedStyles(() => ({
  tools: { marginTop: space.section, paddingBottom: space.cell },
  // Rien au-dessus : la recherche ouverte en haut de l'écran.
  toolsFirst: { marginTop: 0 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.cell },
  searchField: { flex: 1, minWidth: 180 },
  totalSlot: { flex: 1, minWidth: 140 },
  // Au moins 24 de vide avant le tri (la loupe a déjà le sien).
  totalApart: { paddingRight: space.cell },
  // La zone de 44 pt du menu du tri, sans grandir la ligne ; le « ⌄ » finit sur la marge.
  sortSide: { marginLeft: "auto", flexDirection: "row", alignItems: "center", marginVertical: (lineHeight.secondary - size.touchTarget) / 2 },
  sortButton: { alignItems: "flex-end" },
  searchHere: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  sort: { flexDirection: "row", alignItems: "center", gap: space.xs, marginRight: -3 },
  sortLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, flexShrink: 1 },
  total: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  totalUnder: { marginTop: space.sm },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
}));
