// La mention du classement (demande de la relecture juridique, 30 décembre 2026) : sur l'écran Résultat, une ligne
// discrète dit comment la liste AFFICHÉE est rangée ; touchée, elle ouvre « Comment nous classons les résultats »
// (components/about-results.tsx). Elle n'affirme jamais plus que ce qui est vrai :
// - un tri par prix choisi par le membre : elle dit ce tri ;
// - « Pertinence » : « Classés par ressemblance » seulement quand le serveur l'a dit (`rankedByLikeness`, réponse du
//   lancement) et que rien n'est passé devant ; vos mots, ou la pièce chez sa marque, sont dits quand ils passent avant ;
// - sinon (recherche rouverte, ancien serveur, aucune recherche visuelle) : « other », un lien neutre vers l'explication.
// Logique pure, testée. Imports relatifs : fichier lu par vitest.
import type { SpotResult } from "../api/types";
import { allPieces } from "./result-sections";
import type { ResultSort } from "./result-sort";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "./text-fit";

export type RankingNote = "likeness" | "words" | "brand" | "price_asc" | "price_desc" | "other";

type RankedResult = Pick<SpotResult, "pieces" | "complement" | "sortedByWords" | "rankedByLikeness">;

export function rankingNote(result: RankedResult, sort: ResultSort): RankingNote {
  if (sort !== "relevance") return sort;
  if (result.rankedByLikeness !== true || result.pieces.length === 0) return "other";
  if (result.sortedByWords === true) return "words";
  // La pièce chez sa marque passe en tête (lib/price-first.ts, brandPieceIndex et brandFirst), jamais dans « vos mots ».
  return allPieces(result).some((piece) => piece.brandShop === true && piece.origin !== "words") ? "brand" : "likeness";
}

/** De combien la zone touchable de la mention (`touch`, 44 points) remonte sur la bande libre au-dessus d'elle : seulement
 * ce que sa ligne de texte ne remplit pas (`below` : les points libres dessous). 0 aux tailles d'accessibilité : la mention
 * passe alors sous le surtitre, et ne doit jamais remonter sur lui. */
export function rankingNotePull(fontScale: number, line: number, touch: number, below: number): number {
  if (fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM) return 0;
  return Math.max(0, touch - below - line * (fontScale > 0 ? fontScale : 1));
}
