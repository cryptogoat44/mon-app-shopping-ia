// Build 11 (point 8, décision du fondateur du 14 décembre 2026) : dans
// Profil › Envies, changer de puce (« Toutes », « Montres »…) remontrait un
// squelette et une roue pendant 2 s à chaque fois. Les envies déjà lues de
// chaque puce restent en mémoire le temps de la session de l'app : la puce
// déjà vue s'affiche tout de suite, relue sans bruit derrière
// (components/wishlist-panel.tsx) ; le squelette, seulement à la toute
// première lecture.
// Un seul compte à la fois : un autre compte connecté sur le téléphone ne
// retrouve jamais les envies du précédent (tout est oublié dès qu'il lit ou
// garde quelque chose). Rien n'est écrit sur l'appareil.
// Logique pure, testée. Imports relatifs : fichier testé par vitest.
import { removals } from "./undo-removal";
import type { WishlistPageOf } from "./wishlist-view";

/** « Toutes » n'a pas d'identifiant de collection. */
const ALL = "\u0000toutes";

let owner: string | null = null;
const lists = new Map<string, WishlistPageOf<unknown>>();
/** Une envie créée depuis la dernière lecture complète : le nombre n'est plus sûr. */
let countStale = false;

function keyOf(collectionId: string | null): string {
  return collectionId ?? ALL;
}

/** Les envies lues la dernière fois pour cette puce et ce compte ; null : jamais lues pendant cette session. */
export function cachedWishlist<T>(userId: string | null | undefined, collectionId: string | null): WishlistPageOf<T> | null {
  if (!userId || userId !== owner) return null;
  return (lists.get(keyOf(collectionId)) as WishlistPageOf<T> | undefined) ?? null;
}

/** Garde la dernière lecture réussie d'une puce. Un autre compte : tout ce qui était gardé est oublié d'abord. */
export function keepWishlist<T>(userId: string | null | undefined, collectionId: string | null, list: WishlistPageOf<T>): void {
  if (!userId) return;
  if (userId !== owner) {
    lists.clear();
    owner = userId;
  }
  lists.set(keyOf(collectionId), list);
  if (collectionId === null) countStale = false;
  notify();
}

/** Le nombre d'envies à écrire dans l'onglet du Profil (version 6) : connu seulement quand la liste entière est gardée
 * (aucune suite à lire) et que rien n'a été ajouté depuis ; sinon rien, jamais un nombre faux. Une envie retirée avec
 * « Annuler » ne compte plus dès qu'elle est cachée, comme dans la grille. Aucun appel de plus. */
export function knownWishCount(userId: string | null | undefined): number | undefined {
  const all = cachedWishlist<{ id: string }>(userId, null);
  if (!all || all.nextCursor !== null || countStale) return undefined;
  return all.items.filter((wish) => !removals.hidden("wish", wish.id)).length;
}

/** Une envie vient d'être gardée, où que ce soit (lib/api.ts) : déjà dans la liste, rien ne change ; sinon le nombre
 * redevient inconnu jusqu'à la prochaine lecture complète. */
export function noteWishAdded(id: string): void {
  const all = lists.get(ALL) as WishlistPageOf<{ id: string }> | undefined;
  if (all?.items.some((wish) => wish.id === id)) return;
  countStale = true;
  notify();
}

/** Une envie vient d'être effacée par le serveur, où que ce soit (lib/api.ts) : ôtée de toutes les listes gardées. */
export function noteWishRemoved(id: string): void {
  for (const [key, list] of lists) lists.set(key, { ...list, items: (list.items as { id: string }[]).filter((wish) => wish.id !== id) });
  notify();
}

const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

/** Prévenu à chaque liste gardée ou oubliée, et à chaque retrait caché ou annulé (useSyncExternalStore) ; rend de quoi
 * se désabonner. */
export function onWishlistKept(listener: () => void): () => void {
  listeners.add(listener);
  const stopRemovals = removals.subscribe(listener);
  return () => {
    listeners.delete(listener);
    stopRemovals();
  };
}

/** Une collection supprimée : sa liste gardée aussi. */
export function forgetWishlist(userId: string | null | undefined, collectionId: string | null): void {
  if (userId && userId === owner) lists.delete(keyOf(collectionId));
  notify();
}

/** Tests : repartir de rien. */
export function __resetWishlistCache(): void {
  lists.clear();
  owner = null;
  countStale = false;
}
