// Retours du build 4, lot 7A (29 novembre 2026) : préciser la pièce par écrit
// quand plusieurs pièces sont entourées, sans IA. Le cas du fondateur : toute
// une personne entourée, « pantalon rose » écrit, et le blouson en grand sans
// rien dire. Deux moments :
// - AVANT la recherche (« Entourez la pièce ») : le champ n'apparaît que
//   quand il sert (zone large, silhouette comprise) ; sinon un petit lien
//   « Préciser la pièce » l'ouvre. Des mots tapés ne disparaissent jamais.
// - APRÈS (écran Résultat) : ce que les mots ont donné. Une proposition qui
//   nomme la pièce passe en tête (serveur, wordsMatched) ; aucune : on le dit
//   honnêtement, et, si le serveur l'annonce (WORDS_SHOP_SEARCH_ENABLED), les
//   boutiques trouvées avec les mots arrivent dessous.
// Rien pour un résultat rouvert depuis l'historique : les mots ne sont jamais
// enregistrés. Logique pure, testée. Imports relatifs : fichier testé par vitest.
import type { Piece, SpotResult } from "../api/types";
import { wordsMatchedCount } from "./price-first";
import type { IndexedPiece } from "./result-sections";

// ---- Avant la recherche : le champ des mots sur « Entourez la pièce » ----

export type PhotoWordsMode = "field" | "link" | "none";

export interface PhotoWordsState {
  /** SPOT_WORDS_FIELD : le champ toujours là (l'écran du build 4). */
  fieldAlways: boolean;
  /** SPOT_WORDS_WHEN_WIDE : le champ quand il sert. */
  whenWide: boolean;
  /** Une zone tracée par le membre (ni « Utiliser toute l'image », ni le cadre de l'IA). */
  traced: boolean;
  /** zoneLooksWide sur cette zone (silhouette comprise). */
  wide: boolean;
  /** Des mots sont déjà dans le champ. */
  typed: boolean;
  /** Le lien « Préciser la pièce » a été touché. */
  opened: boolean;
}

/** Ce que l'écran montre sous l'image :
 * - « field » : le champ (avec la question « Plusieurs pièces… » si la zone est large) ;
 * - « link » : le seul lien « Préciser la pièce » (zone tracée, pas large) ;
 * - « none » : rien (rien de tracé, toute l'image, cadre de l'IA).
 * Des mots tapés gardent toujours le champ : ils ne disparaissent jamais. */
export function photoWordsMode(state: PhotoWordsState): PhotoWordsMode {
  if (state.fieldAlways) return "field";
  if (!state.whenWide) return "none";
  if (state.typed) return "field";
  if (!state.traced) return "none";
  return state.wide || state.opened ? "field" : "link";
}

// ---- Après la recherche : ce que les mots ont donné ----

/** - « matched » : des propositions nomment la pièce, en tête (« Triées selon vos mots » le dit déjà) ;
 * - « unmatched » : aucune ne la nomme ; la ligne honnête seule ;
 * - « unmatched-pending » : la recherche des boutiques avec les mots est en cours (place réservée) ;
 * - « unmatched-found » : des boutiques trouvées avec les mots, en tête ;
 * - « unmatched-empty » : rien trouvé non plus dans les boutiques. */
export type WordsOutcome = "matched" | "unmatched" | "unmatched-pending" | "unmatched-found" | "unmatched-empty";

/** Ce que l'écran Résultat dit des mots. null : rien à dire — résultat rouvert
 * (`fromLaunch` faux), sans mots, en échec ou « rien trouvé » (« Que
 * cherchez-vous ? » y est déjà proposé), mots sans pièce, ancien serveur.
 * `wordsShop` : le serveur annonce la recherche des boutiques avec les mots
 * (compteur des recherches) ; sans lui, aucune place réservée pendant
 * l'attente des boutiques (elles viendront de la requête de l'IA). */
export function wordsOutcome(result: SpotResult | null, words: string | null | undefined, fromLaunch: boolean, wordsShop = false): WordsOutcome | null {
  if (!fromLaunch || !result || result.status !== "success") return null;
  if (!words?.trim()) return null;
  if (wordsMatchedCount(result) > 0) return "matched";
  if (result.wordsUnmatched !== true) return null;
  const complement = result.complement;
  if (complement?.fromWords) return complement.words.length > 0 ? "unmatched-found" : "unmatched-empty";
  if (complement?.pending && wordsShop) return "unmatched-pending";
  return "unmatched";
}

/** Les propositions trouvées avec les mots (origine « words »), avec leur
 * indice dans toutes les propositions de l'écran (allPieces : recherche
 * visuelle, puis boutiques, puis « vos mots ») — seulement quand elles
 * viennent de la recherche des boutiques avec les mots (fromWords). */
export function wordsShopPieces(result: Pick<SpotResult, "pieces" | "complement">): IndexedPiece[] {
  const complement = result.complement;
  if (!complement?.fromWords) return [];
  const offset = result.pieces.length + complement.shopping.length;
  return complement.words.map((piece: Piece, position) => ({ piece, index: offset + position }));
}

/** La section « Résultats pour vos mots » du bas répéterait le bloc du haut :
 * l'écran ne la montre pas quand les boutiques viennent des mots. */
export function bottomWordsSectionHidden(result: Pick<SpotResult, "complement"> | null): boolean {
  return result?.complement?.fromWords === true;
}

/** Propositions trouvées avec les mots montrées d'emblée en haut (deux rangées), le reste derrière « Voir plus ». */
export const WORDS_SHOP_SHOWN_FIRST = 4;
