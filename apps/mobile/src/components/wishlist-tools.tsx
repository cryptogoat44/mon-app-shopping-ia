import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, LayoutAnimation, Platform, Pressable, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { t } from "@/i18n";
import { searchFieldOpen, type WishlistSort } from "@/lib/wishlist-view";
import { scrollTargetToTop, type ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { useReduceMotion } from "@/lib/use-reduce-motion";
// Le mouvement de la recherche de profils du Fil : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { ChevronIcon, CloseIcon, SearchIcon } from "@/components/icons";
import { ActionMenu } from "@/components/action-menu";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { themedStyles } from "@/theme/themed-styles";

// Écran Envies (2026-11-09, lib/wishlist-view.ts) : en haut de la liste, la
// recherche (nom ou boutique), le tri (« Récentes », « Prix croissant »,
// « Prix décroissant ») et la ligne du total. Le tri est annoncé comme un
// groupe de boutons radio ; sur le site, l'état passe par aria-checked
// (react-native-web ignore accessibilityState). Zones tactiles de 44 points
// au moins.
// Retours du build 2 (« ça prend beaucoup trop de place ») : une seule ligne.
// À gauche le total ; à droite une loupe, qui ouvre le champ de recherche à
// la place de la ligne, et un bouton qui montre le tri choisi en court
// (« Prix ↑ ») et ouvre les trois choix dans une petite feuille. La ligne
// passe sur deux lignes en grand texte (flexWrap, minHeight).
// Build 11, troisième vague (règle « Instagram » validée par le fondateur le
// 15 décembre 2026 : taper dans une recherche la monte en haut de l'écran, le
// reste de la page s'efface, les résultats dessous, « Annuler » pour en
// sortir) : la loupe ouvre la recherche des Envies en haut de l'écran
// (wishlist-panel.tsx efface le reste, comme la recherche de profils du Fil) ;
// sur sa ligne, le champ (une croix efface les mots) et « Annuler », qui
// efface les mots et rend les Envies. L'état ouvert vient du panneau.
// Charte d'homogénéité (16 décembre 2026, règles R2, R5, R16, R22) : le tri s'ouvre dans le menu déroulant d'iOS
// accroché à sa pastille (croquis 17 « Trier, menu d'iOS »), la coche sur le tri en cours (ailleurs, la feuille commune
// avec les mêmes lignes cochables) ; la pastille est celle du tri des résultats. Le champ de recherche a la forme de
// celui de Spotter en haut de l'écran (coins de 12, croquis 14), son texte d'attente dans le gris lisible sur son fond.
// Recherche sans résultat : l'écran vide commun (croquis 26), « Effacer la recherche » en seule action.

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

  const cancelRef = useRef(() => {});
  cancelRef.current = () => {
    setQuery("");
    setSearchOpened(false);
  };
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !searching) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        cancelRef.current();
        return true;
      });
      return () => subscription.remove();
    }, [searching])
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
  searchOpened,
  setSearchOpened,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  /** La recherche ouverte par la loupe (gardée par le panneau : il efface le reste de la page pendant ce temps). */
  searchOpened: boolean;
  setSearchOpened: (open: boolean) => void;
  sort: WishlistSort;
  onSortChange: (sort: WishlistSort) => void;
  /** Ligne du total et sa version lue par VoiceOver ; null : rien à afficher. */
  total: { text: string; label: string } | null;
  /** Total calculé sur une partie des envies seulement : le dire. */
  note: string | null;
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
    <View style={styles.tools} testID="outils-envies">
      <View style={styles.row}>
        {searching ? (
          <>
            <View style={styles.searchBar}>
              <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={onQueryChange}
                placeholder={t.wishlist.searchPlaceholder}
                placeholderTextColor={color.acierSurPlinthe}
                accessibilityLabel={t.wishlist.searchLabel}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                // Build 11 (revue des champs, 14 décembre 2026) : un champ de recherche, jamais la bulle « Remplir » d'iOS.
                textContentType="none"
                autoComplete="off"
                importantForAutofill="no"
                autoFocus={searchOpened}
                returnKeyType="search"
                // Le clavier suit le thème de l'app (R12), pas celui du téléphone.
                keyboardAppearance={getActiveScheme()}
                maxLength={80}
                testID="recherche-envies"
              />
              {/* La croix efface les mots ; la recherche reste ouverte. */}
              {query.length > 0 ? (
                <Pressable
                  onPress={() => onQueryChange("")}
                  style={({ pressed }) => [styles.clear, pressed ? pressedStyle : null]}
                  accessibilityRole="button"
                  accessibilityLabel={t.wishlist.clearSearch}
                  testID="effacer-recherche-envies"
                >
                  <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
                </Pressable>
              ) : null}
            </View>
            {/* « Annuler » efface les mots et ferme la recherche : les Envies reviennent (le champ reste ouvert tant qu'un
                texte est là, jamais un filtre invisible). */}
            <Pressable
              onPress={() => {
                onQueryChange("");
                setSearchOpened(false);
              }}
              style={({ pressed }) => [styles.cancel, pressed ? pressedStyle : null]}
              accessibilityRole="button"
              testID="fermer-recherche-envies"
            >
              <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <View style={styles.totalSlot}>{totalLine}</View>
            <Pressable
              onPress={() => setSearchOpened(true)}
              style={({ pressed }) => [styles.iconButton, pressed ? pressedStyle : null]}
              accessibilityRole="button"
              accessibilityLabel={t.wishlist.searchLabel}
              testID="ouvrir-recherche-envies"
            >
              <SearchIcon size={22} tint={color.encre} strokeWidth={1.6} />
            </Pressable>
            {/* Le tri, hors de la recherche ouverte (sa ligne : le champ et « Annuler », rien d'autre). Le tri ne change
                que si le choix est nouveau ; VoiceOver lit le tri choisi en entier. */}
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
              <View style={styles.sortChip}>
                <Text style={styles.sortChipLabel} numberOfLines={1}>
                  {t.wishlist.sortShort[sort]}
                </Text>
                <ChevronIcon direction="down" size={14} tint={color.encre} strokeWidth={1.7} />
              </View>
            </ActionMenu>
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
  tools: { paddingBottom: space.sm },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.xs, minHeight: size.touchTarget },
  totalSlot: { flex: 1, minWidth: 140 },
  // Le champ de Spotter en haut de l'écran (components/recent-searches.tsx, croquis 14) : plein, coins de 12.
  searchBar: {
    flex: 1,
    minWidth: 180,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: size.touchTarget,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: space.sm },
  clear: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  iconButton: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // « Annuler », à droite du champ, comme la recherche de profils du Fil (components/profile-search.tsx).
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center", paddingLeft: space.sm },
  cancelLabel: { fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
  // La zone de 44 pt du menu du tri ; la pastille de 32 pt dessinée dedans (celle du tri des résultats, croquis 17).
  sortButton: {
    minWidth: size.touchTarget,
    minHeight: size.touchTarget,
  },
  sortChip: {
    minHeight: 32,
    paddingVertical: space.xs,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
  },
  sortChipLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre, flexShrink: 1 },
  total: { fontSize: font.caption, color: color.encre, fontWeight: weight.semibold, lineHeight: lineHeight.caption },
  totalUnder: { marginTop: space.xs },
  note: { fontSize: font.caption, color: color.acier, marginTop: 2, lineHeight: lineHeight.caption },
}));
