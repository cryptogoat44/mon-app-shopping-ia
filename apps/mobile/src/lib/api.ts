import type {
  AddPostMediaResponse,
  PostExtrasStatus,
  ApiErrorBody,
  AppNotification,
  BlockedUser,
  ConsentStatus,
  VersionedConsentType,
  RecordConsentsRequest,
  CreateReportRequest,
  CreateVaultItemResponse,
  CreateWishlistItemRequest,
  CropRect,
  DeleteAccountRequest,
  FeedPage,
  MatchFeedbackReason,
  MatchFeedbackRequest,
  MerchantLinkContext,
  ModerationActionRequest,
  ModerationActionType,
  ModerationDecisionResponse,
  ModerationPage,
  ModerationStatus,
  Post,
  PostTryonVote,
  PostTryonVoteRequest,
  PrivacyLevel,
  Profile,
  ProductMatchClickResponse,
  ProductSearch,
  PublicProfile,
  ReactToPostResponse,
  RemoveImageRequest,
  RemoveProfilePartRequest,
  RunTextSearchRequest,
  TaggedPieceInput,
  UpdateMeRequest,
  UpdateLocaleRequest,
  AppLocale,
  UpdateVaultItemRequest,
  VaultCategory,
  VaultItem,
  VaultItemDetail,
  VaultPage,
  WishlistItem,
  WishlistItemDetail,
  WishlistPage,
  PieceSendsFrom,
  MessagesFrom,
  UpdateReadReceiptsRequest,
  MessagesStatus,
  PushPlatform,
  ActivityPushKind,
  RegisterPushTokenRequest,
  DeletePushTokenRequest,
  ConversationsPage,
  ExchangedPiecesPage,
  ConversationThread,
  ChatMessage,
  SendMessageRequest,
  SendMessageResponse,
  MessageReaction,
  MessageReactionRequest,
  MessageReactionResponse,
  ReceivedPiecesPage,
  CollectionSummary,
  CollectionsList,
  CollectionsStatus,
  KeepSharedItemResponse,
  SharedCollectionItem,
  SharedCollectionPage,
  SharedCollectionSummary,
  SharedCollectionsList,
  UpdateCollectionRequest,
  WishCollections,
  UserProfile,
  CommentsPage,
  CreateCommentRequest,
  LikeCommentRequest,
  LikeCommentResponse,
  MentionsFrom,
  PostComment,
  UpdateMentionsFromRequest,
  StockReportRequest,
  UpdateWishAlertRequest,
  UpdateWishAlertsSettingsRequest,
  WishAlertNews,
  WishAlertState,
  WishAlertsStatus,
  InstagramEmbedResponse,
  VideoConfirmRequest,
  VideoKeepRequest,
  VideoProduct,
  MostSpottedPiece,
  VideoFoundPiece,
  VideoFoundPieceDetail,
  VideoPieceAttestRequest,
  VideoLookupResponse,
  VideoSpotRequest,
  FollowResponse,
  MemberPage,
  UpdatePrivateAccountRequest,
  SavePostRequest,
  SavePostResponse,
  SavedPostsPage,
  PinPostRequest,
  PinPostResponse,
  UserPostsPage,
  ForYouPage,
  SuggestionsResponse,
  UpdateDiscoverableRequest,
  FriendVaultPage,
  FriendWishPage,
  UpdateFriendShelvesRequest,
} from "@monapp/shared-types";
import type { CountryRules, RecordConsentsResponse, ShopOffer } from "@monapp/shared-types";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { ageDeclarationVersion, CLIENT_LEVEL, COMPLEMENT_DEFERRED, CONSENT_VERSIONS, NAMED_PIECE_AI, NAMED_PIECE_CONSENT_VERSION, parseSearchCapacity, type NamedPieceReply, type SearchCapacityStatus, type SearchComplementRequest } from "@monapp/shared-types";
import { LENS_CATEGORY_FIELD, isLensCategory, type LensCategory } from "@monapp/shared-types";
import { SEARCH_CHRONO_STEPS, type SearchChronoReply } from "@monapp/shared-types";
import { countryHeaders, countryRules, readCountryRules } from "./app-country";
import { foundCrop } from "./named-piece-zone";
import type { PieceAi } from "./spot-draft";
import { CLIENT_LEVEL_QUERY, parseFollowResponse } from "./follow-state";
import { supabase } from "./supabase";
import { analyticsAccount, setAnalyticsConsent, track } from "./analytics";
import { acceptLanguage, t } from "../i18n";
import { imageFileFromUri } from "./image-file";
import { ApiError, memberErrorBody, NoSessionError, parseRetryAfter } from "./api-error";
import { connectivity, type ProbeResult } from "./connectivity";
import { isNetworkError } from "./network-error";
import { reportUnauthorized } from "./session-expiry";
import { isAdjustedCrop } from "./crop-geometry";
import { pieceTitle, textSearchFailure } from "./spot-result";
import { requestShops } from "./spot-shops";
import { deviceTimeZone, type ExportFormat, type ExportResponse } from "./export-file";
import { searchLaunched } from "./search-limits";
import { appBuildHeaders, isUpdateRequiredResponse, markUpdateRequired, parseStoreUrl, readAppVersionInfo } from "./app-update";
import { readMessagesStatus, setMessagesStatus } from "./conversations";
import { messagesTab } from "./messages-tab";
import { readCollectionsStatus, setCollectionsStatus } from "./collections";
import { readNewsList } from "./wish-alert-news";
import { noteWishAdded, noteWishRemoved } from "./wishlist-cache";
import { ALERTS_UNAVAILABLE, isAlertsUnavailable, readWishAlertState, readWishAlertStates, readWishAlertsStatus, setWishAlertsStatus } from "./wish-alerts";
import { createStatusLoader } from "./status-loading";
import { POST_EXTRAS_UNAVAILABLE, readPostExtrasStatus, setPostExtrasStatus } from "./post-extras";
import { encodeBase64, isDataUri } from "./data-uri";
import { waitNow, waitSince } from "./wait-clock";
import { serverRequestStarted } from "./server-first-response";
import { wasTimedOut } from "./app-timeout";
import { recentSearchesPath } from "./recent-searches";
import { nextMoment } from "./history-marks";
import { noteLikeAnswer, withLikeAnswers } from "./post-like";
import { noteVoteAnswer, withVoteAnswers } from "./post-vote";
import { readPhotoFacts, readPhotosResponse, type PhotoFacts } from "./piece-gallery";
import { foundPiecesOff, readFoundPieceDetail, readFoundPieces, type AttestAnswer } from "./found-pieces";
import { mostSpottedOff, readMostSpotted } from "./most-spotted";
import { readShopOffer } from "./shop-offer";
import { fetchWithUploadSteps, uploadStepsAvailable } from "./upload-request";
import { uploadPorts } from "./upload-body";
import { beginUploadSteps, type UploadWatch } from "./upload-steps";

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

if (!apiUrl) {
  throw new Error("EXPO_PUBLIC_API_URL doit être définie (voir apps/mobile/.env.example).");
}

export { ApiError };

/** Appel au serveur avec la session de la personne (jeton, langue de l'app,
 * numéro de build sur iPhone). Réponse en erreur : ApiError. Exporté pour les
 * modules qui gardent leurs propres appels dans un fichier à part. `upload`
 * (build 8, le lancement d'une recherche avec sa photo seulement) : envoyé par
 * lib/upload-request.ts, qui suit l'envoi de la photo ; tout le reste
 * (en-têtes, mesure, erreurs, mise à jour obligatoire) est commun. */
export async function authorizedFetch(path: string, init?: RequestInit, upload?: UploadWatch): Promise<Response> {
  // Jeton périmé : getSession attend le nouveau (un seul renouvellement, partagé par tous les appels) ; l'écran, lui, est là.
  const { data, error: renewalError } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  if (!token) {
    // Vitesse (31 décembre 2026) : pas renouvelé faute de réponse, la session est toujours là. Une coupure du réseau comme une
    // autre (l'état connu reste affiché), jamais « Votre session a pris fin ».
    if (isAuthRetryableFetchError(renewalError)) throw new TypeError("Network request failed");
    throw new NoSessionError();
  }

  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  // Ne pas envoyer Content-Type: application/json sans corps — Fastify
  // refuse un JSON body parser sur une requête vide (ex. POST sans body).
  const hasJsonBody = !isFormData && init?.body !== undefined;

  const request: RequestInit = {
    ...init,
    headers: {
      ...(hasJsonBody ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
      // App iPhone : son numéro de build (mise à jour obligatoire, app-update.ts).
      ...appBuildHeaders(),
      // La région réglée et le pays de l'App Store (essayage, âge minimum : lib/app-country.ts).
      ...countryHeaders(),
      "Accept-Language": acceptLanguage(),
      Authorization: `Bearer ${token}`,
    },
  };

  // Mesure du parcours : la durée de la requête seule, pour la première
  // réponse du serveur de chaque ouverture (server-first-response.ts) ;
  // abandonnée par la personne (signal), elle ne compte pas ; abandonnée
  // par un délai de l'app (app-timeout.ts), c'est un échec. Abandonnée avant
  // même de partir (délai écoulé pendant la lecture de la session, qui peut
  // attendre le renouvellement du jeton) : rien n'est parti, rien ne compte.
  const settled = init?.signal?.aborted ? () => {} : serverRequestStarted();
  // Build 11 (croquis 35, lib/connectivity.ts) : chaque appel dit à la capsule si le réseau répond ; un appel que le
  // membre attend plus de 6 s la fait dire « Spotto se réveille… ». Une photo qui part (recherche, publication,
  // photo de profil) a sa propre attente, et peut durer sur un réseau lent sans que le serveur dorme : pas comptée.
  const waited = isFormData || upload ? null : connectivity.waitStarted();
  let response: Response;
  try {
    response = await (upload && uploadStepsAvailable() ? fetchWithUploadSteps(`${apiUrl}${path}`, request, upload, uploadPorts) : fetch(`${apiUrl}${path}`, request));
  } catch (error) {
    const signal = init?.signal;
    settled(signal?.aborted && !wasTimedOut(signal) ? "cancelled" : "failed");
    waited?.();
    // Abandonnée (« Annuler », écran quitté, délai de l'app) : rien à dire du réseau.
    if (!signal?.aborted && isNetworkError(error)) connectivity.networkFailed();
    throw error;
  }
  settled(response.ok ? "ok" : "failed");
  waited?.();
  connectivity.reached();

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
    // Build sous le minimum réglé sur le serveur : l'écran « Mettez à jour Spotto » prend la place de l'app.
    if (isUpdateRequiredResponse(response.status, body)) markUpdateRequired(parseStoreUrl((body as { storeUrl?: unknown }).storeUrl));
    // Build 11 (erreurs) : session refusée en cours de route, vérifiée auprès de Supabase, fermée si elle l'est
    // (lib/session-expiry.ts) ; jamais « Jeton d'authentification… » à l'écran.
    if (response.status === 401) reportUnauthorized();
    // Build 11 : le délai d'un 429 (« Réessayez dans N min »), quand le serveur le donne.
    const retryAfter = response.status === 429 ? parseRetryAfter(response.headers?.get?.("Retry-After")) : null;
    // Build 11 (erreurs) : jamais de texte technique (page illisible, « Requête invalide. », jeton) : lib/api-error.ts.
    throw new ApiError(response.status, memberErrorBody(response.status, body), retryAfter);
  }

  return response;
}

/** Lot « app iPhone prête » : build minimal exigé de l'app iPhone, lu sans
 * compte (l'accueil aussi doit pouvoir dire « Mettez à jour Spotto »). null :
 * réponse illisible ou en erreur (rien n'est alors bloqué). */
export async function fetchAppVersionInfo(): Promise<{ minimumBuild: number | null; storeUrl: string | null } | null> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/app/version`, { headers: { ...appBuildHeaders(), "Accept-Language": acceptLanguage() } });
  } catch (error) {
    // Build 11 (croquis 35) : la lecture du build minimal renseigne aussi la capsule « Pas de connexion ».
    if (isNetworkError(error)) connectivity.networkFailed();
    throw error;
  }
  connectivity.reached();
  if (!response.ok) return null;
  return readAppVersionInfo(await response.json().catch(() => null));
}

/** Les règles du pays (âge minimum, statistiques d'usage), avec ou sans compte (lib/use-app-country.ts). En dehors
 * d'authorizedFetch : ni la mesure de la première réponse, ni la capsule du réseau ne la comptent. null : pas de réponse utile. */
export async function fetchCountryRules(): Promise<CountryRules | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers = { ...appBuildHeaders(), ...countryHeaders(), "Accept-Language": acceptLanguage(), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const response = await fetch(`${apiUrl}/api/country-rules`, { headers });
  return response.ok ? readCountryRules(await response.json().catch(() => null)) : null;
}

/** La sonde de la capsule « Pas de connexion » (build 11, croquis 35, lib/connectivity.ts) : la même adresse, sans
 * compte, gratuite. Une réponse, quelle qu'elle soit, dit que le réseau et le serveur répondent. */
export async function probeServer(signal: AbortSignal): Promise<ProbeResult> {
  try {
    await fetch(`${apiUrl}/api/app/version`, { signal, headers: { ...appBuildHeaders(), "Accept-Language": acceptLanguage() } });
    return "answered";
  } catch {
    return "unreachable";
  }
}

/** `signal` : pour abandonner un essai resté sans réponse (lib/retry.ts). */
export async function fetchMyProfile(signal?: AbortSignal): Promise<Profile> {
  const response = await authorizedFetch("/api/me", signal ? { signal } : undefined);
  return response.json();
}

export async function updateMyProfile(payload: UpdateMeRequest): Promise<Profile> {
  const response = await authorizedFetch("/api/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return response.json();
}

export async function updateMyLocale(locale: AppLocale): Promise<void> {
  const payload: UpdateLocaleRequest = { locale };
  await authorizedFetch("/api/me/locale", { method: "PUT", body: JSON.stringify(payload) });
}

export async function uploadAvatar(imageUri: string): Promise<Profile> {
  const formData = new FormData();
  await appendImageFile(formData, "file", imageUri);

  const response = await authorizedFetch("/api/me/avatar", { method: "POST", body: formData });
  const profile: Profile = await response.json();
  track("photo_changed", { target: "avatar" });
  return profile;
}

/** « Supprimer ma photo » (lot « profil et icône des réglages ») : le fichier
 * est effacé du stockage, puis la photo retirée du profil. */
export async function deleteAvatar(): Promise<Profile> {
  const response = await authorizedFetch("/api/me/avatar", { method: "DELETE" });
  return response.json();
}

/** Temps 1 du Spotter — gratuit : crée la recherche, sans aucun appel
 * SerpApi. L'image analysée est celle que la personne envoie au lancement
 * (runSearch) : l'app ne joint aucun lien, et rien n'est demandé à TikTok ni
 * à Instagram. */
export async function prepareSearch(): Promise<ProductSearch> {
  const response = await authorizedFetch("/api/searches/prepare", {
    method: "POST",
    body: JSON.stringify({}),
  });
  const search: ProductSearch = await response.json();
  track("spot_started", { source: "photo", platform: search.sourcePlatform });
  return search;
}

/** La pièce écrite, repérée AVANT la recherche (lib/use-named-piece-zone.ts) : le même formulaire que le lancement ;
 * rend son cadre, ou null (pas reconnue avec certitude, éteint, sans accord, plafond). Aucune recherche n'est comptée. */
export async function locateNamedPiece(params: { crop: CropRect; imageUri: string; words: string }, signal: AbortSignal): Promise<CropRect | null> {
  const formData = new FormData();
  formData.append("crop", JSON.stringify(params.crop));
  formData.append("query", params.words);
  formData.append(NAMED_PIECE_AI.field, NAMED_PIECE_AI.value);
  await appendImageFile(formData, "file", params.imageUri);
  const response = await authorizedFetch(NAMED_PIECE_AI.locatePath, { method: "POST", body: formData, signal });
  const reply: Partial<NamedPieceReply> | null = await response.json();
  return foundCrop(reply?.crop);
}

/** Temps 2 du Spotter — 1 à 3 recherches par photo (la recherche visuelle,
 * puis, voie C, le complément ; la recherche par les mots compte dans les
 * mêmes 3) : lance l'identification sur la zone choisie. `imageUri` : la
 * capture ou la photo importée, seule image analysée (sans elle, le serveur
 * refuse le lancement). `signal` permet d'abandonner
 * la requête (bouton « Annuler »). Boutiques ensuite (2026-11-08) : la
 * réponse arrive dès la recherche visuelle ; quand le serveur annonce les
 * boutiques en attente, leur demande part aussitôt (lib/spot-shops.ts), et
 * l'écran Résultat la retrouve. Un serveur plus ancien ignore la demande :
 * tout arrive alors en une fois, comme avant. */
export async function runSearch(
  searchId: string,
  params: { crop: CropRect | null; imageUri: string | null; words?: string | null; zoneByAi?: boolean; shopWords?: boolean; pieceAi?: PieceAi; category?: LensCategory | null },
  signal?: AbortSignal
): Promise<ProductSearch> {
  // Mesure du parcours : l'attente part du lancement (image jointe comprise),
  // pour le compte qui lance. spot_completed ne part que sous ce compte, et
  // s'il avait donné son accord au lancement : jamais sous un autre compte
  // connecté entre-temps, même 40 s plus tard (boutiques ensuite).
  const startedAt = waitNow();
  const launchedBy = analyticsAccount();
  const sameAccount = () => launchedBy !== null && analyticsAccount() === launchedBy;
  searchLaunched();
  // Build 8 (l'attente, 1 bis) : l'envoi de la photo, suivi pendant l'attente (« Envoi de la photo… », puis « Photo
  // envoyée ✓ »). Sans photo jointe, rien n'est suivi : la ligne n'apparaît pas.
  const uploadSteps = beginUploadSteps();
  const formData = new FormData();
  if (params.crop) formData.append("crop", JSON.stringify(params.crop));
  if (params.imageUri) await appendImageFile(formData, "file", params.imageUri);
  // Mots d'une photo : le serveur s'en sert seulement pour trier les
  // propositions ; jamais envoyés à Google Lens, jamais enregistrés (petit lot 2).
  if (params.words) formData.append("query", params.words);
  // Précision par écrit avec l'IA (lot 7B) : demandée seulement quand le membre a écrit la pièce dans le champ et donné
  // son accord (lib/spot-draft.ts, pieceAiAllowed) ; le serveur vérifie encore ses interrupteurs, les mots et l'accord.
  // « shown » : la pièce déjà repérée et montrée au membre, `crop` est la sienne ; l'IA n'est pas rappelée.
  if (params.pieceAi && params.words) formData.append(NAMED_PIECE_AI.field, params.pieceAi === "shown" ? NAMED_PIECE_AI.shown : NAMED_PIECE_AI.value);
  // Build 9, recherche précise : une catégorie de la liste fermée seulement (lib/capture-category.ts, interrupteur
  // CAPTURE_CATEGORY_SENT), vérifiée encore ici ; le serveur ne la passe à Google Lens que si son propre interrupteur
  // est allumé. Jamais les mots d'iOS : ils n'arrivent pas jusqu'ici.
  const category = isLensCategory(params.category) ? params.category : null;
  if (category) formData.append(LENS_CATEGORY_FIELD, category);
  // Boutiques ensuite : les résultats d'abord, les autres boutiques juste après.
  formData.append("complement", COMPLEMENT_DEFERRED);

  // Ciblage : seulement des oui / non (statistiques : ni les mots, ni leur présence).
  // « Zone ajustée » : la personne a entouré la pièce — ni l'image entière, ni
  // l'ancienne zone par défaut (lots « premier essai » et « entourer la pièce ») ;
  // la zone trouvée par l'IA compte toujours, même si c'est l'image entière.
  // Recherche précise : oui / non seulement, jamais la catégorie.
  track("spot_launched", { zone_adjusted: params.zoneByAi === true || isAdjustedCrop(params.crop), image_imported: params.imageUri !== null, category_sent: category !== null });
  const response = await authorizedFetch(`/api/searches/${searchId}/run?${SPEAKS}`, { method: "POST", body: formData, signal }, params.imageUri ? uploadSteps : undefined);
  const search: ProductSearch = await response.json();
  const waitMs = waitSince(startedAt);
  if (search.complement?.pending) {
    // spot_completed attend l'issue des boutiques, pour la compter une fois.
    // Précision par écrit (lot 7A) : les mots tapés sous la photo accompagnent la demande des boutiques SEULEMENT
    // si le membre a vu la note qui l'annonce (shopWords, lib/spot-draft.ts : wordsShopAnnounced) ; le serveur ne
    // s'en sert que si son interrupteur est allumé et qu'aucune proposition ne nomme la pièce.
    const shopWords = params.shopWords === true ? params.words : null;
    void requestShops(search.id, (shopsSignal) => fetchShops(search.id, shopsSignal, shopWords)).then((outcome) => {
      if (!sameAccount()) return;
      const shops = outcome.kind === "added" ? outcome.search : null;
      trackSpotCompleted(search, shops, { waitMs, shopsWaitMs: waitSince(startedAt) });
      // Chronomètre du serveur : celui de la réponse des boutiques (la ligne entière), sinon celui du lancement
      // (boutiques jamais arrivées : refus, panne, délai de l'app dépassé).
      trackSearchChrono(shops?.chrono ?? search.chrono);
    });
  } else if (sameAccount()) {
    trackSpotCompleted(search, search, { waitMs, shopsWaitMs: waitMs });
    trackSearchChrono(search.chrono);
  }
  return search;
}

const isLensMatch = (match: ProductSearch["matches"][number]) => match.origin === undefined || match.origin === "lens";

/** spot_completed, une fois par lancement. Voie C (lot c) : results_count
 * reste celui de la recherche visuelle (réponse du lancement) ; le complément
 * a son issue et son nombre (jamais la requête). Boutiques ensuite : compté
 * quand l'issue des boutiques est connue (`final`) ; « unknown » quand l'app
 * ne l'a pas reçue (réseau, délai, refus). Mesure du parcours : les deux
 * attentes depuis le lancement ; celle des boutiques seulement quand leur
 * issue est connue. */
function trackSpotCompleted(launched: ProductSearch, final: ProductSearch | null, waits: { waitMs: number; shopsWaitMs: number }): void {
  track("spot_completed", {
    outcome: launched.status === "failed" ? "failed" : launched.matches.length > 0 ? "results" : "none",
    results_count: launched.matches.filter(isLensMatch).length,
    complement: final ? (final.complement?.status ?? "none") : "unknown",
    complement_count: final ? final.matches.filter((match) => !isLensMatch(match)).length : 0,
    wait_ms: waits.waitMs,
    ...(final ? { shops_wait_ms: waits.shopsWaitMs } : {}),
  });
}

/** search_chrono (build 9, lot « chrono dans les statistiques »), une fois par lancement, au même moment que
 * spot_completed : le chronomètre rendu par le serveur (SearchChronoReply), pour lire les médianes de chaque étape
 * dans les statistiques plutôt que dans le journal du serveur. Chaque étape sous son nom en minuscules (prepareMs :
 * prepare_ms), et quatre issues ; le catalogue fermé arrondit et borne les durées, et retire tout le reste. Rien
 * sans chronomètre (serveur d'avant). */
function trackSearchChrono(chrono: SearchChronoReply | undefined): void {
  if (!chrono) return;
  const props: Record<string, string | number | null> = { lens_from: chrono.lensFrom, lens: chrono.lens, shops_mode: chrono.shopsMode, shops: chrono.shops };
  for (const step of SEARCH_CHRONO_STEPS) props[step.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)] = chrono[step];
  track("search_chrono", props);
}

/** Boutiques ensuite (2026-11-08) : « Cette pièce dans d'autres boutiques »
 * pour une recherche lancée avec « complement: deferred », dont les
 * résultats sont déjà affichés. Le serveur ne fait l'étape payante qu'une
 * fois par recherche et renvoie la recherche entière, avec son complément
 * (et la requête de l'IA, seulement dans cette réponse). */
export async function fetchShops(searchId: string, signal?: AbortSignal, words?: string | null): Promise<ProductSearch> {
  // Précision par écrit (lot 7A) : un corps seulement si des mots ont été tapés (sinon, la demande d'avant, sans corps).
  const trimmed = words?.trim();
  const body: SearchComplementRequest | null = trimmed ? { words: trimmed } : null;
  const response = await authorizedFetch(`/api/searches/${searchId}/complement`, { method: "POST", signal, ...(body ? { body: JSON.stringify(body) } : {}) });
  return response.json();
}

/** Voie B (lot c) — « Que cherchez-vous ? » sous un résultat : 1 recherche
 * avec les mots de la personne, une seule fois par recherche et dans les 3
 * de la photo. Les mots partent vers la recherche en ligne ; le serveur ne
 * les enregistre pas, les statistiques n'en disent rien. Renvoie la recherche
 * entière, avec les propositions ajoutées (origine « words »). `signal` :
 * bouton « Annuler ». */
export async function runTextSearch(searchId: string, words: string, signal?: AbortSignal): Promise<ProductSearch> {
  // Mesure du parcours : l'attente, du départ de la recherche à son issue.
  const startedAt = waitNow();
  searchLaunched();
  const payload: RunTextSearchRequest = { words };
  track("text_search_launched");
  try {
    const response = await authorizedFetch(`/api/searches/${searchId}/text?${SPEAKS}`, { method: "POST", body: JSON.stringify(payload), signal });
    const search: ProductSearch = await response.json();
    track("text_search_completed", {
      outcome: search.complement?.textStatus ?? "failed",
      results_count: search.matches.filter((match) => match.origin === "words").length,
      wait_ms: waitSince(startedAt),
    });
    return search;
  } catch (error) {
    // Seule une panne (réseau ou serveur) est comptée « failed ». « Annuler »,
    // ou un refus avant toute recherche (mots refusés, plafond ou trop de
    // recherches d'un coup, fonction coupée, recherche non admissible ou déjà
    // lancée) : pas d'issue à compter, comme au lancement.
    if (!signal?.aborted && textSearchFailure(error).kind === "technical") track("text_search_completed", { outcome: "failed", results_count: 0, wait_ms: waitSince(startedAt) });
    throw error;
  }
}

/** Joint une photo locale à un envoi (site et iPhone, voir image-file.ts).
 * Sans extension reconnue, le nom suit le type réel du fichier. */
async function appendImageFile(formData: FormData, fieldName: string, imageUri: string): Promise<void> {
  const file = await imageFileFromUri(imageUri);
  // Image gardée en mémoire (« data: », moment d'une vidéo trouvé à partir de son lien) : aucun nom de fichier à reprendre.
  const filename = isDataUri(imageUri) ? "" : (imageUri.split("/").pop()?.split("?")[0] ?? "");
  formData.append(fieldName, file, /\.\w+$/.test(filename) ? filename : `photo.${file.type === "image/png" ? "png" : "jpg"}`);
}

/** `signal` : relecture abandonnée avec la recherche par les mots (voie B). */
export async function fetchSearch(searchId: string, signal?: AbortSignal): Promise<ProductSearch> {
  const response = await authorizedFetch(`/api/searches/${searchId}`, signal ? { signal } : undefined);
  return response.json();
}

/** `before` et `q` (lot « historique ») : facultatifs, voir lib/recent-searches.ts. */
export async function listRecentSearches(limit?: number, options: { before?: string | null; q?: string | null } = {}): Promise<ProductSearch[]> {
  const response = await authorizedFetch(recentSearchesPath({ limit, ...options }));
  return response.json();
}

export async function trackProductMatchClick(
  matchId: string,
  context: MerchantLinkContext
): Promise<ProductMatchClickResponse> {
  const response = await authorizedFetch(`/api/product-matches/${matchId}/click`, {
    method: "POST",
    body: JSON.stringify({ context }),
    // Ce suivi est envoyé en arrière-plan, jamais attendu avant d'ouvrir le
    // lien marchand (voir merchant-links.ts) — keepalive laisse la requête
    // se terminer même si l'onglet/la page d'origine se ferme juste après.
    keepalive: true,
  });
  return response.json();
}

/** Galerie d'une pièce (retours du build 4, lot 9b) : les autres photos d'un
 * résultat de SA recherche, lues par le serveur sur la page publique de la
 * boutique (route du lot « galerie serveur », interrupteur
 * MERCHANT_GALLERY_ENABLED : éteint, elle répond une liste vide). Gratuit :
 * aucun crédit de recherche, aucune IA. Réponse revérifiée ici
 * (lib/piece-gallery.ts). null : pas de réponse utilisable (404 d'un serveur
 * plus ancien, 400, 401, panne, réponse illisible) — l'écran n'affiche alors
 * aucune galerie, en silence, et rien n'est gardé en mémoire. */
export async function fetchProductMatchPhotos(matchId: string): Promise<string[] | null> {
  try {
    const response = await authorizedFetch(`/api/product-matches/${encodeURIComponent(matchId)}/photos`);
    const body: unknown = await response.json().catch(() => null);
    if (!body || typeof body !== "object" || !Array.isArray((body as { photos?: unknown }).photos)) return null;
    return readPhotosResponse(body);
  } catch {
    return null;
  }
}

/** Retours du build 5 : la même route que fetchProductMatchPhotos, réponse entière (photos, et, interrupteur
 * MERCHANT_PAGE_FACTS_ENABLED du serveur allumé, prix lu et image principale vérifiée : lib/piece-gallery.ts,
 * readPhotoFacts). null : pas de réponse utilisable, comme fetchProductMatchPhotos. */
export async function fetchProductMatchPhotoFacts(matchId: string): Promise<PhotoFacts | null> {
  try {
    const response = await authorizedFetch(`/api/product-matches/${encodeURIComponent(matchId)}/photos`);
    const body: unknown = await response.json().catch(() => null);
    if (!body || typeof body !== "object" || !Array.isArray((body as { photos?: unknown }).photos)) return null;
    return readPhotoFacts(body);
  } catch {
    return null;
  }
}

/** Retours du build 5 : le prix lu par notre serveur sur la page de la boutique d'une carte affichée SANS prix
 * (GET /api/product-matches/:id/offer, interrupteur MERCHANT_PAGE_FACTS_ENABLED). Demandée seulement quand la recherche
 * porte `shopOffers` (lib/shop-offer.ts). Gratuit : aucun crédit de recherche, aucune IA. null pour tout le reste
 * (`offer: null`, 404 d'un serveur plus ancien, panne, réponse illisible) — en silence. */
export async function fetchProductMatchOffer(matchId: string): Promise<ShopOffer | null> {
  try {
    const response = await authorizedFetch(`/api/product-matches/${encodeURIComponent(matchId)}/offer`);
    if (!response.ok) return null;
    const body: unknown = await response.json().catch(() => null);
    return body && typeof body === "object" ? readShopOffer((body as { offer?: unknown }).offer) : null;
  } catch {
    return null;
  }
}

/** Lot limites annoncées : le compteur des recherches, lu sans rien réserver
 * (gratuit, aucune recherche lancée) ; null si la réponse est illisible. */
export async function fetchSearchCapacity(): Promise<SearchCapacityStatus | null> {
  const response = await authorizedFetch(`/api/searches/capacity?${SPEAKS}`);
  // Avec la part du mois quand le serveur l'envoie (lot quotas, 0053).
  return parseSearchCapacity(await response.json());
}

export async function fetchVault(cursor?: string): Promise<VaultPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await authorizedFetch(`/api/vault${query}`);
  return response.json();
}

export async function fetchVaultItem(id: string): Promise<VaultItemDetail> {
  const response = await authorizedFetch(`/api/vault/${id}`);
  return response.json();
}

/** « Je l'ai achetée » (résultat ou envie). Proposition déjà dans le Vault :
 * le serveur renvoie la pièce déjà là (`alreadyInVault`), rien n'est créé. La catégorie : le serveur la choisit d'après la
 * pièce (30 décembre 2026) ; elle se change sur la fiche. */
export async function addVaultItemFromMatch(params: {
  title: string;
  imageUrl: string;
  productMatchId: string;
}): Promise<CreateVaultItemResponse> {
  const formData = new FormData();
  formData.append("title", params.title);
  formData.append("imageUrl", params.imageUrl);
  formData.append("productMatchId", params.productMatchId);

  const response = await authorizedFetch("/api/vault", { method: "POST", body: formData });
  const item: CreateVaultItemResponse = await response.json();
  if (item.alreadyInVault !== true) track("vault_item_added", { source: "spotter", category: item.category });
  return item;
}

export async function addVaultItemFromPhoto(params: {
  title: string;
  category: VaultCategory;
  imageUri: string;
}): Promise<VaultItem> {
  const formData = new FormData();
  formData.append("title", params.title);
  formData.append("category", params.category);
  await appendImageFile(formData, "file", params.imageUri);

  const response = await authorizedFetch("/api/vault", { method: "POST", body: formData });
  const item: VaultItem = await response.json();
  track("vault_item_added", { source: "photo", category: params.category });
  return item;
}

export async function updateVaultItem(id: string, payload: UpdateVaultItemRequest): Promise<VaultItem> {
  const response = await authorizedFetch(`/api/vault/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return response.json();
}

/** « Changer la photo » d'une pièce du Vault (photo prise ou importée). */
export async function changeVaultItemPhoto(id: string, imageUri: string): Promise<VaultItem> {
  const formData = new FormData();
  await appendImageFile(formData, "file", imageUri);
  const response = await authorizedFetch(`/api/vault/${id}/photo`, { method: "POST", body: formData });
  const item: VaultItem = await response.json();
  track("photo_changed", { target: "vault" });
  return item;
}

export async function deleteVaultItem(id: string): Promise<void> {
  await authorizedFetch(`/api/vault/${id}`, { method: "DELETE" });
}

export async function fetchWishlist(cursor?: string): Promise<WishlistPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await authorizedFetch(`/api/wishlist${query}`);
  return response.json();
}

export async function addWishlistItem(payload: CreateWishlistItemRequest): Promise<WishlistItem> {
  const response = await authorizedFetch("/api/wishlist", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const item: WishlistItem = await response.json();
  track("wishlist_item_added", { context: "result" });
  noteWishAdded(item.id);
  return item;
}

export async function searchUsers(query: string): Promise<PublicProfile[]> {
  const response = await authorizedFetch(`/api/users/search?q=${encodeURIComponent(query)}`);
  return response.json();
}

/** S'abonner. Compte public : abonné(e) tout de suite. Compte privé (lot
 * « vie sociale ») : une demande est envoyée (« requested »), et rien n'est
 * compté comme un abonnement. Un serveur d'avant ce lot répond sans corps :
 * abonné(e). */
export async function followUser(userId: string, context: "search" | "profile" | "list" | "suggestion"): Promise<FollowResponse["state"]> {
  const response = await authorizedFetch(`/api/follows/${userId}?${CLIENT_LEVEL_QUERY}`, { method: "POST" });
  const state = response.status === 204 ? "following" : parseFollowResponse(await response.json().catch(() => null));
  if (state === "following") track("follow_added", { context });
  return state;
}

/** PUT /api/me/private-account : compte privé ou public. */
export async function updatePrivateAccount(isPrivate: boolean): Promise<void> {
  const payload: UpdatePrivateAccountRequest = { isPrivate };
  await authorizedFetch("/api/me/private-account", { method: "PUT", body: JSON.stringify(payload) });
}

/** Demandes d'abonnement reçues, les plus récentes d'abord. */
export async function fetchFollowRequests(cursor?: string): Promise<MemberPage> {
  const response = await authorizedFetch(`/api/follow-requests${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

export async function acceptFollowRequest(userId: string): Promise<void> {
  await authorizedFetch(`/api/follow-requests/${userId}/accept`, { method: "POST" });
}

/** Refuser : la personne n'est pas prévenue. */
export async function declineFollowRequest(userId: string): Promise<void> {
  await authorizedFetch(`/api/follow-requests/${userId}`, { method: "DELETE" });
}

export async function unfollowUser(userId: string): Promise<void> {
  await authorizedFetch(`/api/follows/${userId}`, { method: "DELETE" });
}

/** Les abonnés d'un membre, les plus récents d'abord (lot « vie sociale »).
 * Le serveur décide seul de qui y figure : une page peut être vide alors
 * qu'il en reste. 403 « private_account » : compte privé, pas abonné(e). */
export async function fetchFollowers(userId: string, cursor?: string): Promise<MemberPage> {
  const response = await authorizedFetch(`/api/users/${userId}/followers${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Les comptes qu'un membre suit, les plus récents d'abord. */
export async function fetchFollowing(userId: string, cursor?: string): Promise<MemberPage> {
  const response = await authorizedFetch(`/api/users/${userId}/following${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Retirer un de ses abonnés : la personne n'est pas prévenue. */
export async function removeFollower(userId: string): Promise<void> {
  await authorizedFetch(`/api/followers/${userId}`, { method: "DELETE" });
}

/** L'adresse d'une publication ou d'une page de publications, avec le niveau de vocabulaire de l'app : sans lui, le serveur
 * retient l'image d'un essai publié, que cette app ne saurait pas dire « générée par IA ». */
function withClientLevel(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${CLIENT_LEVEL_QUERY}`;
}

/** Une page de publications. Un « j'aime » ou un avis répondu pendant cette lecture y garde sa réponse (lib/post-like.ts,
 * lib/post-vote.ts). */
async function readPostsPage<P extends { posts: Post[]; pinned?: Post[] }>(path: string): Promise<P> {
  const askedAt = nextMoment();
  const response = await authorizedFetch(withClientLevel(path));
  const page: P = await response.json();
  const fresh = (posts: Post[]) => withVoteAnswers(withLikeAnswers(posts, askedAt), askedAt);
  return { ...page, posts: fresh(page.posts), ...(page.pinned ? { pinned: fresh(page.pinned) } : {}) };
}

export async function fetchFeed(cursor?: string): Promise<FeedPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return readPostsPage<FeedPage>(`/api/feed${query}`);
}

/** Fil « Pour vous » (lot « découverte ») : la page à cette position (0, 15,
 * 30 ou 45). Une page peut être plus courte, ou vide, alors qu'il en reste :
 * seul `nextOffset` dit s'il y a une suite. 404 : serveur d'avant ce lot
 * (l'app cache alors « Pour vous »). */
export async function fetchForYou(offset = 0): Promise<ForYouPage> {
  return readPostsPage<ForYouPage>(`/api/feed/for-you${offset > 0 ? `?offset=${offset}` : ""}`);
}

/** Comptes à découvrir (10 au plus). 404 : serveur d'avant ce lot. */
export async function fetchSuggestions(): Promise<SuggestionsResponse> {
  const response = await authorizedFetch("/api/users/suggestions");
  return response.json();
}

export async function fetchMyLifestylePosts(): Promise<Post[]> {
  const askedAt = nextMoment();
  const response = await authorizedFetch(withClientLevel("/api/posts/mine"));
  return withVoteAnswers(withLikeAnswers<Post>(await response.json(), askedAt), askedAt);
}

export async function fetchPost(id: string): Promise<Post> {
  const askedAt = nextMoment();
  const response = await authorizedFetch(withClientLevel(`/api/posts/${id}`));
  return withVoteAnswers(withLikeAnswers<Post>([await response.json()], askedAt), askedAt)[0]!;
}

export async function updatePostPrivacy(id: string, privacy: PrivacyLevel): Promise<Post> {
  const response = await authorizedFetch(withClientLevel(`/api/posts/${id}`), { method: "PATCH", body: JSON.stringify({ privacy }) });
  const post: Post = await response.json();
  track("post_visibility_changed", { visibility: post.privacy });
  return post;
}

/** Épingler sa photo en haut de son profil, ou retirer l'épingle (migration
 * 0049). Un refus arrive en ApiError avec la phrase du serveur (3 au plus,
 * photos seulement). */
export async function updatePostPin(id: string, pinned: boolean): Promise<PinPostResponse> {
  const body: PinPostRequest = { pinned };
  const response = await authorizedFetch(`/api/posts/${encodeURIComponent(id)}/pin`, { method: "PUT", body: JSON.stringify(body) });
  return response.json();
}

export async function deletePost(id: string): Promise<void> {
  await authorizedFetch(`/api/posts/${id}`, { method: "DELETE" });
}

// « v=2 » (lot « vie sociale ») : cette app sait afficher un fil — les
// commentaires d'origine, puis leurs réponses chargées à part. Sans ce
// paramètre (ou sans la migration 0046), le serveur rend la liste à plat.
export async function fetchComments(postId: string, cursor?: string): Promise<CommentsPage> {
  const query = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
  const response = await authorizedFetch(`/api/posts/${postId}/comments?${CLIENT_LEVEL_QUERY}${query}`);
  return response.json();
}

/** Réponses d'un commentaire, les plus anciennes d'abord. */
export async function fetchReplies(commentId: string, cursor?: string): Promise<CommentsPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await authorizedFetch(`/api/comments/${commentId}/replies${query}`);
  return response.json();
}

/** `parentId` : le commentaire auquel on répond. */
export async function createComment(postId: string, body: string, parentId?: string): Promise<PostComment> {
  const payload: CreateCommentRequest = parentId ? { body, parentId } : { body };
  const response = await authorizedFetch(`/api/posts/${postId}/comments`, { method: "POST", body: JSON.stringify(payload) });
  const comment: PostComment = await response.json();
  track("comment_posted");
  return comment;
}

export async function deleteComment(commentId: string): Promise<void> {
  await authorizedFetch(`/api/comments/${commentId}`, { method: "DELETE" });
}

/** Aimer (ou ne plus aimer) un commentaire : l'app dit l'état voulu. */
export async function likeComment(commentId: string, liked: boolean): Promise<LikeCommentResponse> {
  const payload: LikeCommentRequest = { liked };
  const response = await authorizedFetch(`/api/comments/${commentId}/like`, { method: "PUT", body: JSON.stringify(payload) });
  return response.json();
}

/** Retirer sa propre mention d'un commentaire (le texte reste, sans lien). */
export async function removeMyMention(commentId: string): Promise<void> {
  await authorizedFetch(`/api/comments/${commentId}/mentions/me`, { method: "DELETE" });
}

/** Réglage « Proposer mon compte aux autres membres » (migration 0050). */
export async function updateDiscoverable(discoverable: boolean): Promise<void> {
  const payload: UpdateDiscoverableRequest = { discoverable };
  await authorizedFetch("/api/me/discoverable", { method: "PUT", body: JSON.stringify(payload) });
}

/** Réglages « Montrer mes Envies / mon Vault à mes amis » (migration 0058). */
export async function updateFriendShelves(payload: UpdateFriendShelvesRequest): Promise<void> {
  await authorizedFetch("/api/me/friend-shelves", { method: "PUT", body: JSON.stringify(payload) });
}

/** Les Envies d'un ami, s'il les montre à ses amis (page vide sinon). */
export async function fetchUserWishlist(userId: string, cursor?: string | null): Promise<FriendWishPage> {
  const response = await authorizedFetch(`/api/users/${encodeURIComponent(userId)}/wishlist${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Le Vault d'un ami, s'il le montre à ses amis (page vide sinon). */
export async function fetchUserVault(userId: string, cursor?: string | null): Promise<FriendVaultPage> {
  const response = await authorizedFetch(`/api/users/${encodeURIComponent(userId)}/vault${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Réglage « Qui peut me mentionner ». */
export async function updateMentionsFrom(mentionsFrom: MentionsFrom): Promise<void> {
  const payload: UpdateMentionsFromRequest = { mentionsFrom };
  await authorizedFetch("/api/me/mentions-from", { method: "PUT", body: JSON.stringify(payload) });
}

export async function fetchUserProfile(userId: string): Promise<UserProfile> {
  const response = await authorizedFetch(`/api/users/${userId}`);
  return response.json();
}

/** La première page porte aussi ses épinglées (`pinned`, migration 0049). */
export async function fetchUserPosts(userId: string, cursor?: string): Promise<UserPostsPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return readPostsPage<UserPostsPage>(`/api/users/${userId}/posts${query}`);
}

export async function fetchWishlistItem(id: string): Promise<WishlistItemDetail> {
  const response = await authorizedFetch(`/api/wishlist/${id}`);
  return response.json();
}

// ---- Partage d'une envie (lot 5, 5.C) : toujours un geste volontaire ----

/** Republier une envie sur son profil (publication « envie »). */
export async function republishWish(id: string, privacy: PrivacyLevel): Promise<Post> {
  const response = await authorizedFetch(`/api/wishlist/${id}/republish`, { method: "POST", body: JSON.stringify({ privacy }) });
  const post: Post = await response.json();
  track("wish_republished", { visibility: post.privacy });
  return post;
}

/** Envoyer une envie à une personne sur Spotto. */
export async function sendPiece(wishId: string, recipientId: string): Promise<void> {
  await authorizedFetch(`/api/wishlist/${wishId}/send`, { method: "POST", body: JSON.stringify({ recipientId }) });
  track("piece_sent");
}

/** Pièces reçues, des plus récentes aux plus anciennes. */
export async function fetchReceivedPieces(cursor?: string | null): Promise<ReceivedPiecesPage> {
  const response = await authorizedFetch(`/api/pieces/received${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

export async function removeReceivedPiece(id: string): Promise<void> {
  await authorizedFetch(`/api/pieces/received/${id}`, { method: "DELETE" });
  track("received_piece_removed");
}

/** Réglage « Qui peut m'envoyer des pièces ». */
export async function updatePieceSendsFrom(pieceSendsFrom: PieceSendsFrom): Promise<void> {
  await authorizedFetch("/api/me/piece-sends-from", { method: "PUT", body: JSON.stringify({ pieceSendsFrom }) });
  track("piece_sends_setting_changed", { value: pieceSendsFrom });
}

// ---- Disponibilités (messagerie, collections, alertes prix et stock) ----
// Chaque demande de disponibilité passe par ce suivi (lib/status-loading.ts) :
// `ensureStatuses` sait ainsi ce qui a déjà une réponse ou une demande en cours.
// Changement de compte ou déconnexion : ce qui est gardé en mémoire redevient
// « indisponible », rien du compte précédent n'est montré au suivant.
const statuses = createStatusLoader({ messages: loadMessagesStatus, collections: loadCollectionsStatus, alerts: loadWishAlertsStatus, posts: loadPostExtrasStatus }, () => {
  setMessagesStatus({ enabled: false, unreadCount: 0, push: false });
  setCollectionsStatus({ enabled: false, reportable: false });
  setWishAlertsStatus(ALERTS_UNAVAILABLE);
  setPostExtrasStatus(POST_EXTRAS_UNAVAILABLE);
});

/** S'assure que les disponibilités ont été demandées pour ce compte, quel que
 * soit l'écran ouvert en premier (un profil ouvert par son adresse n'a pas de
 * barre d'onglets) : rien n'est redemandé si la réponse est connue ou en
 * route, rien sans compte connecté. Appelée par la mise en page commune aux
 * écrans connectés (lib/use-statuses-loaded.ts). */
export function ensureStatuses(userId: string | null | undefined): Promise<void> {
  return statuses.ensure(userId);
}

// ---- Plusieurs photos, identifier des personnes (migration 0047) ----

/** La base sait-elle garder plusieurs photos et des identifications ? Un
 * serveur sans elles (ou en erreur) vaut « non » : l'app garde une seule
 * photo et cache « Identifier des personnes ». L'état est partagé avec les
 * écrans abonnés (lib/post-extras.ts). */
async function loadPostExtrasStatus(): Promise<PostExtrasStatus> {
  let status: PostExtrasStatus;
  try {
    const response = await authorizedFetch("/api/posts/status");
    status = readPostExtrasStatus(await response.json().catch(() => null));
  } catch (e) {
    // Hors ligne : l'état connu reste affiché.
    if (isNetworkError(e)) throw e;
    status = readPostExtrasStatus(null);
  }
  setPostExtrasStatus(status);
  return status;
}

// ---- Messages privés (lot messages) ----

/** Disponibilité de la messagerie et conversations non lues. Un serveur sans
 * la messagerie (ou en erreur) vaut « indisponible » : l'entrée est cachée.
 * L'état est partagé avec les écrans abonnés (lib/conversations.ts). */
export function fetchMessagesStatus(): Promise<MessagesStatus> {
  return statuses.request("messages");
}

async function loadMessagesStatus(): Promise<MessagesStatus> {
  let status: MessagesStatus;
  try {
    const response = await authorizedFetch("/api/messages/status");
    const body: unknown = await response.json().catch(() => null);
    status = readMessagesStatus(body);
    // Croquis 53 (validé par le fondateur le 16 décembre 2026) : l'onglet Messages suit la dernière réponse claire du
    // serveur, gardée sur le téléphone (lib/messages-tab.ts) ; une erreur ne la change pas.
    messagesTab.note(body);
  } catch (e) {
    // Hors ligne : l'état connu reste affiché.
    if (isNetworkError(e)) throw e;
    status = readMessagesStatus(null);
  }
  setMessagesStatus(status);
  return status;
}

/** Lot « messages, plus de confort » : cette app comprend les messages
 * aimés, cités, supprimés et les publications envoyées. Le serveur ne les
 * envoie qu'à une app qui le dit ; un serveur plus ancien ignore ce paramètre.
 * Lot quotas (0053) : aussi la part du mois, sur les lancements (photo, vos
 * mots, vidéo, lien) et le compteur ; sans lui, le serveur la dit dans
 * l'ancien vocabulaire (plafond du mois, reprise le 1er). */
const SPEAKS = `v=${CLIENT_LEVEL}`;

export async function fetchConversations(cursor?: string | null): Promise<ConversationsPage> {
  const response = await authorizedFetch(`/api/conversations?${SPEAKS}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Une conversation : les derniers messages, ou seulement les nouveaux
 * depuis `after` (relecture), ou les plus anciens avant `before`.
 * `changedSince` (la date `syncedAt` de la lecture précédente) : le serveur
 * renvoie aussi les messages aimés ou supprimés depuis. */
export async function fetchConversation(
  id: string,
  options: { after?: string | null; before?: string | null; changedSince?: string | null } = {}
): Promise<ConversationThread> {
  const page = options.after ? `&after=${encodeURIComponent(options.after)}` : options.before ? `&before=${encodeURIComponent(options.before)}` : "";
  const changed = options.changedSince ? `&changedSince=${encodeURIComponent(options.changedSince)}` : "";
  const response = await authorizedFetch(`/api/conversations/${encodeURIComponent(id)}?${SPEAKS}${page}${changed}`);
  return response.json();
}

/** Lot « pièces échangées » : les pièces envoyées dans une conversation, de la plus récente à la plus ancienne ; `from` :
 * seulement les siennes, ou celles de l'autre membre ; `before` : la suite. */
export async function fetchExchangedPieces(conversationId: string, options: { from?: "me" | "them"; before?: string | null } = {}): Promise<ExchangedPiecesPage> {
  const from = options.from ? `&from=${options.from}` : "";
  const before = options.before ? `&before=${encodeURIComponent(options.before)}` : "";
  const response = await authorizedFetch(`/api/conversations/${encodeURIComponent(conversationId)}/pieces?${SPEAKS}${from}${before}`);
  return response.json();
}

/** La conversation avec une personne (bouton « Message » d'un profil). */
export async function fetchConversationWith(userId: string): Promise<ConversationThread> {
  const response = await authorizedFetch(`/api/conversations/with/${encodeURIComponent(userId)}?${SPEAKS}`);
  return response.json();
}

export async function sendMessage(payload: SendMessageRequest): Promise<SendMessageResponse> {
  const response = await authorizedFetch(`/api/messages?${SPEAKS}`, { method: "POST", body: JSON.stringify(payload) });
  return response.json();
}

/** « Avis » (essayage, migration 0064) : l'image d'un essai, dans une conversation. Les octets reçus du serveur partent
 * tels quels : il n'accepte que l'image exacte d'un essai du membre, et connaît lui-même la pièce essayée. */
export async function sendTryonMessage({ recipientId, image, text }: { recipientId: string; image: string; text: string }): Promise<SendMessageResponse> {
  const form = new FormData();
  form.append("recipientId", recipientId);
  form.append("text", text);
  await appendImageFile(form, "image", image);
  const response = await authorizedFetch(`/api/messages/tryon?${SPEAKS}`, { method: "POST", body: form });
  return response.json();
}

/** L'image d'un essai envoyé, lue avec la connexion du membre (jamais une adresse publique) : une « data: », gardée en
 * mémoire seulement. `moderation` : la même, d'un message signalé, pour un administrateur. */
export async function fetchTryonMessageImage(messageId: string, moderation = false): Promise<string> {
  const id = encodeURIComponent(messageId);
  const response = await authorizedFetch(moderation ? `/api/admin/moderation/messages/${id}/tryon-image` : `/api/messages/${id}/tryon-image`, { cache: "no-store" });
  return `data:image/jpeg;base64,${encodeBase64(new Uint8Array(await response.arrayBuffer()))}`;
}

/** Aimer un message, ou ne plus l'aimer : le serveur renvoie le message tel qu'il est maintenant.
 * Lot réactions (migration 0060, build 11) : `kind` choisit la réaction, qui
 * remplace la vôtre ; sans lui (serveur sans 0060), un cœur, comme avant. L'une
 * des six, ou un autre émoji de la grille du « + » (migration 0061).
 * `liked: false` retire votre réaction, quelle qu'elle soit (rien d'autre n'est
 * envoyé). L'app dit qu'elle comprend `reactions` (v=2), comme ses lectures. */
export async function setMessageReaction(messageId: string, liked: boolean, kind?: MessageReaction): Promise<ChatMessage> {
  const payload: MessageReactionRequest = liked && kind ? { liked, kind } : { liked };
  const response = await authorizedFetch(`/api/messages/${encodeURIComponent(messageId)}/reaction?${SPEAKS}`, { method: "PUT", body: JSON.stringify(payload) });
  return ((await response.json()) as MessageReactionResponse).message;
}

/** Supprimer un de ses messages, pour les deux membres. */
export async function deleteMessage(messageId: string): Promise<void> {
  await authorizedFetch(`/api/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
}

export async function markConversationRead(id: string): Promise<void> {
  await authorizedFetch(`/api/conversations/${encodeURIComponent(id)}/read`, { method: "POST" });
}

export async function acceptInvitation(id: string): Promise<void> {
  await authorizedFetch(`/api/conversations/${encodeURIComponent(id)}/accept`, { method: "POST" });
}

export async function declineInvitation(id: string): Promise<void> {
  await authorizedFetch(`/api/conversations/${encodeURIComponent(id)}/decline`, { method: "POST" });
}

/** Réglage « Qui peut m'écrire ». */
export async function updateMessagesFrom(messagesFrom: MessagesFrom): Promise<void> {
  await authorizedFetch("/api/me/messages-from", { method: "PUT", body: JSON.stringify({ messagesFrom }) });
}

/** Réglage « Confirmations de lecture » (lot « messages vus »). */
export async function updateReadReceipts(readReceipts: boolean): Promise<void> {
  const payload: UpdateReadReceiptsRequest = { readReceipts };
  await authorizedFetch("/api/me/read-receipts", { method: "PUT", body: JSON.stringify(payload) });
}

// ---- Notifications des nouveaux messages sur le téléphone (lot notifications) ----
// Appelées seulement par lib/push.ts (app iPhone), jamais par le site.

/** Enregistre (ou rafraîchit) cet appareil pour les notifications.
 * Lot alertes prix : `messages` et `alerts` disent ce qu'il reçoit (messages
 * coupés, alertes acceptées : gardé pour les seules alertes). Lot
 * « découverte » : `activity`, chacune des quatre sortes d'activité (un
 * serveur sans la migration 0051 les ignore). */
export async function registerPushToken(token: string, platform: PushPlatform, messages: boolean, alerts: boolean, activity: Record<ActivityPushKind, boolean>): Promise<void> {
  const payload: RegisterPushTokenRequest = { token, platform, messages, alerts, ...activity };
  await authorizedFetch("/api/me/push-token", { method: "PUT", body: JSON.stringify(payload) });
}

/** Oublie cet appareil (notifications coupées, déconnexion). `signal` : la
 * déconnexion n'attend jamais longtemps. */
export async function deletePushToken(token: string, signal?: AbortSignal): Promise<void> {
  const payload: DeletePushTokenRequest = { token };
  await authorizedFetch("/api/me/push-token", { method: "DELETE", body: JSON.stringify(payload), ...(signal ? { signal } : {}) });
}

/** Oublie cet appareil SANS session (lot « durcissement des alertes ») :
 * après une déconnexion forcée, ou quand l'oubli normal a échoué. Le serveur
 * répond 204 que le jeton ait été enregistré ou non ; toute autre réponse
 * (hors réseau, limite, panne) est une erreur : l'oubli reste en attente. */
export async function forgetPushTokenWithoutSession(token: string, signal?: AbortSignal): Promise<void> {
  const payload: DeletePushTokenRequest = { token };
  const response = await fetch(`${apiUrl}/api/push-token/forget`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...appBuildHeaders(), "Accept-Language": acceptLanguage() },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new ApiError(response.status, { error: "push_forget_failed", message: t.common.unknownServerError });
}

// ---- Alertes prix et stock (lot 2, migration 0036) ----
// Sans 0036 sur le serveur, GET /api/alerts/status dit « indisponible » et
// les autres routes répondent 404 « alerts_unavailable » : l'état partagé
// (lib/wish-alerts.ts) passe alors à « indisponible » et tout est caché.

/** Les alertes sont-elles disponibles, l'interrupteur allumé, les
 * notifications possibles ? Un serveur sans elles (ou en erreur) vaut
 * « indisponible ». L'état est partagé avec les écrans abonnés. */
export function fetchWishAlertsStatus(): Promise<WishAlertsStatus> {
  return statuses.request("alerts");
}

async function loadWishAlertsStatus(): Promise<WishAlertsStatus> {
  let status: WishAlertsStatus;
  try {
    const response = await authorizedFetch("/api/alerts/status");
    status = readWishAlertsStatus(await response.json().catch(() => null));
  } catch (e) {
    // Hors ligne : l'état connu reste affiché.
    if (isNetworkError(e)) throw e;
    status = readWishAlertsStatus(null);
  }
  setWishAlertsStatus(status);
  return status;
}

/** Une route des alertes a répondu « indisponibles » : tout est caché. */
function forgetAlertsOn(e: unknown): never {
  if (isAlertsUnavailable(e)) setWishAlertsStatus(ALERTS_UNAVAILABLE);
  throw e;
}

/** Les réglages des alertes : « Alertes prix et stock » (un booléen, comme
 * avant) ou « Aider les autres membres » (0041). */
export async function updateWishAlertsSettings(choice: boolean | UpdateWishAlertsSettingsRequest): Promise<WishAlertsStatus> {
  const payload: UpdateWishAlertsSettingsRequest = typeof choice === "boolean" ? { enabled: choice } : choice;
  try {
    const response = await authorizedFetch("/api/alerts/settings", { method: "PUT", body: JSON.stringify(payload) });
    const status = readWishAlertsStatus(await response.json().catch(() => null));
    setWishAlertsStatus(status);
    return status;
  } catch (e) {
    return forgetAlertsOn(e);
  }
}

/** Les cloches de vos envies suivies (liste des Envies, collections). Une
 * envie absente n'a pas encore d'état : pas de cloche dans la liste. */
export async function fetchWishAlertStates(): Promise<Map<string, WishAlertState>> {
  try {
    const response = await authorizedFetch("/api/alerts/wishes");
    return readWishAlertStates(await response.json().catch(() => null));
  } catch (e) {
    return forgetAlertsOn(e);
  }
}

/** Vos nouveautés (lot « alertes visibles ») : vos alertes des 30 derniers
 * jours encore vraies. Aucune sans les alertes, avec un serveur plus ancien
 * (route inconnue : 404) ou une réponse illisible ; hors ligne : l'erreur. */
export async function fetchWishAlertNews(): Promise<WishAlertNews[]> {
  try {
    const response = await authorizedFetch("/api/alerts/news");
    return readNewsList(await response.json().catch(() => null));
  } catch (e) {
    if (e instanceof ApiError) return [];
    throw e;
  }
}

/** La cloche d'une de vos envies (créée sur le serveur si elle manque). null :
 * réponse illisible (pas de cloche). */
export async function fetchWishAlert(id: string): Promise<WishAlertState | null> {
  try {
    const response = await authorizedFetch(`/api/wishlist/${encodeURIComponent(id)}/alerts`);
    return readWishAlertState(await response.json().catch(() => null));
  } catch (e) {
    return forgetAlertsOn(e);
  }
}

/** Régler la cloche d'une de vos envies. Renvoie la cloche enregistrée ; l'état
 * général (interrupteur allumé par la première cloche) est partagé. */
export async function updateWishAlert(id: string, payload: UpdateWishAlertRequest): Promise<WishAlertState | null> {
  try {
    const response = await authorizedFetch(`/api/wishlist/${encodeURIComponent(id)}/alerts`, { method: "PUT", body: JSON.stringify(payload) });
    const body = (await response.json().catch(() => null)) as { state?: unknown; status?: unknown } | null;
    if (body?.status !== undefined) setWishAlertsStatus(readWishAlertsStatus(body.status));
    return readWishAlertState(body?.state);
  } catch (e) {
    return forgetAlertsOn(e);
  }
}

/** « Plus disponible » : sur une proposition d'une de vos recherches, ou sur
 * une de vos envies. Rien n'est renvoyé (aucune alerte ne part). */
export async function reportStockGone(payload: StockReportRequest): Promise<void> {
  try {
    await authorizedFetch("/api/alerts/stock-reports", { method: "POST", body: JSON.stringify(payload) });
  } catch (e) {
    forgetAlertsOn(e);
  }
}

// ---- Collections d'envies (lot collections) ----

/** Disponibilité des collections. Un serveur sans elles (ou en erreur) vaut
 * « indisponible » : tout est caché. L'état est partagé avec les écrans
 * abonnés (lib/collections.ts). */
export function fetchCollectionsStatus(): Promise<CollectionsStatus> {
  return statuses.request("collections");
}

async function loadCollectionsStatus(): Promise<CollectionsStatus> {
  let status: CollectionsStatus;
  try {
    const response = await authorizedFetch("/api/collections/status");
    status = readCollectionsStatus(await response.json().catch(() => null));
  } catch (e) {
    // Hors ligne : l'état connu reste affiché.
    if (isNetworkError(e)) throw e;
    status = readCollectionsStatus(null);
  }
  setCollectionsStatus(status);
  return status;
}

/** Ses collections, dans l'ordre de création. */
export async function fetchCollections(): Promise<CollectionSummary[]> {
  const response = await authorizedFetch("/api/collections");
  return ((await response.json()) as CollectionsList).collections;
}

/** Nouvelle collection (toujours privée). */
export async function createCollection(name: string): Promise<CollectionSummary> {
  const response = await authorizedFetch("/api/collections", { method: "POST", body: JSON.stringify({ name }) });
  return response.json();
}

/** Renommer, et/ou montrer à ses amis ou rendre privée. */
export async function updateCollection(id: string, payload: UpdateCollectionRequest): Promise<CollectionSummary> {
  const response = await authorizedFetch(`/api/collections/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) });
  return response.json();
}

/** Supprimer une collection (ses envies restent dans les Envies). */
export async function deleteCollection(id: string): Promise<void> {
  await authorizedFetch(`/api/collections/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Ses envies rangées dans une collection, les plus récemment ajoutées d'abord. */
export async function fetchCollectionWishlist(id: string, cursor?: string | null): Promise<WishlistPage> {
  const response = await authorizedFetch(`/api/collections/${encodeURIComponent(id)}/wishlist${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Les collections qui contiennent une de ses envies. */
export async function fetchWishCollections(wishId: string): Promise<string[]> {
  const response = await authorizedFetch(`/api/wishlist/${encodeURIComponent(wishId)}/collections`);
  return ((await response.json()) as WishCollections).collectionIds;
}

/** Ranger une de ses envies dans ces collections (et la retirer des autres). */
export async function setWishCollections(wishId: string, collectionIds: string[]): Promise<string[]> {
  const response = await authorizedFetch(`/api/wishlist/${encodeURIComponent(wishId)}/collections`, { method: "PUT", body: JSON.stringify({ collectionIds }) });
  return ((await response.json()) as WishCollections).collectionIds;
}

/** Les collections qu'un membre montre à ses amis (vide pour les autres). */
export async function fetchUserCollections(userId: string): Promise<SharedCollectionSummary[]> {
  const response = await authorizedFetch(`/api/users/${encodeURIComponent(userId)}/collections`);
  return ((await response.json()) as SharedCollectionsList).collections;
}

/** Une collection d'un ami et ses envies. */
export async function fetchSharedCollection(id: string, cursor?: string | null): Promise<SharedCollectionPage> {
  const response = await authorizedFetch(`/api/collections/${encodeURIComponent(id)}/shared${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

/** Une envie d'une collection d'un ami (carte jointe d'avance à « En parler »). */
export async function fetchCollectionItem(id: string): Promise<SharedCollectionItem> {
  const response = await authorizedFetch(`/api/collection-items/${encodeURIComponent(id)}`);
  return response.json();
}

/** « Garder » une envie d'un ami dans ses Envies. */
export async function keepSharedItem(id: string): Promise<KeepSharedItemResponse> {
  const response = await authorizedFetch(`/api/collection-items/${encodeURIComponent(id)}/keep`, { method: "POST" });
  const kept: KeepSharedItemResponse = await response.json();
  noteWishAdded(kept.item.id);
  return kept;
}

export async function deleteWishlistItem(id: string): Promise<void> {
  await authorizedFetch(`/api/wishlist/${id}`, { method: "DELETE" });
  noteWishRemoved(id);
}

/** Notifications, des plus récentes aux plus anciennes : 50 par page ;
 * `cursor` = date de la dernière reçue, pour la page suivante. */
export const NOTIFICATIONS_PAGE_SIZE = 50;

// « v=2 » (lot « vie sociale ») : cette app comprend les nouveaux types de
// notification (demande d'abonnement, demande acceptée). Sans ce paramètre,
// le serveur ne les envoie ni ne les compte.
export async function fetchNotifications(cursor?: string): Promise<AppNotification[]> {
  const response = await authorizedFetch(`/api/notifications?${CLIENT_LEVEL_QUERY}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

export async function fetchUnreadNotificationCount(): Promise<number> {
  const response = await authorizedFetch(`/api/notifications/unread-count?${CLIENT_LEVEL_QUERY}`);
  const data = (await response.json()) as { count: number };
  return data.count;
}

export async function markNotificationsRead(): Promise<void> {
  await authorizedFetch(`/api/notifications/read-all?${CLIENT_LEVEL_QUERY}`, { method: "POST" });
}

export async function blockUser(userId: string): Promise<void> {
  await authorizedFetch(`/api/blocks/${userId}`, { method: "POST" });
}

export async function unblockUser(userId: string): Promise<void> {
  await authorizedFetch(`/api/blocks/${userId}`, { method: "DELETE" });
}

export async function fetchBlockedUsers(): Promise<BlockedUser[]> {
  const response = await authorizedFetch("/api/blocks");
  return response.json();
}

// Modération (lot 5) : réservée aux administrateurs, revérifiée par le serveur à chaque appel.
export async function fetchModerationQueue(status: ModerationStatus, cursor?: string | null): Promise<ModerationPage> {
  const query = `status=${encodeURIComponent(status)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  const response = await authorizedFetch(`/api/admin/moderation?${query}`);
  return response.json();
}

/** La décision est prise ; vrai : une photo n'a pas encore pu quitter son
 * adresse publique, ou y revenir (le serveur recommence seul). */
async function photoPending(response: Response): Promise<boolean> {
  const body = (await response.json().catch(() => null)) as ModerationDecisionResponse | null;
  return body?.filesPending === true;
}

export async function applyModerationDecision(payload: ModerationActionRequest): Promise<boolean> {
  const response = await authorizedFetch("/api/admin/moderation/actions", { method: "POST", body: JSON.stringify(payload) });
  track("moderation_decision", { decision: payload.action, target_type: payload.targetType });
  return photoPending(response);
}

/** Retire l'image copiée d'une publication « envie » ou d'une pièce envoyée
 * (lot 5, partie B) : elle quitte l'app, et son fichier s'efface dans les 30
 * jours ; définitif. */
export async function removeCopiedImage(payload: RemoveImageRequest): Promise<boolean> {
  const response = await authorizedFetch("/api/admin/moderation/remove-image", { method: "POST", body: JSON.stringify(payload) });
  track("moderation_decision", { decision: "remove_image", target_type: payload.targetType });
  return photoPending(response);
}

/** Retire la bio ou la photo d'un profil (lot « conformité Apple », migration
 * 0037) : motif obligatoire ; le fichier de la photo s'efface dans les 30
 * jours ; définitif. */
export async function removeProfilePart(payload: RemoveProfilePartRequest): Promise<boolean> {
  const response = await authorizedFetch("/api/admin/moderation/remove-profile-part", { method: "POST", body: JSON.stringify(payload) });
  track("moderation_decision", { decision: payload.part === "bio" ? "remove_bio" : "remove_avatar", target_type: "user" });
  return photoPending(response);
}

/** Annule un masquage (`hide`) ou une suspension (`suspend`) encore en vigueur. */
export async function undoModerationDecision(actionId: string, undone: Extract<ModerationActionType, "hide" | "suspend">): Promise<boolean> {
  const response = await authorizedFetch(`/api/admin/moderation/actions/${encodeURIComponent(actionId)}/undo`, { method: "POST", body: JSON.stringify({}) });
  track("moderation_undone", { decision: undone });
  return photoPending(response);
}

/** Bouton « Résultat incohérent » : seuls l'identifiant de la proposition et
 * le motif partent (ni texte libre, ni image). */
export async function reportInconsistentResult(matchId: string, reason: MatchFeedbackReason): Promise<void> {
  const body: MatchFeedbackRequest = { reason };
  await authorizedFetch(`/api/product-matches/${encodeURIComponent(matchId)}/feedback`, { method: "POST", body: JSON.stringify(body) });
}

export async function withdrawInconsistentReport(matchId: string): Promise<void> {
  await authorizedFetch(`/api/product-matches/${encodeURIComponent(matchId)}/feedback`, { method: "DELETE" });
}

export async function reportContent(payload: CreateReportRequest): Promise<void> {
  await authorizedFetch("/api/reports", { method: "POST", body: JSON.stringify(payload) });
  track("report_submitted", { target_type: payload.targetType });
}

export async function createLifestylePost(params: {
  caption: string;
  imageUri: string;
  privacy?: string;
  taggedPieces?: TaggedPieceInput[];
  /** Membres à identifier (migration 0047) : le serveur ne garde que ceux qui l'acceptent et voient la publication. */
  peopleTags?: string[];
}): Promise<Post> {
  const formData = new FormData();
  formData.append("type", "lifestyle");
  if (params.caption) formData.append("caption", params.caption);
  if (params.privacy) formData.append("privacy", params.privacy);
  if (params.taggedPieces && params.taggedPieces.length > 0) {
    formData.append("taggedPieces", JSON.stringify(params.taggedPieces));
  }
  if (params.peopleTags && params.peopleTags.length > 0) {
    formData.append("peopleTags", JSON.stringify(params.peopleTags));
  }
  await appendImageFile(formData, "file", params.imageUri);

  const response = await authorizedFetch("/api/posts", { method: "POST", body: formData });
  const post: Post = await response.json();
  track("post_published", { type: "lifestyle", visibility: post.privacy, tagged_count: params.taggedPieces?.length ?? 0 });
  return post;
}

/** Ajoute une photo (2 à 5) à sa publication, dans les 10 minutes qui suivent
 * (migration 0047). Rend toutes les photos de la publication. */
export async function addPostPhoto(postId: string, imageUri: string): Promise<AddPostMediaResponse> {
  const formData = new FormData();
  await appendImageFile(formData, "file", imageUri);
  const response = await authorizedFetch(`/api/posts/${postId}/media`, { method: "POST", body: formData });
  return response.json();
}

/** Retire une identification : la sienne, ou une sur sa propre publication (migration 0047). */
export async function removePeopleTag(postId: string, userId: string): Promise<void> {
  await authorizedFetch(`/api/posts/${postId}/people-tags/${userId}`, { method: "DELETE" });
}

export async function sharePurchasePost(vaultItemId: string, privacy: PrivacyLevel, caption?: string): Promise<Post> {
  const formData = new FormData();
  formData.append("type", "purchase");
  formData.append("vaultItemId", vaultItemId);
  formData.append("privacy", privacy);
  if (caption) formData.append("caption", caption);

  const response = await authorizedFetch("/api/posts", { method: "POST", body: formData });
  const post: Post = await response.json();
  track("post_published", { type: "purchase", visibility: post.privacy, tagged_count: 0 });
  return post;
}

export async function reactToPost(postId: string): Promise<ReactToPostResponse> {
  const response = await authorizedFetch(`/api/posts/${postId}/react`, { method: "POST" });
  const result: ReactToPostResponse = await response.json();
  noteLikeAnswer(postId, result);
  if (result.viewerHasReacted) track("like_added");
  return result;
}

// ---- Essais publiés dans le Fil (migration 0067) ----

/** Publier un essai, ou plusieurs (cinq au plus) : chaque image repart telle que le serveur l'a rendue, à l'octet près ; il
 * n'accepte que les vôtres, des dernières 24 heures, et retrouve lui-même leurs pièces. `ask` : demander un avis. Aucun suivi
 * d'usage, comme pour tout l'essayage. */
export async function publishTryonPost({ images, caption, privacy, ask }: { images: readonly string[]; caption: string; privacy: PrivacyLevel; ask: boolean }): Promise<Post> {
  const form = new FormData();
  form.append("caption", caption);
  form.append("privacy", privacy);
  form.append("ask", ask ? "1" : "0");
  for (const image of images) await appendImageFile(form, "images", image);
  const response = await authorizedFetch(withClientLevel("/api/tryon/posts"), { method: "POST", body: form });
  return response.json();
}

/** Répondre à l'avis demandé (« Oui » : 0, « Non » : 1, ou le rang d'une pièce), ou changer sa réponse. */
export async function voteOnTryonPost(postId: string, choice: number): Promise<PostTryonVote> {
  const body: PostTryonVoteRequest = { choice };
  const response = await authorizedFetch(`/api/posts/${encodeURIComponent(postId)}/tryon-vote`, { method: "POST", body: JSON.stringify(body) });
  const vote: PostTryonVote = await response.json();
  noteVoteAnswer(postId, vote);
  return vote;
}

// ---- Publications enregistrées (migration 0048) ----

/** Enregistrer une publication, ou la ranger ailleurs : `collectionId`, une de
 * ses collections ; null : sans collection ; absent (simple toucher du
 * signet) : le serveur garde sa collection si elle est déjà enregistrée.
 * Visible de vous seul. */
export async function savePost(postId: string, collectionId?: string | null, options: { firstSave?: boolean } = {}): Promise<SavePostResponse> {
  const body: SavePostRequest = collectionId === undefined ? {} : { collectionId };
  const response = await authorizedFetch(`/api/posts/${encodeURIComponent(postId)}/save`, { method: "PUT", body: JSON.stringify(body) });
  const result: SavePostResponse = await response.json();
  if (options.firstSave) track("post_saved");
  return result;
}

/** Retirer une publication de ses enregistrées (toujours permis, même quand on ne la voit plus). */
export async function unsavePost(postId: string): Promise<void> {
  await authorizedFetch(`/api/posts/${encodeURIComponent(postId)}/save`, { method: "DELETE" });
}

/** Ses publications enregistrées encore visibles, les plus récemment
 * enregistrées d'abord ; `collectionId` : seulement celles d'une de ses
 * collections. Une page peut être vide alors qu'il en reste (`nextCursor`). */
export async function fetchSavedPosts(cursor?: string | null, collectionId?: string | null): Promise<SavedPostsPage> {
  const query = new URLSearchParams();
  if (cursor) query.set("cursor", cursor);
  if (collectionId) query.set("collectionId", collectionId);
  const text = query.toString();
  return readPostsPage<SavedPostsPage>(`/api/saved-posts${text ? `?${text}` : ""}`);
}

/** « Aimé par » : les membres qui ont aimé une publication, les plus récents
 * d'abord. Le serveur décide seul de qui y figure : une page peut être vide
 * alors qu'il en reste. 404 « post_not_found » : publication indisponible. */
export async function fetchPostLikes(postId: string, cursor?: string): Promise<MemberPage> {
  const response = await authorizedFetch(`/api/posts/${postId}/likes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return response.json();
}

export async function fetchConsentStatus(): Promise<ConsentStatus[]> {
  const response = await authorizedFetch("/api/consents");
  return response.json();
}

/** La lecture des accords partie à l'ouverture, tant qu'elle est en route (jamais sa réponse). */
let launchConsents: { owner: string; reading: Promise<ConsentStatus[]> } | null = null;

/** Les accords à l'ouverture de l'app : les statistiques et les avis (components/analytics-session.tsx, app-notices.tsx)
 * les lisent presque ensemble ; la demande en cours pour ce compte est partagée. Rien n'est gardé une fois la réponse
 * (ou l'erreur) arrivée. Partout ailleurs : `fetchConsentStatus`, toujours relue. */
export function fetchLaunchConsents(userId: string): Promise<ConsentStatus[]> {
  if (launchConsents?.owner === userId) return launchConsents.reading;
  const started = { owner: userId, reading: fetchConsentStatus() };
  launchConsents = started;
  const forget = () => {
    if (launchConsents === started) launchConsents = null;
  };
  started.reading.then(forget, forget);
  return started.reading;
}

/** Un choix part, ou le compte change : une lecture partie avant ne vaut plus. */
export function forgetLaunchConsents(): void {
  launchConsents = null;
}

/** Enregistre l'acceptation des documents juridiques et la déclaration
 * d'âge, dans la version en vigueur affichée par l'app (le serveur refuse
 * toute autre version) ; l'âge est celui du pays (lib/app-country.ts). */
export async function acceptConsents(types: VersionedConsentType[]): Promise<void> {
  forgetLaunchConsents();
  const body: RecordConsentsRequest = { consents: types.map((type) => ({ type, version: type === "age_declaration" ? ageDeclarationVersion(countryRules().minimumAge) : CONSENT_VERSIONS[type] })) };
  await authorizedFetch("/api/consents", { method: "POST", body: JSON.stringify(body) });
}

/** Accord (true) ou refus / retrait (false) des statistiques d'usage. Le
 * refus coupe la collecte AVANT l'envoi au serveur : rien ne part pendant
 * l'enregistrement, pas même la première réponse du serveur
 * (server-first-response.ts) ; envoi raté : coupée pour la session. L'accord
 * n'allume la collecte qu'une fois enregistré par le serveur. */
export async function recordAnalyticsChoice(granted: boolean): Promise<void> {
  if (!granted) setAnalyticsConsent(false);
  forgetLaunchConsents();
  const body: RecordConsentsRequest = { consents: [{ type: "analytics", version: CONSENT_VERSIONS.analytics, granted }] };
  const response = await authorizedFetch("/api/consents", { method: "POST", body: JSON.stringify(body) });
  // Statistiques éteintes dans le pays du membre : le serveur n'a rien enregistré, rien ne part.
  const answer = response.status === 204 ? null : ((await response.json().catch(() => null)) as Partial<RecordConsentsResponse> | null);
  setAnalyticsConsent(granted && !answer?.notRecorded?.includes("analytics"));
}

/** « Pièces qui plaisent » : accord (true), refus ou retrait (false). Un choix à
 * part : il ne touche jamais aux statistiques d'usage. Tout se note et s'efface
 * sur le serveur ; un accord qu'il ne propose pas à ce membre n'est pas gardé. */
export async function recordPieceTrendsChoice(granted: boolean): Promise<void> {
  forgetLaunchConsents();
  const body: RecordConsentsRequest = { consents: [{ type: "piece_trends", version: CONSENT_VERSIONS.piece_trends, granted }] };
  await authorizedFetch("/api/consents", { method: "POST", body: JSON.stringify(body) });
}

/** Précision par écrit avec l'IA (lot 7B) : accord (true) ou refus (false)
 * donné sur SON texte (NAMED_PIECE_CONSENT_VERSION), sous le type
 * « analyse_video_ia ». Choix séparé de celui des vidéos (le serveur filtre la
 * version). Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse
 * automatique des vidéos est retirée de l'app (plus aucun accord à enregistrer
 * pour elle) ; les choix déjà enregistrés restent dans l'export des données. */
export async function recordNamedPieceChoice(granted: boolean): Promise<void> {
  forgetLaunchConsents();
  const body: RecordConsentsRequest = { consents: [{ type: "analyse_video_ia", version: NAMED_PIECE_CONSENT_VERSION, granted }] };
  await authorizedFetch("/api/consents", { method: "POST", body: JSON.stringify(body) });
}

// ---- Liens vidéo (mission « liens vidéo ») ----
// Le serveur reconnaît la vidéo (liens courts TikTok compris), dit quels
// lecteurs il laisse allumés et rend la mémoire collective. Rien de TikTok ni
// d'Instagram n'est jamais téléchargé par l'app.

/** Vidéo reconnue, interrupteurs des lecteurs et pièces déjà repérées.
 * Interrupteurs illisibles : coupés (ils ne peuvent que couper). Le
 * coupe-circuit du script d'Instagram (`instagramControls`) : gardé seulement
 * quand le serveur dit exactement `false` ; absent, le script reste permis. */
export async function lookupVideoLink(url: string, signal?: AbortSignal): Promise<VideoLookupResponse> {
  const response = await authorizedFetch(`/api/video-links/lookup?url=${encodeURIComponent(url)}`, signal ? { signal } : undefined);
  const body = (await response.json()) as Partial<VideoLookupResponse> | null;
  const players = body?.players;
  return {
    link: body?.link ?? null,
    linkIssue: body?.linkIssue ?? null,
    players: { tiktok: players?.tiktok === true, instagram: players?.instagram === true, ...(players?.instagramControls === false ? { instagramControls: false } : {}) },
    memoryAvailable: body?.memoryAvailable === true,
    products: Array.isArray(body?.products) ? body.products : [],
  };
}

/** Code d'intégration officiel d'une publication Instagram (404 « player_off »
 * ou « embed_unavailable », 503 « embed_busy » : ApiError, écran de secours). */
export async function fetchInstagramEmbed(url: string, signal?: AbortSignal): Promise<InstagramEmbedResponse> {
  const response = await authorizedFetch(`/api/video-links/instagram-embed?url=${encodeURIComponent(url)}`, signal ? { signal } : undefined);
  const body = (await response.json()) as Partial<InstagramEmbedResponse> | null;
  return { html: typeof body?.html === "string" ? body.html : "", creatorHandle: typeof body?.creatorHandle === "string" ? body.creatorHandle : null };
}

/** Spot noté pour la vidéo, après une recherche terminée avec des résultats. */
export async function recordVideoSpot(request: VideoSpotRequest): Promise<void> {
  await authorizedFetch("/api/video-links/spots", { method: "POST", body: JSON.stringify(request) });
}

/** « C'est bien cette pièce ». */
export async function confirmVideoProduct(request: VideoConfirmRequest): Promise<void> {
  await authorizedFetch("/api/video-links/confirm", { method: "POST", body: JSON.stringify(request) });
}

/** Build 11, croquis 46 « Déjà trouvée » : « Garder » une pièce déjà repérée sous cette vidéo. Le serveur la relit dans
 * la mémoire de la vidéo (nom, image, prix, nom et lien de SA boutique) : seule sa clé part d'ici. Un serveur d'avant
 * le build 11 (sans cette route : « Not Found ») : le chemin des envies sans résultat (POST /api/wishlist, sans la
 * proposition d'un autre membre), seulement avec le lien de la boutique elle-même (jamais un lien affilié rangé dans
 * une envie). « wishlist_full » et les autres refus remontent (ApiError, son message). */
export async function keepVideoProduct(url: string, product: VideoProduct): Promise<KeepSharedItemResponse> {
  const request: VideoKeepRequest = { url, productKey: product.productKey };
  try {
    const response = await authorizedFetch("/api/video-links/keep", { method: "POST", body: JSON.stringify(request) });
    const kept = (await response.json()) as KeepSharedItemResponse;
    noteWishAdded(kept.item.id);
    return kept;
  } catch (error) {
    const olderServer = error instanceof ApiError && error.status === 404 && error.body?.error === "Not Found";
    if (!olderServer || product.isAffiliate) throw error;
    const item = await addWishlistItem({
      title: pieceTitle(product.productName),
      imageUrl: product.imageUrl,
      priceMin: product.priceMin,
      currency: product.currency,
      merchantName: product.merchantName,
      merchantUrl: product.merchantUrl,
    });
    return { item, alreadyKept: false };
  }
}

/** Build 11, croquis 52 « Les plus spottées cette semaine » : le classement de la semaine (le même pour tous, sans aucun
 * nom), ou null quand le serveur ne le donne pas (interrupteur coupé, mémoire absente, serveur plus ancien) : l'app
 * cache alors la section, sans message. Une autre erreur remonte. */
export async function fetchMostSpotted(signal?: AbortSignal): Promise<MostSpottedPiece[] | null> {
  try {
    const response = await authorizedFetch("/api/video-links/most-spotted", signal ? { signal } : undefined);
    return readMostSpotted(await response.json());
  } catch (error) {
    if (mostSpottedOff(error)) return null;
    throw error;
  }
}

// Build 9, lot « Instagram prévisible » : les pièces déjà trouvées depuis une vidéo (routes additives, derrière
// l'interrupteur du serveur VIDEO_FOUND_PIECES_ENABLED). Réponses relues par lib/found-pieces.ts ; interrupteur
// coupé, mémoire absente ou serveur plus ancien sans ces routes : foundPiecesOff (rien à montrer, aucune erreur).

/** Les pièces déjà trouvées depuis cette vidéo, ou null quand le serveur ne les donne pas (l'app n'affiche alors pas la
 * section). Une autre erreur remonte (« Réessayer »). */
export async function fetchFoundPieces(url: string, signal?: AbortSignal): Promise<VideoFoundPiece[] | null> {
  try {
    const response = await authorizedFetch(`/api/video-links/pieces?url=${encodeURIComponent(url)}`, signal ? { signal } : undefined);
    return readFoundPieces(await response.json());
  } catch (error) {
    if (foundPiecesOff(error)) return null;
    throw error;
  }
}

/** La page d'une pièce trouvée depuis la vidéo, ou null si elle n'est plus montrée (« Cette pièce n'est plus
 * disponible. »). Une autre erreur remonte. */
export async function fetchFoundPiece(url: string, key: string, signal?: AbortSignal): Promise<VideoFoundPieceDetail | null> {
  try {
    const response = await authorizedFetch(`/api/video-links/piece?url=${encodeURIComponent(url)}&key=${encodeURIComponent(key)}`, signal ? { signal } : undefined);
    return readFoundPieceDetail(await response.json());
  } catch (error) {
    if (foundPiecesOff(error) || (error instanceof ApiError && error.status === 404 && error.body?.error === "video_product_not_found")) return null;
    throw error;
  }
}

/** « C'est bien cette pièce » sur ses propres résultats (lien probable). « spot_not_found » : le spot n'est pas (encore)
 * noté pour cette recherche et cette vidéo ; « off » : le serveur ne le propose pas (foundPiecesOff). Une autre erreur
 * remonte. */
export async function attestVideoPiece(request: VideoPieceAttestRequest): Promise<AttestAnswer> {
  try {
    const response = await authorizedFetch("/api/video-links/attest", { method: "POST", body: JSON.stringify(request) });
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "attested" in body && body.attested === true ? "attested" : "not_needed";
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.body?.error === "spot_not_found") return "spot_not_found";
    if (foundPiecesOff(error)) return "off";
    throw error;
  }
}

// ---- Décision du fondateur du 16 décembre 2026 (au soir) : plus d'analyse automatique d'une vidéo par l'IA ----
// Retirés de l'app : l'état de la fonction (GET /api/video-moments/status) et l'envoi des images réduites et des mots
// (POST /api/video-moments). Le membre choisit toujours le moment lui-même, puis entoure la pièce. Côté serveur, la route
// répond « désactivé » tant que VIDEO_MOMENTS_ENABLED est éteint (apps déjà installées).

// ---- Build 9 (lot « branchement ») : plus aucun téléchargement de média ----
// Retirés de l'app : l'analyse d'un lien par l'IA (/api/video-links/analyze et son statut), le relais des médias vers
// le lecteur de Spotto (/api/video-links/media), l'image du moment (/api/video-links/frame) et la pellicule
// (/api/video-links/filmstrip). Notre service les faisait télécharger (règle Apple 5.2.3) ; le lecteur officiel de la
// plateforme les remplace, et l'image cherchée est prise sur le téléphone (lib/player-capture.ts). Côté serveur, ces
// routes répondent « désactivé » tant que leur interrupteur est éteint (apps déjà installées).

/** Export des données (lot 5) : « html », le fichier lisible rendu par le
 * serveur dans la langue de l'app et daté dans le fuseau de l'appareil ;
 * « json », le format technique. Le texte est rendu brut, avec son type :
 * un serveur plus ancien renvoie encore le JSON (voir export-file.ts). */
export async function exportMyData(format: ExportFormat): Promise<ExportResponse> {
  const timeZone = deviceTimeZone();
  const response = await authorizedFetch(`/api/me/export?format=${format}`, {
    headers: timeZone ? { "X-Time-Zone": timeZone } : {},
  });
  return { text: await response.text(), contentType: response.headers.get("Content-Type") };
}

/** Supprime son compte : `confirmation` est le mot tapé par la personne,
 * revérifié par le serveur (lot 5). Les statistiques sont coupées d'abord :
 * rien ne part sous ce compte pendant la suppression (même ratée : coupées
 * pour la session). */
export async function deleteMyAccount(confirmation: string): Promise<void> {
  setAnalyticsConsent(false);
  const body: DeleteAccountRequest = { confirmation };
  await authorizedFetch("/api/me", { method: "DELETE", body: JSON.stringify(body) });
}
