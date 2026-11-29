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
