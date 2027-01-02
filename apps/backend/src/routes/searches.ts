import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  COMPLEMENT_DEFERRED,
  COMPLEMENT_ERRORS,
  LENS_CATEGORY_FIELD,
  NAMED_PIECE_AI,
  NAMED_PIECE_CONSENT_VERSIONS,
  SEARCH_FAILURE_MESSAGES,
  SEARCH_QUERY_MAX_LENGTH,
  TEXT_SEARCH_ERRORS,
  normalizeVideoLink,
  type ComplementStatus,
  type CropRect,
  type LensCategory,
  type MatchOrigin,
  type NamedPieceReply,
  type PlatformSource,
  type ProductSearch,
  type SearchChronoReply,
  type SearchComplement,
  type SearchStatus,
} from "@monapp/shared-types";
import { env } from "../env.js";
import { IMAGE_SEARCH_PROVIDER, searchProductsByImageUrl, type VisualMatch } from "../services/visualSearch.js";
import { ProviderFailure, type TextSearchProvider } from "../services/searchProvider.js";
import { serpApiTextProvider } from "../services/serpapi.js";
import { lensCategoryEnabled, lensCategoryQuery, parseLensCategory } from "../services/lensCategories.js";
import { aiInputKey, askShoppingQuery } from "../services/shoppingQueryAi.js";
import type { ShoppingMatch } from "../services/textSearch.js";
import {
  isInterrupted,
  keptMatchRows,
  noPriceTextSearchAllowed,
  parseMatchRows,
  parseSearchRow,
  parseSearchRows,
  resultImageOrder,
  textSearchCountable,
  toProductSearch,
  trustOfferOf,
  type MatchRow,
  type SearchRow,
} from "../lib/searchRows.js";
import type { TrustOffer } from "../lib/shopTrust.js";
import {
  COMPLEMENT_LOG_MESSAGE,
  complementLogLine,
  cropAreaPct,
  failedColumns,
  MEASURE_LOG_MESSAGE,
  measuredColumns,
  measureLogLine,
  providerFailureKind,
  secondsSince,
  type MeasureColumns,
} from "../lib/searchMeasure.js";
import { fetchFeedbackReasons } from "../lib/matchFeedback.js";
import { keptMatchIds, NOTHING_OWNED, readOwnedPieces, shownProposal, type OwnedPieces } from "../lib/keptPieces.js";
import { readKeptMatchAlerts } from "../lib/wishAlerts.js";
import { isFileTooLargeError } from "../lib/multipartErrors.js";
import { purgeExpiredSearches } from "../lib/searchRetention.js";
import { launchDating } from "../lib/launchDating.js";
import { ANALYSIS_BUCKET, analysisImagePath, legacyAnalysisImagePath, purgeStaleAnalysisImages } from "../lib/storage.js";
import { fetchAffiliateUrls } from "../lib/affiliateLinks.js";
import { queueResultMerchantImages } from "../lib/merchantImage.js";
import { queueSearchEdgeColors } from "../lib/edgeColor.js";
import { searchLocaleFor } from "../lib/locale.js";
import { statsCountry } from "../lib/memberCountry.js";
import { purgeUsageEvents, recordUsage } from "../lib/usageStats/record.js";
import { ACCOUNT_SUSPENDED, isSuspended } from "../lib/moderation.js";
import { DatabaseReadError, INVALID_ID, idParamsSchema, parseInput } from "../lib/validation.js";
import { IncompleteReadError } from "../lib/pagedReads.js";
import { readHistory, recentSearchesQuerySchema, type HistoryEntry } from "../lib/searchHistory.js";
// Effacer l'historique (migration facultative 0059) : une recherche effacée est traitée partout comme inexistante.
import { isErasedRow, purgeErasedSearches, searchEraseReady } from "../lib/searchErase.js";
import searchEraseRoutes from "./searchErase.js";
import { ImageSourceError, prepareImageForAnalysis } from "../lib/imageProcessing.js";
import {
  releaseReservation,
  reserveSearch,
  searchCapacityBeforeComplementAi,
  searchCapacityForVideoAi,
  sendCapacityReached,
  type SearchReservation,
} from "../lib/searchCapacity.js";
import { breakerPause, breakerReading, observeBreakerAfter, SEARCH_PAUSED } from "../lib/searchBreaker.js";
import { nameIsFullMatch, requestedPiece, significantWords, sortByPiece, type PieceSortResult } from "../lib/wordSort.js";
import { assertNoUserImage, brandShopFirstEnabled, earlyComplementEnabled, namedPieceAiEnabled, voieCAiEnabled, wordsShopSearchEnabled } from "../lib/aiSwitches.js";
import { askNamedPiece, zoneForNamedPiece, type NamedPieceDeps } from "../lib/namedPieceAi.js";
import { hasCurrentConsent } from "../lib/consents.js";
import { optimizePhotoWithSize } from "../lib/photos.js";
import { photoCallsLeft, startDeadline, VOIE_C_BUDGET } from "../lib/deadline.js";
import { lightSort } from "../lib/lightSort.js";
import { brandShopColumnReady } from "../lib/brandShopColumn.js";
import { stockColumnReady } from "../lib/stockColumn.js";
import { verdictColumnReady } from "../lib/verdictColumn.js";
import { cacheKey, imageHash, purgeExpiredCache, readCache, writeCache } from "../lib/searchCache.js";
import {
  complementAfterSaveFailure,
  complementNeedsCalls,
  emptyComplementMeasure,
  launchColumns,
  lensStep,
  runComplement,
  runTextComplement,
  sanitizeShoppingQuery,
  voieCActive,
  type CachePorts,
  type ComplementInput,
  type ComplementPorts,
  type ComplementResult,
  type LensAnswer,
  type TextComplementPorts,
} from "../lib/voieC.js";
import {
  COMPLEMENT_PENDING_MAX_MS,
  COMPLEMENT_RUNNING_MAX_MS,
  COMPLEMENT_WAIT_STEP_MS,
  deferredComplementReady,
  deferredStateOf,
  hasLensRanks,
  lensInGoogleOrder,
} from "../lib/deferredComplement.js";
import { earlyComplementWanted, hasEarlyJob, joinEarlyJob, startEarlyJob, type EarlyOutcome } from "../lib/earlyComplement.js";
import { addStep, chronoReply, noteAppRequest, notePrepared, noteShopsDone, parkedChrono, settleLaunch, startChrono, timed, type SearchChrono } from "../lib/searchChrono.js";
import { LINK_CHECK_WAIT_MS, linkIssue, queueLinkChecks, withCheckedLinks } from "../lib/resultLinks.js";
import { consumeRateLimit, RATE_LIMITED_MESSAGE } from "../plugins/rateLimit.js";
import { speaksV2 } from "../lib/clientLevel.js";
import { aiQuotaFor } from "../lib/aiQuota.js";
import { noteFailure, noteSearchKeyRefusal } from "../lib/alerts.js";
import { observeResults, type ObservationSource, type ObservedRow } from "../lib/wishObserve.js";
import { purgeWishAlerts } from "../lib/wishAlertsSend.js";
import { purgeTryonHistory } from "../lib/tryon/purge.js";
import { purgeShares } from "../lib/tryon/shares.js";
import { purgeFormulas } from "../lib/formulas/purge.js";

const createSearchSchema = z.object({
  // Lien lisible par le parseur d'URL standard (règle inchangée depuis zod 3).
  // Il n'est jamais ouvert ni rangé tel quel : seule l'adresse publique d'une
  // vidéo TikTok ou Instagram reconnue est gardée (normalizeVideoLink).
  sourceUrl: z
    .string()
    .refine((value) => URL.canParse(value))
    .max(2048)
    .optional(),
});

const SIGNED_URL_TTL_SECONDS = 300;

const NO_MATCH_MESSAGE = SEARCH_FAILURE_MESSAGES.noMatch;
const TECHNICAL_FAILURE_MESSAGE = SEARCH_FAILURE_MESSAGES.technical;

const cropSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.05).max(1),
    height: z.number().min(0.05).max(1),
  })
  // Petite tolérance aux arrondis de l'app, jamais au-delà de l'image.
  .refine((c) => c.x + c.width <= 1.001 && c.y + c.height <= 1.001);

const runSearchSchema = z.object({
  crop: cropSchema.optional(),
  // Les mots tapés sous la photo : jamais envoyés à Google Lens (petit lot,
  // 2026-10-25 : avec l'image, ils faisaient baisser les résultats), jamais
  // enregistrés ; ils servent seulement à trier les propositions (petit lot 2,
  // décision du fondateur du 2026-10-27, lib/wordSort.ts). Depuis le
  // 17 novembre 2026, l'app y met aussi la description écrite pour l'analyse
  // d'un lien vidéo : mêmes règles (rien d'autre n'en est fait ici).
  query: z.string().max(SEARCH_QUERY_MAX_LENGTH).optional(),
  // Boutiques ensuite (2026-11-08) : envoyé par la nouvelle app seulement.
  // Voie C en service : la réponse arrive dès Lens, et « Cette pièce dans
  // d'autres boutiques » est cherchée ensuite (POST /api/searches/:id/complement).
  // Absent (apps déjà installées) ou voie C coupée : rien ne change.
  complement: z.literal(COMPLEMENT_DEFERRED).optional(),
});

// Précision par écrit (lot 7A) : corps FACULTATIF de POST
// /api/searches/:id/complement, envoyé par la nouvelle app seulement (les
// apps installées n'envoient aucun corps : rien ne change pour elles). Les
// mots ne servent que si WORDS_SHOP_SEARCH_ENABLED est allumé et qu'aucune
// proposition Lens ne nomme la pièce ; jamais enregistrés ni journalisés.
const complementBodySchema = z
  .object({ words: z.string().max(SEARCH_QUERY_MAX_LENGTH).optional() })
  .nullish();

/** Précision par écrit (lot 7A) : champs facultatifs de la réponse du
 * lancement. Comptés sur les propositions de la recherche visuelle TELLES
 * QU'ENVOYÉES à l'app (après le retrait des offres douteuses ou des
 * boutiques masquées à la relecture), jamais sur la liste d'avant
 * l'enregistrement : une proposition retirée ne décale rien.
 * - wordsMatchedIds : les identifiants des propositions « pleines » (elles
 *   nomment la pièce principale, ses couleurs et ses matières) ; l'app teste
 *   chaque pièce, jamais un nombre de pièces en tête ;
 * - wordsUnmatched : les mots nomment une pièce, et aucune proposition
 *   envoyée ne la nomme ;
 * - sortedByWords : sans mot de pièce, le tri d'avant (au moins une
 *   proposition remontée) ; avec un mot de pièce, au moins une pleine envoyée.
 * - wordsIgnored (build 11, décision du fondateur du 15 décembre 2026 :
 *   « talons » n'avait rien changé, sans un mot) : sans mot de pièce, des
 *   mots qui comptent, aucune proposition remontée et pas de zone resserrée
 *   par l'IA (`zoneByAi`) — les mots n'ont rien changé ; l'app le dit en
 *   une ligne au lieu de les ignorer en silence. Une app plus ancienne
 *   l'ignore.
 * - rankedByLikeness : toujours (packages/shared-types). */
function wordsReply(
  byWords: Pick<PieceSortResult<unknown>, "sorted">,
  words: string | null | undefined,
  shown: readonly { id: string; productName: string; origin?: string | undefined; listing?: true | undefined; badLink?: true | undefined }[],
  zoneByAi = false
): { rankedByLikeness: true; sortedByWords: boolean; wordsMatchedIds?: string[]; wordsUnmatched?: true; wordsIgnored?: true } {
  // L'ordre de Google (la ressemblance), vos mots d'abord : l'app peut l'écrire (30 décembre 2026).
  return { rankedByLikeness: true, ...wordsFacts(byWords, words, shown, zoneByAi) };
}

function wordsFacts(
  byWords: Pick<PieceSortResult<unknown>, "sorted">,
  words: string | null | undefined,
  shown: Parameters<typeof wordsReply>[2],
  zoneByAi: boolean
): { sortedByWords: boolean; wordsMatchedIds?: string[]; wordsUnmatched?: true; wordsIgnored?: true } {
  const request = requestedPiece(words);
  if (!request) {
    const ignored = !byWords.sorted && !zoneByAi && significantWords(words ?? "").length > 0;
    return ignored ? { sortedByWords: false, wordsIgnored: true } : { sortedByWords: byWords.sorted };
  }
  const named = shown.filter((match) => (match.origin ?? "lens") === "lens" && nameIsFullMatch(match.productName, request));
  // Une page de liste (lib/listingPage.ts) ou un lien reconnu mauvais (lib/resultLinks.ts) ne passe jamais pour la pièce écrite ; s'il est seul à la nommer, rien n'est affirmé.
  const ids = named.filter((match) => match.listing !== true && match.badLink !== true).map((match) => match.id);
  if (ids.length === 0 && named.length > 0) return { sortedByWords: false };
  return ids.length > 0 ? { sortedByWords: true, wordsMatchedIds: ids } : { sortedByWords: false, wordsUnmatched: true };
}

/** Les mots à donner à la recherche « autres boutiques » (lot 7A) : seulement
 * interrupteur allumé, des mots qui nomment une pièce, aucune proposition
 * Lens qui la nomme, et une requête sûre non vide. Sinon : rien (la requête
 * de l'IA, comme avant). */
export function wordsForShops(words: string | null | undefined, lens: readonly { productName: string }[], enabled: boolean = wordsShopSearchEnabled()): string | undefined {
  if (!enabled || !words) return undefined;
  if (!sortByPiece(lens, words).unmatched) return undefined;
  const query = sanitizeShoppingQuery(words);
  return query === "" ? undefined : query;
}

// RGPD : l'image analysée (capture importée ou zone recadrée) n'est
// stockée que le temps que SerpApi la lise, via une adresse temporaire
// signée. Elle est supprimée dès la réponse, que la recherche réussisse ou
// échoue : rien ne la réutilise ensuite (l'app garde sa propre copie pour
// « Recadrer », l'historique affiche les images des produits). Un échec de
// suppression est journalisé sans bloquer l'utilisateur.
// Nom du fichier : « analyses/<recherche>.jpg », sans le compte (lib/storage.ts) :
// le lien signé part chez le fournisseur, puis chez Google. Une image restée
// (échec ici, panne au mauvais moment) est effacée par la purge des images de
// plus d'une heure, à la préparation suivante, quel que soit le compte.
// Ne rejette jamais : au lancement, elle court pendant qu'on vérifie et enregistre la suite (callLens).
async function discardAnalysisImage(fastify: FastifyInstance, storagePaths: string[]): Promise<void> {
  const { error } = await fastify.supabaseAdmin.storage
    .from(ANALYSIS_BUCKET)
    .remove(storagePaths)
    .catch((thrown: unknown) => ({ error: thrown instanceof Error ? thrown : new Error("panne du stockage") }));
  // Ni le chemin, ni l'erreur entière (elle pourrait le reprendre) : son nom seulement.
  if (error) fastify.log.warn({ errorName: error.name }, "Image analysée non supprimée après la recherche");
}

const INSERTED_MATCH_ROWS = z.array(z.object({ id: z.string(), merchant_url: z.string() }));

/** Boutiques ensuite : place de chaque proposition Lens avant le tri par les
 * mots (ordre de Google), quand les mots l'ont changé ; null sinon. */
type LensRanks = ReadonlyMap<VisualMatch, number> | null;

/** `withStock` : la colonne in_stock (0056) est vue (lib/stockColumn.ts) ;
 * le stock annoncé par Google n'est écrit qu'alors, et seulement quand il
 * l'annonce (true ou false ; rien quand il ne dit rien). */
function toMatchRow(searchId: string, m: VisualMatch, rank: number, lensRanks: LensRanks = null, withStock = false) {
  const lensRank = lensRanks?.get(m);
  return {
    ...(withStock && typeof m.inStock === "boolean" ? { in_stock: m.inStock } : {}),
    search_id: searchId,
    rank,
    // Seulement avec 0031 et des mots qui ont changé l'ordre (lancement « boutiques ensuite »).
    ...(lensRank !== undefined ? { lens_rank: lensRank } : {}),
    product_name: m.productName,
    image_url: m.imageUrl,
    image_hd_url: m.imageHdUrl,
    price_min: m.priceValue,
    price_max: m.priceValue,
    // Jamais « EUR » par défaut : sans devise, il n'y a pas de prix (storablePrice).
    currency: m.currency,
    merchant_name: m.merchantName,
    merchant_url: m.merchantUrl,
  };
}

/** Range les propositions et renvoie leur nombre. Une proposition que la
 * base refuse (valeur inattendue) est écartée seule, jamais les autres : on
 * reprend alors une par une, rangs renumérotés sans trou (fiabilité des
 * résultats, 2026-10-15). 0 : rien n'a pu être rangé. `freshStock` : la
 * réponse vient d'un vrai appel à Google pour cette recherche ; rejouée par
 * le cache de 24 h (ou un appel identique en cours, peut-être d'un autre
 * membre), son stock n'est jamais écrit — l'app dirait « au moment de la
 * recherche » d'un stock dit jusqu'à 24 h plus tôt. */
async function insertMatches(fastify: FastifyInstance, searchId: string, matches: VisualMatch[], lensRanks: LensRanks, freshStock: boolean): Promise<number> {
  const table = () => fastify.supabaseAdmin.from("product_matches");
  // Stock affiché (0056) : écrit seulement une fois la colonne vue, et seulement d'un appel frais.
  const withStock = freshStock && matches.some((m) => typeof m.inStock === "boolean") && (await stockColumnReady(fastify));
  let { error } = await table().insert(matches.map((m, index) => toMatchRow(searchId, m, index + 1, lensRanks, withStock)));
  if (!error) return matches.length;
  // Refusée avec le stock malgré la sonde (colonne retirée depuis, cache du
  // schéma) : refaite une fois sans lui, comme avant 0056 (insertion unique :
  // rien n'a été rangé). La reprise une par une, ensuite, se fait sans lui.
  if (withStock) {
    fastify.log.warn({ code: error.code ?? null }, "Stock non noté : insertion refusée avec le stock, refaite sans lui");
    ({ error } = await table().insert(matches.map((m, index) => toMatchRow(searchId, m, index + 1, lensRanks))));
    if (!error) return matches.length;
  }

  let saved = 0;
  for (const match of matches) {
    const { error: rowError } = await table().insert(toMatchRow(searchId, match, saved + 1, lensRanks));
    if (!rowError) saved += 1;
  }
  if (saved === 0) fastify.log.error({ error }, "Échec d'enregistrement des product_matches");
  else fastify.log.warn({ refused: matches.length - saved, total: matches.length }, "Propositions refusées par la base : écartées, les autres gardées");
  return saved;
}

/** Enregistre les propositions et leurs liens. false : aucune n'a pu être
 * enregistrée — la recherche est alors une panne, jamais « aucune pièce
 * trouvée » (charte, règle 3 ; constaté au lot 4 ter). */
async function saveMatches(
  fastify: FastifyInstance,
  searchId: string,
  matches: VisualMatch[],
  options: { lensRanks?: LensRanks; freshStock: boolean }
): Promise<boolean> {
  if (matches.length === 0) return true;
  if ((await insertMatches(fastify, searchId, matches, options.lensRanks ?? null, options.freshStock)) === 0) return false;

  // Un lien affilié par produit identifié. Pour l'instant "direct" (aucun
  // réseau d'affiliation rejoint) : le lien pointe tel quel vers le
  // marchand, sans commission. Le tracking de clic est déjà en place pour
  // qu'il suffise de changer affiliate_url le jour où un programme
  // d'affiliation (Awin, Rakuten, CJ...) est rejoint pour ce marchand.
  const { data: insertedRows, error: fetchError } = await fastify.supabaseAdmin
    .from("product_matches")
    .select("id, merchant_url")
    .eq("search_id", searchId);
  const insertedMatches = INSERTED_MATCH_ROWS.safeParse(insertedRows);

  // Propositions enregistrées : sans lien affilié, l'app ouvre le lien du marchand.
  if (fetchError || !insertedMatches.success) {
    fastify.log.error({ fetchError }, "Impossible de relire les product_matches pour créer les liens affiliés");
    return true;
  }

  const { error: linksError } = await fastify.supabaseAdmin.from("affiliate_links").insert(
    insertedMatches.data.map((m) => ({
      product_match_id: m.id,
      network: "direct",
      affiliate_url: m.merchant_url,
    }))
  );

  if (linksError) {
    fastify.log.error({ linksError }, "Échec d'enregistrement des affiliate_links");
  }
  return true;
}

/** Voie C (lot c) : range les propositions d'un complément — origine
 * « shopping » (la même pièce dans d'autres boutiques) ou « words » (vos
 * mots) — après le rang `afterRank`, en une seule insertion qui renvoie leurs
 * identifiants, puis leurs liens pour ces seules lignes. Les propositions Lens,
 * déjà rangées par saveMatches (inchangé), ne sont jamais touchées. Renvoie le
 * nombre rangé ; null : insertion refusée ou illisible (journalisée sans
 * contenu : ni titre, ni adresse, ni identifiant). Ordre des boutiques
 * (0054) : dans « shopping », la boutique officielle de la marque de la
 * pièce, reconnue par le complément (lib/voieC.ts), porte un oui sur sa
 * ligne, seulement une fois la colonne vue (lib/brandShopColumn.ts) ; sans
 * elle, rien n'est noté et la boutique est rangée comme une boutique connue.
 * Le verdict (0055) : dans « shopping », le palier du titre de chaque
 * proposition (lib/voieC.ts), seulement une fois la colonne vue
 * (lib/verdictColumn.ts) ; sans elle, rien n'est noté et aucun verdict n'est
 * montré. Insertion avec ce oui refusée malgré la sonde, ou avec ce palier
 * refusé pour une colonne inconnue : refaite une fois sans eux (la section
 * n'est jamais perdue pour eux). `others` : les autres propositions déjà
 * rangées de la recherche (prix comparés d'une section à l'autre), pour
 * l'ordre affiché de la section (grandes images des résultats). */
async function saveComplementRows(
  fastify: FastifyInstance,
  searchId: string,
  received: readonly ShoppingMatch[],
  origin: Exclude<MatchOrigin, "lens">,
  afterRank: number,
  others: readonly TrustOffer[],
  language: string,
  linkWaitMs: number = LINK_CHECK_WAIT_MS
): Promise<number | null> {
  if (received.length === 0) return 0;
  // Liens vérifiés (lib/resultLinks.ts, RESULT_LINK_CHECK_ENABLED, allumé par défaut) : les mauvais à la fin.
  const { matches } = await withCheckedLinks(received, fastify.log, { waitMs: linkWaitMs, language });
  const brandShops = origin === "shopping" && matches.some((m) => m.brandShop === true) && (await brandShopColumnReady(fastify));
  // Le verdict (0055) : le palier de chaque proposition, seulement quand
  // toutes en ont un (sinon aucun : le verdict ne se calcule jamais sur une
  // partie de la section) et une fois la colonne vue (lib/verdictColumn.ts).
  const titleTiers = origin === "shopping" && matches.every((m) => m.titleTier !== undefined) && (await verdictColumnReady(fastify));
  const insertRows = (withBrandShop: boolean, withTitleTier: boolean) =>
    fastify.supabaseAdmin
      .from("product_matches")
      .insert(
        matches.map((m, index) => ({
          ...toMatchRow(searchId, m, afterRank + index + 1),
          origin,
          ...(withBrandShop && m.brandShop === true ? { brand_shop: true } : {}),
          ...(withTitleTier && m.titleTier !== undefined ? { title_tier: m.titleTier } : {}),
        }))
      )
      .select("id, merchant_url");
  let { data, error } = await insertRows(brandShops, titleTiers);
  let brandShopNoted = brandShops;
  let tiersNoted = titleTiers;
  // Seulement un refus de la base (insertion unique : rien n'a été rangé) ;
  // jamais une réponse illisible, où les lignes sont peut-être déjà là.
  // Refaite UNE fois, sans le oui ni le palier (colonnes facultatives) : pour
  // le oui, après tout refus (comme avant) ; pour le palier, seulement quand
  // la base dit ne pas connaître une colonne (PGRST204, 42703) — un autre
  // refus échouerait de même sans lui.
  const columnRefused = error?.code === "PGRST204" || error?.code === "42703";
  if (error && (brandShops || (titleTiers && columnRefused))) {
    if (brandShops) fastify.log.warn({ origin, code: error?.code ?? null }, "Boutique de la marque non notée : insertion refusée avec le oui, refaite sans lui");
    if (titleTiers) fastify.log.warn({ origin, code: error?.code ?? null }, "Verdict non noté : insertion refusée, refaite sans le palier");
    ({ data, error } = await insertRows(false, false));
    brandShopNoted = false;
    tiersNoted = false;
  }
  const inserted = INSERTED_MATCH_ROWS.safeParse(data);
  if (error || !inserted.success) {
    fastify.log.error({ origin, code: error?.code ?? null }, "Échec d'enregistrement des propositions du complément");
    return null;
  }
  // Grandes images des 8 premières cartes AFFICHÉES, après la réponse
  // (lib/merchantImage.ts, MERCHANT_IMAGE_RESULTS_ENABLED, éteint par
  // défaut) : la section dans l'ordre de la relecture (resultImageOrder,
  // lib/searchRows.ts), d'après ce qui vient d'être rangé, sans rien relire ;
  // jamais l'image d'un lien reconnu mauvais : ce serait celle d'une autre pièce.
  queueResultMerchantImages(fastify, fastify.log, () =>
    resultImageOrder(inserted.data, matches, origin, brandShopNoted, others, tiersNoted).filter((row) => linkIssue(row.merchant_url) === null)
  );
  // Liens « direct », comme pour Lens (voir saveMatches).
  const { error: linksError } = await fastify.supabaseAdmin.from("affiliate_links").insert(
    inserted.data.map((m) => ({
      product_match_id: m.id,
      network: "direct",
      affiliate_url: m.merchant_url,
    }))
  );
  if (linksError) fastify.log.error({ origin, code: linksError.code ?? null }, "Échec d'enregistrement des affiliate_links du complément");
  return inserted.data.length;
}

type RunInput = z.infer<typeof runSearchSchema>;
interface RunForm {
  input: RunInput;
  /** Image importée (photo ou capture) ; null : le lancement est refusé. */
  fileBuffer: Buffer | null;
  /** Précision par écrit avec l'IA (lot 7B) : l'app la demande (champ
   * « pieceAi » exactement NAMED_PIECE_AI.value). Toute autre valeur, ou
   * rien (apps installées) : non, sans erreur. */
  pieceAi: boolean;
  /** La zone envoyée est déjà celle de la pièce écrite, montrée au membre
   * avant la recherche (NAMED_PIECE_AI.shown) : l'IA n'est pas rappelée. */
  pieceShown: boolean;
  /** Build 9, recherche précise : la catégorie de la liste fermée envoyée par l'app (champ « category »), lue
   * seulement quand LENS_CATEGORY_ENABLED est allumé ; éteint, absente ou inattendue : null, sans erreur. Jamais
   * journalisée ni enregistrée. */
  category: LensCategory | null;
}

/** Formulaire du lancement : image importée (champ « file »), zone choisie
 * (« crop », JSON) et texte (« query »). null : l'erreur est déjà envoyée. */
async function readRunForm(request: FastifyRequest, reply: FastifyReply): Promise<RunForm | null> {
  const fields: Record<string, string> = {};
  let fileBuffer: Buffer | null = null;
  try {
    for await (const part of request.parts()) {
      if (part.type === "file") {
        fileBuffer = await part.toBuffer();
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
  } catch (error) {
    if (isFileTooLargeError(error)) {
      void reply.code(413).send({ error: "file_too_large", message: "Le fichier est trop volumineux (10 Mo maximum)." });
      return null;
    }
    throw error;
  }

  let rawCrop: unknown = undefined;
  if (fields.crop) {
    try {
      rawCrop = JSON.parse(fields.crop);
    } catch {
      void reply.code(400).send({ error: "invalid_body", message: "Zone de recadrage invalide." });
      return null;
    }
  }
  const input = parseInput(runSearchSchema, { crop: rawCrop, query: fields.query, complement: fields.complement }, reply, {
    error: "invalid_body",
    message: "Zone de recadrage ou texte invalide.",
  });
  // Recherche précise : interrupteur éteint, la catégorie reçue est ignorée dès ici (rien ne change pour Lens ni le cache).
  const category = lensCategoryEnabled() ? parseLensCategory(fields[LENS_CATEGORY_FIELD]) : null;
  return input ? { input, fileBuffer, pieceAi: fields[NAMED_PIECE_AI.field] === NAMED_PIECE_AI.value, pieceShown: fields[NAMED_PIECE_AI.field] === NAMED_PIECE_AI.shown, category } : null;
}

/** Recherche précise (build 9) : la catégorie qui part avec l'image. Elle décrit l'image remise par iOS ; quand
 * l'IA a resserré la zone sur la pièce écrite (lot 7B), l'image envoyée n'est plus celle-là : aucune catégorie. */
function categoryForRun(form: RunForm, cropByAi: CropRect | null): LensCategory | null {
  return cropByAi ? null : form.category;
}

/** « categorySent » de la ligne « Mesure recherche » : oui / non quand LENS_CATEGORY_ENABLED est allumé ; absent
 * sinon (la ligne reste celle d'avant). Jamais la catégorie ni son mot. */
function categorySentMeasure(category: LensCategory | null | undefined): boolean | undefined {
  return lensCategoryEnabled() ? Boolean(category) : undefined;
}

// Lancements refusés avant l'appel à SerpApi (aucun crédit). Le dernier est
// compté dans la mesure : un cadre inutilisable repéré par nous.
const RUN_REFUSALS = {
  image_required: { status: 400, body: { error: "image_required", message: "Importez une capture de la pièce." } },
  invalid_image: { status: 400, body: { error: "invalid_image", message: "Cette image n'a pas pu être lue, ou la zone choisie est trop petite." } },
} as const;
type RunRefusal = keyof typeof RUN_REFUSALS;

/** Image à analyser : toujours celle que la personne a importée (photo ou
 * capture), recadrée sur la zone choisie ; sinon la raison du refus. Le
 * serveur ne va jamais chercher une image ailleurs : sans image importée, le
 * lancement est refusé (« importez une capture »), que la recherche vienne
 * d'un lien ou non, sans aucun appel sortant. */
async function prepareRunImage(form: RunForm): Promise<{ image: Buffer } | { refusal: RunRefusal }> {
  if (!form.fileBuffer) return { refusal: "image_required" };
  try {
    return { image: await prepareImageForAnalysis(form.fileBuffer, form.input.crop ?? null) };
  } catch (error) {
    if (error instanceof ImageSourceError) return { refusal: "invalid_image" };
    throw error;
  }
}

/** Précision par écrit avec l'IA (lot 7B, lib/namedPieceAi.ts) : les
 * branchements réels. L'image envoyée est la zone entourée, recadrée puis
 * réduite à 512 px ; rien n'est gardé ni journalisé (une issue seulement). */
function namedPieceDeps(fastify: FastifyInstance, request: FastifyRequest, userId: string, file: Buffer | null): NamedPieceDeps {
  return {
    enabled: namedPieceAiEnabled,
    hasConsent: () => hasCurrentConsent(fastify, userId, "analyse_video_ia", NAMED_PIECE_CONSENT_VERSIONS),
    // Plus aucune recherche possible (plafond du membre ou du service) : pas d'IA payée pour rien (lecture seule).
    reserve: async () =>
      (await searchCapacityForVideoAi(fastify, request.log, userId)).allowed && (await aiQuotaFor(fastify, request.log, { kind: "named_piece", userId, reserve: true })).allowed,
    zoneImage: async (zone) => {
      if (!file) throw new ImageSourceError("Image absente");
      const cropped = await prepareImageForAnalysis(file, zone);
      try {
        return await optimizePhotoWithSize(cropped, NAMED_PIECE_AI.imageEdge);
      } finally {
        cropped.fill(0);
      }
    },
    ask: askNamedPiece(env.ANTHROPIC_API_KEY ?? ""),
  };
}

/** La zone que la recherche visuelle recevra : resserrée par l'IA sur la
 * pièce écrite (lot 7B), sinon celle du membre, aussitôt. Journal : l'issue
 * seulement (ni mots, ni image, ni cadre). Déjà repérée et montrée au membre
 * (pieceShown) : sa zone telle quelle, sans second appel à l'IA. */
async function zoneForRun(fastify: FastifyInstance, request: FastifyRequest, userId: string, form: RunForm): Promise<{ form: RunForm; cropByAi: CropRect | null }> {
  if (form.pieceShown) return { form, cropByAi: form.input.crop ?? null };
  // « Annuler » déjà touché (connexion coupée) : pas d'IA ; callLens remet ensuite la recherche en attente.
  const requested = form.pieceAi && !request.raw.socket?.destroyed;
  const named = await zoneForNamedPiece(
    { zone: form.input.crop ?? null, words: form.input.query, requested },
    namedPieceDeps(fastify, request, userId, form.fileBuffer)
  );
  if (named.byAi) {
    request.log.info({ namedPiece: "tightened" }, "Précision par écrit : zone resserrée par l'IA");
    return { form: { ...form, input: { ...form.input, crop: named.crop } }, cropByAi: named.crop };
  }
  if (named.skip !== "off" && named.skip !== "not_requested" && named.skip !== "no_piece_word") request.log.info({ namedPiece: named.skip }, "Précision par écrit : zone du membre");
  return { form, cropByAi: null };
}

/** L'image que la recherche visuelle recevra : la zone resserrée par l'IA,
 * ou, sans elle ou si ce cadre est trop petit en pixels pour la recherche
 * (petite image), celle du membre déjà préparée — jamais un refus ici. */
async function imageForRun(
  zoned: { form: RunForm; cropByAi: CropRect | null },
  memberImage: Buffer,
  form: RunForm
): Promise<{ image: Buffer; form: RunForm; cropByAi: CropRect | null }> {
  // Rien de resserré, ou zone déjà resserrée à l'arrivée (pieceShown) : l'image est déjà prête.
  if (!zoned.cropByAi || zoned.form === form) return { image: memberImage, form, cropByAi: zoned.cropByAi };
  const tightened = await prepareRunImage(zoned.form);
  if ("refusal" in tightened) return { image: memberImage, form, cropByAi: null };
  memberImage.fill(0);
  return { image: tightened.image, form: zoned.form, cropByAi: zoned.cropByAi };
}

/** La pièce écrite, repérée AVANT la recherche (demande du fondateur du 30
 * décembre 2026) : sa zone, ou null. Mêmes garde-fous et même appel à l'IA que
 * le lancement, qui ne la rappelle pas ensuite. Une zone trop petite pour la
 * recherche n'est pas rendue : la lumière ne montre que ce qui sera cherché. */
async function locateNamedPiece(fastify: FastifyInstance, request: FastifyRequest, userId: string, form: RunForm): Promise<NamedPieceReply> {
  const zoned = await zoneForRun(fastify, request, userId, { ...form, pieceShown: false });
  if (!zoned.cropByAi) return { crop: null };
  const image = await prepareRunImage(zoned.form);
  if ("refusal" in image) return { crop: null };
  image.image.fill(0);
  return { crop: zoned.cropByAi };
}

/** Champ facultatif de la réponse du lancement (lot 7B) : jamais enregistré. */
function aiCropReply(cropByAi: CropRect | null | undefined): { cropByAi?: CropRect } {
  return cropByAi ? { cropByAi } : {};
}

/** Mesure : un lancement refusé avant l'appel (cadre inutilisable repéré par
 * nous). Un échec d'écriture est journalisé, sans bloquer la réponse. */
async function countRefusalBeforeCall(fastify: FastifyInstance, row: SearchRow): Promise<void> {
  const { error } = await fastify.supabaseAdmin
    .from("product_searches")
    .update({ refused_before_call: row.refused_before_call + 1 })
    .eq("id", row.id);
  if (error) fastify.log.error({ error }, "Lancement refusé non compté dans la mesure");
}

async function markPending(fastify: FastifyInstance, id: string): Promise<void> {
  const { error } = await fastify.supabaseAdmin.from("product_searches").update({ status: "pending", run_started_at: null }).eq("id", id);
  if (error) fastify.log.error({ error }, "Recherche non remise en attente après un lancement sans appel");
}

/** Aucun appel SerpApi finalement (annulation, plafond atteint, adresse
 * signée manquante) : l'image est effacée et la recherche redevient lançable. */
async function releaseSearch(fastify: FastifyInstance, id: string, storagePath: string): Promise<void> {
  await discardAnalysisImage(fastify, [storagePath]);
  await markPending(fastify, id);
}

/** Image déposée le temps que SerpApi la lise ; renvoie son adresse signée.
 * null : échec, et la recherche redevient lançable. */
async function uploadForAnalysis(fastify: FastifyInstance, request: FastifyRequest, id: string, storagePath: string, image: Buffer): Promise<string | null> {
  const { error: uploadError } = await fastify.supabaseAdmin.storage
    .from(ANALYSIS_BUCKET)
    .upload(storagePath, image, { contentType: "image/jpeg", upsert: true });
  const signed = uploadError
    ? null
    : await fastify.supabaseAdmin.storage.from(ANALYSIS_BUCKET).createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
  if (!uploadError && signed?.data) return signed.data.signedUrl;

  // Le nom de l'erreur seulement : son message peut reprendre le chemin du fichier (lot garde-fous).
  request.log.error({ uploadError: uploadError?.name ?? null, signedUrlError: signed?.error?.name ?? null }, "Échec d'envoi de l'image recadrée");
  if (uploadError) await markPending(fastify, id);
  else await releaseSearch(fastify, id, storagePath);
  return null;
}

interface SearchOutcome {
  matches: VisualMatch[];
  status: SearchStatus;
  errorMessage: string | null;
  /** Mesure de la recherche (migration 0025) : des nombres, jamais de contenu. */
  measure: MeasureColumns;
  /** Rang d'origine chez Google des propositions ajoutées par la règle des prix (journal de mesure). */
  addedRanks: number[];
  /** Code de réponse du fournisseur ; null sans réponse (délai dépassé, réseau coupé). */
  providerStatusCode: number | null;
  /** Voie C : la réponse facturée de Lens (trouvé, rien d'achetable, vide),
   * AVANT le tri par les mots de la photo, à garder dans le cache ; null : panne. */
  answer: LensAnswer | null;
}

/** L'appel au fournisseur (une recherche réelle) : des propositions, rien, ou
 * une panne — chacun annoncé comme tel, et mesuré. Un refus annoncé par le
 * fournisseur n'est pas facturé : sa place est rendue (`reservationId`, 0027).
 * `timeoutMs` (voie C) : plafond fixe de l'appel, armé juste avant lui ; sans
 * lui, l'appel reste exactement celui d'avant (15 s). Jamais l'« Annuler » de
 * la personne : un arrêt serait noté comme un délai dépassé du fournisseur,
 * et compté par le disjoncteur. */
async function runVisualSearch(
  fastify: FastifyInstance,
  request: FastifyRequest,
  imageUrl: string,
  reservationId: number,
  timeoutMs?: number,
  category?: LensCategory | null
): Promise<SearchOutcome> {
  const start = Date.now();
  try {
    const locale = searchLocaleFor(request);
    const timed = timeoutMs === undefined ? { locale } : { locale, signal: AbortSignal.timeout(timeoutMs) };
    // Recherche précise : le mot de la catégorie, dans la langue de la recherche ; sans catégorie, l'appel d'avant.
    const options = category ? { ...timed, query: lensCategoryQuery(category, locale.hl) } : timed;
    const { matches, measure, addedRanks, statusCode } = await searchProductsByImageUrl(fastify, imageUrl, options);
    const found = { matches, measure: measuredColumns(measure, secondsSince(start)), addedRanks, providerStatusCode: statusCode, answer: { matches, measure, addedRanks } };
    if (matches.length === 0) return { ...found, status: "failed", errorMessage: NO_MATCH_MESSAGE };
    return { ...found, status: "completed", errorMessage: null };
  } catch (error) {
    request.log.error({ error }, "Échec de l'appel à l'API de recherche visuelle (lancement)");
    const failure = error instanceof ProviderFailure ? error : null;
    noteSearchKeyRefusal(request.log, failure?.statusCode ?? null);
    const released = failure?.kind === "refused" ? await releaseReservation(fastify, request.log, reservationId) : false;
    const kind = failure ? providerFailureKind(failure.kind, released) : "provider_error";
    return {
      matches: [],
      status: "failed",
      errorMessage: TECHNICAL_FAILURE_MESSAGE,
      measure: failedColumns(kind, secondsSince(start)),
      addedRanks: [],
      providerStatusCode: failure?.statusCode ?? null,
      answer: null,
    };
  }
}

/** Voie C : la réponse de Lens lue dans le cache, rangée comme celle d'un
 * appel. Aucun appel : durée 0, aucun code de réponse. */
function outcomeFromCache(answer: LensAnswer): SearchOutcome {
  const found = { matches: answer.matches, measure: measuredColumns(answer.measure, 0), addedRanks: answer.addedRanks, providerStatusCode: null, answer };
  if (answer.matches.length === 0) return { ...found, status: "failed", errorMessage: NO_MATCH_MESSAGE };
  return { ...found, status: "completed", errorMessage: null };
}

/** Ce qui arrive au lancement jusqu'à la réponse de Lens : les propositions
 * (ou la panne) mesurées, ou un arrêt avant l'appel — déjà traité, la
 * recherche est redevenue lançable — dont la réponse reste à envoyer.
 * `erased` : l'effacement de l'image, déjà lancé (discardAnalysisImage, ne
 * rejette jamais) ; à attendre avant de répondre. */
type LensCall =
  | { kind: "searched"; outcome: SearchOutcome; erased: Promise<void> }
  | { kind: "upload_failed" }
  | { kind: "cancelled" }
  | { kind: "capacity"; reservation: Extract<SearchReservation, { allowed: false }> | null };

/** Le chemin d'avant la voie C, jusqu'à la réponse de Lens : image déposée,
 * connexion vérifiée, place réservée, UN appel, image effacée. `timeoutMs` :
 * voir runVisualSearch. `chrono` (build 9) : la durée de chaque étape, rien
 * d'autre (lib/searchChrono.ts). */
async function callLens(
  fastify: FastifyInstance,
  request: FastifyRequest,
  launch: { id: string; userId: string; image: Buffer; category?: LensCategory | null },
  timeoutMs?: number,
  chrono?: SearchChrono | null
): Promise<LensCall> {
  const { id, userId } = launch;
  // Sans le compte dans le nom : ce chemin figure dans le lien signé envoyé au fournisseur.
  const storagePath = analysisImagePath(id);
  const imageUrl = await timed(chrono, "uploadMs", () => uploadForAnalysis(fastify, request, id, storagePath, launch.image));
  if (!imageUrl) return { kind: "upload_failed" };

  // « Annuler » dans l'app coupe la connexion : si c'est déjà fait à ce
  // stade, on n'appelle pas le fournisseur (aucune recherche consommée) et la
  // recherche redevient lançable. Passé ce point, la recherche est engagée
  // — l'app ne promet jamais de la rembourser.
  if (request.raw.socket?.destroyed) {
    await releaseSearch(fastify, id, storagePath);
    return { kind: "cancelled" };
  }

  // Plafond global et part de la personne (lot 4 quater,
  // lib/searchCapacity.ts) : une place est réservée juste avant l'envoi.
  // Atteint, ou illisible : aucun appel au fournisseur, aucun crédit, et la
  // recherche redevient lançable.
  const reservation = await timed(chrono, "reserveMs", () => reserveSearch(fastify, request.log, userId, id).catch(() => null));
  if (!reservation || !reservation.allowed) {
    await releaseSearch(fastify, id, storagePath);
    return { kind: "capacity", reservation };
  }

  fastify.countRateLimitHit(request, "searchCreate");
  const outcome = await timed(chrono, "lensMs", () => runVisualSearch(fastify, request, imageUrl, reservation.reservationId, timeoutMs, launch.category ?? null));
  // L'image s'efface dès la réponse, comme avant ; la suite (liens, enregistrement) ne l'attend
  // plus pour commencer, seule la réponse à l'app l'attend (31 décembre 2026, lot « vitesse du serveur »).
  const erased = timed(chrono, "discardMs", () => discardAnalysisImage(fastify, [storagePath]));
  if (chrono) {
    chrono.lensFrom = "call";
    chrono.lens = outcome.measure.outcome;
  }
  return { kind: "searched", outcome, erased };
}

/** Réponse d'un lancement arrêté avant l'appel (rien n'a été consommé). */
function sendWithoutCall(request: FastifyRequest, reply: FastifyReply, call: Exclude<LensCall, { kind: "searched" }>): FastifyReply | undefined {
  switch (call.kind) {
    case "upload_failed":
      return reply.code(500).send({ error: "upload_failed", message: "L'envoi de l'image a échoué, réessayez." });
    case "cancelled":
      // La connexion est déjà coupée : aucune réponse à envoyer.
      return undefined;
    case "capacity":
      if (call.reservation) return sendCapacityReached(reply, call.reservation, speaksV2(request));
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
  }
}

const SAVE_FAILED = { error: "search_save_failed", message: "Le résultat n'a pas pu être enregistré, réessayez." } as const;

/** Alertes prix et stock (lot 2, lib/wishObserve.ts) : APRÈS reply.send, les
 * propositions que la personne vient de recevoir, seulement si elles sont
 * fraîches (jamais le cache de 24 h, jamais la réponse d'un appel identique
 * en cours) et enregistrées. Lancé puis oublié, détaché de la requête (ni
 * son journal, ni Sentry) : ne retarde ni ne change la réponse. Le membre
 * qui cherche part vers la base seulement (son réglage « Aider les autres
 * membres » et la règle des auteurs, 0041). */
function observeFresh(fastify: FastifyInstance, request: FastifyRequest, source: ObservationSource, rows: readonly ObservedRow[], fresh: boolean): void {
  const observerId = request.user?.id;
  if (!fresh || rows.length === 0 || !observerId) return;
  observeResults(fastify, { source, rows, country: searchLocaleFor(request).country, observerId });
}

/** Statistiques d'usage (lib/usageStats/, éteintes par défaut) : une recherche
 * qui a trouvé quelque chose. La pièce notée est la première proposition montrée
 * au membre : la meilleure réponse que Spotto lui a donnée, pas une certitude.
 * Ses mots et sa photo ne sont jamais notés. Lancé puis oublié. */
function noteSearchUsage(fastify: FastifyInstance, request: FastifyRequest, search: ProductSearch): void {
  const first = search.matches[0];
  if (!first || !request.user) return;
  const piece = { name: first.productName, merchantUrl: first.merchantUrl, price: first.priceMin, currency: first.currency };
  recordUsage(fastify, { userId: request.user.id, kind: "recherche", country: statsCountry(request), piece });
}

/** Écrit les colonnes finales de la recherche et relit ses propositions
 * (déjà enregistrées), puis leurs liens ; null : résultat illisible ou non
 * enregistré. `judge` : le disjoncteur, une fois l'issue écrite (il la lit) ;
 * fini avant que cette fonction réponde, dans les deux cas. */
async function writeOutcome(fastify: FastifyInstance, request: FastifyRequest, id: string, columns: Record<string, unknown>, judge?: () => Promise<void>): Promise<ProductSearch | null> {
  const [{ data: updated, error: updateError }, { data: matchRows, error: matchesError }] = await Promise.all([
    fastify.supabaseAdmin.from("product_searches").update(columns).eq("id", id).select("*").single(),
    fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", id),
  ]);
  const search = parseSearchRow(updated);
  const matches = parseMatchRows(matchRows);
  if (updateError || matchesError || !search || !matches) {
    request.log.error({ updateError, matchesError }, "Échec d'enregistrement du résultat de la recherche");
    await judge?.();
    return null;
  }
  const [affiliateUrlByMatchId, verdict] = await Promise.all([fetchAffiliateUrls(fastify, matches.map((m) => m.id)), verdictColumnReady(fastify), judge?.()]);
  // Recherche toute neuve : aucune proposition n'a encore pu être signalée.
  // Toutes ses propositions sont là : le verdict est calculé (lib/verdict.ts), sur une base qui a 0055.
  // Seconde main de luxe (lib/luxuryResale.ts) : calculée aussi, sans migration.
  const outcome = toProductSearch(search, matches, affiliateUrlByMatchId, new Map(), false, { verdict, luxuryResale: true, shopOffers: searchLocaleFor(request).country });
  // Couleur des bords des 12 premières vignettes, après la réponse (lib/edgeColor.ts, éteint par défaut) ;
  // edgeColorsPending (facultatif) seulement si une vignette vient d'être mise en file : l'app relira.
  return queueSearchEdgeColors(request.log, outcome) ? { ...outcome, edgeColorsPending: true } : outcome;
}

/** Enregistre l'issue de l'appel et sa mesure, et renvoie la recherche
 * complète ; null : résultat illisible ou non enregistré. La ligne « Mesure
 * recherche » est écrite d'abord : elle reste, même si l'enregistrement échoue. */
async function saveOutcome(
  fastify: FastifyInstance,
  request: FastifyRequest,
  id: string,
  outcome: SearchOutcome,
  cropPct: number,
  categorySent: boolean | undefined,
  judge: () => Promise<void>
): Promise<{ search: ProductSearch | null; saved: boolean }> {
  // Chemin d'avant la voie C : toujours un vrai appel à Lens (aucun cache).
  const saved = await saveMatches(fastify, id, outcome.matches, { freshStock: true });
  const measure = saved ? outcome.measure : failedColumns("save_failed", outcome.measure.call_seconds);
  const reply = { provider: IMAGE_SEARCH_PROVIDER.name, statusCode: outcome.providerStatusCode };
  // Journal racine (sans le contexte de la requête) : ni identifiant de requête, ni chemin, ni compte.
  fastify.log.info(measureLogLine(measure, outcome.addedRanks, reply, undefined, categorySent), MEASURE_LOG_MESSAGE);
  const search = await writeOutcome(fastify, request, id, {
    screenshot_url: null,
    status: saved ? outcome.status : "failed",
    error_message: saved ? outcome.errorMessage : TECHNICAL_FAILURE_MESSAGE,
    ...measure,
    crop_area_pct: cropPct,
    provider: reply.provider,
    provider_status_code: reply.statusCode,
  }, judge);
  return { search, saved };
}

// ---------------------------------------------------------------------
// Voie C (lot c, 2026-11-02) : les résultats Lens, complétés par « Cette
// pièce dans d'autres boutiques » (requête écrite par l'IA à partir des
// titres Lens, puis Google Shopping) et « Que cherchez-vous ? » (vos mots,
// POST /api/searches/:id/text). Le cœur est dans lib/voieC.ts (ports, sans
// réseau propre) ; ici, seulement le branchement sur les vrais modules.
// Interrupteur VOIE_C_ENABLED coupé, ou 0028 absente : le chemin d'avant,
// tel quel.
// ---------------------------------------------------------------------

/** Recherche par texte (Google Shopping), par le même fournisseur que Lens. */
const TEXT_SEARCH_PROVIDER: TextSearchProvider = serpApiTextProvider;

interface VoieCLaunch {
  id: string;
  userId: string;
  /** T0 : formulaire du lancement lu (l'envoi de la photo n'est pas compté). */
  t0: number;
  /** Image préparée (recadrée, réduite) : son empreinte est la clé du cache. */
  image: Buffer;
  input: RunInput;
  /** Création de la recherche, relue après le verrou du lancement (celle du
   * lancement si elle a été préparée un jour précédent, lib/launchDating.ts) :
   * décide si « Que cherchez-vous ? » pourra être compté (textSearchCountable). */
  createdAt: string;
  /** Lot 7B : la zone resserrée par l'IA sur la pièce écrite, renvoyée à l'app ; null : la zone du membre. */
  cropByAi?: CropRect | null;
  /** Build 9, recherche précise : la catégorie qui part avec l'image (categoryForRun) ; elle entre dans la clé du
   * cache de Lens. Absente ou null : l'appel et la clé d'avant. */
  category?: LensCategory | null;
  /** Build 9 : le chronomètre du lancement et ce qui suit sa réponse (trackLaunch). */
  track?: LaunchTrack;
}

/** Ce qui se passe une fois la réponse du lancement partie (build 9, lot
 * « vitesse de la recherche ») : la ligne du chronomètre (lib/searchChrono.ts)
 * et, boutiques ensuite, l'étape des boutiques lancée tôt (`early`, posée par
 * launchWithVoieC quand des boutiques sont attendues ; démarrée seulement
 * interrupteur allumé, lib/earlyComplement.ts). */
interface LaunchTrack {
  chrono: SearchChrono;
  early: (() => void) | null;
}

/** Ce qui accompagne les cases de l'historique (les deux chemins de GET /api/searches) : liens affiliés, signalements et
 * « Que cherchez-vous ? » (voie C). Trois lectures indépendantes, lancées ENSEMBLE (lot 7 « fluidité », audit du
 * 18 décembre 2026 : elles partaient l'une après l'autre). Aucune ne lève d'erreur pour une lecture impossible
 * (chacune répond « rien » et le journalise) : mêmes réponses qu'avant. */
async function historyExtras(fastify: FastifyInstance, userId: string, shownIds: string[]) {
  const [affiliateUrls, feedback, textSearchOn] = await Promise.all([
    fetchAffiliateUrls(fastify, shownIds),
    fetchFeedbackReasons(fastify, userId, shownIds),
    // « Que cherchez-vous ? » annoncé seulement si la voie C est en service (coupée : jamais sondée).
    voieCActive(fastify),
  ]);
  return { affiliateUrls, feedback, textSearchOn };
}

/** Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : la case dit si SA proposition
 * est gardée (Envies), si son alerte est allumée (la petite cloche, retour sur le build 15 du 29 décembre 2026) ou si elle
 * est achetée (Mes achats). `wishlistMatchIds`, `alertMatchIds`, `vaultMatchIds` seulement quand elle y est (ajouts
 * compatibles : une app plus ancienne les ignore, et une case sans rien garde exactement la forme d'avant). */
function withShownOwnership(search: ProductSearch, shownId: string, owned: OwnedPieces): ProductSearch {
  return {
    ...search,
    ...(owned.kept.has(shownId) ? { wishlistMatchIds: [shownId] } : {}),
    ...(owned.alerted.has(shownId) ? { alertMatchIds: [shownId] } : {}),
    ...(owned.bought.has(shownId) ? { vaultMatchIds: [shownId] } : {}),
  };
}

/** Suit la réponse du lancement : partie (« finish ») ou connexion coupée
 * avant (« close », « Annuler »), une seule fois. Partie sur une connexion
 * encore ouverte : le chronomètre est réglé, puis l'étape lancée tôt démarre
 * si elle est voulue ; coupée avant (même si la fin de la réponse est écrite
 * ensuite sur la connexion fermée) : rien ne démarre (aucun appel payant). */
function trackLaunch(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply, chrono: SearchChrono): LaunchTrack {
  const track: LaunchTrack = { chrono, early: null };
  let settled = false;
  const settle = (finished: boolean) => {
    if (settled) return;
    settled = true;
    const delivered = finished && !reply.raw.destroyed && !request.raw.socket?.destroyed;
    settleLaunch(chrono, fastify.log, delivered ? reply.statusCode : null, Date.now());
    const replySent = delivered && reply.statusCode < 400;
    if (track.early && earlyComplementWanted({ enabled: earlyComplementEnabled(), shopsPending: chrono.shopsAwaited, replySent })) track.early();
  };
  if (reply.raw.destroyed) {
    settle(false);
    return track;
  }
  reply.raw.once("finish", () => settle(true));
  reply.raw.once("close", () => settle(false));
  return track;
}

/** Lot « chrono dans les statistiques » : le champ `chrono` d'une réponse
 * (lib/searchChrono.ts, chronoReply : des durées et des issues, rien
 * d'autre) ; sans chronomètre, aucun champ. */
function chronoField(chrono: SearchChrono | null | undefined): { chrono?: SearchChronoReply } {
  return chrono ? { chrono: chronoReply(chrono) } : {};
}

/** Ports du cache (lib/searchCache.ts), base et journal de la requête liés. */
function cachePorts(fastify: FastifyInstance, request: FastifyRequest): CachePorts {
  return {
    readCache: (key, schema, signal) => readCache(fastify.supabaseAdmin, key, schema, request.log, signal),
    writeCache: (key, step, payload) => writeCache(fastify.supabaseAdmin, key, step, payload, request.log),
    cacheKey,
  };
}

/** Ports du complément au lancement, branchés sur l'IA, Google Shopping, le
 * plafond des recherches et les limites. */
function complementPorts(fastify: FastifyInstance, request: FastifyRequest, launch: Pick<VoieCLaunch, "id" | "userId">): ComplementPorts {
  return {
    ...cachePorts(fastify, request),
    // Texte seulement ; la garde refuse toute image tant que l'envoi d'une
    // photo à Anthropic est coupé (ANTHROPIC_PHOTO_ENABLED).
    askQuery: (items, locale, signal) => askShoppingQuery(items, locale, { apiKey: env.ANTHROPIC_API_KEY ?? "", signal, assertNoImage: assertNoUserImage }),
    aiInputKey: (items, locale) => aiInputKey(items, locale),
    sortShopping: lightSort,
    searchText: (query, locale, signal) => TEXT_SEARCH_PROVIDER.searchByText(query, locale, signal),
    reserve: () => reserveSearch(fastify, request.log, launch.userId, launch.id, "shopping"),
    release: (reservationId) => releaseReservation(fastify, request.log, reservationId, "shopping"),
    capacityLeft: async () => (await searchCapacityBeforeComplementAi(fastify, request.log, launch.userId, launch.id)).allowed,
    // Compté dans la base (lib/aiQuota.ts, 0029) ; illisible : l'IA est sautée.
    consumeAiLimit: async () => (await aiQuotaFor(fastify, request.log, { kind: "shopping_query", userId: null, reserve: true }).catch(() => null))?.allowed === true,
    socketDestroyed: () => Boolean(request.raw.socket?.destroyed),
    now: () => Date.now(),
    log: request.log,
  };
}

/** Ports de « Que cherchez-vous ? » : Google Shopping et le retour d'une place. */
function textComplementPorts(fastify: FastifyInstance, request: FastifyRequest): TextComplementPorts {
  return {
    searchText: (query, locale, signal) => TEXT_SEARCH_PROVIDER.searchByText(query, locale, signal),
    release: (reservationId) => releaseReservation(fastify, request.log, reservationId, "shopping"),
    now: () => Date.now(),
    log: request.log,
  };
}

/** Lens non enregistré (une panne) : jamais d'invitation « Que
 * cherchez-vous ? » sur une recherche en panne. */
function withoutSuggestion(complement: ComplementResult): ComplementResult {
  return {
    ...complement,
    columns: { ...complement.columns, text_suggested: false },
    reply: { ...complement.reply, suggestText: false },
  };
}

/** Boutiques ensuite : le complément pas encore fait, tel que le lancement
 * l'enregistre (aucune issue, aucun appel, pas d'invitation) et l'annonce. */
function pendingComplement(): ComplementResult {
  return {
    matches: [],
    columns: { complement_status: null, shopping_calls: 0, text_suggested: false },
    reply: { status: null, suggestText: false, textStatus: null, pending: true },
    measure: emptyComplementMeasure("ai"),
  };
}

/** Enregistre un lancement de la voie C et renvoie la recherche complète
 * (null : illisible ou non enregistrée) avec le complément tel qu'enregistré.
 * - Les propositions Lens passent par saveMatches, INCHANGÉ (insertion, puis
 *   liens créés en relisant la recherche, avant toute ligne du complément).
 * - Celles du complément ensuite, à part, rangées après le dernier rang
 *   possible de Lens : leur échec (issue « shopping_failed ») ne touche jamais
 *   aux propositions Lens.
 * - « Terminée » dès qu'une proposition, de n'importe quelle origine, est
 *   enregistrée ; sinon, comme avant.
 * - Les colonnes de la voie C ne sont écrites qu'ici. Lens venu du cache :
 *   run_started_at est vidé, le disjoncteur ignore alors cette issue copiée.
 * - Lignes de journal : « Mesure recherche » d'abord (avec fromCache), puis
 *   « Mesure complément », avec la durée totale depuis T0.
 * - Boutiques ensuite (`deferred`) : le complément est « pending »
 *   (pendingComplement) ; l'étape est notée en attente
 *   (complement_deferred, 0031), avec l'ordre de Google quand les mots l'ont
 *   changé (lens_rank), et « Mesure complément » sera écrite par
 *   POST /api/searches/:id/complement. Lens non enregistré : rien n'attend. */
async function saveVoieCOutcome(
  fastify: FastifyInstance,
  request: FastifyRequest,
  launch: VoieCLaunch,
  outcome: SearchOutcome,
  run: { lensFromCache: boolean; complement: ComplementResult; deferred?: { lensRanks: LensRanks }; judge?: () => Promise<void> }
): Promise<{ search: ProductSearch | null; complement: ComplementResult; lensSaved: boolean }> {
  const saved = await saveMatches(fastify, launch.id, outcome.matches, { lensRanks: run.deferred?.lensRanks ?? null, freshStock: !run.lensFromCache });
  const pending = run.deferred !== undefined && saved;
  let complement = run.complement;
  let complementSaved = 0;
  if (!saved) {
    complement = complement.matches.length > 0 ? complementAfterSaveFailure(complement) : withoutSuggestion(complement);
    // Boutiques ensuite : une recherche en panne n'attend aucune boutique.
    if (run.deferred) complement = { ...complement, reply: { status: null, suggestText: false, textStatus: null } };
  } else if (complement.matches.length > 0) {
    const count = await saveComplementRows(fastify, launch.id, complement.matches, "shopping", outcome.matches.length, outcome.matches, searchLocaleFor(request).hl, 0);
    if (count === null) complement = complementAfterSaveFailure(complement);
    else complementSaved = count;
  }

  const measure = saved ? outcome.measure : failedColumns("save_failed", outcome.measure.call_seconds);
  const provider = { provider: IMAGE_SEARCH_PROVIDER.name, statusCode: outcome.providerStatusCode };
  // Journal racine (sans le contexte de la requête) : ni identifiant de requête, ni chemin, ni compte.
  fastify.log.info(measureLogLine(measure, outcome.addedRanks, provider, run.lensFromCache, categorySentMeasure(launch.category)), MEASURE_LOG_MESSAGE);
  const search = await writeOutcome(fastify, request, launch.id, {
    screenshot_url: null,
    status: !saved ? "failed" : complementSaved > 0 ? "completed" : outcome.status,
    error_message: !saved ? TECHNICAL_FAILURE_MESSAGE : complementSaved > 0 ? null : outcome.errorMessage,
    ...measure,
    crop_area_pct: cropAreaPct(launch.input.crop),
    provider: provider.provider,
    provider_status_code: provider.statusCode,
    ...launchColumns(run.lensFromCache, complement, Date.now() - launch.t0),
    ...(pending ? { complement_deferred: "pending", complement_deferred_at: new Date().toISOString() } : {}),
    ...(run.lensFromCache ? { run_started_at: null } : {}),
  }, run.judge);
  if (!pending) fastify.log.info(complementLogLine(complement.measure, { lensFromCache: run.lensFromCache, totalMs: Date.now() - launch.t0 }), COMPLEMENT_LOG_MESSAGE);
  return { search, complement, lensSaved: saved };
}

/** Lancement avec la voie C (interrupteur allumé, 0028 vue).
 * 1. Lens : un seul appel à la fois pour la même image ; le cache d'abord
 *    (800 ms au plus), sinon le chemin d'avant, avec 12 s FIXES armées juste
 *    avant l'appel. L'« Annuler » de la personne n'arrête jamais Lens.
 * 2. Tri par les mots de la photo, inchangé : la meilleure proposition reste
 *    Lens nᵒ 1.
 * 3. Le complément (lib/voieC.ts, runComplement) : il ne lève jamais
 *    d'erreur ; toute issue autre que « shown » laisse les résultats Lens seuls.
 * 4. Enregistrement (saveVoieCOutcome), puis la réponse : la recherche, avec
 *    le complément (la requête de l'IA n'existe que dans cette réponse).
 * Boutiques ensuite (`deferred`, nouvelle app, 0031 vue) : les étapes 1 et 2
 *    sont les mêmes ; quand une boutique est à chercher (complementNeedsCalls),
 *    l'étape 3 attend POST /api/searches/:id/complement et la réponse part
 *    tout de suite, avec complement.pending. Rien de payant pour le
 *    complément dans ce lancement. Sinon (Lens en panne ou vide, IA coupée),
 *    l'issue est enregistrée ici, comme avant. Boutiques lancées tôt (build 9,
 *    EARLY_COMPLEMENT_ENABLED) : une fois cette réponse partie, le serveur
 *    fait lui-même l'étape 3 (trackLaunch, runEarlyComplement), et la demande
 *    de l'app la rejoint. */
async function launchWithVoieC(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply, launch: VoieCLaunch, deferred: boolean) {
  const locale = searchLocaleFor(request);
  const chrono = launch.track?.chrono ?? null;
  // Chronomètre : le cache de Lens, jusqu'à l'appel (ou jusqu'à la réponse venue du cache).
  const lensStarted = Date.now();
  let callStarted: number | null = null;
  const lens = await lensStep(cachePorts(fastify, request), {
    imageHash: imageHash(launch.image),
    locale,
    category: launch.category ?? null,
    call: () => {
      callStarted = Date.now();
      return callLens(fastify, request, launch, VOIE_C_BUDGET.lensTimeoutMs, chrono);
    },
    // Seules les réponses facturées (trouvé, rien d'achetable, vide) vont dans
    // le cache ; jamais une panne, un refus ou un arrêt avant l'appel.
    answerOf: (call) => (call.kind === "searched" ? call.outcome.answer : null),
  });
  addStep(chrono, "cacheMs", (callStarted ?? Date.now()) - lensStarted);

  let searched: SearchOutcome;
  let erased: Promise<void> | undefined;
  if (lens.lensFromCache) {
    // Réponse de Lens venue du cache (ou d'un appel identique en cours) :
    // aucun dépôt, aucune réservation, aucun appel. Chaque lancement servi
    // ainsi écrit encore une recherche et ses propositions : sa propre limite
    // (30 par heure), au-delà un 429 comme toute limite.
    if (!consumeRateLimit(request, "searchCacheServed")) {
      await markPending(fastify, launch.id);
      return reply.code(429).send({ error: "rate_limited", message: RATE_LIMITED_MESSAGE });
    }
    if (request.raw.socket?.destroyed) {
      await markPending(fastify, launch.id);
      return;
    }
    searched = outcomeFromCache(lens.answer);
    if (chrono) {
      chrono.lensFrom = "cache";
      chrono.lens = searched.measure.outcome;
    }
  } else {
    const call = lens.result;
    if (call.kind !== "searched") return sendWithoutCall(request, reply, call);
    ({ outcome: searched, erased } = call);
  }
  // Le disjoncteur ne juge que les vrais appels à Lens.
  const judge = lens.lensFromCache ? undefined : () => timed(chrono, "breakerMs", () => observeBreakerAfter(fastify, "image", IMAGE_SEARCH_PROVIDER.name, launch.id));

  // Les mots remontent en tête les propositions dont le nom les contient ; rien n'est retiré.
  // Précision par écrit (lot 7A) : quand les mots nomment une pièce, seules les propositions qui la nomment remontent.
  const byWords = sortByPiece(searched.matches, launch.input.query);
  // Liens vérifiés avant d'enregistrer et de montrer (lib/resultLinks.ts) : les mauvais à la fin.
  // Boutiques dans la même réponse (app d'avant « boutiques ensuite ») : aucune attente, leur temps est compté ; lus pour la prochaine ouverture.
  const checked = await timed(chrono, "linksMs", () => withCheckedLinks(byWords.matches, request.log, { waitMs: deferred ? LINK_CHECK_WAIT_MS : 0, language: searchLocaleFor(request).hl }));
  const input: ComplementInput = {
    // Ordre de Google, avant le tri par les mots : ceux-ci ne partent nulle part.
    lens: searched.matches,
    lensFailed: searched.measure.outcome === "failure",
    lensCalled: !lens.lensFromCache,
    shoppingCalls: 0,
    locale,
    deadline: startDeadline(launch.t0, VOIE_C_BUDGET.totalMs),
    aiEnabled: voieCAiEnabled(),
  };
  if (deferred && complementNeedsCalls(input) && !request.raw.socket?.destroyed && (await deferredComplementReady(fastify))) {
    // L'ordre de Google n'est gardé que si les mots ou les liens vérifiés l'ont changé (sinon, les rangs le donnent déjà).
    const lensRanks = byWords.sorted || checked.changed ? new Map(searched.matches.map((match, index) => [match, index + 1] as const)) : null;
    const saved = await timed(chrono, "saveMs", () =>
      saveVoieCOutcome(fastify, request, launch, { ...searched, matches: checked.matches }, {
        lensFromCache: lens.lensFromCache,
        complement: pendingComplement(),
        deferred: { lensRanks },
        judge,
      })
    );
    await erased;
    if (!saved.search) return reply.code(500).send(SAVE_FAILED);
    // Build 9 : boutiques attendues, la ligne du chronomètre attend leur issue ;
    // boutiques lancées tôt (interrupteur allumé), elles démarrent sur le
    // serveur une fois cette réponse partie (trackLaunch).
    if (saved.complement.reply.pending === true && launch.track) {
      launch.track.chrono.shopsAwaited = true;
      launch.track.early = () => startEarlyJob(launch.id, launch.userId, () => runEarlyComplement(fastify, request, { id: launch.id, userId: launch.userId, words: launch.input.query }));
    }
    const sent = reply.send({ ...saved.search, ...wordsReply(byWords, launch.input.query, saved.search.matches, Boolean(launch.cropByAi)), ...aiCropReply(launch.cropByAi), complement: saved.complement.reply, ...chronoField(chrono) });
    observeFresh(fastify, request, "lens", searched.matches, !lens.lensFromCache && saved.lensSaved);
    noteSearchUsage(fastify, request, saved.search);
    return sent;
  }
  const complement = await timed(chrono, "shopsMs", () => runComplement(complementPorts(fastify, request, launch), input));
  // Échecs répétés de l'IA ou de Google Shopping : une alerte (lib/alerts.ts).
  if (complement.columns.complement_status === "ai_failed") noteFailure(request.log, "ia_voie_c");
  if (complement.columns.complement_status === "shopping_failed") noteFailure(request.log, "google_shopping");
  // Limite horaire : comptée une fois par lancement avec au moins un appel
  // réel. Lens venu du cache mais Google Shopping appelé : c'est ici.
  if (lens.lensFromCache && complement.measure.calls > 0) fastify.countRateLimitHit(request, "searchCreate");
  // « Que cherchez-vous ? » n'est proposé que s'il pourra être compté, dans la
  // part du jour de création de la recherche. Préparée un jour précédent, elle
  // a pris au verrou la date du lancement (lib/launchDating.ts) : l'invitation
  // est proposée. Le jour change entre le lancement et l'envoi des mots : la
  // route le refuse (409), et l'invitation disparaît.
  const servedFromCache = lens.lensFromCache && complement.columns.shopping_calls === 0;
  const offered = textSearchCountable({ served_from_cache: servedFromCache, created_at: launch.createdAt }) ? complement : withoutSuggestion(complement);
  const saved = await timed(chrono, "saveMs", () => saveVoieCOutcome(fastify, request, launch, { ...searched, matches: checked.matches }, { lensFromCache: lens.lensFromCache, complement: offered, judge }));
  await erased;
  // Chronomètre : les boutiques, cherchées dans ce lancement (apps déjà installées).
  if (chrono) {
    chrono.shopsMode = "launch";
    chrono.shops = saved.complement.columns.complement_status ?? "none";
    if (complement.measure.aiMs !== null) addStep(chrono, "aiMs", complement.measure.aiMs);
    if (complement.measure.shoppingMs !== null) addStep(chrono, "shoppingMs", complement.measure.shoppingMs);
  }
  // Résultat illisible ou non enregistré : une panne annoncée comme telle, jamais « aucune pièce ».
  if (!saved.search) return reply.code(500).send(SAVE_FAILED);
  const sent = reply.send({ ...saved.search, ...wordsReply(byWords, launch.input.query, saved.search.matches, Boolean(launch.cropByAi)), ...aiCropReply(launch.cropByAi), complement: saved.complement.reply, ...chronoField(chrono) });
  observeFresh(fastify, request, "lens", searched.matches, !lens.lensFromCache && saved.lensSaved);
  // Les boutiques : seulement celles enregistrées, et jamais lues dans le cache.
  observeFresh(fastify, request, "shopping", saved.complement.matches, saved.lensSaved && !saved.complement.measure.shoppingFromCache);
  noteSearchUsage(fastify, request, saved.search);
  return sent;
}

// ---- « Que cherchez-vous ? » (voie B, POST /api/searches/:id/text) ----

const textSearchSchema = z.object({
  // Vos mots : jamais enregistrés, jamais journalisés, jamais mis en cache.
  words: z.string().max(SEARCH_QUERY_MAX_LENGTH),
});

const INVALID_WORDS = { error: "invalid_body", message: "Décrivez la pièce en quelques mots." } as const;

// L'app se fie au code (TEXT_SEARCH_ERRORS) et montre ses propres textes ;
// ces messages, déjà traduits (lib/messages.ts), ne servent que de repli.
const TEXT_SEARCH_REFUSALS = {
  unavailable: { status: 404, body: { error: TEXT_SEARCH_ERRORS.unavailable, message: "Page introuvable." } },
  notAllowed: { status: 409, body: { error: TEXT_SEARCH_ERRORS.notAllowed, message: "Requête invalide." } },
  alreadyUsed: { status: 409, body: { error: TEXT_SEARCH_ERRORS.alreadyUsed, message: "Cette recherche a déjà été lancée." } },
} as const;

function sendTextRefusal(reply: FastifyReply, refusal: keyof typeof TEXT_SEARCH_REFUSALS): FastifyReply {
  const { status, body } = TEXT_SEARCH_REFUSALS[refusal];
  return reply.code(status).send(body);
}

/** Admissible : terminée, ou « rien trouvé » (jamais une panne, ni une
 * recherche pas encore lancée), l'invitation « Que cherchez-vous ? » a été
 * proposée (text_suggested : seul cas où l'app l'offre ; jamais sur une
 * ancienne recherche de l'historique) — ou, lien vidéo sans prix (décision du
 * fondateur du 17 novembre 2026), aucune proposition n'a de prix
 * (noPriceTextSearchAllowed : l'app la lance alors d'elle-même avec la
 * description tapée) —, la recherche peut encore être comptée dans une part
 * de 8 (servie par le cache un jour précédent : jamais comptée dans une part
 * de 8, celle de son jour est close ; la voie B n'y est plus possible, voir
 * textSearchCountable), et le budget de la photo permet encore une recherche
 * réelle (3 au plus : Lens s'il a été appelé, plus les recherches Google
 * Shopping déjà comptées). Garanti par la ligne, jamais par le cache. */
function textSearchAllowed(row: SearchRow, matches: readonly MatchRow[], now: Date = new Date()): boolean {
  const finished = row.status === "completed" || (row.status === "failed" && row.error_message === NO_MATCH_MESSAGE);
  const offered = row.text_suggested === true || noPriceTextSearchAllowed(row, matches, now);
  return finished && textSearchCountable(row, now) && offered && photoCallsLeft(row.lens_from_cache !== true, row.shopping_calls ?? 0) >= 1;
}

/** Verrou de la voie B : une seule recherche avec vos mots par recherche
 * (text_requested_at, en une instruction conditionnelle). false : déjà demandée.
 * Dans la même instruction, la recherche cesse d'être « servie par le cache » :
 * elle va faire un appel réel, et compte dès maintenant dans la part de 8 par
 * personne (serpapi_quota), y compris pour un autre lancement simultané. */
async function lockTextSearch(fastify: FastifyInstance, id: string): Promise<boolean> {
  let lock = fastify.supabaseAdmin
    .from("product_searches")
    .update({ text_requested_at: new Date().toISOString(), served_from_cache: false })
    .eq("id", id)
    .is("text_requested_at", null);
  // Effacer l'historique (0059) : effacée entre la lecture et le verrou, aucun appel payant.
  if (await searchEraseReady(fastify)) lock = lock.is("erased_at", null);
  const { data } = await lock.select("id");
  return Boolean(data && data.length > 0);
}

/** Aucun appel finalement (annulation, plafond atteint ou illisible) : la
 * recherche avec vos mots redevient possible, et « servie par le cache »
 * reprend sa valeur d'avant le verrou. */
async function unlockTextSearch(fastify: FastifyInstance, row: SearchRow): Promise<void> {
  const { error } = await fastify.supabaseAdmin
    .from("product_searches")
    .update({ text_requested_at: null, served_from_cache: row.served_from_cache === true })
    .eq("id", row.id);
  if (error) fastify.log.error({ code: error.code ?? null }, "Verrou de la recherche avec vos mots non remis");
}

/** La recherche complète, comme GET /api/searches/:id la renvoie
 * (propositions, liens, signalements de la personne) ; null : illisible.
 * Appelée par « Que cherchez-vous ? » et par les boutiques ensuite, voie C en service. */
async function readSearchForReply(fastify: FastifyInstance, request: FastifyRequest, id: string, userId: string): Promise<ProductSearch | null> {
  const [{ data: search }, { data: matchRows, error: matchesError }] = await Promise.all([
    fastify.supabaseAdmin.from("product_searches").select("*").eq("id", id).eq("user_id", userId).maybeSingle(),
    fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", id),
  ]);
  const row = isErasedRow(search) ? null : parseSearchRow(search);
  const matches = parseMatchRows(matchRows);
  if (matchesError || !row || !matches) {
    request.log.error({ code: matchesError?.code ?? null }, "Recherche ou propositions illisibles après un complément");
    return null;
  }
  const matchIds = matches.map((m) => m.id);
  // Deux lectures indépendantes, lancées ensemble (comme historyExtras).
  const [affiliateUrlByMatchId, feedbackByMatchId] = await Promise.all([fetchAffiliateUrls(fastify, matchIds), fetchFeedbackReasons(fastify, userId, matchIds)]);
  const full = toProductSearch(row, matches, affiliateUrlByMatchId, feedbackByMatchId, true, { verdict: await verdictColumnReady(fastify), luxuryResale: true, shopOffers: searchLocaleFor(request).country, brandShopFirst: brandShopFirstEnabled() });
  // Couleur des bords des 12 premières vignettes, après la réponse (lib/edgeColor.ts, éteint par défaut) ;
  // edgeColorsPending (facultatif) seulement si une vignette vient d'être mise en file : l'app relira.
  return queueSearchEdgeColors(request.log, full) ? { ...full, edgeColorsPending: true } : full;
}

// ---- Boutiques ensuite (POST /api/searches/:id/complement, 0031) ----

// L'app se fie au code (COMPLEMENT_ERRORS) et retire sa ligne d'attente sans
// rien dire ; ces messages ne servent que de repli.
const COMPLEMENT_REFUSALS = {
  unavailable: { status: 404, body: { error: COMPLEMENT_ERRORS.unavailable, message: "Page introuvable." } },
  notFound: { status: 404, body: { error: "search_not_found", message: "Recherche introuvable." } },
  notDeferred: { status: 409, body: { error: COMPLEMENT_ERRORS.notDeferred, message: "Requête invalide." } },
} as const;

function sendComplementRefusal(reply: FastifyReply, refusal: keyof typeof COMPLEMENT_REFUSALS): FastifyReply {
  const { status, body } = COMPLEMENT_REFUSALS[refusal];
  return reply.code(status).send(body);
}

/** Pendant qu'une autre demande fait l'étape, l'issue est attendue au plus ce
 * temps (le budget de l'étape est de 14 s) ; au-delà, la recherche est
 * renvoyée telle quelle, encore « pending » : l'app retire sa ligne. */
const COMPLEMENT_WAIT_MAX_MS = 20_000;

/** La recherche de la personne ; « not_found » pour toute autre (même
 * réponse qu'une recherche inexistante), null : illisible. */
async function readOwnSearch(fastify: FastifyInstance, request: FastifyRequest, id: string, userId: string): Promise<SearchRow | "not_found" | null> {
  const { data, error } = await fastify.supabaseAdmin.from("product_searches").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!error && (!data || isErasedRow(data))) return "not_found";
  const row = parseSearchRow(data);
  if (error || !row) request.log.error({ code: error?.code ?? null }, "Recherche illisible avant les boutiques ensuite");
  return error ? null : row;
}

/** Verrou des boutiques ensuite : « pending » → « running », en une seule
 * instruction conditionnelle (seule la demande qui la change fait l'étape
 * payante, même avec deux appels simultanés, une relance ou un second
 * appareil), et seulement si l'étape attend depuis moins de 5 minutes. Dans
 * la même instruction, la recherche cesse d'être « servie par le cache » :
 * elle peut faire un appel réel, et compte dès maintenant dans la part de 8
 * par personne (comme au lancement, et comme lockTextSearch). */
async function claimDeferred(fastify: FastifyInstance, row: SearchRow): Promise<boolean> {
  const now = Date.now();
  let claim = fastify.supabaseAdmin
    .from("product_searches")
    .update({ complement_deferred: "running", complement_deferred_at: new Date(now).toISOString(), served_from_cache: false })
    .eq("id", row.id)
    .eq("user_id", row.user_id)
    .eq("complement_deferred", "pending")
    .gte("complement_deferred_at", new Date(now - COMPLEMENT_PENDING_MAX_MS).toISOString());
  // Effacer l'historique (0059) : effacée entre la lecture et le verrou, aucun appel payant.
  if (await searchEraseReady(fastify)) claim = claim.is("erased_at", null);
  const { data, error } = await claim.select("id");
  if (error) fastify.log.error({ code: error.code ?? null }, "Verrou des boutiques ensuite non posé");
  return !error && Array.isArray(data) && data.length > 0;
}

/** L'ordre de Google n'est gardé que jusqu'au début de l'étape (ou son
 * expiration) : il est effacé. Un échec est journalisé, sans bloquer. */
async function forgetLensRanks(fastify: FastifyInstance, searchId: string): Promise<void> {
  const { error } = await fastify.supabaseAdmin.from("product_matches").update({ lens_rank: null }).eq("search_id", searchId);
  if (error) fastify.log.error({ code: error.code ?? null }, "Ordre de Google non effacé après les boutiques ensuite");
}

/** Étape jamais demandée à temps (« pending » de plus de 5 minutes :
 * « no_time ») ou abandonnée en cours (« running » de plus d'une minute,
 * serveur redémarré : « error ») : close sans aucun appel, en une
 * instruction conditionnelle, avec sa ligne « Mesure complément ». */
async function closeDeferred(fastify: FastifyInstance, row: SearchRow, from: "pending" | "running", status: ComplementStatus): Promise<void> {
  const now = Date.now();
  const maxAge = from === "pending" ? COMPLEMENT_PENDING_MAX_MS : COMPLEMENT_RUNNING_MAX_MS;
  const { data, error } = await fastify.supabaseAdmin
    .from("product_searches")
    .update({ complement_deferred: "done", complement_deferred_at: new Date(now).toISOString(), complement_status: status, text_suggested: false })
    .eq("id", row.id)
    .eq("complement_deferred", from)
    .lt("complement_deferred_at", new Date(now - maxAge).toISOString())
    .select("id");
  if (error) {
    fastify.log.error({ code: error.code ?? null }, "Boutiques ensuite expirées non closes");
    return;
  }
  if (!Array.isArray(data) || data.length === 0) return;
  if (from === "pending") await forgetLensRanks(fastify, row.id);
  fastify.log.info(complementLogLine({ ...emptyComplementMeasure("ai"), status }, { lensFromCache: row.lens_from_cache === true, totalMs: 0, deferred: true }), COMPLEMENT_LOG_MESSAGE);
}

/** Une autre demande fait l'étape : son issue est relue toutes les 0,5 s,
 * jusqu'à 20 s ; rien n'est payé ici. */
async function waitForOtherClaim(fastify: FastifyInstance, request: FastifyRequest, id: string): Promise<void> {
  const until = Date.now() + COMPLEMENT_WAIT_MAX_MS;
  while (Date.now() < until && !request.raw.socket?.destroyed) {
    await new Promise((resolve) => setTimeout(resolve, COMPLEMENT_WAIT_STEP_MS));
    const { data } = await fastify.supabaseAdmin.from("product_searches").select("complement_deferred, complement_deferred_at").eq("id", id).maybeSingle();
    const read = z.object({ complement_deferred: z.enum(["pending", "running", "done"]).nullable(), complement_deferred_at: z.string().nullable() }).safeParse(data);
    if (!read.success || deferredStateOf(read.data, Date.now()) !== "running") return;
  }
}

/** La recherche telle qu'enregistrée (aucun appel payant) : son complément
 * lu dans la ligne, sans la requête de l'IA (jamais enregistrée). */
async function sendSavedComplement(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply, id: string, userId: string): Promise<FastifyReply> {
  const result = await readSearchForReply(fastify, request, id, userId);
  if (!result) return reply.code(500).send(SAVE_FAILED);
  return reply.send(result);
}

/** L'étape des boutiques prise par cette demande (ou lancée tôt). */
interface DeferredTarget {
  row: SearchRow;
  matches: MatchRow[];
  t0: number;
  words?: string;
}

/** Issue de l'étape des boutiques : le complément tel qu'enregistré, le
 * nombre de boutiques rangées, et false si l'issue n'a pas pu être notée. */
interface DeferredDone {
  final: ComplementResult;
  savedCount: number;
  saved: boolean;
}

/** L'étape des boutiques, une fois le verrou posé : les mêmes ports qu'au
 * lancement (limite de l'IA, plafond et place réservée de Google Shopping,
 * garde des images), sur les propositions Lens enregistrées, dans l'ordre de
 * Google, avec le budget d'aujourd'hui (14 s, enregistrement compris) compté
 * depuis `t0` (l'arrivée de la demande de l'app, ou le départ de l'étape
 * lancée tôt) : le temps de Lens n'y est plus. Puis, comme au lancement :
 * lignes des boutiques après le dernier rang Lens, colonnes de la voie C,
 * « Que cherchez-vous ? » selon les mêmes règles, « Mesure complément ».
 * `mode` « early » (boutiques lancées tôt, lib/earlyComplement.ts) : la
 * réponse du lancement est partie, la connexion du lancement n'est plus
 * regardée (« Annuler » n'existe plus à ce stade) : l'étape va à son terme. */
async function doDeferredComplement(fastify: FastifyInstance, request: FastifyRequest, target: DeferredTarget, mode: "app" | "early"): Promise<DeferredDone> {
  const { row, matches, t0 } = target;
  // Chronomètre (build 9) : seulement des durées et des issues.
  const chrono = parkedChrono(row.id);
  const started = Date.now();
  if (chrono) {
    chrono.shopsMode = mode;
    if (chrono.launchEndAt !== null) chrono.steps.shopsStartMs = Math.max(0, started - chrono.launchEndAt);
  }
  if (hasLensRanks(matches)) await forgetLensRanks(fastify, row.id);
  const lensFromCache = row.lens_from_cache === true;
  const lens = lensInGoogleOrder(matches);
  // Précision par écrit (lot 7A) : les mots du membre, seulement interrupteur allumé et aucune proposition qui nomme la pièce.
  const words = wordsForShops(target.words, lens);
  const ports = complementPorts(fastify, request, { id: row.id, userId: row.user_id });
  const complement = await runComplement(mode === "early" ? { ...ports, socketDestroyed: () => false } : ports, {
    lens,
    lensFailed: false,
    lensCalled: !lensFromCache,
    shoppingCalls: row.shopping_calls ?? 0,
    locale: searchLocaleFor(request),
    deadline: startDeadline(t0, VOIE_C_BUDGET.totalMs),
    aiEnabled: voieCAiEnabled(),
    ...(words ? { words } : {}),
    // La boutique officielle de la marque passe devant (lot 7, build 5) : interrupteur allumé seulement.
    ...(brandShopFirstEnabled() ? { brandShopFirst: true } : {}),
  });
  const searchedAt = Date.now();
  await noteLensBrandPieces(fastify, row.id, matches, complement.brandPieceUrls);
  if (complement.columns.complement_status === "ai_failed") noteFailure(request.log, "ia_voie_c");
  if (complement.columns.complement_status === "shopping_failed") noteFailure(request.log, "google_shopping");
  // Comme au lancement : Lens venu du cache mais Google Shopping appelé, la limite horaire compte ce lancement ici.
  if (lensFromCache && complement.measure.calls > 0) fastify.countRateLimitHit(request, "searchCreate");
  const servedFromCache = lensFromCache && complement.columns.shopping_calls === 0;
  const offered = textSearchCountable({ served_from_cache: servedFromCache, created_at: row.created_at }) ? complement : withoutSuggestion(complement);

  let final = offered;
  let savedCount = 0;
  if (offered.matches.length > 0) {
    const lastRank = matches.reduce((max, match) => Math.max(max, match.rank), 0);
    // Trouvées avec les mots du membre (lot 7A) : origine « words », comme « Que cherchez-vous ? ».
    const count = await saveComplementRows(fastify, row.id, offered.matches, offered.reply.fromWords ? "words" : "shopping", lastRank, matches.map(trustOfferOf), searchLocaleFor(request).hl);
    if (count === null) final = complementAfterSaveFailure(offered);
    else savedCount = count;
  }
  // Sans condition sur « running » : une issue réelle l'emporte toujours.
  const { error } = await fastify.supabaseAdmin
    .from("product_searches")
    .update({
      complement_deferred: "done",
      complement_deferred_at: new Date().toISOString(),
      complement_status: final.columns.complement_status,
      shopping_calls: final.columns.shopping_calls,
      text_suggested: final.columns.text_suggested,
      served_from_cache: lensFromCache && final.columns.shopping_calls === 0,
      ...(savedCount > 0 && row.status === "failed" ? { status: "completed", error_message: null } : {}),
    })
    .eq("id", row.id);
  fastify.log.info(complementLogLine(final.measure, { lensFromCache, totalMs: Date.now() - t0, deferred: true }), COMPLEMENT_LOG_MESSAGE);
  if (chrono) {
    const ended = Date.now();
    if (final.measure.aiMs !== null) addStep(chrono, "aiMs", final.measure.aiMs);
    if (final.measure.shoppingMs !== null) addStep(chrono, "shoppingMs", final.measure.shoppingMs);
    addStep(chrono, "shopsSaveMs", ended - searchedAt);
    addStep(chrono, "shopsMs", ended - started);
    if (chrono.launchEndAt !== null) chrono.steps.shopsReadyMs = Math.max(0, ended - chrono.launchEndAt);
    chrono.shops = error ? "save_failed" : (final.columns.complement_status ?? "none");
  }
  noteShopsDone(row.id);
  if (error) {
    request.log.error({ code: error.code ?? null }, "Issue des boutiques ensuite non enregistrée");
    return { final, savedCount, saved: false };
  }
  return { final, savedCount, saved: true };
}

/** L'étape des boutiques faite par cette demande (verrou posé par elle),
 * puis la réponse avec la requête de l'IA (seulement là) et le chronomètre. */
async function runDeferredComplement(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply, target: DeferredTarget, chrono: SearchChrono | null): Promise<FastifyReply> {
  const done = await doDeferredComplement(fastify, request, target, "app");
  if (!done.saved) return reply.code(500).send(SAVE_FAILED);
  return sendDeferredOutcome(
    fastify,
    request,
    reply,
    { id: target.row.id, userId: target.row.user_id },
    done.final.reply,
    {
      matches: done.final.matches,
      fresh: done.savedCount > 0 && !done.final.measure.shoppingFromCache,
    },
    chrono
  );
}

/** La recherche relue, avec le complément de l'étape qui vient d'être faite
 * (sa requête de l'IA comprise) ; puis les boutiques observées pour les
 * alertes. Pour la demande qui a fait l'étape, ou, boutiques lancées tôt, la
 * première demande de l'app qui la rejoint : la seule réponse des boutiques
 * qui porte le chronomètre (`chrono`, pris à l'arrivée de la demande ; la
 * ligne entière, puisque l'étape est finie). */
async function sendDeferredOutcome(
  fastify: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
  search: { id: string; userId: string },
  complement: SearchComplement,
  observed: { matches: readonly ShoppingMatch[]; fresh: boolean },
  chrono: SearchChrono | null
): Promise<FastifyReply> {
  const result = await readSearchForReply(fastify, request, search.id, search.userId);
  if (!result) return reply.code(500).send(SAVE_FAILED);
  const sent = reply.send({ ...result, complement, ...chronoField(chrono) });
  // Seulement les nouvelles propositions des boutiques, enregistrées, jamais lues dans le cache.
  observeFresh(fastify, request, "shopping", observed.matches, observed.fresh);
  return sent;
}

/** Boutiques lancées tôt (EARLY_COMPLEMENT_ENABLED, lib/earlyComplement.ts) :
 * la même étape que la demande de l'app (serveDeferredComplement, cas
 * « pending »), démarrée par le serveur dès que la réponse du lancement est
 * partie : la recherche et ses propositions relues, le même verrou
 * (claimDeferred), puis l'étape, avec le budget compté depuis son départ.
 * Rien n'est lancé (null : la demande de l'app fera l'étape, comme avant)
 * quand l'étape n'attend plus, quand le verrou est déjà pris, ou quand les
 * mots tapés sous la photo partiraient vers les boutiques (lot 7A,
 * interrupteur allumé et aucune proposition qui nomme la pièce) : seule la
 * demande de l'app sait si le membre a vu la note qui l'annonce. Ne lève
 * jamais d'erreur (journal : son nom seulement). Les mots ne sont ni gardés,
 * ni journalisés. */
async function runEarlyComplement(fastify: FastifyInstance, request: FastifyRequest, launch: { id: string; userId: string; words?: string | undefined }): Promise<EarlyOutcome> {
  try {
    const t0 = Date.now();
    const row = await readOwnSearch(fastify, request, launch.id, launch.userId);
    if (row === "not_found" || !row || deferredStateOf(row, Date.now()) !== "pending") return null;
    const { data: matchRows, error: matchesError } = await fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", launch.id);
    const matches = parseMatchRows(matchRows);
    if (matchesError || !matches) return null;
    if (wordsForShops(launch.words, lensInGoogleOrder(matches)) !== undefined) return null;
    if (!(await claimDeferred(fastify, row))) return null;
    const done = await doDeferredComplement(fastify, request, { row, matches, t0 }, "early");
    if (!done.saved) return { kind: "save_failed" };
    return { kind: "done", reply: done.final.reply, matches: done.final.matches, fresh: done.savedCount > 0 && !done.final.measure.shoppingFromCache };
  } catch (error) {
    request.log.error({ errorName: error instanceof Error ? error.name : typeof error }, "Boutiques lancées tôt : exception inattendue, la demande de l'app les attendra");
    return null;
  }
}

const JOIN_CONTINUE = Symbol("continuer");

/** La demande de l'app rejoint l'étape lancée tôt (lib/earlyComplement.ts) :
 * son issue est attendue au plus 20 s, comme celle d'une autre demande.
 * - Faite : la première demande reçoit le complément avec la requête de
 *   l'IA ; les suivantes, l'issue enregistrée (comme aujourd'hui).
 * - Non enregistrée : 500, comme pour la demande qui fait l'étape.
 * - Pas faite (null) : la demande continue comme avant (JOIN_CONTINUE).
 * - Pas finie à temps : la recherche telle qu'enregistrée. */
async function joinEarlyComplement(
  fastify: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
  target: { id: string; userId: string },
  chrono: SearchChrono | null
): Promise<FastifyReply | undefined | typeof JOIN_CONTINUE> {
  const joined = await joinEarlyJob(target.id, target.userId, COMPLEMENT_WAIT_MAX_MS);
  if (joined === null) return JOIN_CONTINUE;
  if (joined === "late") {
    if (request.raw.socket?.destroyed) return undefined;
    return sendSavedComplement(fastify, request, reply, target.id, target.userId);
  }
  const { outcome, first } = joined;
  if (outcome === null) return JOIN_CONTINUE;
  if (outcome.kind === "save_failed") return reply.code(500).send(SAVE_FAILED);
  if (!first) return sendSavedComplement(fastify, request, reply, target.id, target.userId);
  return sendDeferredOutcome(fastify, request, reply, target, outcome.reply, { matches: outcome.matches, fresh: outcome.fresh }, chrono);
}

/** La boutique officielle de la marque passe devant (retours du build 5,
 * lot 7) : interrupteur allumé et colonne 0054 vue, un oui (brand_shop) sur
 * les lignes de la recherche visuelle de cette recherche que le complément a
 * reconnues comme « la pièce chez sa marque » (lib/voieC.ts,
 * brandPieceUrls : marque et modèle vérifiés, connus seulement maintenant),
 * par identifiant, AVANT la relecture de la réponse. Un refus est journalisé
 * sans contenu (ni adresse, ni identifiant) et ne bloque rien : la réponse
 * part comme avant, sans le champ. Interrupteur éteint : aucune écriture. */
async function noteLensBrandPieces(fastify: FastifyInstance, searchId: string, matches: readonly MatchRow[], urls: readonly string[] | undefined): Promise<void> {
  if (!brandShopFirstEnabled() || !urls || urls.length === 0) return;
  const wanted = new Set(urls);
  const ids = matches.filter((match) => (match.origin ?? "lens") === "lens" && match.brand_shop !== true && wanted.has(match.merchant_url)).map((match) => match.id);
  if (ids.length === 0 || !(await brandShopColumnReady(fastify))) return;
  try {
    const { error } = await fastify.supabaseAdmin.from("product_matches").update({ brand_shop: true }).eq("search_id", searchId).in("id", ids);
    if (error) fastify.log.warn({ code: error.code ?? null }, "Boutique de la marque non notée sur la recherche visuelle");
  } catch {
    fastify.log.warn({ code: null }, "Boutique de la marque non notée sur la recherche visuelle");
  }
}

/** Les boutiques ensuite d'une recherche, selon son état (lib/deferredComplement.ts) :
 * - « pending » : cette demande pose le verrou et fait l'étape ; verrou déjà
 *   pris par une autre : son issue est attendue ;
 * - « running » : l'étape d'une autre demande est attendue, sans rien payer ;
 * - « done » : l'issue enregistrée, sans appel ;
 * - « expired », « stale » : close sans appel, puis renvoyée ;
 * - « none » : lancée sans boutiques ensuite, refusée (409).
 * « Annuler » (connexion coupée) avant le verrou : rien n'est pris.
 * Boutiques lancées tôt (build 9, lib/earlyComplement.ts) : d'abord, la
 * demande rejoint l'étape que le serveur a lancée pour cette recherche et ce
 * compte, s'il y en a une ; sinon (interrupteur éteint), rien ne change.
 * `arrivedAt` : l'arrivée de la demande, pour le chronomètre seulement. Le
 * chronomètre gardé est pris AVANT que la demande soit notée (noteAppRequest
 * peut écrire la ligne et l'oublier) : la réponse qui apporte les boutiques
 * le porte (lot « chrono dans les statistiques »). */
async function serveDeferredComplement(
  fastify: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
  target: { id: string; userId: string; t0: number; arrivedAt: number; words?: string }
): Promise<FastifyReply | undefined> {
  const chrono = parkedChrono(target.id);
  if (hasEarlyJob(target.id, target.userId)) {
    noteAppRequest(target.id, target.arrivedAt);
    const joined = await joinEarlyComplement(fastify, request, reply, target, chrono);
    if (joined !== JOIN_CONTINUE) return joined;
  }
  // Deux tours au plus : un verrou perdu ne se perd qu'une fois (l'étape est alors « running » ou close).
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const row = await readOwnSearch(fastify, request, target.id, target.userId);
    if (row === "not_found") return sendComplementRefusal(reply, "notFound");
    if (!row) return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
    noteAppRequest(target.id, target.arrivedAt);
    const state = deferredStateOf(row, Date.now());
    if (state === "none") return sendComplementRefusal(reply, "notDeferred");
    if (state === "done") break;
    if (state === "expired" || state === "stale") {
      await closeDeferred(fastify, row, state === "expired" ? "pending" : "running", state === "expired" ? "no_time" : "error");
      break;
    }
    if (state === "running") {
      await waitForOtherClaim(fastify, request, target.id);
      break;
    }
    // « pending » : les propositions Lens, puis le verrou.
    const { data: matchRows, error: matchesError } = await fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", target.id);
    const matches = parseMatchRows(matchRows);
    if (matchesError || !matches) {
      request.log.error({ code: matchesError?.code ?? null }, "Propositions illisibles avant les boutiques ensuite");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
    }
    if (request.raw.socket?.destroyed) return undefined;
    if (await claimDeferred(fastify, row)) return runDeferredComplement(fastify, request, reply, { row, matches, t0: target.t0, ...(target.words ? { words: target.words } : {}) }, chrono);
  }
  if (request.raw.socket?.destroyed) return undefined;
  return sendSavedComplement(fastify, request, reply, target.id, target.userId);
}

/** La recherche à lancer : celle de la personne, encore en attente. null :
 * l'erreur est déjà envoyée (introuvable, illisible ou déjà lancée). */
async function readPendingSearch(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply, id: string, userId: string): Promise<SearchRow | null> {
  const { data: search } = await fastify.supabaseAdmin.from("product_searches").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!search || isErasedRow(search)) {
    void reply.code(404).send({ error: "search_not_found", message: "Recherche introuvable." });
    return null;
  }
  const row = parseSearchRow(search);
  if (!row) {
    request.log.error("Recherche illisible au lancement");
    void reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
    return null;
  }
  if (row.status !== "pending") {
    void reply.code(409).send({ error: "search_already_run", message: "Cette recherche a déjà été lancée." });
    return null;
  }
  return row;
}

/** Compte suspendu (403) ; suspension illisible (null) : une erreur, jamais
 * une recherche payée sans savoir. */
function sendSuspension(request: FastifyRequest, reply: FastifyReply, suspended: true | null): FastifyReply {
  if (suspended) return reply.code(403).send(ACCOUNT_SUSPENDED);
  request.log.error("Suspension illisible avant une recherche");
  return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
}

/** Verrou : passe de "pending" à "processing" en une seule instruction
 * conditionnelle, et note l'heure du lancement (0027 : recherche interrompue,
 * disjoncteurs). Deux lancements simultanés (double appui, réseau lent) ne
 * peuvent pas consommer deux crédits : le second ne trouve plus de ligne
 * "pending" (audit Lot Q, ROB-03). Créée un jour précédent (heure de Paris),
 * la recherche prend aussi l'heure du lancement comme date de création, dans
 * la même instruction, pour compter dans la part du jour où elle part
 * (lib/launchDating.ts). Renvoie sa date de création après le verrou ; null :
 * déjà lancée. */
async function lockForRun(fastify: FastifyInstance, row: Pick<SearchRow, "id" | "created_at">): Promise<string | null> {
  const dating = launchDating(row.created_at, new Date());
  const { data: locked } = await fastify.supabaseAdmin
    .from("product_searches")
    .update({ status: "processing", ...dating })
    .eq("id", row.id)
    .eq("status", "pending")
    .select("id");
  return locked && locked.length > 0 ? (dating.created_at ?? row.created_at) : null;
}

/** Recherche restée « en cours » plus de 2 minutes (coupure, serveur
 * redémarré) : marquée interrompue au moment où on la relit, sans tâche
 * périodique (conception acceptée le 21 octobre). Sa place reste comptée.
 * L'image analysée, si elle était restée, est effacée (RGPD). Terminée
 * entre-temps : relue telle quelle. null : illisible. */
async function markInterrupted(fastify: FastifyInstance, row: SearchRow): Promise<SearchRow | null> {
  const measure = failedColumns("interrupted", null);
  const { data, error } = await fastify.supabaseAdmin
    .from("product_searches")
    .update({ screenshot_url: null, status: "failed", error_message: TECHNICAL_FAILURE_MESSAGE, ...measure })
    .eq("id", row.id)
    .eq("status", "processing")
    .select("*");
  if (error) {
    fastify.log.error({ error }, "Recherche interrompue non marquée");
    return row;
  }
  if (data && data.length > 0) {
    // Nouveau nom, et l'ancien (image d'une recherche lancée avant le lot garde-fous).
    await discardAnalysisImage(fastify, [analysisImagePath(row.id), legacyAnalysisImagePath(row.user_id, row.id)]);
    fastify.log.info(measureLogLine(measure, [], { provider: row.provider, statusCode: null }), MEASURE_LOG_MESSAGE);
    return parseSearchRow(data[0]);
  }
  const { data: current } = await fastify.supabaseAdmin.from("product_searches").select("*").eq("id", row.id).maybeSingle();
  return parseSearchRow(current);
}

// ---- Nettoyages de la base, après la réponse de la préparation (lot 8.2) ----

const prepareCleanupsInFlight = new Set<Promise<void>>();

/** Les sept nettoyages de la base, une seule fois par préparation, une fois la
 * réponse partie : « finish » (réponse envoyée) ou, si la connexion est coupée
 * avant, « close » ; déjà coupée (le membre a annulé pendant la création) :
 * tout de suite, car aucun des deux ne viendra plus. Jamais attendus par la
 * requête ; aucune erreur ne remonte au membre ni ne fait tomber le processus
 * (tout finit au journal). */
function cleanUpAfterResponse(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply, userId: string): void {
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    const task = runPrepareCleanups(fastify, request.log, userId).catch((purgeError: unknown) => {
      request.log.error({ purgeError }, PREPARE_CLEANUP_FAILED);
    });
    prepareCleanupsInFlight.add(task);
    void task.finally(() => prepareCleanupsInFlight.delete(task));
  };
  if (reply.raw.destroyed) return start();
  reply.raw.once("finish", start);
  reply.raw.once("close", start);
}

const PREPARE_CLEANUP_FAILED = "Échec d'un nettoyage de la base après la préparation";

/** Conservation de l'historique : 12 mois (lib/searchRetention.ts). Un échec
 * est journalisé sans rien changer pour le membre ; le nettoyage sera refait
 * à la recherche suivante. Cache de la voie C : ses entrées expirées (24 h)
 * sont supprimées ici aussi, QUEL QUE SOIT l'interrupteur, pour que la durée
 * tienne même quand plus rien n'y écrit (table absente avant 0028 : ignoré
 * sans bruit). D'abord, et hors du try : il ne lève jamais d'erreur, et un
 * échec de l'historique ne le saute donc jamais. Images analysées restées
 * plus d'une heure (lot garde-fous) : même principe, en même temps que le
 * cache ; ne lève jamais d'erreur non plus. Alertes prix et stock (lot 2) :
 * alertes et signalements « Plus disponible » de plus de 30 jours, par lots
 * bornés ; sans 0036, rien. Essayage virtuel : ses données de plus de 12 mois,
 * même fonction éteinte (TRYON_ENABLED ou drapeau) ; sans 0042, rien. Essais
 * envoyés à un ami (« Avis ») : images de plus de 30 jours ; sans 0064, rien.
 * Les trois formules : consommation, bonus d'achat et références de plus de
 * 13 mois ; sans 0063, rien. Statistiques d'usage : le détail de plus de 12
 * mois, même éteintes, une fois par jour ; sans 0066, rien.
 * Tous en même temps ; si l'un échouait quand même, les autres vont au
 * bout (allSettled). Puis les deux qui peuvent lever une erreur. */
async function runPrepareCleanups(fastify: FastifyInstance, log: FastifyRequest["log"], userId: string): Promise<void> {
  const quiet = await Promise.allSettled([
    purgeExpiredCache(fastify.supabaseAdmin, log),
    purgeStaleAnalysisImages(fastify.supabaseAdmin.storage.from(ANALYSIS_BUCKET), log),
    purgeWishAlerts(fastify, log),
    purgeTryonHistory(fastify, log),
    purgeShares(fastify, log),
    purgeFormulas(fastify, log),
    purgeUsageEvents(fastify),
  ]);
  for (const outcome of quiet) {
    if (outcome.status === "rejected") log.error({ purgeError: outcome.reason }, PREPARE_CLEANUP_FAILED);
  }
  try {
    await purgeExpiredSearches(fastify, userId);
  } catch (purgeError) {
    log.error({ purgeError }, "Échec de la suppression des recherches de plus de 12 mois");
  }
  // Effacer l'historique (0059) : les recherches effacées d'un mois précédent,
  // sans pièce gardée, partent pour de bon ; sans 0059, rien. Même principe.
  try {
    await purgeErasedSearches(fastify, userId);
  } catch {
    log.error("Échec de la suppression des recherches effacées des mois précédents");
  }
}

/** Tests seulement : attend la fin des nettoyages lancés après une préparation. */
export async function waitForPrepareCleanups(): Promise<void> {
  while (prepareCleanupsInFlight.size > 0) await Promise.allSettled([...prepareCleanupsInFlight]);
}

const RECENT_SEARCHES_DEFAULT_LIMIT = 6;
const RECENT_SEARCHES_MAX_LIMIT = 20;

export default async function searchesRoutes(fastify: FastifyInstance) {
  // Alimente "Récemment spottées" (Spotter et le sélecteur de pièces de
  // Publier) : les recherches réussies les plus récentes, avec seulement
  // la proposition à montrer (lib/keptPieces.ts, shownProposal : celle que la
  // personne a rangée, sinon le plus petit rang) — le mobile n'affiche qu'une
  // vignette par recherche, pas la liste complète des correspondances.
  // Lot « historique » : `before` (la suite) et `q` (une recherche dans
  // l'historique), facultatifs, passent par lib/searchHistory.ts ; sans eux,
  // l'ancien chemin ci-dessous, inchangé (apps déjà installées).
  fastify.get("/api/searches", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;
    const query = parseInput(recentSearchesQuerySchema, request.query, reply, {
      error: "invalid_query",
      message: "Paramètre de liste invalide.",
    });
    if (!query) return;
    const limit = Math.min(query.limit ?? RECENT_SEARCHES_DEFAULT_LIMIT, RECENT_SEARCHES_MAX_LIMIT);
    // Les pièces rangées, lues en même temps que les recherches (jamais d'erreur : au pire, rien).
    const mine = readOwnedPieces(fastify, userId).catch((error: unknown) => {
      request.log.error({ error }, "Échec de lecture des pièces déjà gardées");
      return NOTHING_OWNED;
    });

    if (query.before !== undefined || query.q !== undefined) {
      let entries: HistoryEntry[];
      try {
        entries = await readHistory(fastify, userId, { limit, before: query.before, q: query.q }, mine);
      } catch (error) {
        // Jamais les mots tapés dans le journal : seulement la nature de la panne.
        if (!(error instanceof DatabaseReadError) && !(error instanceof IncompleteReadError)) throw error;
        request.log.error("Échec de lecture de la suite de l'historique des recherches");
        return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
      }
      const shownIds = entries.map((entry) => entry.match.id);
      const [owned, { affiliateUrls, feedback, textSearchOn }] = await Promise.all([mine, historyExtras(fastify, userId, shownIds)]);
      return reply.send(entries.map((entry) => withShownOwnership(toProductSearch(entry.row, [entry.match], affiliateUrls, feedback, textSearchOn), entry.match.id, owned)));
    }

    let recent = fastify.supabaseAdmin.from("product_searches").select("*").eq("user_id", userId).eq("status", "completed");
    // Effacer l'historique (0059) : jamais une recherche effacée (filtre posé seulement sur une base qui a la colonne).
    if (await searchEraseReady(fastify)) recent = recent.is("erased_at", null);
    const { data: searches, error } = await recent.order("created_at", { ascending: false }).limit(limit);

    if (error) {
      request.log.error({ error }, "Échec de lecture de l'historique des recherches");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Lues avec toutes leurs colonnes : une recherche effacée est écartée même
    // si la sonde de 0059 a échoué (panne passagère).
    const rows = parseSearchRows(Array.isArray(searches) ? searches.filter((row) => !isErasedRow(row)) : searches);
    if (!rows) {
      request.log.error("Historique des recherches illisible");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    if (rows.length === 0) {
      return reply.send([]);
    }

    const { data: matchRows, error: matchError } = await fastify.supabaseAdmin
      .from("product_matches")
      .select("*")
      .in("search_id", rows.map((row) => row.id))
      .order("rank", { ascending: true });

    if (matchError) {
      request.log.error({ matchError }, "Échec de lecture des meilleurs résultats de l'historique");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Meilleur résultat = le plus petit rang EXISTANT de chaque recherche,
    // pas forcément le rang 1 : les rangs viennent de Google Lens avant le
    // filtrage des réseaux sociaux, et une recherche dont le 1ᵉʳ résultat
    // était un TikTok disparaissait de « Récemment spottées » et du
    // sélecteur de pièces de Publier (audit Lot Q, ROB-04).
    // Retour du fondateur sur le build 15 (29 décembre 2026) : la pièce gardée
    // passe devant (la page s'ouvrait dessus, pas sur celle de la case).
    const matches = parseMatchRows(matchRows);
    if (!matches) {
      request.log.error("Meilleurs résultats de l'historique illisibles");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    // Boutiques douteuses (lib/shopTrust.ts) : jamais la vignette d'une offre
    // qui ne serait plus montrée (boutique masquée depuis, offre très suspecte).
    const matchesBySearch = new Map<string, MatchRow[]>();
    for (const match of matches) matchesBySearch.set(match.search_id, [...(matchesBySearch.get(match.search_id) ?? []), match]);
    const topMatchBySearch = new Map<string, MatchRow>();
    const owned = await mine;
    for (const [searchId, searchMatches] of matchesBySearch) {
      const top = shownProposal(keptMatchRows(searchMatches), owned);
      if (top) topMatchBySearch.set(searchId, top);
    }

    const topMatchIds = Array.from(topMatchBySearch.values()).map((m) => m.id);
    const { affiliateUrls: affiliateUrlByMatchId, feedback: feedbackByMatchId, textSearchOn } = await historyExtras(fastify, userId, topMatchIds);

    return reply.send(
      rows
        .map((row) => {
          const topMatch = topMatchBySearch.get(row.id);
          return topMatch ? withShownOwnership(toProductSearch(row, [topMatch], affiliateUrlByMatchId, feedbackByMatchId, textSearchOn), topMatch.id, owned) : null;
        })
        .filter((search): search is ProductSearch => search !== null)
    );
  });

  // ---------------------------------------------------------------------
  // Spotter en deux temps (Lot S). Les routes historiques POST /api/searches
  // et /:id/screenshot ont été retirées au bloc 3 du Lot Q, une fois le
  // nouveau site en ligne (plus aucun appel ne les utilisait).
  // ---------------------------------------------------------------------

  // Temps 1 — PRÉPARER (gratuit, aucun appel sortant : ni SerpApi, ni TikTok,
  // ni Meta) : crée la recherche, qui attend l'image que la personne importera
  // au lancement (photo, ou capture du bon moment de la vidéo).
  // Lien joint (`sourceUrl`, facultatif) : rien n'est demandé à aucune
  // plateforme, aucune page n'est ouverte, aucune image n'est récupérée. Tout
  // se lit dans l'adresse elle-même (normalizeVideoLink) : une vidéo TikTok ou
  // Instagram reconnue est rangée sous son adresse publique, sans paramètre de
  // suivi, avec sa plateforme. Tout autre lien (autre site, profil, lien court
  // TikTok) est ignoré : la recherche est créée comme pour une photo, et rien
  // du lien n'est enregistré. La voie « couverture » (image de la vidéo
  // demandée à la plateforme) a été retirée le 12 novembre 2026.
  // Un compte suspendu ne prépare ni ne lance aucune recherche (403, avant
  // toute dépense) ; il relit, exporte et efface toujours les siennes. La
  // suspension est lue pendant la création, pour ne rien ajouter à l'attente ;
  // refusée, la recherche tout juste créée est retirée.
  fastify.post("/api/searches/prepare", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const body = parseInput(createSearchSchema, request.body ?? {}, reply, {
      error: "invalid_body",
      message: "Lien invalide.",
    });
    if (!body) return;

    const userId = request.user!.id;
    const video = normalizeVideoLink(body.sourceUrl);
    const platform: PlatformSource = video ? video.platform : "photo";

    const [suspended, { data: inserted, error }] = await Promise.all([
      isSuspended(fastify, userId).catch(() => null),
      fastify.supabaseAdmin
        .from("product_searches")
        .insert({
          user_id: userId,
          source_url: video ? video.canonicalUrl : null,
          source_platform: platform,
          method: "manual_screenshot",
          thumbnail_url: null,
          status: "pending",
        })
        .select("*")
        .single(),
    ]);
    if (suspended !== false) {
      if (inserted) await fastify.supabaseAdmin.from("product_searches").delete().eq("id", (inserted as { id: string }).id).eq("user_id", userId).eq("status", "pending");
      return sendSuspension(request, reply, suspended);
    }

    if (error || !inserted) {
      request.log.error({ error }, "Échec de préparation d'une recherche");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Les sept nettoyages de la base partent APRÈS l'envoi de la réponse
    // (lot 8.2 : le membre ne les attend plus pour lancer sa recherche).
    cleanUpAfterResponse(fastify, request, reply, userId);

    const row = parseSearchRow(inserted);
    if (!row) {
      request.log.error("Recherche préparée illisible");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    // Chronomètre (build 9) : la durée de la préparation, gardée pour la ligne du lancement.
    notePrepared(row.id, reply.elapsedTime, Date.now());
    return reply.send(toProductSearch(row, [], new Map(), new Map()));
  });

  // La pièce écrite, montrée avant la recherche : le même formulaire que le
  // lancement (image, zone, mots, pieceAi = 1), aucune recherche créée ni
  // comptée, rien d'enregistré. Image illisible, IA éteinte, doute, plafond ou
  // délai : { crop: null }, et la recherche portera sur la zone du membre.
  fastify.post(
    NAMED_PIECE_AI.locatePath,
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("namedPieceLocate")],
      config: { rateLimitName: "namedPieceLocate" },
    },
    async (request, reply) => {
      if (!request.isMultipart()) return reply.code(400).send({ error: "invalid_body", message: "Requête invalide." });
      const form = await readRunForm(request, reply);
      if (!form) return;
      return reply.send(await locateNamedPiece(fastify, request, request.user!.id, form));
    }
  );

  // Temps 2 — LANCER (une seule fois par recherche ; 1 à 3 recherches par
  // photo, voir la voie C plus haut) : formulaire multipart avec l'image
  // importée par la personne (champ "file" — photo ou capture au bon moment
  // de la vidéo ; sans elle, le lancement est refusé, prepareRunImage) ; plus
  // la zone choisie ("crop", JSON en proportions 0–1). Les mots ("query") ne
  // servent qu'à trier les propositions. "complement" = "deferred" (nouvelle
  // app, boutiques ensuite) : la réponse part dès Lens, les autres boutiques
  // sont cherchées par POST /api/searches/:id/complement. Le serveur recadre lui-même : identique sur
  // le web et sur iPhone, et sans les restrictions du navigateur sur les
  // images d'un autre site.
  fastify.post(
    "/api/searches/:id/run",
    {
      // Toute demande, refusée ou non, compte dans la limite par défaut (revue de sécurité du 12 novembre 2026).
      preHandler: [fastify.requireAuth, fastify.rateLimit("default"), fastify.rateLimitCheck("searchCreate")],
      config: { rateLimitName: "searchCreate" },
    },
    async (request, reply) => {
      // Chronomètre (build 9, lib/searchChrono.ts) : l'arrivée de la demande, avant la session et les limites.
      const arrivedAt = Date.now() - reply.elapsedTime;
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      const { id } = params;
      const userId = request.user!.id;
      const track = trackLaunch(fastify, request, reply, startChrono(id, arrivedAt));
      const { chrono } = track;
      addStep(chrono, "authMs", Date.now() - arrivedAt);

      if (!request.isMultipart()) {
        return reply.code(400).send({ error: "invalid_body", message: "Requête invalide." });
      }
      const form = await timed(chrono, "photoMs", () => readRunForm(request, reply));
      if (!form) return;
      // T0 de la voie C : le formulaire est lu (l'envoi de la photo par le réseau mobile n'est pas compté).
      const t0 = Date.now();
      // Compte suspendu depuis la préparation : refusé avant toute dépense. Lu
      // en même temps que la recherche, pour ne rien ajouter à l'attente.
      const suspension = isSuspended(fastify, userId).catch(() => null);
      const breaker = breakerReading(fastify, "image");
      const row = await timed(chrono, "checksMs", async () => {
        const pending = await readPendingSearch(fastify, request, reply, id, userId);
        await suspension;
        return pending;
      });
      if (!row) return;
      const suspended = await suspension;
      if (suspended !== false) return sendSuspension(request, reply, suspended);

      // Disjoncteur de la recherche par image (lot garde-fous : il bloque).
      // En pause : refusé AVANT tout appel ; la recherche reste en attente,
      // rien n'est réservé ni compté dans la part de la personne.
      if (await timed(chrono, "checksMs", () => breakerPause(fastify, "image", IMAGE_SEARCH_PROVIDER.name, breaker))) return reply.code(503).send(SEARCH_PAUSED);
      // La zone du membre d'abord : une image illisible ou une zone trop petite est refusée avant tout appel.
      const memberImage = await timed(chrono, "imageMs", () => prepareRunImage(form));
      if ("refusal" in memberImage) {
        if (memberImage.refusal !== "image_required") await countRefusalBeforeCall(fastify, row);
        const refusal = RUN_REFUSALS[memberImage.refusal];
        return reply.code(refusal.status).send(refusal.body);
      }

      // Date de création après le verrou : celle du lancement si la recherche
      // a été préparée un jour (de Paris) précédent (lib/launchDating.ts).
      const createdAt = await timed(chrono, "lockMs", () => lockForRun(fastify, row));
      if (!createdAt) {
        return reply.code(409).send({ error: "search_already_run", message: "Cette recherche a déjà été lancée." });
      }

      // Précision par écrit avec l'IA (lot 7B), APRÈS le verrou : un seul appel
      // par lancement (jamais pour un doublon refusé), aucun après « Annuler »
      // ni quand plus aucune recherche ne peut partir (namedPieceDeps). La zone
      // resserrée sur la pièce écrite, ou celle du membre (8 s au plus).
      const zoned = await timed(chrono, "framingMs", () => zoneForRun(fastify, request, userId, form));
      const prepared = await timed(chrono, "framingMs", () => imageForRun(zoned, memberImage.image, form));
      const category = categoryForRun(form, prepared.cropByAi);

      // Voie C (lot c) : interrupteur allumé ET migration 0028 vue. Sinon,
      // exactement le chemin d'avant : Lens seul, 15 s, aucune colonne nouvelle.
      if (await voieCActive(fastify)) {
        const deferred = form.input.complement === COMPLEMENT_DEFERRED;
        return launchWithVoieC(fastify, request, reply, { id, userId, t0, image: prepared.image, input: prepared.form.input, createdAt, cropByAi: prepared.cropByAi, category, track }, deferred);
      }

      const call = await callLens(fastify, request, { id, userId, image: prepared.image, category }, undefined, chrono);
      if (call.kind !== "searched") return sendWithoutCall(request, reply, call);
      // Les mots remontent en tête les propositions dont le nom les contient ; rien n'est retiré.
      const byWords = sortByPiece(call.outcome.matches, form.input.query);
      const checked = await timed(chrono, "linksMs", () => withCheckedLinks(byWords.matches, request.log, { language: searchLocaleFor(request).hl }));
      const outcome = { ...call.outcome, matches: checked.matches };
      const judge = () => timed(chrono, "breakerMs", () => observeBreakerAfter(fastify, "image", IMAGE_SEARCH_PROVIDER.name, id));
      const { search: result, saved } = await timed(chrono, "saveMs", () => saveOutcome(fastify, request, id, outcome, cropAreaPct(prepared.form.input.crop), categorySentMeasure(category), judge));
      await call.erased;
      // Résultat illisible ou non enregistré : une panne annoncée comme telle, jamais « aucune pièce ».
      if (!result) return reply.code(500).send(SAVE_FAILED);
      const sent = reply.send({ ...result, ...wordsReply(byWords, form.input.query, result.matches, Boolean(prepared.cropByAi)), ...aiCropReply(prepared.cropByAi), ...chronoField(chrono) });
      // Chemin d'avant la voie C : toujours un vrai appel à Lens (aucun cache).
      observeFresh(fastify, request, "lens", call.outcome.matches, saved);
      noteSearchUsage(fastify, request, result);
      return sent;
    }
  );

  // « Que cherchez-vous ? » (voie B, lot c) : UNE recherche Google Shopping
  // avec vos mots, ajoutée à la MÊME recherche (ce n'est pas une relance), une
  // seule fois, dans le budget de la photo (3 recherches au plus). Les
  // propositions arrivent sous « Résultats pour vos mots » (origine « words ») ;
  // une recherche « rien trouvé » qui en reçoit devient terminée (elle apparaît
  // alors dans « Récemment spottées »). Vos mots ne sont ni enregistrés, ni
  // journalisés, ni mis en cache. Voie C coupée : la route n'existe pas (404).
  // Lien vidéo sans prix (décision du fondateur du 17 novembre 2026) : l'app
  // l'appelle aussi d'elle-même, avec la description tapée pour le lien,
  // quand aucune proposition n'a de prix (textSearchAllowed) ; mêmes gardes.
  fastify.post(
    "/api/searches/:id/text",
    {
      // Toute demande, refusée ou non, compte dans la limite par défaut (revue de sécurité du 12 novembre 2026).
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("default"), fastify.rateLimitCheck("searchCreate")],
      config: { rateLimitName: "searchCreate" },
    },
    async (request, reply) => {
      // Budget : le délai de Google Shopping se compte depuis l'arrivée de la demande.
      const t0 = Date.now();
      if (!(await voieCActive(fastify))) return sendTextRefusal(reply, "unavailable");
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      const body = parseInput(textSearchSchema, request.body ?? {}, reply, INVALID_WORDS);
      if (!body) return;
      // Opérateurs de Google retirés (site:, -mot, OR, guillemets…) : vos mots, rien d'autre.
      const words = sanitizeShoppingQuery(body.words);
      if (words === "") return reply.code(400).send(INVALID_WORDS);
      const { id } = params;
      const userId = request.user!.id;

      const { data: search } = await fastify.supabaseAdmin.from("product_searches").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
      if (!search || isErasedRow(search)) return reply.code(404).send({ error: "search_not_found", message: "Recherche introuvable." });
      const row = parseSearchRow(search);
      const { data: matchRows, error: matchesError } = await fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", id);
      const existing = parseMatchRows(matchRows);
      if (!row || matchesError || !existing) {
        request.log.error({ code: matchesError?.code ?? null }, "Recherche ou propositions illisibles avant la recherche avec vos mots");
        return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
      }
      // Déjà demandée d'abord : la seconde demande dit « déjà lancée », même si
      // le budget de la photo est maintenant épuisé.
      if (row.text_requested_at) return sendTextRefusal(reply, "alreadyUsed");
      // Les propositions encore montrées (boutiques douteuses) : « aucun prix », c'est ce que la personne voit.
      if (!textSearchAllowed(row, keptMatchRows(existing))) return sendTextRefusal(reply, "notAllowed");
      if (!(await lockTextSearch(fastify, id))) return sendTextRefusal(reply, "alreadyUsed");

      // « Annuler » avant l'appel : rien n'est consommé, le verrou est remis.
      if (request.raw.socket?.destroyed) {
        await unlockTextSearch(fastify, row);
        return;
      }
      // Une place réservée juste avant l'envoi (étape « shopping ») ; la
      // recherche en cours reste hors de la part de la personne : ce n'est pas
      // une nouvelle photo. Refusée : le verrou est remis, et le plafond est
      // annoncé (une action explicite de la personne).
      const reservation = await reserveSearch(fastify, request.log, userId, id, "shopping").catch(() => null);
      if (!reservation || !reservation.allowed) {
        await unlockTextSearch(fastify, row);
        if (reservation) return sendCapacityReached(reply, reservation, speaksV2(request));
        return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
      }
      // Minuit (heure de Paris) passé entre le contrôle et la réservation : la
      // part de 8 se décide à la réservation, au jour nouveau, qui ne compte
      // pas cette recherche servie par le cache. Rien n'est envoyé, la place
      // est rendue et le verrou remis.
      if (!textSearchCountable(row)) {
        await releaseReservation(fastify, request.log, reservation.reservationId, "shopping");
        await unlockTextSearch(fastify, row);
        return sendTextRefusal(reply, "notAllowed");
      }
      fastify.countRateLimitHit(request, "searchCreate");

      const text = await runTextComplement(textComplementPorts(fastify, request), {
        words,
        // Lien (pages déjà proposées) et prix (boutiques douteuses : les prix se comparent à ceux déjà trouvés).
        existing: existing.map(trustOfferOf),
        locale: searchLocaleFor(request),
        deadline: startDeadline(t0, VOIE_C_BUDGET.totalMs),
        reservationId: reservation.reservationId,
      });
      const lastRank = existing.reduce((max, m) => Math.max(max, m.rank), 0);
      const saved = await saveComplementRows(fastify, id, text.matches, "words", lastRank, existing.map(trustOfferOf), searchLocaleFor(request).hl);
      const textStatus = saved === null ? "shopping_failed" : text.textStatus;
      if (text.textStatus === "shopping_failed") noteFailure(request.log, "google_shopping");
      // « Rien trouvé » complété par vos mots : terminée. Les colonnes de la
      // mesure de Lens restent celles du lancement. Un appel réel compté : la
      // recherche n'est plus « servie par le cache » et compte dans la part de
      // 8 par personne. Sinon (aucun appel, ou refus non facturé dont la place
      // a été rendue : text.calls = 0), shopping_calls et « servie par le
      // cache » reprennent leur valeur d'avant le verrou ; la voie B, elle,
      // reste utilisée (une seule tentative).
      const completes = row.status === "failed" && (saved ?? 0) > 0;
      const { error: updateError } = await fastify.supabaseAdmin
        .from("product_searches")
        .update({
          text_status: textStatus,
          shopping_calls: (row.shopping_calls ?? 0) + text.calls,
          text_suggested: false,
          served_from_cache: text.calls === 0 && row.served_from_cache === true,
          ...(completes ? { status: "completed", error_message: null } : {}),
        })
        .eq("id", id);
      const measure = saved === null ? { ...text.measure, status: textStatus, kept: 0, keptWithPrice: 0 } : text.measure;
      fastify.log.info(complementLogLine(measure, { lensFromCache: row.lens_from_cache === true, totalMs: Date.now() - t0 }), COMPLEMENT_LOG_MESSAGE);
      if (updateError) {
        request.log.error({ code: updateError.code ?? null }, "Issue de la recherche avec vos mots non enregistrée");
        return reply.code(500).send(SAVE_FAILED);
      }
      const result = await readSearchForReply(fastify, request, id, userId);
      if (!result) return reply.code(500).send(SAVE_FAILED);
      const sent = reply.send(result);
      // « Que cherchez-vous ? » n'est jamais mis en cache : les nouvelles propositions enregistrées.
      observeFresh(fastify, request, "words", text.matches, (saved ?? 0) > 0);
      // Statistiques d'usage : déjà notée au lancement, sauf si elle n'avait encore rien trouvé.
      if (completes) noteSearchUsage(fastify, request, result);
      return sent;
    }
  );

  // Boutiques ensuite (2026-11-08, migration 0031) : « Cette pièce dans
  // d'autres boutiques » pour une recherche lancée par la nouvelle app avec
  // `complement: "deferred"`, dont les résultats Lens sont déjà affichés.
  // L'étape payante (l'IA, puis Google Shopping) ne tourne qu'une fois par
  // recherche (serveDeferredComplement) ; toute autre demande reçoit l'issue
  // enregistrée. Boutiques lancées tôt (build 9, EARLY_COMPLEMENT_ENABLED) :
  // le serveur l'a peut-être déjà démarrée ; la demande la rejoint. La
  // recherche de la personne seulement (404 sinon). Voie C coupée, ou 0031
  // absente : 404. Limite propre (searchComplement) ; un
  // appel réel aux boutiques compte aussi dans searchCreate, comme au lancement.
  fastify.post(
    "/api/searches/:id/complement",
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("searchComplement")],
      config: { rateLimitName: "searchComplement" },
    },
    async (request, reply) => {
      // Budget de l'étape : depuis l'arrivée de la demande (le temps de Lens n'y est plus).
      const t0 = Date.now();
      // Chronomètre (build 9) : l'arrivée de la demande, avant la session et les limites.
      const arrivedAt = t0 - reply.elapsedTime;
      if (!(await voieCActive(fastify)) || !(await deferredComplementReady(fastify))) return sendComplementRefusal(reply, "unavailable");
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      // Précision par écrit (lot 7A) : corps facultatif ; trop long ou d'une autre forme : 400.
      const parsedBody = complementBodySchema.safeParse(request.body);
      if (!parsedBody.success) return reply.code(400).send({ error: "invalid_request", message: "Requête invalide." });
      const words = parsedBody.data?.words?.trim();
      return serveDeferredComplement(fastify, request, reply, { id: params.id, userId: request.user!.id, t0, arrivedAt, ...(words ? { words } : {}) });
    }
  );

  fastify.get("/api/searches/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;

    const { data: search, error } = await fastify.supabaseAdmin
      .from("product_searches")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    // « Introuvable » seulement si la ligne n'existe pas (PGRST116) ou est effacée ; une panne est une erreur à réessayer.
    if (error && error.code !== "PGRST116") {
      request.log.error({ error }, "Échec de relecture d'une recherche");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    if (!search || isErasedRow(search)) {
      return reply.code(404).send({ error: "search_not_found", message: "Recherche introuvable." });
    }

    const read = parseSearchRow(search);
    const row = read && isInterrupted(read, Date.now()) ? await markInterrupted(fastify, read) : read;
    const { data: matchRows, error: matchesError } = await fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", id);
    const matches = parseMatchRows(matchRows);
    if (matchesError || !row || !matches) {
      request.log.error({ matchesError }, "Recherche ou propositions illisibles");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    const matchIds = matches.map((m) => m.id);
    // Quatre lectures indépendantes, lancées ensemble (comme historyExtras) :
    // aucune ne lève d'erreur, chacune répond « rien » si elle est impossible.
    const [affiliateUrlByMatchId, feedbackByMatchId, wishlistMatchIds, vaultMatchIds] = await Promise.all([
      fetchAffiliateUrls(fastify, matchIds),
      fetchFeedbackReasons(fastify, userId, matchIds),
      // Résultat rouvert (historique, rechargement) : « Gardée » et « Ajoutée
      // au Vault » sur les propositions que la personne a déjà rangées.
      keptMatchIds(fastify, "wishlist_items", userId, matchIds),
      keptMatchIds(fastify, "vault_items", userId, matchIds),
    ]);
    // Voie C coupée depuis l'enregistrement : l'issue et les sections restent,
    // l'invitation « Que cherchez-vous ? » n'est plus annoncée (la route répondrait 404).
    const textSearchOn = await voieCActive(fastify);
    // L'alerte de ces propositions gardées, pour la ligne sous la pièce. Un repère, comme « Gardée » : illisible, le
    // résultat s'affiche sans elle (la ligne se propose alors comme avant), jamais une erreur.
    const wishlistAlerts = await readKeptMatchAlerts(fastify, userId, wishlistMatchIds, vaultMatchIds, searchLocaleFor(request).country).catch((alertsError: unknown) => {
      request.log.error({ error: alertsError }, "Alertes prix : cloches d'une recherche relue illisibles");
      return [];
    });
    // Le verdict (lib/verdict.ts), seulement sur une base qui a 0055 ; la seconde main de luxe (lib/luxuryResale.ts), toujours.
    const verdict = await verdictColumnReady(fastify);
    const reread: ProductSearch = { ...toProductSearch(row, matches, affiliateUrlByMatchId, feedbackByMatchId, textSearchOn, { verdict, luxuryResale: true, shopOffers: searchLocaleFor(request).country, brandShopFirst: brandShopFirstEnabled() }), wishlistMatchIds, vaultMatchIds, ...(wishlistAlerts.length > 0 ? { wishlistAlerts } : {}) };

    // Couleur des bords des 12 premières vignettes, après la réponse (lib/edgeColor.ts, éteint par défaut) ;
    // edgeColorsPending (facultatif) seulement si une vignette vient d'être mise en file : l'app relira.
    // Liens encore inconnus (serveur redémarré, recherche d'un autre jour) : lus sans attendre, pour la prochaine ouverture.
    queueLinkChecks(reread.matches, request.log, searchLocaleFor(request).hl);
    return reply.send(queueSearchEdgeColors(request.log, reread) ? { ...reread, edgeColorsPending: true } : reread);
  });

  // Effacer l'historique (lot « effacer l'historique », migration 0059) : routes additives, routes/searchErase.ts.
  await searchEraseRoutes(fastify);
}
