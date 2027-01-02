// Fluidité (30 décembre 2026) : une liste relue (retour sur un onglet, « tirer pour relire ») arrive en objets tout neufs, même
// quand rien n'a changé : chaque ligne se redessinait alors. Les éléments identiques gardent ici leur objet d'avant, et une
// liste sans rien de nouveau est rendue telle quelle : une ligne mémorisée ne se redessine que si ce qu'elle montre change.
// Logique pure, testée ; aucun import de React Native.

/** `next`, avec les objets de `current` pour tout ce qui n'a pas changé ; `current` lui-même si rien n'a changé. */
export function keepUnchanged<T extends { id: string }>(current: readonly T[] | null, next: readonly T[]): T[] {
  if (!current) return [...next];
  const before = new Map(current.map((item) => [item.id, item]));
  let same = current.length === next.length;
  const kept = next.map((item, index) => {
    const old = before.get(item.id);
    const shown = old !== undefined && (old === item || JSON.stringify(old) === JSON.stringify(item)) ? old : item;
    if (current[index] !== shown) same = false;
    return shown;
  });
  return same ? (current as T[]) : kept;
}

/** La même règle pour une page de liste (ses éléments, et le repère de sa suite). */
export function keepSamePage<T extends { id: string }, P extends { items: T[]; nextCursor: string | null }>(current: P | null, next: P): P {
  if (!current) return next;
  const items = keepUnchanged(current.items, next.items);
  return items === current.items && current.nextCursor === next.nextCursor ? current : { ...next, items };
}

/** La même règle pour des valeurs rangées par clé (les cloches des envies) : `current` lui-même si rien n'a changé. */
export function keepSameEntries<K, V>(current: ReadonlyMap<K, V>, next: ReadonlyMap<K, V>): ReadonlyMap<K, V> {
  let same = current.size === next.size;
  const kept = new Map<K, V>();
  for (const [key, value] of next) {
    const old = current.get(key);
    const shown = old !== undefined && (old === value || JSON.stringify(old) === JSON.stringify(value)) ? old : value;
    if (old !== shown) same = false;
    kept.set(key, shown);
  }
  return same ? current : kept;
}
