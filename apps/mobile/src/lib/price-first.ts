// L'ordre de l'écran Résultat (« Pertinence ») : du plus proche au moins
// proche de la recherche (décision du fondateur du 30 décembre 2026 :
// « classer ces résultats, peu importe le prix, le stock, etc., du plus proche
// de la recherche qui a été faite »). Elle remplace « prix d'abord » (3
// novembre 2026 ; le nom du fichier est resté) : plus de section repliée
// « Sans prix », et une pièce sans prix ou épuisée garde sa place, avec sa
// mention. L'ordre est celui du serveur (la ressemblance vue par Google, les
// mots du membre d'abord) ; ici, seulement la grande carte et les sections.
// Les indices restent ceux de la liste complète de l'écran (allPieces).
// Boutiques ensuite (2026-11-08) : les boutiques qui arrivent APRÈS le premier
// affichage (complement.late) s'ajoutent en dessous ; elles ne changent pas la
// grande carte, sauf la pièce chez sa marque (brandPieceIndex).
// Logique pure, testée. Imports relatifs : fichier testé par vitest.
import type { Piece, SpotResult } from "../api/types";
import { isForeignPrice } from "./foreign-shop";
import { allPieces, otherPiecesBySection, type IndexedPiece } from "./result-sections";

// Précision par écrit (lot 7A) : `wordsMatchedIds` (réponse du lancement) —
// les propositions de la recherche visuelle qui nomment la pièce écrite.
type ResultLists = Pick<SpotResult, "pieces" | "complement" | "wordsMatchedIds">;

/** Précision par écrit (lot 7A) : la proposition de la recherche visuelle à
 * cet indice nomme-t-elle la pièce écrite ? Testé pièce par pièce, par son
 * identifiant (jamais un nombre de pièces en tête : une proposition retirée
 * ne peut pas faire marquer la suivante). Faux sans mot de pièce, pour un
 * résultat relu, un ancien serveur, ou une proposition des boutiques. */
export function pieceMatchesWords(result: Pick<SpotResult, "pieces" | "wordsMatchedIds">, index: number): boolean {
  const ids = result.wordsMatchedIds;
  if (!ids || ids.length === 0 || index < 0 || index >= result.pieces.length) return false;
  return ids.includes(result.pieces[index]!.id);
}

/** Précision par écrit (lot 7A) : combien de propositions de la recherche
 * visuelle nomment la pièce écrite (0 sans mot de pièce, pour un résultat
 * relu ou un ancien serveur). */
export function wordsMatchedCount(result: Pick<SpotResult, "pieces" | "wordsMatchedIds">): number {
  return result.pieces.filter((_, index) => pieceMatchesWords(result, index)).length;
}

/** Une proposition a-t-elle un prix ? Même règle que les cartes (sinon « Prix à vérifier chez le marchand »). */
export function hasPrice(piece: Pick<Piece, "priceFrom">): boolean {
  return piece.priceFrom !== null;
}

/** Un vrai prix (0 : donnée douteuse). Il ne sert qu'à choisir entre deux pages
 * de la boutique officielle de la marque (brandPieceIndex) : ailleurs, le prix
 * ne change aucune place. */
function promotable(piece: Pick<Piece, "priceFrom">): boolean {
  return piece.priceFrom !== null && piece.priceFrom > 0;
}

/** Stock affiché (lot « stock visible ») : Google disait l'offre épuisée au
 * moment de la recherche. Inconnu (rien dit, ancien serveur) : non. */
export function isSoldOut(piece: Pick<Piece, "inStock">): boolean {
  return piece.inStock === false;
}

/** Un prix, et pas épuisée (brandPieceIndex seulement). */
function promotableInStock(piece: Pick<Piece, "priceFrom" | "inStock">): boolean {
  return promotable(piece) && !isSoldOut(piece);
}

/** La vraie page d'une pièce : ni une page de liste (`listing`), ni un lien que le serveur a ouvert et reconnu mauvais
 * (`badLink`). Retours du fondateur du 30 décembre 2026. */
function piecePage(piece: Pick<Piece, "listing" | "badLink">): boolean {
  return piece.listing !== true && piece.badLink !== true;
}

/** La proposition la plus proche de la recherche, qui reçoit « Meilleure
 * proposition » : la première de la recherche visuelle, sans prix ou épuisée
 * comprise (décision du fondateur du 30 décembre 2026). Une page de liste ou un
 * mauvais lien laisse sa place à la première vraie page de pièce ; s'il n'y en
 * a aucune, la première reçue du complément (firstReceivedComplementIndex),
 * sauf boutiques arrivées après le premier affichage (`late`) ; sinon 0. */
export function closestIndex(result: ResultLists): number {
  const lens = result.pieces.findIndex(piecePage);
  if (lens !== -1) return lens;
  if (result.complement?.late && result.pieces.length > 0) return 0;
  const first = firstReceivedComplementIndex(result);
  const piece = allPieces(result)[first];
  return piece && (result.pieces.length === 0 || piecePage(piece)) ? first : 0;
}

/** La première proposition REÇUE du complément, par indice dans allPieces
 * (-1 sans complément) : dans « Cette pièce dans d'autres boutiques », celle
 * de plus petit rang, pas la première affichée — le serveur y range les
 * offres par leurs mentions (boutique officielle de la marque de la pièce en
 * tête, boutiques connues remontées, prix inhabituellement bas et adresses
 * douteuses en fin) — parmi les offres qu'il ne range pas en fin de section
 * (`demoted`, que rien n'affiche : une adresse douteuse n'a pas de mention) ;
 * si toutes le sont, la plus petite de toutes ; sans rang lisible sur
 * chacune, la première affichée. Sans boutiques, la première de « Résultats
 * pour vos mots », dont l'ordre n'est pas touché. */
function firstReceivedComplementIndex(result: ResultLists): number {
  const shopping = result.complement?.shopping ?? [];
  const offset = result.pieces.length;
  if (shopping.length === 0) return (result.complement?.words ?? []).length > 0 ? offset : -1;
  if (!shopping.every((piece) => typeof piece.rank === "number")) return offset;
  const candidates = shopping.some((piece) => piece.demoted !== true) ? shopping.filter((piece) => piece.demoted !== true) : shopping;
  const first = candidates.reduce((best, piece) => (piece.rank! < best.rank! ? piece : best));
  return offset + shopping.indexOf(first);
}

/** La proposition mise en grand d'office. Le prix et le stock ne comptent pas
 * (décision du fondateur du 30 décembre 2026) :
 * 1. précision par écrit (lot 7A) : la première qui nomme la pièce écrite, si sa page est la bonne (piecePage) ;
 * 2. sinon la pièce chez sa marque (brandPieceIndex, règle du 2 décembre 2026) ;
 * 3. sinon la plus proche de la recherche (closestIndex).
 * `country` : pays de la recherche, pour choisir entre deux pages de la marque. */
export function bestProposalIndex(result: ResultLists, country?: string): number {
  const matched = result.pieces.map((_, index) => index).filter((index) => pieceMatchesWords(result, index));
  const named = matched.find((index) => piecePage(result.pieces[index]!));
  if (named !== undefined) return named;
  const brand = brandPieceIndex(result, country);
  const best = brand !== -1 ? brand : closestIndex(result);
  // Seules des pages de liste ou des liens reconnus mauvais nomment la pièce écrite : une vraie page passe devant eux.
  return matched.length > 0 && !piecePage(allPieces(result)[best]!) ? matched[0]! : best;
}

/** La pièce chez sa marque à mettre en grand (`brandShop`, envoyé par le serveur seulement quand son titre nomme la
 * marque et le modèle, sur la recherche visuelle ou « Cette pièce dans d'autres boutiques », jamais « vos mots ») :
 * d'abord celle qui a un prix dans la devise du pays et n'est pas épuisée, puis celle qui a un prix et n'est pas
 * épuisée, à défaut celle qui n'est pas épuisée, même sans prix ; jamais une pièce épuisée. Égalité : la première dans
 * l'ordre de l'écran (recherche visuelle, puis boutiques). -1 : aucune (champ absent : l'écran du build 5). */
export function brandPieceIndex(result: ResultLists, country?: string): number {
  const brand = allPieces(result)
    .map((piece, index) => ({ piece, index }))
    .filter(({ piece }) => piece.brandShop === true && piece.origin !== "words" && piecePage(piece));
  if (brand.length === 0) return -1;
  const local = country === undefined ? undefined : brand.find(({ piece }) => promotableInStock(piece) && !isForeignPrice(piece.priceFrom, piece.currency, country));
  const chosen = local ?? brand.find(({ piece }) => promotableInStock(piece)) ?? brand.find(({ piece }) => !isSoldOut(piece));
  return chosen ? chosen.index : -1;
}

/** Une pièce chez sa marque passe en tête de sa section (ordre gardé entre elles, et pour les autres). */
function brandFirst(list: IndexedPiece[]): IndexedPiece[] {
  if (!list.some(({ piece }) => piece.brandShop === true)) return list;
  return [...list.filter(({ piece }) => piece.brandShop === true), ...list.filter(({ piece }) => piece.brandShop !== true)];
}

export interface StartOptions {
  /** Pays de la recherche (bestProposalIndex). */
  country?: string;
  /** Proposition touchée dans « Récemment spottées » (accueil ou « Tout
   * voir ») : la vignette de la recherche, celle que la personne a rangée,
   * sinon celle de plus petit rang (choisie par le serveur). */
  matchId?: string | null;
}

/** La grande carte à l'ouverture de l'écran, tant que la personne n'en a
 * choisi aucune :
 * - rouvert depuis « Récemment spottées » : la proposition de la vignette
 *   touchée, toujours, la vignette étant repliée tout en bas (relecture, F2).
 *   Retour du fondateur sur le build 15 (29 décembre 2026 : « la pièce qui est
 *   affichée dans l'historique est en réalité pas la bonne quand je clique
 *   dessus ») : une pièce gardée d'un autre rang passait devant elle ; c'est
 *   maintenant la vignette qui montre la pièce gardée (GET /api/searches) ;
 * - sinon, la plus proche (bestProposalIndex) ; sur un résultat
 *   relu qui dit ce que la personne a déjà gardé ou acheté
 *   (lib/owned-marks.ts), si la carte retenue n'en est pas une, la mieux
 *   classée de ces propositions, avec « Gardée » ou « Ajoutée au Vault » —
 *   elle ne doit pas croire sa pièce perdue (relecture, ORD-3). */
export function startProposalIndex(result: ResultLists & Pick<SpotResult, "owned">, options: StartOptions = {}): number {
  const pieces = allPieces(result);
  const fromHistory = options.matchId ? pieces.findIndex((piece) => piece.id === options.matchId) : -1;
  if (fromHistory !== -1) return fromHistory;
  const base = bestProposalIndex(result, options.country);
  const owned = new Set([...(result.owned?.kept ?? []), ...(result.owned?.bought ?? [])]);
  if (owned.size === 0 || owned.has(pieces[base]?.id ?? "")) return base;
  // Une pièce gardée dont le lien est reconnu mauvais reste dans la liste, avec « Gardée » : la grande carte ouvre une vraie page.
  const firstOwned = pieces.findIndex((piece) => owned.has(piece.id) && piece.badLink !== true);
  return firstOwned !== -1 ? firstOwned : base;
}

export type BigCardLabel = "best" | "other" | "words" | "brand";

/** Libellé de la grande carte (relecture, E4) :
 * - « Correspond à vos mots » : elle nomme la pièce écrite (pieceMatchesWords) ;
 * - « Chez la marque » : la pièce chez sa marque, touchée ou d'office ;
 * - « Meilleure proposition » : la plus proche de la recherche (closestIndex),
 *   même sans prix ou épuisée (30 décembre 2026) ; jamais une page de liste ni
 *   un mauvais lien ;
 * - « Autre proposition » sinon. */
export function bigCardLabel(selectedIndex: number, closest = 0, selected?: Partial<Pick<Piece, "brandShop" | "listing" | "badLink">>, matchesWords = false): BigCardLabel {
  if (matchesWords) return "words";
  if (selected?.brandShop === true) return "brand";
  if (selected !== undefined && !piecePage(selected)) return "other";
  return selectedIndex === closest ? "best" : "other";
}

/** Message « Aucune de ces propositions n'affiche de prix » au-dessus de la
 * grande carte (textes validés le 2026-10-21) : la recherche visuelle n'a
 * aucun prix ET la grande carte proposée d'office n'en a pas non plus
 * (relecture, F3). Il suit la carte d'office, pas celle que la personne
 * choisit. */
export function noPriceNoticeShown(result: ResultLists, startIndex: number): boolean {
  if (result.pieces.length === 0 || result.pieces.some(hasPrice)) return false;
  const start = allPieces(result)[startIndex];
  return start !== undefined && !hasPrice(start);
}

/** « Triées selon vos mots » (petit lot 2) : le serveur a remonté en tête les
 * propositions dont le nom contient un des mots. Seulement quand la grande
 * carte d'office est bien la première : sinon (la pièce chez sa marque), la
 * phrase ne décrirait plus l'écran (relecture, F4). */
export function wordsSortNote(result: Pick<SpotResult, "sortedByWords">, startIndex: number): boolean {
  return Boolean(result.sortedByWords) && startIndex === 0;
}

export interface PriceFirstSections {
  /** « Autres propositions » : la recherche visuelle, dans son ordre, avec ou sans prix. */
  others: IndexedPiece[];
  /** Sections du complément, après « Autres propositions ». */
  shopping: IndexedPiece[];
  words: IndexedPiece[];
}

/** Les sections de l'écran, sans la proposition montrée en grand (celle-ci
 * quitte sa section, comme avant ; elle y revient quand une autre la remplace).
 * Chaque carte est à sa place, du plus proche au moins proche ; une pièce chez
 * sa marque reste en tête de sa section (retours du build 5). */
export function priceFirstSections(result: ResultLists, selectedIndex: number): PriceFirstSections {
  const sorted = otherPiecesBySection(result, selectedIndex);
  return { others: brandFirst(sorted.lens), shopping: brandFirst(sorted.shopping), words: sorted.words };
}

/** Place d'une proposition, envoyée avec le clic vers la boutique
 * (statistiques d'usage, « merchant_link_opened ») : des nombres, jamais la
 * pièce ni le lien. Noms des propriétés envoyées. */
export interface ClickPlacement {
  /** Rang d'origine : sa place dans l'ordre du serveur, inchangé (1 = la
   * première de la recherche visuelle ; le complément vient ensuite). */
  rank: number;
  /** Place dans la disposition proposée d'office (1 = la grande carte
   * proposée d'office, puis « Autres propositions » et le complément). Elle ne
   * change pas quand la personne met une autre proposition en grand : c'est
   * l'endroit où elle l'a trouvée. */
  displayed_position: number;
}

/** La place de chaque proposition de l'écran, par indice dans allPieces,
 * dans la disposition dont la grande carte d'office est `startIndex` — celle
 * de l'écran (startIndexOf). Jamais calculée sans elle : avec une autre carte
 * d'office, la place 1 irait à une carte qui n'est pas en grand (relecture,
 * ORD-4, E3). */
export function clickPlacements(result: ResultLists, startIndex: number): Map<number, ClickPlacement> {
  if (allPieces(result).length === 0) return new Map();
  const { others, shopping, words } = priceFirstSections(result, startIndex);
  const order = [startIndex, ...[...others, ...shopping, ...words].map(({ index }) => index)];
  return new Map(order.map((index, position) => [index, { rank: index + 1, displayed_position: position + 1 }]));
}

/** Ce que la personne a fait de la grande carte (relecture : ORD-1, E1, F1,
 * E3, ORD-6, F6). Aucun geste : tout est null, la grande carte suit
 * startProposalIndex, y compris quand la recherche « vos mots » répond (cas
 * limite annoncé). Dès un geste, la grande carte ne change plus d'elle-même
 * — ni sous une feuille ouverte (« Je l'ai achetée », « … »), ni sous un
 * lien de secours « navigateur a bloqué » — et la disposition d'office reste
 * celle que la personne avait sous les yeux, pour les statistiques du clic. */
export interface BigCardChoice {
  /** La proposition en grand : touchée dans une section, ou celle sur
   * laquelle la personne a agi (« Voir chez … », Garder, « Je l'ai achetée »,
   * Partager, « … »). */
  chosen: number | null;
  /** La grande carte d'office au moment du premier geste. */
  start: number | null;
  /** Où la personne a trouvé la proposition touchée (ProposalCard). */
  placement: ClickPlacement | null;
}

export const NO_CHOICE: BigCardChoice = { chosen: null, start: null, placement: null };

/** Toucher une carte la met en grand, avec la place où elle a été trouvée. */
export function chooseCard(choice: BigCardChoice, index: number, start: number, placement: ClickPlacement | undefined): BigCardChoice {
  return { chosen: index, start: choice.start ?? start, placement: placement ?? null };
}

/** Agir sur la grande carte la retient ; sans effet si elle l'est déjà. */
export function holdCard(choice: BigCardChoice, start: number): BigCardChoice {
  return choice.chosen !== null ? choice : { chosen: start, start, placement: null };
}

/** La grande carte d'office de l'écran : celle du premier geste, sinon startProposalIndex. */
export function startIndexOf(choice: BigCardChoice, result: ResultLists & Pick<SpotResult, "owned">, options: StartOptions): number {
  return choice.start ?? startProposalIndex(result, options);
}

/** Quand la recherche « vos mots » répond sous des propositions déjà
 * affichées :
 * - « hero » : la grande carte change d'elle-même (aucun geste, la règle
 *   l'annonce) — l'écran remonte la montrer et VoiceOver le dit, au lieu
 *   d'un changement hors de l'écran (relecture, E3) ;
 * - « words » : sinon, l'écran amène « Résultats pour vos mots » en haut
 *   s'ils sont arrivés au-dessus de la partie visible (relecture, E2) ; plus
 *   bas, il ne bouge pas : la personne a pu toucher une carte pendant
 *   l'attente (lib/result-scroll.ts, sectionArrivedAbove) ;
 * - null : après « rien trouvé », l'écran s'ouvre déjà en haut, sur la
 *   grande carte. */
export function wordsArrivalReveal(previous: SpotResult, next: SpotResult, choice: BigCardChoice, options: StartOptions): "hero" | "words" | null {
  if (previous.status !== "success" || next.status !== "success") return null;
  if (choice.chosen === null && startIndexOf(choice, next, options) !== startIndexOf(choice, previous, options)) return "hero";
  return "words";
}
