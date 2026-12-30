// Prix d'abord (décision du fondateur du 2026-11-03) : sur l'écran Résultat,
// les propositions AVEC prix d'abord ; celles de la recherche visuelle SANS
// prix vont en dernier, dans une section repliée « Sans prix ». L'affichage
// seulement : le serveur garde les résultats Lens, leur ordre et leurs rangs,
// jamais remplacés (voie C). Les indices restent ceux de la liste complète de
// l'écran (allPieces) : la grande carte et ses actions ne changent pas.
// Boutiques ensuite (2026-11-08) : les boutiques qui arrivent APRÈS le premier
// affichage (complement.late) s'ajoutent en dessous ; elles ne changent ni la
// grande carte (choisie au premier affichage, sur la recherche visuelle
// seule), ni ce qui est replié. Sans prix dans la recherche visuelle, la
// grande carte reste donc la première de la recherche visuelle.
// Logique pure, testée. Imports relatifs : fichier testé par vitest.
import type { Piece, SpotResult } from "../api/types";
import { isForeignPrice } from "./foreign-shop";
import { allPieces, firstShown, otherPiecesBySection, type IndexedPiece } from "./result-sections";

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

/** Un prix qui peut mettre une proposition en grand d'office. Un prix à 0
 * (donnée douteuse) reste affiché tel quel, avec les propositions qui ont un
 * prix, mais ne la fait pas passer devant les autres (relecture, ORD-8).
 * Ordre des boutiques (décision du fondateur, 21 novembre 2026 : « Je ne veux
 * mettre aucune marque en avant ») : aucune mention ne compte ici. La grande
 * carte suit l'ordre reçu, jamais le rangement par les mentions : dans la
 * recherche visuelle, la première avec un prix ; prise dans le complément,
 * la première reçue (firstReceivedComplementIndex), pas la boutique
 * officielle ou connue que le serveur remonte dans « Cette pièce dans
 * d'autres boutiques », ni une offre qu'il y range en fin de section. Dans
 * la recherche visuelle, une offre « Prix inhabituellement bas » n'est pas
 * sautée : elle garde sa mention, et jamais « Le moins cher » ni « à partir
 * de » (lib/result-sort.ts). */
function promotable(piece: Pick<Piece, "priceFrom">): boolean {
  return piece.priceFrom !== null && piece.priceFrom > 0;
}

/** Stock affiché (lot « stock visible ») : Google disait l'offre épuisée au
 * moment de la recherche. Inconnu (rien dit, ancien serveur) : non. */
export function isSoldOut(piece: Pick<Piece, "inStock">): boolean {
  return piece.inStock === false;
}

/** Une offre qui peut être mise en grand d'office : avec un prix (promotable)
 * et pas épuisée. Une offre épuisée n'est jamais la grande carte d'office
 * quand une autre existe ; elle garde sa place dans sa section. */
function promotableInStock(piece: Pick<Piece, "priceFrom" | "inStock">): boolean {
  return promotable(piece) && !isSoldOut(piece);
}

/** Une vraie page de pièce, en stock (ou au stock inconnu). Retour du fondateur du 30 décembre 2026 : une page de liste
 * reconnue par le serveur (`listing`) n'est pas la pièce. */
function availablePage(piece: Pick<Piece, "inStock" | "listing">): boolean {
  return !isSoldOut(piece) && piece.listing !== true;
}

/** La proposition qui reçoit « Meilleure proposition » : la première de la
 * recherche visuelle qui n'est pas épuisée ; si toutes le sont, l'ordre REÇU,
 * jamais l'ordre affiché du complément (le serveur y remonte la boutique de
 * la marque et les boutiques connues : « aucune marque mise en avant ») —
 * boutiques arrivées après le premier affichage (`late`) : 0, comme avant ;
 * sinon la première reçue du complément (firstReceivedComplementIndex) si
 * elle n'est pas épuisée ; sinon 0. Sans stock connu : 0, comme avant.
 * Une page de liste laisse sa place à la première vraie page de la pièce ;
 * s'il n'y en a aucune, l'ordre d'avant. */
export function firstAvailableIndex(result: ResultLists): number {
  const lens = result.pieces.findIndex(availablePage);
  if (lens !== -1) return lens;
  // Que des listes (ou des offres épuisées) dans la recherche visuelle : la première qui n'est pas épuisée, sinon 0.
  const listed = result.pieces.findIndex((piece) => !isSoldOut(piece));
  if (result.complement?.late && result.pieces.length > 0) return Math.max(0, listed);
  const first = firstReceivedComplementIndex(result);
  const piece = allPieces(result)[first];
  if (piece && (listed === -1 ? !isSoldOut(piece) : availablePage(piece))) return first;
  return Math.max(0, listed);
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

/** Aucune proposition n'a de prix, nulle part (recherche visuelle et
 * complément) : rien n'est replié, l'écran reste comme avant. Boutiques
 * arrivées après le premier affichage (`late`) : seule la recherche visuelle
 * compte — leurs prix ne replient rien de ce qui était déjà affiché. */
export function noPriceAnywhere(result: ResultLists): boolean {
  const counted = result.complement?.late ? result.pieces : allPieces(result);
  return !counted.some(hasPrice);
}

/** La proposition que « prix d'abord » met en grand d'office : la mieux
 * classée des propositions de la recherche visuelle avec un prix dans la
 * devise du pays de la recherche ; sinon avec un prix dans une autre devise
 * (« Boutique à l'étranger ») ; sinon la première reçue du complément
 * (« boutiques », sinon « vos mots » : firstReceivedComplementIndex), si
 * elle a un prix ; sinon la première proposition, comme avant. Une app plus
 * ancienne garde l'ancien repli : la première affichée du complément.
 * `country` : pays de la recherche
 * (lib/foreign-shop.ts) — le serveur garde les 6 premières de Google à leur
 * place, même avec un prix en $MX, et ne remonte les prix en euros qu'après
 * elles (relecture, ORD-4). Sans pays, ou pour un pays dont la devise n'est
 * pas connue ici, la devise ne compte pas. Boutiques arrivées après le
 * premier affichage (`late`) : jamais en grand d'office — sans prix dans la
 * recherche visuelle, la grande carte reste sa première proposition. */
export function bestProposalIndex(result: ResultLists, country?: string): number {
  // Précision par écrit (lot 7A) : une proposition qui nomme la pièce écrite
  // passe en grand avant toute autre — la première de celles-là qui a un prix
  // (et n'est pas épuisée), sinon la première d'entre elles, même sans prix.
  const matched = result.pieces.map((_, index) => index).filter((index) => pieceMatchesWords(result, index));
  if (matched.length > 0) {
    const withPrice = matched.find((index) => promotableInStock(result.pieces[index]!));
    if (withPrice !== undefined) return withPrice;
    const available = matched.find((index) => !isSoldOut(result.pieces[index]!));
    return available ?? matched[0]!;
  }
  // Retours du build 5 (boutique de la marque en premier, décision du fondateur du 2 décembre : « mettre en avant les
  // boutiques officielles de la marque lorsqu'on en a une », cas A seulement) : sinon, la pièce chez sa marque
  // (brandShop, décidé par le serveur, la même règle pour toutes les marques) — y compris arrivée avec les boutiques.
  const brand = brandPieceIndex(result, country);
  if (brand !== -1) return brand;
  const local = country === undefined ? -1 : result.pieces.findIndex((piece) => promotableInStock(piece) && !isForeignPrice(piece.priceFrom, piece.currency, country));
  if (local !== -1) return local;
  const lensWithPrice = result.pieces.findIndex(promotableInStock);
  if (lensWithPrice !== -1) return lensWithPrice;
  // Stock affiché : à chaque repli, la première qui n'est pas épuisée, dans l'ordre reçu (firstAvailableIndex ; 0 sans stock connu, comme avant).
  if (result.complement?.late && result.pieces.length > 0) return firstAvailableIndex(result);
  const firstComplement = firstReceivedComplementIndex(result);
  const piece = allPieces(result)[firstComplement];
  return piece && promotableInStock(piece) ? firstComplement : firstAvailableIndex(result);
}

/** La pièce chez sa marque à mettre en grand (`brandShop`, envoyé par le serveur seulement quand son titre nomme la
 * marque et le modèle, sur la recherche visuelle ou « Cette pièce dans d'autres boutiques », jamais « vos mots ») :
 * d'abord celle qui a un prix dans la devise du pays et n'est pas épuisée, puis celle qui a un prix et n'est pas
 * épuisée, à défaut celle qui n'est pas épuisée, même sans prix ; jamais une pièce épuisée. Égalité : la première dans
 * l'ordre de l'écran (recherche visuelle, puis boutiques). -1 : aucune (champ absent : l'écran du build 5). */
export function brandPieceIndex(result: ResultLists, country?: string): number {
  const brand = allPieces(result)
    .map((piece, index) => ({ piece, index }))
    .filter(({ piece }) => piece.brandShop === true && piece.origin !== "words");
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
 * - sinon, la règle « prix d'abord » (bestProposalIndex) ; sur un résultat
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
  const firstOwned = pieces.findIndex((piece) => owned.has(piece.id));
  return firstOwned !== -1 ? firstOwned : base;
}

export type BigCardLabel = "best" | "bestWithPrice" | "other" | "words" | "brand";

/** Libellé de la grande carte (relecture, E4) :
 * - « Meilleure proposition » : la première de l'écran, la plus proche selon
 *   la recherche, comme avant le lot ;
 * - « Meilleure proposition avec prix » : celle que « prix d'abord » met en
 *   grand quand ce n'est pas la première — des propositions mieux classées
 *   sont alors plus bas, souvent repliées sans prix ;
 * - « Autre proposition » sinon. */
export function bigCardLabel(selectedIndex: number, bestIndex: number, firstAvailable = 0, selected?: Pick<Piece, "priceFrom" | "inStock"> & Partial<Pick<Piece, "brandShop" | "listing">>, matchesWords = false): BigCardLabel {
  // Précision par écrit (lot 7A) : « Correspond à vos mots » sur une proposition qui nomme la pièce écrite (pieceMatchesWords).
  if (matchesWords) return "words";
  // Retours du build 5 : « Chez la marque » sur la pièce chez sa marque (toujours vrai d'elle, touchée ou d'office).
  if (selected?.brandShop === true) return "brand";
  // Une page de liste n'est pas la pièce : jamais « Meilleure proposition », même seule ou touchée.
  if (selected?.listing === true) return "other";
  // Stock affiché : « Meilleure proposition » va à la première qui n'est pas
  // épuisée (firstAvailableIndex) ; une offre épuisée ne l'est jamais quand une autre existe.
  if (selectedIndex === firstAvailable) return "best";
  // « … avec prix » seulement sur une offre qui a vraiment un prix et n'est pas épuisée.
  if (selected !== undefined && !promotableInStock(selected)) return "other";
  return selectedIndex === bestIndex ? "bestWithPrice" : "other";
}

/** Message « Aucune de ces propositions n'affiche de prix » au-dessus de la
 * grande carte (textes validés le 2026-10-21) : la recherche visuelle n'a
 * aucun prix ET la grande carte proposée d'office n'en a pas non plus
 * (relecture, F3). Il suit la carte d'office, pas celle que la personne
 * choisit. Quand une proposition du complément avec prix est en grand
 * d'office, toutes celles de la recherche visuelle sont repliées, avec ce
 * texte sous le bouton. */
export function noPriceNoticeShown(result: ResultLists, startIndex: number): boolean {
  if (result.pieces.length === 0 || result.pieces.some(hasPrice)) return false;
  const start = allPieces(result)[startIndex];
  return start !== undefined && !hasPrice(start);
}

/** Texte du tri par les mots tapés sous la photo (petit lot 2). Le serveur a
 * remonté en tête les propositions dont le nom contient un des mots : la
 * première de l'écran en est une. Quand la grande carte d'office est une
 * autre, cette première est plus bas, repliée sans prix : « Triées selon vos
 * mots » ne décrirait plus l'écran, le texte dit l'ordre réel (relecture, F4).
 * « Avec prix d'abord » seulement quand les propositions de la recherche
 * visuelle placées avant la grande carte n'ont pas de prix ; si l'une en a un
 * (sautée parce qu'épuisée), aucun texte : il décrirait un autre ordre ; et
 * seulement quand la grande carte a elle-même un prix. */
export function wordsSortNote(result: Pick<SpotResult, "sortedByWords"> & Partial<ResultLists>, startIndex: number): "words" | "priceThenWords" | null {
  if (!result.sortedByWords) return null;
  if (startIndex === 0) return "words";
  const pieces = result.pieces ?? [];
  // La grande carte elle-même doit avoir un prix : sinon elle n'a pas été
  // mise devant pour son prix (mais parce que la première est épuisée), et
  // « Avec prix d'abord » contredirait « Aucune de ces propositions n'affiche de prix ».
  const start = allPieces({ pieces, complement: result.complement })[startIndex];
  return start !== undefined && hasPrice(start) && pieces.slice(0, startIndex).every((piece) => !hasPrice(piece)) ? "priceThenWords" : null;
}

export interface PriceFirstSections {
  /** « Autres propositions » : la recherche visuelle avec prix, dans son
   * ordre (toute la recherche visuelle quand rien n'a de prix). */
  others: IndexedPiece[];
  /** Sections du complément, inchangées, après « Autres propositions ». */
  shopping: IndexedPiece[];
  words: IndexedPiece[];
  /** Section repliée « Sans prix », en dernier : la recherche visuelle sans
   * prix, dans son ordre. Vide quand rien n'a de prix nulle part. */
  withoutPrice: IndexedPiece[];
}

/** Les sections de l'écran, sans la proposition montrée en grand (celle-ci
 * quitte sa section, comme avant ; elle y revient quand une autre la remplace). */
export function priceFirstSections(result: ResultLists, selectedIndex: number): PriceFirstSections {
  const sorted = otherPiecesBySection(result, selectedIndex);
  // Retours du build 5 : une pièce chez sa marque qui n'est pas la grande carte est en tête de sa section.
  const lens = brandFirst(sorted.lens);
  const shopping = brandFirst(sorted.shopping);
  const words = sorted.words;
  if (noPriceAnywhere(result)) return { others: lens, shopping, words, withoutPrice: [] };
  // Précision par écrit (lot 7A) : une proposition qui nomme la pièce écrite n'est jamais repliée dans « Sans prix » ;
  // retours du build 5 : une pièce chez sa marque non plus.
  const shownAbove = ({ piece, index }: IndexedPiece) => hasPrice(piece) || pieceMatchesWords(result, index) || piece.brandShop === true;
  return {
    others: lens.filter(shownAbove),
    shopping,
    words,
    withoutPrice: lens.filter((entry) => !shownAbove(entry)),
  };
}

/** Propositions de la section « Sans prix » montrées une fois dépliée, avant
 * son propre « Voir plus » : sinon jusqu'à 39 cartes et autant d'images d'un
 * coup (relecture, E6). */
export const WITHOUT_PRICE_SHOWN_FIRST = 12;

/** Les premières propositions de la section « Sans prix », et combien restent derrière « Voir plus ». */
export function withoutPriceShown(pieces: readonly IndexedPiece[], showAll: boolean): { visible: IndexedPiece[]; hiddenCount: number } {
  return firstShown(pieces, showAll, WITHOUT_PRICE_SHOWN_FIRST);
}

/** Place d'une proposition, envoyée avec le clic vers la boutique
 * (statistiques d'usage, « merchant_link_opened ») : des nombres et un
 * oui/non, jamais la pièce ni le lien. Noms des propriétés envoyées. */
export interface ClickPlacement {
  /** Rang d'origine : sa place dans l'ordre du serveur, inchangé (1 = la
   * première de la recherche visuelle ; le complément vient ensuite). */
  rank: number;
  /** Place dans la disposition proposée d'office (1 = la grande carte
   * proposée d'office, puis « Autres propositions », le complément et la
   * section « Sans prix »). Elle ne change pas quand la personne met une
   * autre proposition en grand : c'est l'endroit où elle l'a trouvée. */
  displayed_position: number;
  /** Rangée dans la section repliée « Sans prix ». */
  in_no_price_section: boolean;
}

/** La place de chaque proposition de l'écran, par indice dans allPieces,
 * dans la disposition dont la grande carte d'office est `startIndex` — celle
 * de l'écran (startIndexOf). Jamais calculée sans elle : avec une autre carte
 * d'office, la place 1 irait à une carte qui n'est pas en grand (relecture,
 * ORD-4, E3). */
export function clickPlacements(result: ResultLists, startIndex: number): Map<number, ClickPlacement> {
  if (allPieces(result).length === 0) return new Map();
  const { others, shopping, words, withoutPrice } = priceFirstSections(result, startIndex);
  const order = [startIndex, ...[...others, ...shopping, ...words, ...withoutPrice].map(({ index }) => index)];
  const folded = new Set(withoutPrice.map(({ index }) => index));
  return new Map(order.map((index, position) => [index, { rank: index + 1, displayed_position: position + 1, in_no_price_section: folded.has(index) }]));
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
 *   s'ils sont arrivés au-dessus de la partie visible — au-dessus de la
 *   section « Sans prix », parfois dépliée et longue (relecture, E2) ; plus
 *   bas, il ne bouge pas : la personne a pu toucher une carte pendant
 *   l'attente (lib/result-scroll.ts, sectionArrivedAbove) ;
 * - null : après « rien trouvé », l'écran s'ouvre déjà en haut, sur la
 *   grande carte. */
export function wordsArrivalReveal(previous: SpotResult, next: SpotResult, choice: BigCardChoice, options: StartOptions): "hero" | "words" | null {
  if (previous.status !== "success" || next.status !== "success") return null;
  if (choice.chosen === null && startIndexOf(choice, next, options) !== startIndexOf(choice, previous, options)) return "hero";
  return "words";
}
