import { Text, View } from "react-native";
import { t } from "@/i18n";
import type { MenuAction } from "@/lib/native-menus";
import type { ResultSort, ResultView } from "@/lib/result-sort";
import { Button } from "@/components/button";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Tri et filtres des résultats (2026-11-08, lib/result-sort.ts) : « Pertinence », « Prix croissant », « Prix
// décroissant », « Avec prix seulement », « En stock seulement ».
// Version 6 : plus de rangée de pastilles. Le titre de la page (« 9 propositions ⌄ ») et « Pertinence ⌄ », à droite
// d'« Autres propositions », ouvrent le même menu d'iOS ; ce qui est choisi reste écrit à l'écran : le tri à droite du
// titre de chaque partie, les filtres sous le titre de la page.
// Le menu coche le tri en cours ; le tri ne change que si le choix est nouveau.

function sortOptions(): { value: ResultSort; label: string }[] {
  return [
    { value: "relevance", label: t.result.sortRelevance },
    { value: "price_asc", label: t.result.sortPriceAsc },
    { value: "price_desc", label: t.result.sortPriceDesc },
  ];
}

/** Le tri en cours (« Pertinence »). */
export function sortName(view: ResultView): string {
  return (sortOptions().find((option) => option.value === view.sort) ?? sortOptions()[0]!).label;
}

/** Les filtres choisis, écrits sous le titre ; rien sinon (le tri est écrit à droite d'« Autres propositions »). */
export function activeView(view: ResultView): string | undefined {
  const parts = [view.withPriceOnly ? t.result.withPriceShort : null, view.inStockOnly ? t.result.inStockShort : null].filter((part) => part !== null);
  return parts.length > 0 ? parts.map((part, index) => (index === 0 ? part : part.toLocaleLowerCase())).join(", ") : undefined;
}

/** Les lignes du menu. `stockShown` : « En stock seulement », quand une offre dit son stock ou qu'il est déjà choisi
 * (lib/result-sort.ts, stockFilterShown). */
export function viewActions(view: ResultView, onChange: (view: ResultView) => void, stockShown: boolean): MenuAction[] {
  const actions: MenuAction[] = sortOptions().map((option) => ({
    key: `sort-${option.value}`,
    label: option.label,
    checked: option.value === view.sort,
    onPress: () => {
      if (option.value !== view.sort) onChange({ ...view, sort: option.value });
    },
  }));
  actions.push({ key: "with-price-only", label: t.result.withPriceOnly, checked: view.withPriceOnly, onPress: () => onChange({ ...view, withPriceOnly: !view.withPriceOnly }) });
  if (stockShown) actions.push({ key: "in-stock-only", label: t.result.inStockOnly, checked: view.inStockOnly === true, onPress: () => onChange({ ...view, inStockOnly: !view.inStockOnly }) });
  return actions;
}

/** « En stock seulement » choisi et plus aucune proposition à montrer (avec ou sans « Avec prix seulement ») : le dire, et
 * retirer les deux filtres d'un toucher. `others` : la grande carte est restée, estompée (build 11, point 7a). */
export function FiltersEmpty({ others = false, onShowAll }: { others?: boolean; onShowAll: () => void }) {
  return <NothingShown testID="filters-empty" text={others ? t.result.filtersEmptyOthers : t.result.filtersEmpty} action={t.result.showAllWithoutFilters} onPress={onShowAll} />;
}

/** « Avec prix seulement » et aucune proposition avec prix (pour l'instant :
 * les boutiques peuvent encore en apporter) : le dire, et proposer de tout
 * afficher, plutôt qu'une page vide. */
export function WithPriceOnlyEmpty({ onShowAll }: { onShowAll: () => void }) {
  return <NothingShown testID="with-price-only-empty" text={t.result.noPriceTitle} action={t.result.showAllProposals} onPress={onShowAll} />;
}

/** Une phrase et sa sortie, en texte seul, à la place de la grille. */
function NothingShown({ text, action, onPress, testID }: { text: string; action: string; onPress: () => void; testID: string }) {
  return (
    <View style={styles.empty} testID={testID}>
      <Text style={styles.emptyText}>{text}</Text>
      <Button variant="tertiary" label={action} onPress={onPress} style={styles.emptyButton} />
    </View>
  );
}

const styles = themedStyles(() => ({
  empty: { marginTop: space.md, alignItems: "flex-start" },
  emptyText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  // Le texte du bouton sur la marge (sa zone de toucher dépasse).
  emptyButton: { marginLeft: -space.sm },
}));
