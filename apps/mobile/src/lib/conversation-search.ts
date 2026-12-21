// Croquis 53, variante A (validée par le fondateur le 16 décembre 2026) : le champ « Rechercher » au-dessus de la liste
// des conversations (l'onglet Messages). Le serveur n'a pas de recherche de conversations : le champ filtre, sur le
// téléphone, celles qui sont déjà chargées (invitations comprises), par le nom affiché ou le nom d'utilisateur de
// l'autre membre. Rien ne part au serveur. Logique pure, testée ; imports relatifs : fichier lu par vitest.
import type { ConversationSummary } from "@monapp/shared-types";
import { searchKey } from "./wishlist-view";

/** Les mots tapés, comparables (minuscules, sans accents) ; « @camille » cherche « camille ». */
function searchWords(query: string): string[] {
  return searchKey(query.replace(/@/g, " ")).split(" ").filter(Boolean);
}

/** La recherche est-elle vide (rien de tapé, ou seulement des espaces et des « @ ») ? */
export function isBlankConversationSearch(query: string): boolean {
  return searchWords(query).length === 0;
}

/** Les éléments dont la personne (`person`) répond à la recherche : chaque mot tapé se trouve dans son nom affiché ou
 * son nom d'utilisateur (« élise » trouve « Elise », « cam d » trouve « camille.d »). Recherche vide : tous, dans le
 * même ordre. Retours du build 11 (point 12) : la même règle sert aux listes Abonnés et Abonnements
 * (lib/member-lists.ts, membersMatching). */
export function peopleMatching<T>(list: readonly T[], query: string, person: (item: T) => { displayName: string; username: string }): T[] {
  const words = searchWords(query);
  if (words.length === 0) return [...list];
  return list.filter((item) => {
    const { displayName, username } = person(item);
    const haystack = `${searchKey(displayName)} ${searchKey(username)}`;
    return words.every((word) => haystack.includes(word));
  });
}

/** Les conversations dont l'autre membre répond à la recherche (peopleMatching). */
export function conversationsMatching<T extends Pick<ConversationSummary, "other">>(list: readonly T[], query: string): T[] {
  return peopleMatching(list, query, ({ other }) => other);
}
