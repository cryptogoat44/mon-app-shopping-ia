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
import type { WishlistPageOf } from "./wishlist-view";

/** « Toutes » n'a pas d'identifiant de collection. */
const ALL = "\u0000toutes";

let owner: string | null = null;
const lists = new Map<string, WishlistPageOf<unknown>>();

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
  for (const listener of listeners) listener();
}

/** Le nombre d'envies à écrire dans l'onglet du Profil (version 6) : connu seulement quand la liste entière est gardée
 * (aucune suite à lire) ; sinon rien, jamais un nombre faux. Aucun appel de plus. */
export function knownWishCount(userId: string | null | undefined): number | undefined {
  const all = cachedWishlist<unknown>(userId, null);
  return all && all.nextCursor === null ? all.items.length : undefined;
}

const listeners = new Set<() => void>();

/** Prévenu à chaque liste gardée ou oubliée (useSyncExternalStore) ; rend de quoi se désabonner. */
export function onWishlistKept(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Une collection supprimée : sa liste gardée aussi. */
export function forgetWishlist(userId: string | null | undefined, collectionId: string | null): void {
  if (userId && userId === owner) lists.delete(keyOf(collectionId));
  for (const listener of listeners) listener();
}

/** Tests : repartir de rien. */
export function __resetWishlistCache(): void {
  lists.clear();
  owner = null;
}
