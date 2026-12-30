// Le Fil garde la place du membre (analyse « fluidité » du 16 décembre 2026, point 2) : avant, chaque retour sur le Fil
// (après les commentaires d'une publication, un profil, Messages) relisait la première page et REMPLAÇAIT toute la
// liste et sa suite : un membre descendu à la 22e publication revenait sur une liste coupée à 15, et perdait sa place
// sur le geste le plus courant d'un fil. Désormais, comme l'historique de Spotter (lib/recent-searches.ts), la première
// page relue est FUSIONNÉE avec ce qui est déjà affiché :
// - les publications déjà là prennent leur état frais (j'aime, commentaires, texte) sans bouger ;
// - celles qui ont disparu de cette première page (supprimées, masquées, auteur bloqué) partent ;
// - les pages déjà chargées en dessous et leur suite restent ;
// - les nouvelles publications du haut n'arrivent que si la liste est tout en haut (sinon elles pousseraient ce que
//   le membre regarde) ; elles viendront au prochain « tirer pour relire ».
// Logique pure, testée ; aucun import de React Native.

/** Ce que la fusion renvoie : la liste à afficher, et faut-il reprendre la suite de la page relue (`resetCursor`). */
export interface FeedFocusMerge<T> {
  posts: T[];
  resetCursor: boolean;
}

/** La première page relue au retour sur le Fil (`page`), fusionnée avec la liste affichée (`current`, null : rien
 * d'affiché). `atTop` : la liste est tout en haut (les nouvelles publications peuvent paraître). */
export function mergeFeedOnFocus<T extends { id: string }>(current: readonly T[] | null, page: readonly T[], atTop: boolean): FeedFocusMerge<T> {
  if (current === null || current.length === 0 || page.length === 0) return { posts: [...page], resetCursor: true };
  const known = new Set(current.map((post) => post.id));
  const fresh = new Map(page.map((post) => [post.id, post]));
  // Les nouvelles du haut : seulement liste tout en haut (sinon, elles attendent le prochain « tirer pour relire »).
  const head = atTop ? page : page.filter((post) => known.has(post.id));
  const lastAt = current.findIndex((post) => post.id === page[page.length - 1]!.id);
  if (lastAt !== -1) {
    // La page relue recouvre le début de la liste jusqu'à sa dernière publication : elle le remplace (états frais,
    // disparues retirées) ; la suite déjà chargée reste, et sa suite aussi.
    return { posts: [...head, ...current.slice(lastAt + 1)], resetCursor: false };
  }
  // La page relue ne finit sur rien d'affiché (beaucoup de nouveautés d'un coup, cas rare). Liste tout en haut et
  // rien de plus que la première page : la page relue la remplace, avec sa suite.
  if (atTop && current.length <= page.length) return { posts: [...page], resetCursor: true };
  // Sinon, ce qui est affiché reste à sa place, avec son état frais ; les nouvelles du haut seulement liste tout en haut.
  const added = atTop ? page.filter((post) => !known.has(post.id)) : [];
  return { posts: [...added, ...current.map((post) => fresh.get(post.id) ?? post)], resetCursor: false };
}

let ownPost = false;

/** Le membre vient de publier depuis un autre écran (un essai) : au prochain retour, le Fil s'ouvre tout en haut, sur sa
 * publication, où qu'il en était. */
export function noteOwnPost(): void {
  ownPost = true;
}

/** Vrai une seule fois après `noteOwnPost`. */
export function takeOwnPost(): boolean {
  const noted = ownPost;
  ownPost = false;
  return noted;
}
