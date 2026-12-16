import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, LayoutAnimation, Platform, Pressable, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { color, font, radius, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { searchFieldOpen, type WishlistSort } from "@/lib/wishlist-view";
import { scrollTargetToTop, type ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { useReduceMotion } from "@/lib/use-reduce-motion";
// Le mouvement de la recherche de profils du Fil : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";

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
  const [sortOpen, setSortOpen] = useState(false);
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
              <SearchIcon size={18} tint={color.acier} strokeWidth={1.6} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={onQueryChange}
                placeholder={t.wishlist.searchPlaceholder}
                placeholderTextColor={color.acier}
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
                maxLength={80}
                testID="recherche-envies"
              />
              {/* La croix efface les mots ; la recherche reste ouverte. */}
              {query.length > 0 ? (
                <Pressable onPress={() => onQueryChange("")} style={styles.iconButton} accessibilityRole="button" accessibilityLabel={t.wishlist.clearSearch} testID="effacer-recherche-envies">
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
              style={styles.cancel}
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
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel={t.wishlist.searchLabel}
              testID="ouvrir-recherche-envies"
            >
              <SearchIcon size={20} tint={color.encre} strokeWidth={1.6} />
            </Pressable>
            {/* Le tri, hors de la recherche ouverte (sa ligne : le champ et « Annuler », rien d'autre). */}
            <Pressable
              onPress={() => setSortOpen(true)}
              style={styles.sortButton}
              accessibilityRole="button"
              accessibilityLabel={t.wishlist.sortButtonLabel(currentSort.label)}
              testID="bouton-tri-envies"
            >
              <Text style={styles.sortButtonLabel} numberOfLines={1}>
                {t.wishlist.sortShort[sort]} ▾
              </Text>
            </Pressable>
          </>
        )}
      </View>
      {searching ? totalLine : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      {/* Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu,
          la feuille qui monte, glisser vers le bas pour fermer. */}
      <Sheet visible={sortOpen} onClose={() => setSortOpen(false)} style={styles.sheet}>
        <Text style={styles.sheetTitle} accessibilityRole="header">
          {t.wishlist.sortLabel}
        </Text>
        <View style={styles.radios} accessibilityRole="radiogroup" accessibilityLabel={t.wishlist.sortLabel}>
          {sortOptions().map((option) => {
            const selected = option.value === sort;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                aria-checked={selected}
                accessibilityLabel={option.label}
                onPress={() => {
                  if (!selected) onSortChange(option.value);
                  setSortOpen(false);
                }}
                style={[styles.radio, selected ? styles.radioActive : null]}
                testID={`tri-envies-${option.value}`}
              >
                <Text style={[styles.radioLabel, selected ? styles.radioLabelActive : null]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable style={styles.closeButton} onPress={() => setSortOpen(false)} accessibilityRole="button">
          <Text style={styles.closeLabel}>{t.common.close}</Text>
        </Pressable>
      </Sheet>
    </View>
  );
}

/** Recherche sans résultat : le dire, et proposer de l'effacer. */
export function WishlistSearchEmpty({ message, onClear }: { message: string; onClear: () => void }) {
  return (
    <View style={styles.empty} testID="recherche-envies-vide">
      <Text style={styles.emptyText}>{message}</Text>
      <Pressable style={styles.emptyButton} onPress={onClear} accessibilityRole="button">
        <Text style={styles.emptyButtonLabel}>{t.wishlist.clearSearch}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  tools: { paddingBottom: space.sm },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.xs, minHeight: size.touchTarget },
  totalSlot: { flex: 1, minWidth: 140 },
  searchBar: {
    flex: 1,
    minWidth: 180,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: size.touchTarget,
    backgroundColor: color.plinthe,
    borderRadius: radius.full,
    paddingLeft: space.md,
  },
  searchInput: { flex: 1, fontSize: font.secondary, color: color.encre, paddingVertical: 10 },
  iconButton: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // « Annuler », à droite du champ, comme la recherche de profils du Fil (components/profile-search.tsx).
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center", paddingLeft: space.sm },
  cancelLabel: { fontSize: font.body, color: color.encre },
  sortButton: {
    minWidth: size.touchTarget,
    minHeight: size.touchTarget,
    paddingHorizontal: space.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.filet,
    alignItems: "center",
    justifyContent: "center",
  },
  sortButtonLabel: { fontSize: font.caption, color: color.encre, fontWeight: "600" },
  total: { fontSize: font.caption, color: color.encre, fontWeight: "600", lineHeight: 18 },
  totalUnder: { marginTop: space.xs },
  note: { fontSize: font.caption, color: color.acier, marginTop: 2, lineHeight: 18 },
  sheet: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.sm },
  sheetTitle: { fontSize: font.body, fontWeight: "600", color: color.encre },
  radios: { gap: space.xs },
  radio: { minHeight: size.touchTarget, borderRadius: radius.md, borderWidth: 1, borderColor: color.filet, justifyContent: "center", paddingHorizontal: space.md },
  radioActive: { backgroundColor: color.vert, borderColor: color.vert },
  radioLabel: { fontSize: font.secondary, color: color.encre },
  radioLabelActive: { color: color.blanc, fontWeight: "600" },
  closeButton: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center", marginTop: space.xs },
  closeLabel: { fontSize: font.secondary, fontWeight: "600", color: color.encre },
  empty: { alignItems: "center", paddingHorizontal: space.md, paddingTop: space.lg },
  emptyText: { fontSize: font.secondary, color: color.acier, textAlign: "center", lineHeight: 20 },
  emptyButton: { minHeight: size.touchTarget, justifyContent: "center", paddingHorizontal: space.md, marginTop: space.xs },
  emptyButtonLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600" },
}));
