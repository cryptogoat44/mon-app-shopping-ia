// Retours du build 4, point 3 (capture 15) : « quand on descend on pourrait
// toujours avoir la barre de recherche qui s'affiche. Je te parle de
// l'historique ici. » La liste de l'accueil rend des lignes typées : le champ
// de recherche (ligne collante), la phrase de la règle du quota, puis les
// cases par paires. Avec `numColumns`, chaque ligne serait une rangée de deux
// cases : on ne pourrait pas y glisser une ligne pleine largeur collante.
// Logique pure, testée (aucun import : lue par vitest).

export type HistoryRow<T> = { kind: "field" } | { kind: "lead" } | { kind: "pair"; left: T; right: T | null };

/** Le champ de l'historique est-il affiché ? Comme avant : jamais tant que
 * l'historique n'est pas lu, ni quand il est vide, ni quand sa première
 * lecture a échoué (« Réessayer » s'affiche alors sous le titre). Une
 * recherche sans résultat le garde (on doit pouvoir corriger ses mots). */
export function historyFieldShown(history: { loaded: boolean; empty: boolean; status: string }): boolean {
  const failedFirst = history.status === "failed" && !history.loaded;
  return !failedFirst && history.loaded && !history.empty;
}

/** Les lignes de la liste : le champ et la phrase (quand le champ est affiché),
 * puis les cases deux par deux ; un nombre impair laisse une case vide à droite
 * de la dernière (la case seule garde sa demi-largeur, jamais étirée). */
export function historyRows<T>(entries: readonly T[], fieldShown: boolean): HistoryRow<T>[] {
  const rows: HistoryRow<T>[] = fieldShown ? [{ kind: "field" }, { kind: "lead" }] : [];
  for (let i = 0; i < entries.length; i += 2) rows.push({ kind: "pair", left: entries[i]!, right: entries[i + 1] ?? null });
  return rows;
}

/** Indices collants à donner à la liste : celui de la ligne du champ, en
 * comptant l'en-tête de la liste (React Native décale de 1 quand il y en a un) ;
 * aucun sans champ. Piège de l'étude (une ScrollView compte ses enfants nuls
 * sur le site, pas sur l'iPhone) : sans objet ici, la FlatList retraduit
 * l'indice sur ses propres cellules, jamais nulles, de la même façon sur les
 * deux (VirtualizedList de React Native et de react-native-web). */
export function historyStickyIndices<T>(rows: readonly HistoryRow<T>[], hasListHeader: boolean): number[] {
  const index = rows.findIndex((row) => row.kind === "field");
  return index < 0 ? [] : [index + (hasListHeader ? 1 : 0)];
}

/** Clé stable d'une ligne : le champ ne change jamais de clé (il garde son texte et le clavier). */
export function historyRowKey<T>(row: HistoryRow<T>, idOf: (entry: T) => string): string {
  return row.kind === "pair" ? `paire-${idOf(row.left)}` : row.kind === "field" ? "champ" : "regle";
}

// Taper dans le champ accroché (ou toucher sa croix) vide la liste le temps de
// la recherche : sans rien de plus, la liste devient plus courte que l'endroit
// où l'on était, revient tout en haut, et le champ retombe sous tout l'en-tête
// de Spotter. Tant que l'on tape dans le champ accroché, un pied de liste
// assez haut l'en empêche, et la liste est ramenée sur le champ.

/** Le champ est-il accroché en haut ? La liste est descendue jusqu'à lui ou
 * plus bas (`fieldY` : sa position dans la liste ; inconnue tant qu'elle n'est
 * pas mesurée, et alors jamais accroché). 1 point de marge pour les arrondis. */
export function historyFieldPinned(scrollY: number, fieldY: number | null): boolean {
  return fieldY !== null && fieldY > 0 && scrollY >= fieldY - 1;
}

/** Garder le champ en haut ? Décidé à chaque frappe ou toucher de la croix
 * (`pinnedAtEdit` : le champ était accroché à ce moment-là) ; relâché quand
 * tout l'historique est revenu (champ vide, plus rien en cours). */
export function historyHoldsField(pinnedAtEdit: boolean, history: { text: string; query: string | null; status: string }): boolean {
  return pinnedAtEdit && !(history.text === "" && history.query === null && history.status !== "loading");
}

/** Hauteur ajoutée sous le pied de liste pendant que le champ est gardé en
 * haut : juste ce qui manque pour que la liste puisse rester descendue sur le
 * champ (`fieldY + listHeight` de contenu), jamais un écran de vide sous des
 * résultats qui le remplissent déjà (la grille comme avant, et la page suivante
 * demandée au même moment qu'avant). `contentHeight` : hauteur mesurée du
 * contenu SANS cet ajout, pour les lignes affichées ; `null` tant qu'elle n'est
 * pas mesurée pour elles (la liste vient de se vider) : on garde alors la
 * hauteur de la liste moins celle du champ, pour que le champ ne retombe pas
 * avant la mesure. Aucune hors frappe dans le champ accroché. */
export function historyFooterExtra(
  holding: boolean,
  fieldY: number | null,
  listHeight: number,
  fieldRowHeight: number,
  contentHeight: number | null
): number {
  if (!holding || fieldY === null) return 0;
  if (contentHeight === null) return Math.max(0, Math.round(listHeight - fieldRowHeight));
  return Math.max(0, Math.ceil(fieldY + listHeight - contentHeight));
}
