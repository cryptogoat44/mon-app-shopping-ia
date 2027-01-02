import { OFFER_MARKS, SEARCH_FAILURE_MESSAGES, TEXT_SEARCH_ERRORS, type OfferMark, type ProductMatch, type ProductSearch } from "@monapp/shared-types";
import type { Piece, SpotComplement, SpotResult } from "@/api/types";
import { ApiError, isAccountSuspended } from "./api-error";
import { capacityFailure, type CapacityFailReason } from "./spot-capacity";
import { parseLuxuryResale } from "./luxury-resale";
import { parseVerdict } from "./verdict";
import { pieceWithOffer, readShopOffer } from "./shop-offer";

export function matchToPiece(match: ProductMatch): Piece {
  const piece: Piece = {
    id: match.id,
    name: match.productName,
    reference: match.brand,
    material: null,
    imageUrl: match.imageUrl,
    imageHdUrl: match.imageHdUrl ?? null,
    // Couleur des bords mesurée par le serveur (lot « couleur des bords ») ; un serveur plus ancien ne l'envoie jamais.
    edgeColor: match.edgeColor ?? null,
    priceFrom: match.priceMin,
    currency: match.currency,
    merchantName: match.merchantName,
    merchantUrl: match.merchantUrl,
    affiliateUrl: match.affiliateUrl,
    real: true,
    feedbackReason: match.feedbackReason ?? null,
    // Voie C (lot c) : absente = « lens » ; un ancien serveur ne l'envoie jamais.
    ...(match.origin ? { origin: match.origin } : {}),
    // Ordre des boutiques : la place reçue, pour la grande carte prise dans le complément (lib/price-first.ts).
    ...(typeof match.rank === "number" && Number.isFinite(match.rank) ? { rank: match.rank } : {}),
    // Alertes prix (lot 2) : la pièce a une clé (« Plus disponible ? »).
    ...(match.alertTrackable === true ? { alertTrackable: true } : {}),
    // Boutiques douteuses : seulement une mention connue de cette app (un serveur plus récent pourrait en ajouter).
    ...(isOfferMark(match.offerMark) ? { offerMark: match.offerMark } : {}),
    // Rangée en fin de « Cette pièce dans d'autres boutiques » : jamais la grande carte (lib/price-first.ts).
    ...(match.demoted === true ? { demoted: true as const } : {}),
    // Page de liste, pas la pièce : jamais « Meilleure proposition » (lib/price-first.ts).
    ...(match.listing === true ? { listing: true as const } : {}),
    ...(match.badLink === true ? { badLink: true as const } : {}),
    // Stock affiché : seulement un vrai oui ou non du serveur (absent : inconnu, rien d'affiché).
    ...(typeof match.inStock === "boolean" ? { inStock: match.inStock } : {}),
  };
  // Retours du build 5 (MERCHANT_PAGE_FACTS_ENABLED) : prix déjà lu sur la page de la boutique, connu à l'ouverture —
  // compté comme un prix (lib/shop-offer.ts) ; seulement sur une proposition que Google donnait sans prix.
  const offer = match.priceMin === null ? readShopOffer(match.shopOffer) : null;
  // Boutique de la marque (BRAND_SHOP_FIRST_ENABLED) : seulement un vrai true du serveur.
  const withBrand: Piece = match.brandShop === true ? { ...piece, brandShop: true } : piece;
  return offer ? pieceWithOffer(withBrand, offer) : withBrand;
}

function isOfferMark(value: unknown): value is OfferMark {
  return typeof value === "string" && (OFFER_MARKS as readonly string[]).includes(value);
}

const PIECE_TITLE_MAX = 120;

/** Titre envoyé au serveur pour « Garder » (Envies) et « Je l'ai achetée »
 * (Vault) : 120 caractères au plus, sa limite (une envie envoyée garde ce
 * titre) ; ceux de Google Shopping vont jusqu'à 150. Jamais coupé au milieu
 * d'un emoji (une moitié seule n'est pas un texte valide). */
export function pieceTitle(name: string): string {
  const cut = name.slice(0, PIECE_TITLE_MAX);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** Des propositions, mais aucune avec un prix : le message honnête s'affiche
 * au-dessus d'elles (petit lot ; décision du fondateur du 2026-10-21). */
export function noPriceShown(pieces: readonly Pick<Piece, "priceFrom">[]): boolean {
  return pieces.length > 0 && pieces.every((piece) => piece.priceFrom === null);
}

/** Complément de la voie C (lot c) : les propositions « shopping » et
 * « words », sous celles de la recherche visuelle. Absent quand la voie C n'a
 * pas tourné sur cette recherche (interrupteur coupé, recherche plus ancienne).
 * L'invitation « Que cherchez-vous ? » et l'issue de la recherche par les mots
 * viennent du serveur, qui les garde (rechargement, historique) ; la requête
 * n'existe que dans la réponse du lancement (ou des boutiques ensuite).
 * `pending` : les boutiques arrivent encore (lib/spot-shops.ts). */
function complementOf(search: ProductSearch, pieces: readonly Piece[]): SpotComplement | undefined {
  const shopping = pieces.filter((piece) => piece.origin === "shopping");
  const words = pieces.filter((piece) => piece.origin === "words");
  const complement = search.complement;
  if (!complement && shopping.length === 0 && words.length === 0) return undefined;
  return {
    shopping,
    words,
    status: complement?.status ?? null,
    query: complement?.query?.trim() || null,
    suggestText: complement?.suggestText === true,
    textStatus: complement?.textStatus ?? null,
    ...(complement?.pending === true ? { pending: true } : {}),
    // Précision par écrit (lot 7A) : seulement un vrai true du serveur.
    ...(complement?.fromWords === true ? { fromWords: true as const } : {}),
  };
}

/** Traduit une recherche renvoyée par le serveur en résultat affichable.
 * Voie C : `pieces` ne garde que la recherche visuelle (origine absente ou
 * « lens »), dans son ordre ; le reste va dans `complement`. Une seule
 * proposition, de n'importe quelle origine, suffit pour un succès. */
/** Précision par écrit (lot 7A) : les identifiants des propositions qui
 * nomment la pièce écrite, seulement sous une forme connue (une liste de
 * textes non vide). */
function wordsMatchedIdsOf(search: ProductSearch): string[] | null {
  const ids = (search as { wordsMatchedIds?: unknown }).wordsMatchedIds;
  if (!Array.isArray(ids)) return null;
  const strings = ids.filter((id): id is string => typeof id === "string" && id !== "");
  return strings.length > 0 ? strings : null;
}

/** Lot 7B : un cadre en proportions 0–1, sinon rien (réponse jamais crue sur parole). */
function isCropRect(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const box = value as Record<string, unknown>;
  return ["x", "y", "width", "height"].every((key) => typeof box[key] === "number" && Number.isFinite(box[key]) && (box[key] as number) >= 0 && (box[key] as number) <= 1);
}

export function toSpotResult(search: ProductSearch): SpotResult {
  const all = search.matches.map(matchToPiece);
  const complement = complementOf(search, all);
  const withComplement = complement ? { complement } : {};
  if (all.length === 0) {
    // Encore en cours : jamais « rien trouvé », son résultat arrive (lot recherche coupée).
    const failReason =
      search.status === "pending"
        ? "needs_photo"
        : search.status === "processing"
          ? "running"
          : search.errorMessage === SEARCH_FAILURE_MESSAGES.technical
            ? "technical"
            : "no_match";
    return { searchId: search.id, query: search.query, sourceUrl: search.sourceUrl, status: "failed", pieces: [], similarPieces: [], failReason, ...withComplement };
  }
  // Le verdict (lot « verdict ») : seulement sous une forme connue (lib/verdict.ts).
  const verdict = parseVerdict(search.verdict);
  // Seconde main de luxe : seulement sous une forme connue (lib/luxury-resale.ts).
  const luxuryResale = parseLuxuryResale(search.luxuryResale);
  return {
    searchId: search.id,
    query: search.query,
    sourceUrl: search.sourceUrl,
    status: "success",
    createdAt: search.createdAt,
    pieces: all.filter((piece) => piece.origin === undefined || piece.origin === "lens"),
    similarPieces: [],
    sortedByWords: search.sortedByWords === true,
    // « Classés par ressemblance » (30 décembre 2026) : seulement un vrai true du serveur.
    ...(search.rankedByLikeness === true ? { rankedByLikeness: true as const } : {}),
    ...withComplement,
    ...(verdict ? { verdict } : {}),
    ...(luxuryResale ? { luxuryResale } : {}),
    // Couleurs des bords en cours de mesure (lot « couleur des bords ») : seulement un vrai true du serveur.
    ...(search.edgeColorsPending === true ? { edgeColorsPending: true as const } : {}),
    // Précision par écrit (lot 7A) : réponse du lancement seulement, sous une forme connue.
    ...(wordsMatchedIdsOf(search) ? { wordsMatchedIds: wordsMatchedIdsOf(search)! } : {}),
    ...(search.wordsUnmatched === true ? { wordsUnmatched: true as const } : {}),
    // Build 11 (15 décembre 2026, « talons ») : les mots n'ont rien changé — seulement un vrai true du serveur.
    ...(search.wordsIgnored === true ? { wordsIgnored: true as const } : {}),
    // Lot 7B : un vrai cadre du serveur (seule sa présence compte ; il n'est jamais gardé).
    ...(isCropRect(search.cropByAi) ? { pieceFoundByAi: true as const } : {}),
    // Retours du build 5 : le serveur lit le prix sur la page des boutiques ; seulement un vrai true.
    ...(search.shopOffers === true ? { shopOffers: true as const } : {}),
  };
}

/** Après la recherche par les mots (voie B), le résultat est remplacé sur
 * place par la recherche renvoyée. Les propositions de la recherche visuelle
 * n'ont pas changé : le tri par les mots du lancement et la requête de la
 * section « shopping » (réponse du lancement seulement) restent affichés,
 * comme ce que la personne a déjà gardé ou acheté sur un résultat relu (la
 * grande carte d'office en dépend : lib/price-first.ts). Boutiques arrivées
 * après le premier affichage (`late`) : toujours sans effet sur la grande carte. */
export function withTextSearch(previous: SpotResult, search: ProductSearch): SpotResult {
  const next = toSpotResult(search);
  if (next.status === "success" && previous.sortedByWords) next.sortedByWords = true;
  if (next.status === "success" && previous.rankedByLikeness) next.rankedByLikeness = true;
  // Précision par écrit (lot 7A) : l'ordre de la recherche visuelle n'a pas changé, ce que les mots en disaient non plus.
  // Par identifiant : une proposition absente de la relecture n'est simplement plus marquée.
  if (next.status === "success" && previous.wordsMatchedIds) next.wordsMatchedIds = previous.wordsMatchedIds;
  if (next.status === "success" && previous.wordsUnmatched) next.wordsUnmatched = true;
  if (next.status === "success" && previous.wordsIgnored) next.wordsIgnored = true;
  if (next.status === "success" && previous.pieceFoundByAi) next.pieceFoundByAi = true;
  if (next.complement) {
    next.complement = {
      ...next.complement,
      query: previous.complement?.query ?? null,
      ...(previous.complement?.late ? { late: true } : {}),
      ...(previous.complement?.fromWords ? { fromWords: true as const } : {}),
    };
  }
  if (previous.owned) next.owned = previous.owned;
  // Couleurs des bords encore en mesure : la réponse des mots ne l'annonce que
  // si elle a elle-même mis une vignette en file ; garder l'annonce déjà reçue.
  if (previous.edgeColorsPending === true) next.edgeColorsPending = true;
  return next;
}

/** Relecture des résultats (lot « vitrine », retours du build 3) : combien
 * des premières propositions « shopping » et « words » le serveur peut
 * doter d'une grande image (lot « grandes images »). */
export const HD_REREAD_POOL = 8;
/** Retours du build 5 : 12 quand le serveur lit la page des boutiques (`shopOffers` ; il dote alors 12 cartes). */
export const HD_REREAD_POOL_SHOP_FACTS = 12;

/** Relire la recherche pour ses grandes images ? Oui tant qu'au moins une des
 * HD_REREAD_POOL premières propositions « shopping » ou « words » n'a pas
 * d'image haute définition. Oui aussi quand le serveur vient de mettre en
 * file la mesure de couleurs des bords (edgeColorsPending, lot « couleur des
 * bords ») : la relecture les apporte, même sans complément. */
export function hdRereadDue(result: SpotResult | null): boolean {
  if (!result || result.status !== "success" || !result.searchId) return false;
  if (result.edgeColorsPending === true) return true;
  if (!result.complement) return false;
  const pool = [...result.complement.shopping, ...result.complement.words].slice(0, result.shopOffers ? HD_REREAD_POOL_SHOP_FACTS : HD_REREAD_POOL);
  return pool.some((piece) => !piece.imageHdUrl);
}

/** La recherche relue n'apporte QUE les grandes images (imageHdUrl) et la
 * couleur des bords (edgeColor, lot « couleur des bords »), par identifiant
 * de proposition : ordre, filtres, sélection et sections ne bougent pas ; une
 * proposition inconnue est ignorée ; une grande image ou une couleur déjà là
 * n'est jamais remplacée par du vide. Rien de neuf : le même objet (aucun
 * rendu inutile). */
export function withHdImages(previous: SpotResult, search: ProductSearch): SpotResult {
  if (search.id !== previous.searchId) return previous;
  const hdById = new Map<string, string>();
  const edgeById = new Map<string, string>();
  for (const match of search.matches) {
    if (typeof match.imageHdUrl === "string" && match.imageHdUrl) hdById.set(match.id, match.imageHdUrl);
    if (typeof match.edgeColor === "string" && match.edgeColor) edgeById.set(match.id, match.edgeColor);
  }
  if (hdById.size === 0 && edgeById.size === 0) return previous;
  let changed = false;
  const merge = (pieces: Piece[]): Piece[] => {
    let listChanged = false;
    const next = pieces.map((piece) => {
      const hd = hdById.get(piece.id);
      const edge = edgeById.get(piece.id);
      const newHd = hd && hd !== piece.imageHdUrl;
      const newEdge = edge && edge !== piece.edgeColor;
      if (!newHd && !newEdge) return piece;
      listChanged = true;
      return { ...piece, ...(newHd ? { imageHdUrl: hd } : {}), ...(newEdge ? { edgeColor: edge } : {}) };
    });
    if (!listChanged) return pieces;
    changed = true;
    return next;
  };
  const pieces = merge(previous.pieces);
  const similarPieces = merge(previous.similarPieces);
  const complement = previous.complement ? { ...previous.complement, shopping: merge(previous.complement.shopping), words: merge(previous.complement.words) } : undefined;
  if (!changed) return previous;
  return { ...previous, pieces, similarPieces, ...(complement ? { complement } : {}) };
}

/** L'invitation n'est plus proposée (refus du serveur) : même résultat, sans
 * « Que cherchez-vous ? » — à l'écran comme au retour sur l'écran. */
export function withoutTextPrompt(result: SpotResult): SpotResult {
  return result.complement ? { ...result, complement: { ...result.complement, suggestText: false } } : result;
}

/** Échec de la recherche par les mots, tel que l'invitation le montre :
 * - already_used : déjà lancée pour cette recherche (409) — relue d'abord
 *   (recoverTextSearch) ; sans l'issue des mots, l'invitation laisse place à
 *   une phrase ;
 * - hidden : fonction coupée ou recherche introuvable (404), recherche non
 *   admissible ou budget de la photo épuisé (409) — l'invitation disparaît ;
 * - limit : plafond des recherches ou trop de recherches d'un coup (429),
 *   avec les textes de l'écran Résultat — l'invitation reste ;
 * - invalid_words : rien ne reste des mots une fois retirés les opérateurs
 *   et la ponctuation (400, avant toute recherche) — l'invitation reste ;
 * - suspended : compte suspendu par la modération (403) — la phrase du
 *   serveur, l'invitation reste ;
 * - technical : réseau ou serveur — relue d'abord, puis l'invitation reste,
 *   pour réessayer. */
export type TextSearchFailure =
  | { kind: "already_used" }
  | { kind: "hidden" }
  | { kind: "limit"; reason: CapacityFailReason | "rate_limited"; resumesOn: string | null }
  | { kind: "invalid_words" }
  | { kind: "suspended"; message: string }
  | { kind: "technical" };

export function textSearchFailure(error: unknown): TextSearchFailure {
  if (!(error instanceof ApiError)) return { kind: "technical" };
  if (error.body.error === TEXT_SEARCH_ERRORS.alreadyUsed) return { kind: "already_used" };
  if (isAccountSuspended(error)) return { kind: "suspended", message: error.message };
  if (error.status === 409 || error.status === 404) return { kind: "hidden" };
  if (error.status === 429) {
    // Comme au lancement : le plafond des recherches passe avant « trop de recherches d'un coup ».
    const capacity = capacityFailure(error.body);
    return capacity ? { kind: "limit", reason: capacity.reason, resumesOn: capacity.resumesOn } : { kind: "limit", reason: "rate_limited", resumesOn: null };
  }
  // Seul refus des mots eux-mêmes sur cette route (un identifiant invalide dit « invalid_params »).
  if (error.status === 400 && error.body.error === "invalid_body") return { kind: "invalid_words" };
  return { kind: "technical" };
}

/** La recherche relue porte-t-elle déjà l'issue de la recherche par les mots
 * (propositions « words », ou issue enregistrée) ? */
export function textSearchSettled(search: ProductSearch): boolean {
  return search.complement?.textStatus != null || search.matches.some((match) => match.origin === "words");
}

/** Ce que l'invitation fait d'un échec de la recherche par les mots :
 * - done : le serveur l'avait faite quand même — la recherche relue remplace
 *   le résultat sur place ;
 * - closed : l'invitation n'est plus proposée (« déjà lancée » quand
 *   `alreadyUsed`) ;
 * - idle : l'invitation reste, avec l'échec à montrer. */
export type TextSearchRecovery =
  | { kind: "done"; search: ProductSearch }
  | { kind: "closed"; alreadyUsed: boolean }
  | { kind: "idle"; failure: TextSearchFailure };

/** Le serveur pose le verrou « une seule fois » avant d'appeler Google
 * Shopping et va au bout même si l'app n'attend plus : après un 409 « déjà
 * lancée », une réponse perdue, une panne du serveur ou « Annuler », les
 * propositions des mots peuvent être déjà enregistrées. La recherche est
 * relue (`read`, aucun appel payant) avant de dire « déjà lancée » ou de
 * proposer un nouvel essai ; relecture impossible : rien de plus n'est dit. */
export async function recoverTextSearch(failure: TextSearchFailure, read: () => Promise<ProductSearch>): Promise<TextSearchRecovery> {
  if (failure.kind === "hidden") return { kind: "closed", alreadyUsed: false };
  if (failure.kind === "already_used" || failure.kind === "technical") {
    const search = await settledTextSearch(read);
    if (search) return { kind: "done", search };
    if (failure.kind === "already_used") return { kind: "closed", alreadyUsed: true };
  }
  return { kind: "idle", failure };
}

/** La recherche relue, si l'issue des mots y est déjà ; null sinon, ou si la relecture échoue. */
export async function settledTextSearch(read: () => Promise<ProductSearch>): Promise<ProductSearch | null> {
  try {
    const search = await read();
    return textSearchSettled(search) ? search : null;
  } catch {
    return null;
  }
}

export type InitialResultState =
  | { kind: "ready"; result: SpotResult }
  | { kind: "loading"; searchId: string }
  | { kind: "missing" };

/** Où l'écran Résultat trouve-t-il son résultat ? (audit Lot Q, ETA-04)
 * - en mémoire, s'il vient juste d'être calculé par l'écran Analyse et
 *   correspond bien à la recherche demandée ;
 * - sinon, relu sur le serveur à partir de l'identifiant de la recherche
 *   (page rechargée sur le web, lien rouvert, recherche rouverte depuis
 *   « Récemment spottées », qui oublie d'abord la copie en mémoire...) ;
 * - sans identifiant ni mémoire, le résultat n'existe plus : on le dit
 *   plutôt que d'afficher un faux « pièce non identifiée ». */
export function chooseInitialResult(memory: SpotResult | null, searchId: string | undefined): InitialResultState {
  if (memory && (!searchId || memory.searchId === searchId)) return { kind: "ready", result: memory };
  if (searchId) return { kind: "loading", searchId };
  return { kind: "missing" };
}
