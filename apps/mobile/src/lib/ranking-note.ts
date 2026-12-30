// La mention du classement (demande de la relecture juridique, 30 décembre 2026) : sur l'écran Résultat, un simple texte
// discret dit comment la liste AFFICHÉE est rangée. Il ne se touche pas : « À propos ⓘ » reste la seule explication
// (croquis 47 « Une seule explication », validé par le fondateur ; components/about-results.tsx). Il n'affirme jamais
// plus que ce qui est vrai :
// - un tri par prix choisi par le membre : il dit ce tri ;
// - « Pertinence » : « Classés par ressemblance » seulement quand le serveur l'a dit (`rankedByLikeness`, réponse du
//   lancement) et que rien n'est passé devant ; vos mots, ou la pièce chez sa marque, sont dits quand ils passent avant ;
// - sinon (recherche rouverte, ancien serveur, aucune recherche visuelle) : null, rien n'est écrit.
// Logique pure, testée. Imports relatifs : fichier lu par vitest.
import type { SpotResult } from "../api/types";
import { allPieces } from "./result-sections";
import type { ResultSort } from "./result-sort";

export type RankingNote = "likeness" | "words" | "brand" | "price_asc" | "price_desc";

type RankedResult = Pick<SpotResult, "pieces" | "complement" | "sortedByWords" | "rankedByLikeness">;

export function rankingNote(result: RankedResult, sort: ResultSort): RankingNote | null {
  if (sort !== "relevance") return sort;
  if (result.rankedByLikeness !== true || result.pieces.length === 0) return null;
  if (result.sortedByWords === true) return "words";
  // La pièce chez sa marque passe en tête (lib/price-first.ts, brandPieceIndex et brandFirst), jamais dans « vos mots ».
  return allPieces(result).some((piece) => piece.brandShop === true && piece.origin !== "words") ? "brand" : "likeness";
}
