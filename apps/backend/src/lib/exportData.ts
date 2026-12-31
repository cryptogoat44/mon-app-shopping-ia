import type { FastifyInstance } from "fastify";
import { DEFAULT_MESSAGE_REACTION } from "@monapp/shared-types";
import { chunks, readAll } from "./pagedReads.js";
import { messageActionsSchemaState, messageReactionEmojisSchemaState, messageReactionKindsSchemaState, messagesSchemaState } from "./messaging.js";
import { collectionsSchemaState } from "./collections.js";
import { collectionModerationSchemaState } from "./collectionModeration.js";
import { activityPushReady, pushSchemaState } from "./push.js";
import type { SchemaState } from "./schemaState.js";
import { wishAlertsSchemaState, wishAlertsSchemaVersion } from "./wishAlertsSchema.js";
import { tryonSchemaState } from "./tryon/schema.js";
import { tryonPostsSchemaState } from "./tryon/posts.js";
import { sharesSchemaState } from "./tryon/shares.js";
import { videoMemoryStoredState } from "./videoMemory.js";
import { privateAccountsReady } from "./audience.js";
import { commentThreadsReady } from "./comments.js";
import { postExtrasReady } from "./postExtras.js";
import { savedPostsReady } from "./savedPosts.js";
import { LOOK_IMAGE_BUCKET, lookImagePath, lookPagesSchemaState, lookUrl } from "./lookPages.js";
import { usageStatsSchemaState } from "./usageStats/schema.js";
import { postVisibleTo, readAudience, type Audience } from "./audience.js";
import { memberQuotasSchemaState } from "./memberQuotas.js";
import { formulasSchemaState } from "./formulas/formula.js";
import { purchasesSchemaState } from "./affiliation/purchases.js";
import { supportSchemaState } from "./support.js";
import { countrySchemaState } from "./memberCountry.js";
import { moderationFilesSchemaState, withTemporaryLinks } from "./moderationFiles.js";

// Export RGPD (droit d'accès et de portabilité) : lecture de TOUTES les
// données personnelles d'un compte. Toute nouvelle table contenant des
// données personnelles doit être ajoutée ici (règle 10 du programme) — le test
// tests/exportCompleteness.test.ts vérifie chaque section, et chaque colonne
// doit avoir son libellé dans lib/exportText.ts (sinon le fichier lisible
// l'affiche sous son nom brut). Si une seule lecture échoue, l'export entier
// échoue : un export partiel présenté comme complet serait pire qu'une erreur
// (audit Lot Q, SEC-01).
//
// Le JSON renvoyé garde exactement les clés et les lignes brutes d'avant
// (anciennes versions de l'app iPhone) ; seule la clé `account` s'ajoute.

export type ExportRow = Record<string, unknown>;

export interface ExportData {
  exportedAt: string;
  /** Données du compte qui ne sont pas dans le profil (Supabase Auth). */
  account: { email: string | null };
  profile: ExportRow | null;
  productSearches: ExportRow[];
  productMatches: ExportRow[];
  vaultItems: ExportRow[];
  wishlistItems: ExportRow[];
  posts: ExportRow[];
  postTaggedPieces: ExportRow[];
  reactionsGiven: ExportRow[];
  followers: ExportRow[];
  following: ExportRow[];
  blockedAccounts: ExportRow[];
  reportsSubmitted: ExportRow[];
  comments: ExportRow[];
  notifications: ExportRow[];
  affiliateClicks: ExportRow[];
  affiliateConversions: ExportRow[];
  consents: ExportRow[];
  dataExportRequests: ExportRow[];
  piecesSent: ExportRow[];
  piecesReceived: ExportRow[];
  adminRole: ExportRow | null;
  suspension: ExportRow | null;
  moderationDecisionsAboutMe: ExportRow[];
  moderationDecisionsTaken: ExportRow[];
  /** Bouton « Résultat incohérent » (migration 0025) : propositions signalées et motif. */
  resultFeedback: ExportRow[];
  /** Messages privés (lot messages, migration 0032) : son côté de chaque
   * conversation, avec le nom d'utilisateur de l'autre membre (null pour un
   * compte en relation de blocage avec la personne)… */
  conversations: ExportRow[];
  /** … et tous les messages de ces conversations, envoyés et reçus. */
  messages: ExportRow[];
  /** Collections d'envies (lot collections, migration 0033) : nom et
   * visibilité (vous seul, ou vos amis)… */
  collections: ExportRow[];
  /** … et les envies rangées dans chacune (identifiant et titre de l'envie,
   * adresses de la copie de son image montrée aux amis, s'il y en a une). */
  collectionItems: ExportRow[];
  /** Appareils qui reçoivent les notifications des nouveaux messages (lot
   * notifications, migration 0035) : le système et les dates seulement,
   * jamais le jeton de l'appareil. */
  pushDevices: ExportRow[];
  /** Alertes prix et stock (lot 2, migration 0036) : la cloche de vos envies… */
  wishWatches: ExportRow[];
  /** … le suivi de vos envies (prix de référence, dernier prix vu, stock,
   * dates au jour près ; jamais d'où vient une observation, ni la clé de la pièce)… */
  wishTracking: ExportRow[];
  /** … vos alertes (au jour près)… */
  wishAlertEvents: ExportRow[];
  /** … et vos signalements « Plus disponible » (au jour près). */
  stockReports: ExportRow[];
  /** Essayage virtuel (lot « essayage virtuel », migration 0042) : statut
   * d'âge (jamais la date de naissance) et consentement… */
  tryonProfile: ExportRow | null;
  /** … les essais (jamais une image : la pièce, le résultat, la source du
   * quota, un code d'échec, la durée, les dates)… */
  tryonEvents: ExportRow[];
  /** … les essais offerts (commande, quantité, reste, expiration)… */
  tryonBonusGrants: ExportRow[];
  /** … et les signalements d'un résultat (motif, précision). */
  tryonReports: ExportRow[];
  /** Mémoire collective des vidéos (migrations 0038 et 0039) : vos spots — la
   * vidéo (adresse publique), d'où venait l'image, le moment de la vidéo, la
   * date et la recherche liée… */
  videoSpots: ExportRow[];
  /** … et vos « C'est bien cette pièce » : la vidéo, la pièce (son nom, sinon
   * sa clé « même page ») et la date. */
  videoConfirmations: ExportRow[];
  /** Messages, plus de confort (migration 0044) : vos « j'aime » sur des
   * messages — la date, la conversation et l'autre membre (son identifiant ;
   * le fichier lisible ne nomme jamais un compte en relation de blocage).
   * Lot réactions (migration 0060) : et la réaction choisie (une clé de
   * MESSAGE_REACTION_KINDS ; « heart » sans 0060, ce qu'est chaque « j'aime »),
   * ou l'émoji choisi avec le « + » (migration 0061), tel quel. */
  messageReactions: ExportRow[];
  /** Compte privé (lot « vie sociale », migration 0045) : vos demandes
   * d'abonnement en attente (à qui, depuis quand)… */
  followRequestsSent: ExportRow[];
  /** … et celles que vous avez reçues et pas encore traitées. Jamais une
   * demande d'un compte en blocage avec vous. Un refus ne laisse rien. */
  followRequestsReceived: ExportRow[];
  /** Commentaires, suite (lot « vie sociale », migration 0046) : les
   * commentaires que vous avez aimés (lequel, quand)… */
  commentReactionsGiven: ExportRow[];
  /** … les mentions « @pseudo » de vous dans les commentaires des autres
   * (par qui, dans quel commentaire, quand)… */
  mentionsReceived: ExportRow[];
  /** … et celles que vous avez écrites. Jamais une mention liée à un compte
   * en blocage avec vous (un blocage les efface). */
  mentionsMade: ExportRow[];
  /** Plusieurs photos, identifier des personnes (lot « vie sociale »,
   * migration 0047) : les photos 2 à 5 de vos publications (adresses de la
   * photo et de sa miniature, place, date)… */
  postMedia: ExportRow[];
  /** … les membres que vous avez identifiés sur vos publications (qui, sur
   * laquelle, quand)… */
  peopleTagsMade: ExportRow[];
  /** … et les publications des autres où vous êtes identifié(e) (par qui,
   * quand, et si vous pouvez encore la voir). Jamais une identification liée
   * à un compte en blocage avec vous (un blocage les efface). */
  peopleTagsReceived: ExportRow[];
  /** Publications enregistrées (lot « vie sociale », migration 0048) : la
   * date, la collection où vous l'avez rangée (son nom), et l'auteur
   * seulement si vous pouvez encore voir la publication (`post_available`) ;
   * sinon ni auteur ni lien (« publication indisponible »), jamais le nom
   * d'un compte en blocage avec vous. Rien de la publication elle-même. */
  savedPosts: ExportRow[];
  /** Pages look partagées (lot « page look », migration 0057) : ce que voit
   * toute personne qui a le lien (la page copiée à la création : nom de la
   * pièce, boutiques, prix, mentions, stock, jour de la recherche), le lien,
   * l'adresse de la copie de l'image faite par le serveur, les dates de
   * création et d'expiration. Seulement les pages encore gardées : une page
   * arrêtée ou expirée est effacée. */
  sharedLooks: ExportRow[];
  /** « Avis » (migration 0064) : les images d'essai que vous avez envoyées à
   * un ami — à qui, les pièces, quand, jusqu'à quand. Jamais l'image ni son
   * nom de fichier : elle se voit dans la conversation, 30 jours au plus. */
  tryonShares: ExportRow[];
  /** Les trois formules (migration 0063) : vos périodes d'abonnement Apple (la
   * formule, ses dates, si elle se renouvelle, un remboursement). Ces quatre
   * clés n'existent pas sans 0063 : le fichier est alors celui d'avant. */
  applePeriods?: ExportRow[];
  /** … vos bonus d'achat (le réseau, la référence de la commande, ce qu'elle
   * a ajouté, la date)… */
  purchaseBonuses?: ExportRow[];
  /** … ce que vous avez consommé, période par période (13 mois au plus)… */
  memberUsage?: ExportRow[];
  /** … et les mois où vos liens vers les boutiques portaient une référence
   * anonyme, pour vous rendre vos bonus. Jamais la référence elle-même. */
  rewardRefs?: ExportRow[];
  /** Achats signalés par une boutique partenaire (migrations 0068 et 0071) ; clé absente sans elles. */
  reportedPurchases?: ExportRow[];
  /** Vos photos masquées ou retirées par la modération (migration 0069), avec
   * une adresse qui s'ouvre un jour ; clé absente sans elle. */
  moderatedPhotos?: ExportRow[];
  /** Ce que vous avez écrit à l'équipe et ce qu'elle a répondu (migration
   * 0078), avec ce que l'app avait joint ; clés absentes sans elle. */
  supportThreads?: ExportRow[];
  supportMessages?: ExportRow[];
  /** « Avis dans le Fil » (migration 0067) : ce que vos publications d'essai
   * ont de plus qu'une photo (les pièces, l'avis demandé, quand ; l'image et le
   * texte sont dans `posts` et `postMedia`)… */
  tryonPosts: ExportRow[];
  /** … et vos réponses aux essais publiés par d'autres : la publication, la
   * question, votre choix, quand. Jamais les réponses des autres. */
  tryonVotes: ExportRow[];
  /** Quotas par membre (migration 0053) : vos droits d'abonnement (le type,
   * la date de fin, d'où vient l'information, la dernière mise à jour)… */
  memberEntitlements: ExportRow[];
  /** … et vos compteurs du mois civil (heure de Paris) : recherches
   * comptées dans la part du mois, essais gratuits utilisés, essais offerts
   * restants. Calculés à partir des données ci-dessus ; null sans 0053, et
   * avec 0063 (rien n'est plus compté par mois civil : memberUsage). */
  monthlyQuota: ExportRow | null;
  /** Le dernier pays connu de votre compte (migration 0073) : deux lettres et
   * un jour ; il ferme l'essayage et les statistiques là où ils ne sont pas
   * proposés… */
  memberCountry?: ExportRow[];
  /** … et le numéro de vos essais chez le prestataire qui fabrique l'image,
   * gardé pour lui demander de les effacer. Clés absentes sans 0073. */
  tryonProviderJobs?: ExportRow[];
  /** Statistiques sur les pièces (migration 0066), seulement pour un membre
   * qui l'a accepté : l'action, le jour (jamais l'heure), la pièce, sa marque,
   * sa catégorie, son prix, le pays. Clé absente sans 0066. */
  usageEvents?: ExportRow[];
}

/** Sections de l'export (toutes les clés sauf la date de l'export). */
export type ExportDataKey = Exclude<keyof ExportData, "exportedAt">;

/** Colonnes lues pour les décisions de modération : jamais admin_id (le nom
 * de l'administrateur n'est jamais transmis à la personne concernée). */
export const MODERATION_EXPORT_COLUMNS = "id, action, target_type, target_id, reason, note, undoes_action_id, created_at";

type Db = FastifyInstance["supabaseAdmin"];

/** Toutes les lignes d'une table pour `column = value`, page après page.
 * `orderBy` : un ordre total et stable — la date, puis la clé primaire
 * (unique), pour que le JSON reste chronologique. */
function listWhere(db: Db, table: string, columns: string, column: string, value: string, orderBy: readonly string[]): Promise<ExportRow[]> {
  return readAll<ExportRow>(table, () => db.from(table).select(columns, { count: "exact" }).eq(column, value), orderBy);
}

/** Même lecture pour une liste d'identifiants, découpée en paquets (longueur
 * de l'adresse), puis remise dans l'ordre demandé. */
export async function listIn(db: Db, table: string, columns: string, column: string, ids: readonly string[], orderBy: readonly string[]): Promise<ExportRow[]> {
  const rows: ExportRow[] = [];
  for (const part of chunks([...new Set(ids)])) {
    rows.push(...(await readAll<ExportRow>(table, () => db.from(table).select(columns, { count: "exact" }).in(column, part), orderBy)));
  }
  return rows.sort((a, b) => compareRows(a, b, orderBy));
}

function compareRows(a: ExportRow, b: ExportRow, orderBy: readonly string[]): number {
  for (const column of orderBy) {
    const x = a[column];
    const y = b[column];
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    // Dates ISO renvoyées par la base (même fuseau, +00:00) et identifiants :
    // l'ordre du texte suffit.
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}

const BY_DATE = ["created_at", "id"] as const;

/** Colonnes d'une collection (lot collections) ; avec la migration 0034, la
 * date de son masquage par la modération. */
export const COLLECTION_EXPORT_COLUMNS = "id, name, visibility, visibility_changed_at, created_at, updated_at";
export const COLLECTION_EXPORT_COLUMNS_MODERATED = `${COLLECTION_EXPORT_COLUMNS}, hidden_at`;

/** Les envies rangées dans ses collections, avec le titre de chaque envie et
 * la copie de son image montrée aux amis (une par envie), s'il y en a une ;
 * avec la migration 0034, la date à laquelle la modération l'a retirée. */
async function listCollectionItems(db: Db, userId: string, wishlistItems: readonly ExportRow[], moderated: boolean): Promise<ExportRow[]> {
  const copyColumns = `wishlist_item_id, image_url, image_thumb_url, created_at${moderated ? ", image_removed_at" : ""}`;
  const [items, copies] = await Promise.all([
    listWhere(db, "collection_items", "id, collection_id, wishlist_item_id, created_at", "user_id", userId, BY_DATE),
    listWhere(db, "collection_image_copies", copyColumns, "user_id", userId, ["created_at", "wishlist_item_id"]),
  ]);
  const titles = new Map(wishlistItems.map((row) => [String(row.id), typeof row.title === "string" ? row.title : null]));
  const copyByWish = new Map(copies.map((row) => [String(row.wishlist_item_id), row]));
  return items.map((row) => {
    const copy = copyByWish.get(String(row.wishlist_item_id));
    return {
      ...row,
      wishlist_item_title: titles.get(String(row.wishlist_item_id)) ?? null,
      friends_image_url: copy?.image_url ?? null,
      friends_image_thumb_url: copy?.image_thumb_url ?? null,
      ...(moderated ? { friends_image_removed_at: copy?.image_removed_at ?? null } : {}),
    };
  });
}

/** Colonnes d'un appareil des notifications : jamais `token` (l'adresse
 * technique de l'appareil chez Apple et Expo), ni `last_error`. Avec la
 * migration 0036, s'il reçoit aussi les notifications des messages ; avec la
 * migration 0051, chacune des quatre sortes d'activité. */
export const PUSH_DEVICE_EXPORT_COLUMNS = "platform, created_at, updated_at";
export const PUSH_DEVICE_EXPORT_COLUMNS_ALERTS = "platform, notify_messages, notify_alerts, created_at, updated_at";
export const PUSH_DEVICE_EXPORT_COLUMNS_ACTIVITY =
  "platform, notify_messages, notify_alerts, notify_likes, notify_comments, notify_follows, notify_mentions, created_at, updated_at";

// Alertes prix et stock (lot 2, migration 0036). Jamais : la clé de la pièce
// (empreinte), le pays d'une observation, ni une heure précise venue d'une
// observation — seulement des jours. Le suivi et les alertes sont montrés tels
// qu'ils sont (le stock et les alertes vont vite, c'est le but), jamais qui a
// cherché, acheté ou signalé la pièce : la base ne le garde nulle part.
export const WISH_WATCH_EXPORT_COLUMNS = "wishlist_item_id, notify_price_drop, notify_restock, notify_sold_out, created_at, updated_at";
export const WISH_TRACKING_EXPORT_COLUMNS = "wishlist_item_id, ref_price, ref_currency, ref_set_on, last_price, last_currency, last_seen_on, stock_state, stock_on";
/** Avec les garde-fous des alertes (migration 0040) : le pays gardé pour vos
 * prix, l'origine d'un « épuisée » et le jour d'un achat sont exportés aussi. */
export const WISH_TRACKING_EXPORT_COLUMNS_GUARDED = `${WISH_TRACKING_EXPORT_COLUMNS}, member_country, sold_out_source, bought_on`;
export const WISH_ALERT_EVENT_EXPORT_COLUMNS = "id, wishlist_item_id, kind, old_price, new_price, currency, status, created_on";
export const STOCK_REPORT_EXPORT_COLUMNS = "id, match_key_hash, created_on";
/** Nouvelle version des alertes (migration 0041) : le seuil de chaque cloche
 * (et s'il est franchi), le suivi sans prix de référence (retiré), le JOUR
 * d'envoi de chaque alerte (aucune heure n'est gardée), et, pour chaque
 * signalement « Plus disponible », le pays de sa recherche, s'il aidait les
 * autres membres et s'il fait encore partie de la série en cours. Jamais
 * d'où vient une alerte. */
export const WISH_WATCH_EXPORT_COLUMNS_V2 = `${WISH_WATCH_EXPORT_COLUMNS}, target_price, target_currency, target_country, below_target`;
export const WISH_TRACKING_EXPORT_COLUMNS_V2 = "wishlist_item_id, last_price, last_currency, last_seen_on, stock_state, stock_on, member_country, sold_out_source, bought_on";
export const WISH_ALERT_EVENT_EXPORT_COLUMNS_V2 = `${WISH_ALERT_EVENT_EXPORT_COLUMNS}, sent_on`;
export const STOCK_REPORT_EXPORT_COLUMNS_V2 = `${STOCK_REPORT_EXPORT_COLUMNS}, country, helps_others, in_streak`;

/** Les colonnes exportées des alertes selon la version de la base (1 : 0036,
 * 2 : 0040, 3 : 0041). */
export function alertExportColumns(version: number): { watches: string; tracking: string; events: string; reports: string } {
  if (version >= 3) {
    return { watches: WISH_WATCH_EXPORT_COLUMNS_V2, tracking: WISH_TRACKING_EXPORT_COLUMNS_V2, events: WISH_ALERT_EVENT_EXPORT_COLUMNS_V2, reports: STOCK_REPORT_EXPORT_COLUMNS_V2 };
  }
  return {
    watches: WISH_WATCH_EXPORT_COLUMNS,
    tracking: version >= 2 ? WISH_TRACKING_EXPORT_COLUMNS_GUARDED : WISH_TRACKING_EXPORT_COLUMNS,
    events: WISH_ALERT_EVENT_EXPORT_COLUMNS,
    reports: STOCK_REPORT_EXPORT_COLUMNS,
  };
}

// Essayage virtuel (migration 0042). Aucune image n'existe dans la base :
// ni la photo du membre, ni l'image produite (gardée 30 jours dans le stockage
// privé s'il l'a envoyée à un ami : TRYON_SHARE_EXPORT_COLUMNS ; rangée avec ses
// publications s'il l'a publiée : TRYON_POST_EXPORT_COLUMNS).
export const TRYON_PROFILE_EXPORT_COLUMNS = "age_status, age_checked_at, consent_version, consent_accepted_at, consent_withdrawn_at";
export const TRYON_EVENT_EXPORT_COLUMNS = "id, item_id, status, credits_used, quota_source, bonus_grant_id, error_code, duration_ms, month, created_at, finished_at";
/** Avec les trois formules (0063) : l'accord propre à la vidéo et au direct,
 * le mode de chaque essai, la formule et la période où il compte, sa durée.
 * Jamais les colonnes de service : numéro du travail chez le fournisseur,
 * dernier signe de vie, échéance, coût réservé. */
export const TRYON_PROFILE_EXPORT_COLUMNS_FORMULAS = `${TRYON_PROFILE_EXPORT_COLUMNS}, age_minimum, live_consent_version, live_consent_accepted_at, live_consent_withdrawn_at`;
export const TRYON_EVENT_EXPORT_COLUMNS_FORMULAS = `${TRYON_EVENT_EXPORT_COLUMNS}, mode, formula, period_start, period_end, max_seconds, seconds, live_started_at, delivered_at, unreported, offered, cost_usd`;
export const TRYON_BONUS_GRANT_EXPORT_COLUMNS = "id, order_ref, quantity, remaining, expires_at, created_at";
// « Avis » (migration 0064) : les essais envoyés à un ami. L'empreinte de
// l'image (tryon_events.result_sha256), effacée au bout de 24 heures, n'est
// pas exportée : elle ne sert qu'à reconnaître l'image que vous envoyez.
export const TRYON_SHARE_EXPORT_COLUMNS = "message_id, recipient_id, pieces, created_at, expires_at";
// « Avis dans le Fil » (migration 0067).
export const TRYON_POST_EXPORT_COLUMNS = "post_id, pieces, vote, created_at";
export const TRYON_REPORT_EXPORT_COLUMNS = "id, item_id, reason, comment, created_at";

// Quotas par membre (migration 0053).
export const MEMBER_ENTITLEMENT_EXPORT_COLUMNS = "entitlement, expires_at, source, updated_at";

// Les trois formules (migration 0063). Jamais les numéros de transaction
// d'Apple : ils servent au serveur à reconnaître l'abonnement, et le membre
// les a sur les reçus d'Apple.
export const APPLE_PERIOD_EXPORT_COLUMNS = "entitlement, started_at, ends_at, revoked_at, will_renew, renews_as, renewal_signed_at, used_searches, used_photos, used_videos, used_live_seconds, product_id, environment, signed_at, updated_at";
export const PURCHASE_BONUS_EXPORT_COLUMNS = "id, network, order_ref, searches, photos, granted_at";
export const MEMBER_USAGE_EXPORT_COLUMNS = "period_start, period_end, formula, searches, search_calls, photos, videos, live_seconds, tryon_cost_usd, updated_at";
export const REWARD_REF_EXPORT_COLUMNS = "month, created_at";
// Photos de la modération (migration 0069).
export const MODERATED_PHOTO_EXPORT_COLUMNS = "id, url, reason, state, purge_after, created_at";
// Achats signalés (migrations 0068 et 0071).
export const REPORTED_PURCHASE_EXPORT_COLUMNS = "id, network, order_ref, product_match_id, vault_item_id, proves, accepted, state, reported_at";

const PARIS_MONTH = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" });

/** Le mois civil de cet instant à Paris (« AAAA-MM »). */
function parisMonth(at: Date): string {
  return PARIS_MONTH.format(at).slice(0, 7);
}

/** Les compteurs du mois en cours (heure de Paris), calculés à partir des
 * lignes déjà lues, avec les règles de la base : une recherche compte dans
 * la part du mois si elle a été lancée (en cours, aboutie ou sans résultat),
 * sans panne et sans être servie par le cache (serpapi_quota_v2, 0053) ; un
 * essai gratuit, s'il a réussi sur le gratuit du mois (0042) ; un essai
 * offert reste tant qu'il n'a pas expiré. */
export function monthlyQuotaForExport(searches: readonly ExportRow[], tryonEvents: readonly ExportRow[], tryonGrants: readonly ExportRow[], withTryon: boolean, now: Date): ExportRow {
  const month = parisMonth(now);
  const inMonth = (value: unknown) => typeof value === "string" && !Number.isNaN(Date.parse(value)) && parisMonth(new Date(value)) === month;
  const searchesCounted = searches.filter(
    (row) => ["processing", "completed", "failed"].includes(String(row.status)) && (row.failure_kind ?? null) === null && row.served_from_cache !== true && inMonth(row.created_at)
  ).length;
  return {
    month,
    searches_counted: searchesCounted,
    tryon_free_used: withTryon ? tryonEvents.filter((row) => row.status === "succeeded" && row.quota_source === "free" && row.month === month).length : null,
    tryon_bonus_remaining: withTryon
      ? tryonGrants.filter((row) => typeof row.expires_at === "string" && Date.parse(row.expires_at) > now.getTime()).reduce((sum, row) => sum + (typeof row.remaining === "number" ? row.remaining : 0), 0)
      : null,
  };
}

/** Ajoute le titre de l'envie à chaque ligne (lisible sans l'identifiant). */
function withWishTitles(rows: readonly ExportRow[], wishlistItems: readonly ExportRow[]): ExportRow[] {
  const titles = new Map(wishlistItems.map((row) => [String(row.id), typeof row.title === "string" ? row.title : null]));
  return rows.map((row) => ({ ...row, wishlist_item_title: titles.get(String(row.wishlist_item_id)) ?? null }));
}

/** Adresse publique de chaque vidéo (mémoire des vidéos), par identifiant. */
async function videoUrls(db: Db, sourceIds: readonly string[]): Promise<Map<string, string | null>> {
  const rows = await listIn(db, "video_sources", "id, canonical_url", "id", sourceIds, ["id"]);
  return new Map(rows.map((row) => [String(row.id), typeof row.canonical_url === "string" ? row.canonical_url : null]));
}

/** Ses spots : la vidéo, d'où venait l'image, le moment, la date, la recherche liée. */
async function listVideoSpots(db: Db, userId: string): Promise<ExportRow[]> {
  const rows = await listWhere(db, "video_spots", "id, video_source_id, source, moment_seconds, created_at, search_id", "user_id", userId, BY_DATE);
  if (rows.length === 0) return rows;
  const urls = await videoUrls(
    db,
    rows.map((row) => String(row.video_source_id))
  );
  return rows.map((row) => ({
    canonical_url: urls.get(String(row.video_source_id)) ?? null,
    source: row.source,
    moment_seconds: row.moment_seconds,
    created_at: row.created_at,
    search_id: row.search_id,
  }));
}

/** Ses « C'est bien cette pièce » : la vidéo, la pièce (le nom d'un résultat
 * rattaché à cette vidéo avec la même clé, sinon la clé elle-même), la date. */
async function listVideoConfirmations(db: Db, userId: string): Promise<ExportRow[]> {
  const rows = await listWhere(db, "video_item_confirmations", "video_source_id, product_key, created_at", "user_id", userId, ["created_at", "video_source_id", "product_key"]);
  if (rows.length === 0) return rows;
  const sourceIds = rows.map((row) => String(row.video_source_id));
  const [urls, items] = await Promise.all([
    videoUrls(db, sourceIds),
    listIn(db, "video_spot_items", "video_source_id, product_key, product_match_id", "video_source_id", sourceIds, ["video_source_id", "product_key", "product_match_id"]),
  ]);
  const pieceOf = (row: ExportRow) => `${String(row.video_source_id)}:${String(row.product_key)}`;
  const wanted = new Set(rows.map(pieceOf));
  const matchOf = new Map<string, string>();
  for (const item of items) {
    const piece = pieceOf(item);
    if (wanted.has(piece) && !matchOf.has(piece)) matchOf.set(piece, String(item.product_match_id));
  }
  const names = new Map(
    (await listIn(db, "product_matches", "id, product_name", "id", [...matchOf.values()], ["id"])).map((row) => [String(row.id), typeof row.product_name === "string" ? row.product_name : null])
  );
  return rows.map((row) => ({
    canonical_url: urls.get(String(row.video_source_id)) ?? null,
    product: names.get(matchOf.get(pieceOf(row)) ?? "") ?? row.product_key,
    created_at: row.created_at,
  }));
}

/** Colonnes de son côté d'une conversation (jamais celui de l'autre membre :
 * il dirait, par exemple, qu'il a refusé une invitation). */
export const CONVERSATION_EXPORT_COLUMNS =
  "conversation_id, other_user_id, invitation, invitation_at, unread, last_read_at, cleared_at, last_message_at, created_at";

/** Son côté de chaque conversation, avec le nom d'utilisateur de l'autre
 * membre — jamais celui d'un compte en relation de blocage avec la personne
 * (règle 8, comme dans le reste de l'export). */
async function listConversations(db: Db, userId: string): Promise<ExportRow[]> {
  const rows = await listWhere(db, "conversation_participants", CONVERSATION_EXPORT_COLUMNS, "user_id", userId, ["created_at", "conversation_id"]);
  if (rows.length === 0) return rows;
  const [blockedByMe, blockingMe, profiles] = await Promise.all([
    listWhere(db, "blocks", "blocked_id", "blocker_id", userId, ["blocked_id"]),
    listWhere(db, "blocks", "blocker_id", "blocked_id", userId, ["blocker_id"]),
    listIn(db, "profiles", "id, username", "id", rows.map((row) => String(row.other_user_id)), ["id"]),
  ]);
  const blocked = new Set([...blockedByMe.map((row) => String(row.blocked_id)), ...blockingMe.map((row) => String(row.blocker_id))]);
  const usernames = new Map(profiles.map((row) => [String(row.id), typeof row.username === "string" ? row.username : null]));
  return rows.map((row) => {
    const other = String(row.other_user_id);
    return { ...row, other_username: blocked.has(other) ? null : (usernames.get(other) ?? null) };
  });
}

/** Colonnes qui portent le contenu d'un message (texte et envie jointe). */
const MESSAGE_CONTENT_COLUMNS = [
  "body",
  "wish_title",
  "wish_image_url",
  "wish_image_thumb_url",
  "wish_merchant_name",
  "wish_merchant_url",
  "wish_product_match_id",
  "wish_price_min",
  "wish_currency",
  "reply_to_id",
] as const;

/** Les messages tels que `userId` a le droit de les recevoir dans son export
 * (lot « messages, plus de confort », migration 0044) :
 * - un message supprimé par l'AUTRE membre n'y garde jamais son contenu,
 *   même quand la base l'a conservé pour la modération (il avait été signalé
 *   avant) : conservé pour elle, pas pour la personne qui l'a reçu. La
 *   personne qui l'a écrit, elle, le retrouve dans son propre export ;
 * - une publication reçue n'y est jamais désignée (identifiant vidé) : elle
 *   n'est montrée qu'à qui a le droit de la voir, au moment où il regarde.
 * Une base sans 0044 n'a pas ces colonnes : rien ne change. */
export function messagesForExport(rows: ExportRow[], userId: string): ExportRow[] {
  return rows.map((row) => {
    if (row.sender_id === userId) return row;
    const received: ExportRow = typeof row.post_id === "string" ? { ...row, post_id: null } : row;
    if (typeof received.deleted_at !== "string") return received;
    const blanked: ExportRow = { ...received };
    for (const column of MESSAGE_CONTENT_COLUMNS) if (column in blanked) blanked[column] = null;
    if ("shared_post" in blanked) blanked.shared_post = false;
    return blanked;
  });
}

/** Vos « j'aime » sur des messages, avec la conversation et l'autre membre
 * (retrouvés dans ce que l'export contient déjà : aucune lecture de plus).
 * Lot réactions : et votre réaction (`kinds` : la base a la migration 0060 ;
 * sans elle, chaque « j'aime » est un cœur). La valeur de la base est
 * recopiée telle quelle : jamais une réaction changée pour l'export. L'émoji
 * choisi avec le « + » (`emojis` : la base a 0061) prend la place de la clé. */
async function listMessageReactions(db: Db, userId: string, messages: ExportRow[], conversations: ExportRow[], { kinds, emojis }: { kinds: boolean; emojis: boolean }): Promise<ExportRow[]> {
  const rows = await listWhere(db, "message_reactions", kinds && emojis ? "message_id, kind, emoji, created_at" : kinds ? "message_id, kind, created_at" : "message_id, created_at", "user_id", userId, ["created_at", "message_id"]);
  const conversationOf = new Map(messages.map((row) => [String(row.id), String(row.conversation_id)]));
  const otherOf = new Map(conversations.map((row) => [String(row.conversation_id), row.other_user_id]));
  return rows.map((row) => {
    const conversationId = conversationOf.get(String(row.message_id)) ?? null;
    return {
      message_id: row.message_id,
      conversation_id: conversationId,
      other_user_id: (conversationId ? otherOf.get(conversationId) : null) ?? null,
      kind: typeof row.emoji === "string" ? row.emoji : typeof row.kind === "string" ? row.kind : DEFAULT_MESSAGE_REACTION,
      created_at: row.created_at,
    };
  });
}

/** Demandes d'abonnement en attente de la personne : envoyées (`mine` =
 * requester_id) ou reçues (`mine` = target_id), avec l'autre compte et la
 * date. Jamais celle d'un compte en relation de blocage avec elle (un
 * blocage efface les demandes ; filtré quand même, règle 8). */
async function listFollowRequests(db: Db, userId: string, mine: "requester_id" | "target_id", other: "requester_id" | "target_id"): Promise<ExportRow[]> {
  const rows = await listWhere(db, "follow_requests", `${other}, created_at`, mine, userId, ["created_at", other]);
  if (rows.length === 0) return rows;
  const [blockedByMe, blockingMe] = await Promise.all([
    listWhere(db, "blocks", "blocked_id", "blocker_id", userId, ["blocked_id"]),
    listWhere(db, "blocks", "blocker_id", "blocked_id", userId, ["blocker_id"]),
  ]);
  const blocked = new Set([...blockedByMe.map((row) => String(row.blocked_id)), ...blockingMe.map((row) => String(row.blocker_id))]);
  return rows.filter((row) => !blocked.has(String(row[other])));
}

/** Mentions « @pseudo » de la personne : reçues (`mine` = user_id, l'autre
 * compte est l'auteur du commentaire) ou écrites (`mine` = author_id, l'autre
 * compte est le membre mentionné). Jamais celle d'un compte en relation de
 * blocage avec elle (un blocage efface les mentions ; filtré quand même, règle 8). */
async function listMentions(db: Db, userId: string, mine: "user_id" | "author_id", other: "user_id" | "author_id"): Promise<ExportRow[]> {
  const rows = await listWhere(db, "comment_mentions", `comment_id, ${other}, handle, created_at`, mine, userId, ["created_at", "comment_id", other]);
  if (rows.length === 0) return rows;
  const [blockedByMe, blockingMe] = await Promise.all([
    listWhere(db, "blocks", "blocked_id", "blocker_id", userId, ["blocked_id"]),
    listWhere(db, "blocks", "blocker_id", "blocked_id", userId, ["blocker_id"]),
  ]);
  const blocked = new Set([...blockedByMe.map((row) => String(row.blocked_id)), ...blockingMe.map((row) => String(row.blocker_id))]);
  return rows.filter((row) => !blocked.has(String(row[other])));
}

/** Comptes en blocage avec la personne, dans un sens ou dans l'autre. */
async function blockedEitherWay(db: Db, userId: string): Promise<Set<string>> {
  const [blockedByMe, blockingMe] = await Promise.all([
    listWhere(db, "blocks", "blocked_id", "blocker_id", userId, ["blocked_id"]),
    listWhere(db, "blocks", "blocker_id", "blocked_id", userId, ["blocker_id"]),
  ]);
  return new Set([...blockedByMe.map((row) => String(row.blocked_id)), ...blockingMe.map((row) => String(row.blocker_id))]);
}

/** Les membres identifiés sur ses publications (migration 0047). Jamais un
 * compte en relation de blocage avec la personne (un blocage les efface ;
 * filtré quand même, règle 8). */
async function listPeopleTagsMade(db: Db, userId: string): Promise<ExportRow[]> {
  const rows = await listWhere(db, "post_people_tags", "post_id, user_id, created_at", "author_id", userId, ["created_at", "post_id", "user_id"]);
  if (rows.length === 0) return rows;
  const blocked = await blockedEitherWay(db, userId);
  return rows.filter((row) => !blocked.has(String(row.user_id)));
}

/** Les publications des autres où elle est identifiée (migration 0047), avec
 * l'auteur et `post_available` : peut-elle encore la voir (ni masquée, ni
 * hors de sa visibilité, ni d'un compte privé qu'elle ne suit pas) ? Le
 * fichier lisible écrit sinon « publication indisponible ». Jamais un compte
 * en relation de blocage avec elle (règle 8). */
async function listPeopleTagsReceived(fastify: FastifyInstance, userId: string): Promise<ExportRow[]> {
  const db = fastify.supabaseAdmin;
  const rows = await listWhere(db, "post_people_tags", "post_id, author_id, created_at", "user_id", userId, ["created_at", "post_id", "author_id"]);
  if (rows.length === 0) return rows;
  const blocked = await blockedEitherWay(db, userId);
  const kept = rows.filter((row) => !blocked.has(String(row.author_id)));
  const posts = new Map(
    (await listIn(db, "posts", "id, user_id, privacy, hidden_at", "id", kept.map((row) => String(row.post_id)), ["id"])).map((row) => [String(row.id), row])
  );
  const audiences = new Map<string, Audience>();
  for (const part of chunks([...new Set(kept.map((row) => String(row.author_id)))])) {
    for (const [id, audience] of await readAudience(fastify, userId, part, { suspended: false, requested: false })) audiences.set(id, audience);
  }
  return kept.map((row) => {
    const post = posts.get(String(row.post_id));
    const audience = audiences.get(String(row.author_id));
    const privacy = post?.privacy;
    const available =
      post !== undefined && post.hidden_at == null && audience !== undefined && (privacy === "public" || privacy === "followers" || privacy === "private") && postVisibleTo(audience, privacy);
    return { ...row, post_available: available };
  });
}

/** Ses publications enregistrées (migration 0048), avec le nom de la
 * collection (la sienne) et `post_available` : peut-il encore voir la
 * publication (ni masquée, ni hors de sa visibilité, ni d'un compte privé
 * qu'il ne suit pas, ni d'un compte en blocage avec lui) ? L'auteur n'est
 * donné que dans ce cas ; sinon `author_id` est vide (le fichier lisible
 * écrit « une publication indisponible »). */
async function listSavedPosts(fastify: FastifyInstance, userId: string): Promise<ExportRow[]> {
  const db = fastify.supabaseAdmin;
  const rows = await listWhere(db, "saved_posts", "post_id, collection_id, created_at", "user_id", userId, ["created_at", "post_id"]);
  if (rows.length === 0) return rows;
  const collectionIds = [...new Set(rows.map((row) => row.collection_id).filter((id): id is string => typeof id === "string"))];
  const [posts, collections] = await Promise.all([
    listIn(db, "posts", "id, user_id, privacy, hidden_at", "id", rows.map((row) => String(row.post_id)), ["id"]),
    collectionIds.length > 0 ? listIn(db, "collections", "id, user_id, name", "id", collectionIds, ["id"]) : Promise.resolve([] as ExportRow[]),
  ]);
  const postById = new Map(posts.map((row) => [String(row.id), row]));
  // Seulement ses collections (la base le garantit ; relu quand même).
  const collectionName = new Map(collections.filter((row) => row.user_id === userId).map((row) => [String(row.id), row.name]));
  const audiences = new Map<string, Audience>();
  for (const part of chunks([...new Set(posts.map((row) => String(row.user_id)))])) {
    for (const [id, audience] of await readAudience(fastify, userId, part, { suspended: false, requested: false })) audiences.set(id, audience);
  }
  return rows.map((row) => {
    const post = postById.get(String(row.post_id));
    const audience = post ? audiences.get(String(post.user_id)) : undefined;
    const privacy = post?.privacy;
    const available =
      post !== undefined && post.hidden_at == null && audience !== undefined && (privacy === "public" || privacy === "followers" || privacy === "private") && postVisibleTo(audience, privacy);
    const collectionId = typeof row.collection_id === "string" ? row.collection_id : null;
    return {
      post_id: row.post_id,
      collection_id: collectionId,
      collection_name: collectionId !== null ? (collectionName.get(collectionId) ?? null) : null,
      author_id: available ? post.user_id : null,
      post_available: available,
      created_at: row.created_at,
    };
  });
}

/** Ses pages look (migration 0057) : la page copiée, le lien, la copie de
 * l'image (adresse publique de notre stockage), les dates. Jamais
 * l'identifiant de la recherche ni de la proposition (internes). */
async function listSharedLooks(fastify: FastifyInstance, userId: string): Promise<ExportRow[]> {
  const rows = await listWhere(fastify.supabaseAdmin, "shared_looks", "id, token, content, image_path, created_at, expires_at", "user_id", userId, BY_DATE);
  return rows.map((row) => {
    const path = lookImagePath(typeof row.image_path === "string" ? row.image_path : null);
    return {
      id: row.id,
      url: typeof row.token === "string" ? lookUrl(row.token) : null,
      content: row.content,
      image_url: path === null ? null : fastify.supabaseAdmin.storage.from(LOOK_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl,
      created_at: row.created_at,
      expires_at: row.expires_at,
    };
  });
}

/** Ses réponses aux essais publiés (migration 0067), avec la question posée :
 * sans elle, « 0 » ou « 1 » ne dirait rien. */
async function listTryonVotes(db: Db, userId: string): Promise<ExportRow[]> {
  const rows = await listWhere(db, "post_tryon_votes", "post_id, choice, created_at, updated_at", "voter_id", userId, ["created_at", "post_id"]);
  const asked = await listIn(
    db,
    "post_tryons",
    "post_id, vote",
    "post_id",
    rows.map((row) => String(row.post_id)),
    ["post_id"]
  );
  const voteOf = new Map(asked.map((row) => [row.post_id, row.vote]));
  return rows.map((row) => ({ post_id: row.post_id, vote: voteOf.get(row.post_id) ?? null, choice: row.choice, created_at: row.created_at, updated_at: row.updated_at }));
}

export async function collectExport(
  fastify: FastifyInstance,
  userId: string,
  email: string | null
): Promise<{ data: ExportData; failures: string[] }> {
  const db = fastify.supabaseAdmin;
  const failures: string[] = [];
  // Une lecture en échec est notée (par son nom de section, jamais une
  // valeur) : l'export entier échouera.
  async function section<T>(name: string, read: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await read();
    } catch {
      failures.push(name);
      return fallback;
    }
  }
  const none: ExportRow[] = [];
  // Une migration absente donne une section vide : il n'y a rien à lire. Mais
  // quand la base n'a pas répondu à la sonde, on ne sait pas : c'est noté comme
  // une lecture en échec, jamais comme une section vide.
  const present = (name: string, state: SchemaState): boolean => {
    if (state === "unknown") failures.push(name);
    return state === "ready";
  };

  // Tables sans user_id direct (product_matches, post_tagged_pieces,
  // affiliate_conversions) : on récupère d'abord les lignes parentes de
  // l'utilisateur, puis leurs enfants par identifiant — plus simple et
  // plus sûr qu'un filtre sur une ressource jointe.
  // Lot messages : sans la migration 0032, aucune conversation (sections vides).
  const withMessages = present("messages", await messagesSchemaState(fastify));
  // Lot collections : sans la migration 0033, aucune collection (sections vides).
  const withCollections = present("collections", await collectionsSchemaState(fastify));
  // Lot modération des collections : sans la migration 0034, ni masquage ni image retirée.
  const moderatedCollections = withCollections && present("collections", await collectionModerationSchemaState(fastify));
  const [productSearches, posts, affiliateClicks, conversations] = await Promise.all([
    section("productSearches", () => listWhere(db, "product_searches", "*", "user_id", userId, BY_DATE), none),
    section("posts", () => listWhere(db, "posts", "*", "user_id", userId, BY_DATE), none),
    section("affiliateClicks", () => listWhere(db, "affiliate_clicks", "*", "user_id", userId, ["clicked_at", "id"]), none),
    section("conversations", () => (withMessages ? listConversations(db, userId) : Promise.resolve(none)), none),
  ]);
  const searchIds = productSearches.map((s) => s.id as string);
  const postIds = posts.map((p) => p.id as string);
  const clickIds = affiliateClicks.map((c) => c.id as string);
  const conversationIds = conversations.map((c) => c.conversation_id as string);

  const [
    profile,
    productMatches,
    postTaggedPieces,
    affiliateConversions,
    vaultItems,
    wishlistItems,
    followers,
    following,
    reactionsGiven,
    notifications,
    blockedAccounts,
    reportsSubmitted,
    comments,
    consents,
    dataExportRequests,
    piecesSent,
    piecesReceived,
    adminRole,
    suspension,
    moderationDecisionsAboutMe,
    moderationDecisionsTaken,
    resultFeedback,
    messages,
    collections,
  ] = await Promise.all([
    section(
      "profile",
      async () => {
        const { data, error } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();
        if (error) throw error;
        return (data as ExportRow | null) ?? null;
      },
      null
    ),
    section("productMatches", () => listIn(db, "product_matches", "*", "search_id", searchIds, ["created_at", "rank", "id"]), none),
    section("postTaggedPieces", () => listIn(db, "post_tagged_pieces", "*", "post_id", postIds, BY_DATE), none),
    section("affiliateConversions", () => listIn(db, "affiliate_conversions", "*", "affiliate_click_id", clickIds, BY_DATE), none),
    section("vaultItems", () => listWhere(db, "vault_items", "*", "user_id", userId, BY_DATE), none),
    section("wishlistItems", () => listWhere(db, "wishlist_items", "*", "user_id", userId, BY_DATE), none),
    // Clés primaires composées : l'autre colonne de la clé départage.
    section("followers", () => listWhere(db, "follows", "follower_id, created_at", "followee_id", userId, ["created_at", "follower_id"]), none),
    section("following", () => listWhere(db, "follows", "followee_id, created_at", "follower_id", userId, ["created_at", "followee_id"]), none),
    section("reactionsGiven", () => listWhere(db, "post_reactions", "post_id, created_at", "user_id", userId, ["created_at", "post_id"]), none),
    section("notifications", () => listWhere(db, "notifications", "*", "user_id", userId, BY_DATE), none),
    section("blockedAccounts", () => listWhere(db, "blocks", "blocked_id, created_at", "blocker_id", userId, ["created_at", "blocked_id"]), none),
    section("reportsSubmitted", () => listWhere(db, "reports", "*", "reporter_id", userId, BY_DATE), none),
    section("comments", () => listWhere(db, "comments", "*", "user_id", userId, BY_DATE), none),
    section("consents", () => listWhere(db, "consents", "*", "user_id", userId, BY_DATE), none),
    section("dataExportRequests", () => listWhere(db, "data_export_requests", "*", "user_id", userId, ["requested_at", "id"]), none),
    // Lot 5 : pièces envoyées et reçues (instantané de l'envie et adresse de la copie de son image).
    section("piecesSent", () => listWhere(db, "piece_sends", "*", "sender_id", userId, BY_DATE), none),
    section("piecesReceived", () => listWhere(db, "piece_sends", "*", "recipient_id", userId, BY_DATE), none),
    // Modération (lot 5) : rôle d'administrateur, suspension en vigueur,
    // décisions qui vous concernent (jamais le nom de l'administrateur) et,
    // pour un administrateur, celles qu'il a prises.
    section(
      "adminRole",
      async () => {
        const { data, error } = await db.from("admins").select("created_at").eq("user_id", userId).maybeSingle();
        if (error) throw error;
        return (data as ExportRow | null) ?? null;
      },
      null
    ),
    section(
      "suspension",
      async () => {
        const { data, error } = await db.from("suspensions").select("created_at, moderation_action_id").eq("user_id", userId).maybeSingle();
        if (error) throw error;
        return (data as ExportRow | null) ?? null;
      },
      null
    ),
    section("moderationDecisionsAboutMe", () => listWhere(db, "moderation_actions", MODERATION_EXPORT_COLUMNS, "target_user_id", userId, BY_DATE), none),
    section("moderationDecisionsTaken", () => listWhere(db, "moderation_actions", MODERATION_EXPORT_COLUMNS, "admin_id", userId, BY_DATE), none),
    section("resultFeedback", () => listWhere(db, "match_feedback", "*", "user_id", userId, BY_DATE), none),
    // Messages envoyés et reçus, masqués compris (comme les pièces). Jamais
    // le contenu d'un message supprimé par l'autre membre (messagesForExport).
    section("messages", async () => messagesForExport(await listIn(db, "messages", "*", "conversation_id", conversationIds, BY_DATE), userId), none),
    section(
      "collections",
      () =>
        withCollections
          ? listWhere(db, "collections", moderatedCollections ? COLLECTION_EXPORT_COLUMNS_MODERATED : COLLECTION_EXPORT_COLUMNS, "user_id", userId, BY_DATE)
          : Promise.resolve(none),
      none
    ),
  ]);
  const collectionItems = await section("collectionItems", () => (withCollections ? listCollectionItems(db, userId, wishlistItems, moderatedCollections) : Promise.resolve(none)), none);
  // Lot notifications : sans la migration 0035, aucun appareil (section vide).
  // Triés par date, puis par jeton (ordre stable), sans jamais le lire.
  // Lot alertes prix : sans la migration 0036, sections vides. Avec 0036 sans
  // ses garde-fous (0040), les alertes sont coupées mais leurs données sont
  // là : elles sont exportées quand même.
  // Lot « découverte » : avec la migration 0051 (qui demande 0036), les quatre
  // réponses de l'activité de chaque appareil ; sonde illisible : la section
  // échoue (export incomplet, à refaire) plutôt que de les taire.
  const withAlerts = present("wishAlerts", await wishAlertsSchemaState(fastify));
  const alertColumns = alertExportColumns(withAlerts ? await wishAlertsSchemaVersion(fastify) : 1);
  const pushDevices = await section(
    "pushDevices",
    async () => {
      if (!present("pushDevices", await pushSchemaState(fastify))) return none;
      const columns = !withAlerts ? PUSH_DEVICE_EXPORT_COLUMNS : (await activityPushReady(fastify)) ? PUSH_DEVICE_EXPORT_COLUMNS_ACTIVITY : PUSH_DEVICE_EXPORT_COLUMNS_ALERTS;
      return listWhere(db, "push_tokens", columns, "user_id", userId, ["created_at", "token"]);
    },
    none
  );
  const [wishWatches, wishTracking, wishAlertEvents, stockReports] = await Promise.all([
    section(
      "wishWatches",
      async () => (withAlerts ? withWishTitles(await listWhere(db, "wish_watches", alertColumns.watches, "user_id", userId, ["created_at", "wishlist_item_id"]), wishlistItems) : none),
      none
    ),
    section(
      "wishTracking",
      async () => (withAlerts ? withWishTitles(await listWhere(db, "wish_tracking", alertColumns.tracking, "user_id", userId, ["wishlist_item_id"]), wishlistItems) : none),
      none
    ),
    section(
      "wishAlertEvents",
      async () => (withAlerts ? withWishTitles(await listWhere(db, "wish_alert_events", alertColumns.events, "user_id", userId, ["created_on", "id"]), wishlistItems) : none),
      none
    ),
    section("stockReports", () => (withAlerts ? listWhere(db, "stock_reports", alertColumns.reports, "user_id", userId, ["created_on", "id"]) : Promise.resolve(none)), none),
  ]);
  // Essayage virtuel : sans la migration 0042, sections vides.
  const withTryon = present("tryon", await tryonSchemaState(fastify));
  // Les trois formules : sans la migration 0063, ni leurs sections ni leurs colonnes.
  const withFormulas = present("formulas", await formulasSchemaState(fastify));
  const [tryonProfile, tryonEvents, tryonBonusGrants, tryonReports] = await Promise.all([
    section(
      "tryonProfile",
      async () => {
        if (!withTryon) return null;
        const { data, error } = await db.from("tryon_profiles").select(withFormulas ? TRYON_PROFILE_EXPORT_COLUMNS_FORMULAS : TRYON_PROFILE_EXPORT_COLUMNS).eq("user_id", userId).maybeSingle();
        if (error) throw error;
        return (data as ExportRow | null) ?? null;
      },
      null
    ),
    section(
      "tryonEvents",
      () => (withTryon ? listWhere(db, "tryon_events", withFormulas ? TRYON_EVENT_EXPORT_COLUMNS_FORMULAS : TRYON_EVENT_EXPORT_COLUMNS, "user_id", userId, BY_DATE) : Promise.resolve(none)),
      none
    ),
    section("tryonBonusGrants", () => (withTryon ? listWhere(db, "tryon_bonus_grants", TRYON_BONUS_GRANT_EXPORT_COLUMNS, "user_id", userId, BY_DATE) : Promise.resolve(none)), none),
    section("tryonReports", () => (withTryon ? listWhere(db, "tryon_reports", TRYON_REPORT_EXPORT_COLUMNS, "user_id", userId, BY_DATE) : Promise.resolve(none)), none),
  ]);

  // Mémoire des vidéos : lue dès que ses tables existent (0038), même si la
  // mémoire est coupée faute de 0039 : ce qui a été noté doit y figurer.
  const withVideoMemory = present("videoMemory", await videoMemoryStoredState(fastify));
  const [videoSpots, videoConfirmations] = await Promise.all([
    section("videoSpots", () => (withVideoMemory ? listVideoSpots(db, userId) : Promise.resolve(none)), none),
    section("videoConfirmations", () => (withVideoMemory ? listVideoConfirmations(db, userId) : Promise.resolve(none)), none),
  ]);

  // Messages, plus de confort : sans la migration 0044, section vide. Lot
  // réactions : la réaction est lue avec 0060 ; sans elle, un cœur.
  const withMessageActions = withMessages && present("messageReactions", await messageActionsSchemaState(fastify));
  const withReactionKinds = withMessageActions && present("messageReactions", await messageReactionKindsSchemaState(fastify));
  const withReactionEmojis = withReactionKinds && present("messageReactions", await messageReactionEmojisSchemaState(fastify));
  const messageReactions = await section(
    "messageReactions",
    () => (withMessageActions ? listMessageReactions(db, userId, messages, conversations, { kinds: withReactionKinds, emojis: withReactionEmojis }) : Promise.resolve(none)),
    none
  );

  // Compte privé : sans la migration 0045, aucune demande (sections vides).
  const withFollowRequests = await privateAccountsReady(fastify);
  const [followRequestsSent, followRequestsReceived] = await Promise.all([
    section("followRequestsSent", () => (withFollowRequests ? listFollowRequests(db, userId, "requester_id", "target_id") : Promise.resolve(none)), none),
    section("followRequestsReceived", () => (withFollowRequests ? listFollowRequests(db, userId, "target_id", "requester_id") : Promise.resolve(none)), none),
  ]);

  // Commentaires, suite : sans la migration 0046, sections vides.
  const withThreads = await commentThreadsReady(fastify);
  const [commentReactionsGiven, mentionsReceived, mentionsMade] = await Promise.all([
    section(
      "commentReactionsGiven",
      () => (withThreads ? listWhere(db, "comment_reactions", "comment_id, created_at", "user_id", userId, ["created_at", "comment_id"]) : Promise.resolve(none)),
      none
    ),
    section("mentionsReceived", () => (withThreads ? listMentions(db, userId, "user_id", "author_id") : Promise.resolve(none)), none),
    section("mentionsMade", () => (withThreads ? listMentions(db, userId, "author_id", "user_id") : Promise.resolve(none)), none),
  ]);

  // Plusieurs photos, identifications : sans la migration 0047, sections vides.
  const withPostExtras = await postExtrasReady(fastify);
  const [postMedia, peopleTagsMade, peopleTagsReceived] = await Promise.all([
    section(
      "postMedia",
      () => (withPostExtras ? listWhere(db, "post_media", "id, post_id, position, media_url, media_thumb_url, created_at", "user_id", userId, BY_DATE) : Promise.resolve(none)),
      none
    ),
    section("peopleTagsMade", () => (withPostExtras ? listPeopleTagsMade(db, userId) : Promise.resolve(none)), none),
    section("peopleTagsReceived", () => (withPostExtras ? listPeopleTagsReceived(fastify, userId) : Promise.resolve(none)), none),
  ]);

  // Publications enregistrées : sans la migration 0048, section vide.
  const withSavedPosts = await savedPostsReady(fastify);
  const savedPosts = await section("savedPosts", () => (withSavedPosts ? listSavedPosts(fastify, userId) : Promise.resolve(none)), none);

  // Pages look : sans la migration 0057, section vide.
  const withLooks = present("sharedLooks", await lookPagesSchemaState(fastify));
  const sharedLooks = await section("sharedLooks", () => (withLooks ? listSharedLooks(fastify, userId) : Promise.resolve(none)), none);

  // « Avis » : sans la migration 0064, section vide.
  const withShares = present("tryonShares", await sharesSchemaState(fastify));
  const tryonShares = await section(
    "tryonShares",
    () => (withShares ? listWhere(db, "tryon_shares", TRYON_SHARE_EXPORT_COLUMNS, "sender_id", userId, ["created_at", "message_id"]) : Promise.resolve(none)),
    none
  );

  // « Avis dans le Fil » : sans la migration 0067, sections vides.
  const withTryonPosts = present("tryonPosts", await tryonPostsSchemaState(fastify));
  const [tryonPosts, tryonVotes] = await Promise.all([
    section("tryonPosts", () => (withTryonPosts ? listIn(db, "post_tryons", TRYON_POST_EXPORT_COLUMNS, "post_id", postIds, ["created_at", "post_id"]) : Promise.resolve(none)), none),
    section("tryonVotes", () => (withTryonPosts ? listTryonVotes(db, userId) : Promise.resolve(none)), none),
  ]);

  // Quotas par membre : sans la migration 0053, aucun droit et aucun compteur du mois.
  const formulaSections = async () => {
    const [applePeriods, purchaseBonuses, memberUsage, rewardRefs] = await Promise.all([
      section("applePeriods", () => listWhere(db, "apple_transactions", APPLE_PERIOD_EXPORT_COLUMNS, "user_id", userId, ["started_at", "transaction_id"]), none),
      section("purchaseBonuses", () => listWhere(db, "purchase_bonuses", PURCHASE_BONUS_EXPORT_COLUMNS, "user_id", userId, ["granted_at", "id"]), none),
      section("memberUsage", () => listWhere(db, "member_usage", MEMBER_USAGE_EXPORT_COLUMNS, "user_id", userId, ["period_start"]), none),
      section("rewardRefs", () => listWhere(db, "reward_refs", REWARD_REF_EXPORT_COLUMNS, "user_id", userId, ["month"]), none),
    ]);
    return { applePeriods, purchaseBonuses, memberUsage, rewardRefs };
  };

  // Quotas par membre : sans la migration 0053, aucun droit et aucun compteur
  // du mois. Avec 0063, le mois civil ne compte plus rien : la consommation de
  // chaque période (memberUsage) remplace ce compteur.
  const withQuotas = present("memberEntitlements", await memberQuotasSchemaState(fastify));
  const memberEntitlements = await section(
    "memberEntitlements",
    () => (withQuotas ? listWhere(db, "member_entitlements", MEMBER_ENTITLEMENT_EXPORT_COLUMNS, "user_id", userId, ["entitlement"]) : Promise.resolve(none)),
    none
  );
  const formulas = withFormulas ? await formulaSections() : {};
  const monthlyQuota = withQuotas && !withFormulas ? monthlyQuotaForExport(productSearches, tryonEvents, tryonBonusGrants, withTryon, new Date()) : null;

  // Statistiques sur les pièces : sans la migration 0066, aucune clé (l'export reste celui d'avant).
  const withUsage = present("usageEvents", await usageStatsSchemaState(fastify));
  const usageEvents = await section(
    "usageEvents",
    () => (withUsage ? listWhere(db, "usage_events", "kind, day, piece_name, brand, category, price, currency, country, source", "user_id", userId, ["day", "id"]) : Promise.resolve(none)),
    none
  );

  // Achats signalés par une boutique partenaire : sans les migrations 0068 et 0071, aucune clé, de même.
  const withPurchases = present("reportedPurchases", await purchasesSchemaState(fastify));
  const reportedPurchases = await section(
    "reportedPurchases",
    () => (withPurchases ? listWhere(db, "reported_purchases", REPORTED_PURCHASE_EXPORT_COLUMNS, "user_id", userId, ["reported_at", "id"]) : Promise.resolve(none)),
    none
  );

  // Photos masquées ou retirées par la modération : sans la migration 0069, aucune clé, de même.
  const withModeratedPhotos = present("moderatedPhotos", await moderationFilesSchemaState(fastify));
  const moderatedPhotos = await section(
    "moderatedPhotos",
    async () => (withModeratedPhotos ? withTemporaryLinks(fastify, userId, await listWhere(db, "moderation_files", MODERATED_PHOTO_EXPORT_COLUMNS, "user_id", userId, BY_DATE)) : none),
    none
  );

  // Messages à l'équipe : sans la migration 0078, aucune clé, de même. Une réponse pas encore partie n'est à personne.
  const withSupport = present("supportThreads", await supportSchemaState(fastify));
  const supportThreads = await section(
    "supportThreads",
    () =>
      withSupport
        ? listWhere(db, "support_threads", "id, number, topic, language, state, created_at, last_at, waiting_since, closed_at, due_at, app_version, device, screen, error_code, error_at", "user_id", userId, BY_DATE)
        : Promise.resolve(none),
    none
  );
  const supportMessages = await section(
    "supportMessages",
    async () => {
      const threads = supportThreads.map((row) => String(row.id));
      const rows = await listIn(db, "support_messages", "id, thread_id, from_team, body, at, read_at", "thread_id", threads, ["at", "id"]);
      return rows.filter((row) => Date.parse(String(row.at)) <= Date.now());
    },
    none
  );

  // Le pays du compte et les numéros d'essai : sans la migration 0073, aucune clé, de même.
  const withCountry = present("memberCountry", await countrySchemaState(fastify));
  const [memberCountry, tryonProviderJobs] = await Promise.all([
    section("memberCountry", () => (withCountry ? listWhere(db, "member_country", "country, seen_on", "user_id", userId, ["seen_on"]) : Promise.resolve(none)), none),
    section("tryonProviderJobs", () => (withCountry ? listWhere(db, "tryon_provider_jobs", "job, provider, created_at", "user_id", userId, ["created_at", "job"]) : Promise.resolve(none)), none),
  ]);

  const data: ExportData = {
    exportedAt: new Date().toISOString(),
    account: { email },
    profile,
    productSearches,
    productMatches,
    vaultItems,
    wishlistItems,
    posts,
    postTaggedPieces,
    reactionsGiven,
    followers,
    following,
    blockedAccounts,
    reportsSubmitted,
    comments,
    notifications,
    affiliateClicks,
    affiliateConversions,
    consents,
    dataExportRequests,
    piecesSent,
    piecesReceived,
    adminRole,
    suspension,
    moderationDecisionsAboutMe,
    moderationDecisionsTaken,
    resultFeedback,
    conversations,
    messages,
    collections,
    collectionItems,
    pushDevices,
    wishWatches,
    wishTracking,
    wishAlertEvents,
    stockReports,
    tryonProfile,
    tryonEvents,
    tryonBonusGrants,
    tryonReports,
    videoSpots,
    videoConfirmations,
    messageReactions,
    followRequestsSent,
    followRequestsReceived,
    commentReactionsGiven,
    mentionsReceived,
    mentionsMade,
    postMedia,
    peopleTagsMade,
    peopleTagsReceived,
    savedPosts,
    memberEntitlements,
    monthlyQuota,
    ...(withCountry ? { memberCountry, tryonProviderJobs } : {}),
    sharedLooks,
    tryonShares,
    tryonPosts,
    tryonVotes,
    ...formulas,
    ...(withUsage ? { usageEvents } : {}),
    ...(withPurchases ? { reportedPurchases } : {}),
    ...(withModeratedPhotos ? { moderatedPhotos } : {}),
    ...(withSupport ? { supportThreads, supportMessages } : {}),
  };
  return { data, failures };
}
