// Les pièces déjà trouvées depuis une vidéo (build 9, lot « Instagram
// prévisible ») : la carte « À voir dans Instagram » et la page « La pièce
// trouvée depuis cette vidéo », pour une vidéo qu'Instagram ne laisse lire
// que dans son application.
//
// Lecture seule des tables des migrations 0038 et 0039 (aucune migration) ;
// l'attestation passe par la fonction video_confirm de 0038, qui l'accepte
// déjà. Routes additives (routes/videoLinks.ts), derrière l'interrupteur
// VIDEO_FOUND_PIECES_ENABLED, ÉTEINT par défaut. GET /api/video-links/lookup a
// sa propre liste (videoMemory.ts ; videoFirstMember.ts dès le premier membre).
//
// Règles de certitude (décision du fondateur, plan du build 9, partie 9.1,
// point 6) :
// - lien CERTAIN : la recherche est partie de notre lecteur (sources
//   « tiktok_player », « instagram_player ») ET le spot date d'après la
//   publication de la politique qui l'annonce (certainSince : seulement avec
//   le réglage VIDEO_FIRST_MEMBER_SINCE) : la pièce est montrée dès le premier
//   membre, et c'est toujours le PREMIER résultat montrable de sa recherche
//   (readFirstShown) ; retiré par la modération, jamais le suivant à sa place.
//   Un spot plus ancien (les apps des builds 6 à 8 notent déjà ces sources,
//   sous la promesse « au moins deux membres ») reste pour toujours sous la
//   règle des deux membres ;
// - lien PROBABLE : capture d'écran associée à la vidéo dans les 10 minutes
//   (« share », « visual_intelligence », « app », « web ») : montrée
//   seulement quand VIDEO_MEMORY_MIN_MEMBERS membres distincts l'ont trouvée,
//   ou quand la personne qui l'a trouvée a confirmé une pièce de SES
//   résultats (« C'est bien cette pièce » sous « Votre pièce » : attestation).
// Deux recherches qui ont trouvé la même page de boutique (clé « même page »)
// désignent la même pièce : leurs spots forment un seul groupe.
//
// Ce qui sort d'ici : jamais aucun identifiant de membre, de spot, de
// recherche ni de résultat, jamais la certitude, jamais l'image de la
// recherche d'origine, jamais les résultats trouvés avec les mots tapés par
// une personne (origine « words »). Comptes suspendus écartés, comme dans
// video_products.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { VideoFoundPiece, VideoFoundPieceDetail, VideoLink, VideoPieceOffer } from "@monapp/shared-types";
import { VIDEO_PRODUCTS_LIMIT } from "@monapp/shared-types";
import { env } from "../env.js";
import { fetchAffiliateUrls, isAffiliateLink } from "./affiliateLinks.js";
import { parisDayOf } from "./lookPages.js";
import { isListingPage } from "./listingPage.js";
import { displayedSection, keptMatchRows, trustOfferOf } from "./searchRows.js";
import { looksLikeFakeShop } from "./shopTrust.js";
import { DatabaseReadError, parseDbRows, webUrlOrNull } from "./validation.js";
import { SPOT_ITEMS_MAX, VIDEO_MEMORY_MIN_MEMBERS, confirmVideoProduct, productKeyOf } from "./videoMemory.js";

/** Spots lus au plus par vidéo, les plus récents (tenue en charge). */
export const FOUND_PIECES_SPOTS_MAX = 200;
/** Lignes lues au plus de la recherche choisie, sur la page d'une pièce : toutes celles d'une recherche (aujourd'hui 80
 * au plus : 40 de la recherche visuelle, 20 boutiques, 20 pour les mots), pour la relire comme l'écran Résultat (les
 * prix se comparent sur toute la recherche ; les boutiques, rangées après la recherche visuelle, ne sont jamais coupées). */
export const FOUND_PIECE_ROWS_MAX = 100;
/** Confirmations lues au plus par vidéo. */
export const CONFIRMATIONS_MAX = 1_000;
/** Taille des paquets d'identifiants d'un filtre « in » (adresse de la requête bornée). */
const CHUNK = 50;
/** Sources d'un lien certain : la recherche est partie de notre lecteur. */
export const CERTAIN_SOURCES = ["tiktok_player", "instagram_player"] as const;
/** Depuis quand une recherche partie de notre lecteur est un lien certain (montrée dès le premier membre). La politique
 * de confidentialité en ligne depuis le build 6 promet : « une pièce n'est montrée qu'une fois trouvée par au moins deux
 * membres différents : une recherche isolée n'est jamais visible des autres », alors que les apps des builds 6 à 8
 * notent déjà les sources « tiktok_player » et « instagram_player ». Un spot créé AVANT `since` reste donc sous la règle
 * des deux membres, pour toujours. La politique qui annonce l'affichage dès la première personne est dans le code depuis
 * le 9 décembre 2026 et en ligne, avec certitude, depuis le 22 ; la date écrite est plus tardive, pour qu'aucune
 * recherche faite avant la décision du fondateur (26 décembre 2026) ne soit jamais montrée seule. Jamais plus tôt : 1 h
 * du matin à Paris, pour la marge des recherches de la veille au soir (lib/startDay.ts).
 * Cette date ne fait RIEN à elle seule : lire `certainSince`. `null` : aucun spot n'est certain. Un objet, et non une
 * simple constante, pour que les tests puissent la poser (comme env). */
export const CERTAIN_RULE: { since: string | null } = { since: "2026-12-27T00:00:00.000Z" };

/** Premier build de l'app iPhone dont la politique annonce l'affichage dès le premier membre. */
export const FIRST_MEMBER_MIN_BUILD = 9;

/** La date en vigueur : le jour écrit par le fondateur (VIDEO_FIRST_MEMBER_SINCE, env.ts), jamais avant CERTAIN_RULE.
 * `null` (aucun lien n'est certain, la règle des deux membres vaut partout) : réglage absent, ou builds 6 à 8 encore
 * admis par le serveur (APP_MIN_IOS_BUILD), qui affichent l'ancienne promesse à leurs membres. */
export function certainSince(): string | null {
  const day = env.VIDEO_FIRST_MEMBER_SINCE;
  if (day === null || CERTAIN_RULE.since === null || (env.APP_MIN_IOS_BUILD ?? 0) < FIRST_MEMBER_MIN_BUILD) return null;
  return Date.parse(day) > Date.parse(CERTAIN_RULE.since) ? day : CERTAIN_RULE.since;
}

type Server = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Les trois routes répondent-elles ? Seule la valeur exacte "true" les allume (env.ts). */
export function videoFoundPiecesEnabled(): boolean {
  return env.VIDEO_FOUND_PIECES_ENABLED;
}

export function isCertainSource(source: string): boolean {
  return (CERTAIN_SOURCES as readonly string[]).includes(source);
}

/** Lien certain : source de notre lecteur ET spot créé depuis `since` (certainSince). `since` null ou illisible, date
 * du spot illisible : jamais certain (la règle des deux membres s'applique). */
export function isCertainSpot(spot: Pick<FoundSpot, "source" | "createdAt">, since: string | null): boolean {
  if (since === null || !isCertainSource(spot.source)) return false;
  const from = Date.parse(since);
  const at = Date.parse(spot.createdAt);
  return Number.isFinite(from) && Number.isFinite(at) && at >= from;
}

export interface FoundSpot {
  id: string;
  userId: string;
  source: string;
  searchId: string;
  createdAt: string;
  /** Lien certain : la clé du premier résultat montrable de sa recherche (readFirstShown), s'il est encore rattaché au
   * spot. `null` : retiré par la modération, ou aucun ; ce spot ne montre alors rien à lui seul. */
  firstKey: string | null;
}
export interface FoundItem {
  spotId: string;
  productKey: string;
  productMatchId: string;
  /** Rang du résultat dans sa recherche (1 = le premier) ; inconnu : null. */
  rank: number | null;
}
export interface FoundConfirmation {
  userId: string;
  productKey: string;
}
/** Une pièce montrée (usage interne : contient des identifiants, jamais rendus tels quels). */
export interface FoundGroup {
  /** La clé représentante : trouvée par le plus de membres, puis meilleur rang, puis la plus récente ; montrée par un seul
   * lien certain : le premier résultat de sa recherche. */
  productKey: string;
  /** Sa ligne de résultat la plus récente. */
  productMatchId: string;
  /** Toutes les clés du groupe (une même pièce, plusieurs boutiques). */
  keys: string[];
  finders: number;
  /** Confirmations de membres qui n'ont pas apporté la pièce (l'attestation n'en est pas une). */
  confirmations: number;
  lastSeenAt: string;
  /** La recherche dont on montre les résultats : le spot certain le plus récent, sinon attesté, sinon le plus récent. */
  searchId: string;
}

const time = (iso: string): number => {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : 0;
};
const byRecent = (a: FoundSpot, b: FoundSpot) => time(b.createdAt) - time(a.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Les pièces montrées d'une vidéo, d'après ses spots (comptes suspendus déjà retirés par l'appelant), leurs éléments
 * et les confirmations. Logique PURE : triées par confirmations, puis membres, puis récence ; VIDEO_PRODUCTS_LIMIT au
 * plus ; seuls les FOUND_PIECES_SPOTS_MAX spots les plus récents comptent. `certainSince` : la date en vigueur, ou null.
 * `viewerId` : la personne qui regarde ; sa propre pièce, qu'elle est seule à avoir trouvée, ne lui est pas présentée comme
 * celle d'autres membres. */
export function foundPieces(input: {
  spots: readonly FoundSpot[];
  items: readonly FoundItem[];
  confirmations: readonly FoundConfirmation[];
  certainSince: string | null;
  viewerId: string | null;
}): FoundGroup[] {
  const spots = [...input.spots].sort(byRecent).slice(0, FOUND_PIECES_SPOTS_MAX);
  const spotById = new Map(spots.map((spot) => [spot.id, spot]));
  const itemsBySpot = new Map<string, FoundItem[]>();
  for (const item of input.items) {
    if (!spotById.has(item.spotId)) continue;
    const list = itemsBySpot.get(item.spotId) ?? [];
    list.push(item);
    itemsBySpot.set(item.spotId, list);
  }
  const keysOf = (spotId: string) => new Set((itemsBySpot.get(spotId) ?? []).map((item) => item.productKey));

  // Union des spots qui partagent au moins une clé « même page ».
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let current = id;
    while (parent.get(current) !== root) {
      const next = parent.get(current)!;
      parent.set(current, root);
      current = next;
    }
    return root;
  };
  const firstSpotOfKey = new Map<string, string>();
  for (const spot of spots) {
    if (!itemsBySpot.has(spot.id)) continue;
    parent.set(spot.id, spot.id);
  }
  for (const spot of spots) {
    for (const key of keysOf(spot.id)) {
      const first = firstSpotOfKey.get(key);
      if (first === undefined) firstSpotOfKey.set(key, spot.id);
      else {
        const a = find(first);
        const b = find(spot.id);
        if (a !== b) parent.set(b, a);
      }
    }
  }
  const groups = new Map<string, FoundSpot[]>();
  for (const spot of spots) {
    if (!parent.has(spot.id)) continue;
    const root = find(spot.id);
    const list = groups.get(root) ?? [];
    list.push(spot);
    groups.set(root, list);
  }

  const shown: FoundGroup[] = [];
  for (const members of groups.values()) {
    // `members` garde l'ordre du plus récent au plus ancien (spots triés plus haut).
    const users = new Set(members.map((spot) => spot.userId));
    // Un spot de notre lecteur plus ancien que la règle n'est ni certain ni attestable : deux membres, comme avant.
    const certain = members.filter((spot) => spot.firstKey !== null && isCertainSpot(spot, input.certainSince));
    // Attestation : le membre qui a apporté la pièce par une source probable a confirmé une clé de SON spot.
    const attested = members.filter((spot) => !isCertainSource(spot.source) && input.confirmations.some((c) => c.userId === spot.userId && keysOf(spot.id).has(c.productKey)));
    const alone = users.size < VIDEO_MEMORY_MIN_MEMBERS && attested.length === 0;
    if (alone && (certain.length === 0 || users.has(input.viewerId ?? ""))) continue;

    const perKey = new Map<string, { users: Set<string>; bestRank: number | null; latest: number; matchId: string }>();
    for (const spot of members) {
      for (const item of itemsBySpot.get(spot.id) ?? []) {
        const entry = perKey.get(item.productKey);
        const at = time(spot.createdAt);
        if (!entry) {
          perKey.set(item.productKey, { users: new Set([spot.userId]), bestRank: item.rank, latest: at, matchId: item.productMatchId });
          continue;
        }
        entry.users.add(spot.userId);
        if (item.rank !== null && (entry.bestRank === null || item.rank < entry.bestRank)) entry.bestRank = item.rank;
        // Spots du plus récent au plus ancien : la première ligne vue est la plus récente.
        if (at > entry.latest) {
          entry.latest = at;
          entry.matchId = item.productMatchId;
        }
      }
    }
    const keys = [...perKey.keys()].sort();
    // Montrée par le seul lien certain : le premier résultat de la recherche, jamais une de ses ressemblances.
    const candidates = alone ? [...perKey.entries()].filter(([key]) => key === certain[0]!.firstKey) : [...perKey.entries()];
    if (candidates.length === 0) continue;
    const representative = candidates.sort(([keyA, a], [keyB, b]) => {
      if (b.users.size !== a.users.size) return b.users.size - a.users.size;
      if (a.bestRank !== b.bestRank) return a.bestRank === null ? 1 : b.bestRank === null ? -1 : a.bestRank - b.bestRank;
      if (b.latest !== a.latest) return b.latest - a.latest;
      return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
    })[0]!;
    const keySet = new Set(keys);
    const confirmers = new Set(input.confirmations.filter((c) => keySet.has(c.productKey) && !users.has(c.userId)).map((c) => c.userId));
    const chosen = certain[0] ?? attested[0] ?? members[0]!;
    shown.push({
      productKey: representative[0],
      productMatchId: representative[1].matchId,
      keys,
      finders: users.size,
      confirmations: confirmers.size,
      lastSeenAt: members[0]!.createdAt,
      searchId: chosen.searchId,
    });
  }
  shown.sort(
    (a, b) =>
      b.confirmations - a.confirmations ||
      b.finders - a.finders ||
      time(b.lastSeenAt) - time(a.lastSeenAt) ||
      (a.productKey < b.productKey ? -1 : a.productKey > b.productKey ? 1 : 0)
  );
  return shown.slice(0, VIDEO_PRODUCTS_LIMIT);
}

const ID_ROWS = z.array(z.object({ id: z.guid() }));
export const SPOT_ROWS = z.array(z.object({ id: z.guid(), user_id: z.guid(), source: z.string(), search_id: z.guid(), created_at: z.string() }));
export const ITEM_ROWS = z.array(z.object({ video_spot_id: z.guid(), product_match_id: z.guid(), product_key: z.string().regex(/^[0-9a-f]{64}$/) }));
export const CONFIRMATION_ROWS = z.array(z.object({ user_id: z.guid(), product_key: z.string().regex(/^[0-9a-f]{64}$/) }));
export const USER_ROWS = z.array(z.object({ user_id: z.guid() }));
const RANK_ROWS = z.array(z.object({ id: z.guid(), rank: z.number().int().nullable(), origin: z.string().nullable().optional() }));
// numeric : un nombre, ou un texte selon le pilote de la base.
export const PRICE = z.union([z.string(), z.number()]).nullable();
const MATCH_ROWS = z.array(
  z.object({
    id: z.guid(),
    product_name: z.string(),
    brand: z.string().nullable(),
    image_url: z.string(),
    image_hd_url: z.string().nullable().optional(),
    price_min: PRICE,
    currency: z.string().nullable(),
    merchant_name: z.string().nullable(),
    merchant_url: z.string(),
  })
);
const OFFER_ROWS = z.array(
  z.object({
    id: z.guid(),
    rank: z.number().int().nullable(),
    product_name: z.string(),
    brand: z.string().nullable(),
    image_url: z.string(),
    image_hd_url: z.string().nullable().optional(),
    price_min: PRICE,
    currency: z.string().nullable(),
    merchant_name: z.string().nullable(),
    merchant_url: z.string(),
    origin: z.string().nullable().optional(),
    // Ordre des boutiques (0054) : absente sans la migration (d'où select("*"), comme GET /api/searches/:id).
    brand_shop: z.boolean().nullable().optional(),
  })
);
const SEARCH_DAY_ROWS = z.array(z.object({ created_at: z.string() }));
const PIECE_COLUMNS = "id, product_name, brand, image_url, image_hd_url, price_min, currency, merchant_name, merchant_url";
const FIRST_ROWS = z.array(
  z.object({
    id: z.guid(),
    search_id: z.guid(),
    origin: z.string().nullable(),
    product_name: z.string(),
    brand: z.string().nullable(),
    image_url: z.string(),
    image_hd_url: z.string().nullable(),
    price_min: PRICE,
    currency: z.string().nullable(),
    merchant_name: z.string().nullable(),
    merchant_url: z.string(),
  })
);
const FIRST_COLUMNS = "id, search_id, origin, product_name, brand, image_url, image_hd_url, price_min, currency, merchant_name, merchant_url";
export type FirstShown = z.infer<typeof FIRST_ROWS>[number];
/** Les rangs qu'un spot peut rattacher (lib/videoMemory.ts). */
const RANKS = Array.from({ length: SPOT_ITEMS_MAX }, (_, index) => index + 1);

/** Des paquets de CHUNK valeurs, pour un filtre « in ». */
export function chunks<T>(values: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += CHUNK) out.push(values.slice(i, i + CHUNK));
  return out;
}

const priceOf = (value: string | number | null): number | null => {
  if (value === null) return null;
  const price = Number(value);
  return Number.isFinite(price) ? price : null;
};

/** L'identifiant de la vidéo dans la mémoire, ou null (jamais spottée). */
export async function sourceIdOf(fastify: Server, link: VideoLink): Promise<string | null> {
  const rows = parseDbRows(
    ID_ROWS,
    await fastify.supabaseAdmin.from("video_sources").select("id").eq("platform", link.platform).eq("video_key", link.videoKey).limit(1),
    "Pièces trouvées : vidéo"
  );
  return rows[0]?.id ?? null;
}

/** Le rang de chaque résultat, par identifiant, SAUF ceux trouvés avec les mots tapés d'une personne (origine
 * « words ») : absents de la table, ils ne sont jamais montrés aux autres, ni attestés. */
async function ranksOf(fastify: Server, matchIds: readonly string[]): Promise<Map<string, number | null>> {
  const ranks = new Map<string, number | null>();
  for (const part of chunks([...new Set(matchIds)])) {
    const rows = parseDbRows(RANK_ROWS, await fastify.supabaseAdmin.from("product_matches").select("id, rank, origin").in("id", part), "Pièces trouvées : rangs");
    for (const row of rows) if (row.origin !== "words") ranks.set(row.id, row.rank);
  }
  return ranks;
}

/** Le premier résultat que l'on peut montrer aux autres sur la foi d'UNE SEULE recherche, par recherche : jamais un résultat
 * trouvé avec les mots tapés, ni une page de liste (lib/listingPage.ts), ni une boutique masquée, ni une adresse qui imite une marque (looksLikeFakeShop : le prix
 * suspect se juge parmi toutes les offres, qu'on ne relit pas ici ; dans le doute, la suivante). Les lignes d'une recherche
 * tiennent dans CHUNK × SPOT_ITEMS_MAX, sous les 1 000 que la base rend en une lecture. */
export async function readFirstShown(fastify: Server, searchIds: readonly string[]): Promise<Map<string, FirstShown>> {
  const parts = await Promise.all(
    chunks([...new Set(searchIds)]).map(async (part) =>
      parseDbRows(
        FIRST_ROWS,
        await fastify.supabaseAdmin.from("product_matches").select(FIRST_COLUMNS).in("search_id", part).in("rank", RANKS).order("rank", { ascending: true }),
        "Premier membre : résultats"
      )
    )
  );
  const first = new Map<string, FirstShown>();
  for (const match of parts.flat()) {
    if (first.has(match.search_id) || match.origin === "words" || webUrlOrNull(match.merchant_url) === null) continue;
    if (looksLikeFakeShop(match.merchant_url) || isListingPage(match.merchant_url) || keptMatchRows([match]).length === 0) continue;
    first.set(match.search_id, match);
  }
  return first;
}

/** Les pièces montrées d'une vidéo à `viewerId` (identifiants internes compris), ou [] pour une vidéo inconnue. */
async function readGroups(fastify: Server, link: VideoLink, viewerId: string): Promise<FoundGroup[]> {
  const sourceId = await sourceIdOf(fastify, link);
  if (!sourceId) return [];
  const spots = parseDbRows(
    SPOT_ROWS,
    await fastify.supabaseAdmin
      .from("video_spots")
      .select("id, user_id, source, search_id, created_at")
      .eq("video_source_id", sourceId)
      .order("created_at", { ascending: false })
      .limit(FOUND_PIECES_SPOTS_MAX),
    "Pièces trouvées : spots"
  );
  if (spots.length === 0) return [];
  const confirmations = parseDbRows(
    CONFIRMATION_ROWS,
    await fastify.supabaseAdmin.from("video_item_confirmations").select("user_id, product_key").eq("video_source_id", sourceId).limit(CONFIRMATIONS_MAX),
    "Pièces trouvées : confirmations"
  );
  // Comptes suspendus : ni leurs spots, ni leurs confirmations ne comptent tant que la suspension dure.
  const suspended = new Set<string>();
  for (const part of chunks([...new Set([...spots.map((spot) => spot.user_id), ...confirmations.map((row) => row.user_id)])])) {
    const rows = parseDbRows(USER_ROWS, await fastify.supabaseAdmin.from("suspensions").select("user_id").in("user_id", part), "Pièces trouvées : suspensions");
    for (const row of rows) suspended.add(row.user_id);
  }
  const kept = spots.filter((spot) => !suspended.has(spot.user_id));
  const items: { video_spot_id: string; product_match_id: string; product_key: string }[] = [];
  for (const part of chunks(kept.map((spot) => spot.id))) {
    items.push(...parseDbRows(ITEM_ROWS, await fastify.supabaseAdmin.from("video_spot_items").select("video_spot_id, product_match_id, product_key").in("video_spot_id", part), "Pièces trouvées : éléments"));
  }
  const ranks = await ranksOf(
    fastify,
    items.map((item) => item.product_match_id)
  );
  // Liens certains seulement (aucun quand le réglage est absent : aucune lecture de plus).
  const since = certainSince();
  const first = await readFirstShown(
    fastify,
    kept.filter((spot) => isCertainSpot({ source: spot.source, createdAt: spot.created_at }, since)).map((spot) => spot.search_id)
  );
  const attached = new Map(items.map((item) => [`${item.video_spot_id} ${item.product_match_id}`, item.product_key]));
  const firstKeyOf = (spot: (typeof kept)[number]) => attached.get(`${spot.id} ${first.get(spot.search_id)?.id}`) ?? null;
  return foundPieces({
    spots: kept.map((spot) => ({ id: spot.id, userId: spot.user_id, source: spot.source, searchId: spot.search_id, createdAt: spot.created_at, firstKey: firstKeyOf(spot) })),
    // Un résultat trouvé avec des mots tapés (ou disparu) ne compte pas.
    items: items.filter((item) => ranks.has(item.product_match_id)).map((item) => ({ spotId: item.video_spot_id, productKey: item.product_key, productMatchId: item.product_match_id, rank: ranks.get(item.product_match_id) ?? null })),
    confirmations: confirmations.filter((row) => !suspended.has(row.user_id)).map((row) => ({ userId: row.user_id, productKey: row.product_key })),
    certainSince: since,
    viewerId,
  });
}

/** Les pièces, telles que l'app les reçoit (lien affilié s'il existe ; sans lien web ordinaire : pas montrée). */
async function piecesOf(fastify: FastifyInstance, groups: readonly FoundGroup[]): Promise<{ group: FoundGroup; piece: VideoFoundPiece }[]> {
  if (groups.length === 0) return [];
  const rows = parseDbRows(
    MATCH_ROWS,
    await fastify.supabaseAdmin
      .from("product_matches")
      .select(PIECE_COLUMNS)
      .in(
        "id",
        groups.map((group) => group.productMatchId)
      ),
    "Pièces trouvées : résultats"
  );
  // Boutique masquée depuis par le fondateur (lib/shopTrust.ts) : la pièce n'est plus montrée, comme sur l'écran Résultat.
  const byId = new Map(rows.filter((row) => webUrlOrNull(row.merchant_url) !== null && keptMatchRows([row]).length === 1).map((row) => [row.id, row]));
  const affiliateUrls = await fetchAffiliateUrls(fastify, [...byId.keys()]);
  return groups.flatMap((group) => {
    const row = byId.get(group.productMatchId);
    // Une seule personne, une adresse qui imite une marque : pas montrée (comme readFirstShown).
    if (!row || (group.finders < VIDEO_MEMORY_MIN_MEMBERS && looksLikeFakeShop(row.merchant_url))) return [];
    const affiliateUrl = affiliateUrls.get(row.id) ?? null;
    const piece: VideoFoundPiece = {
      productKey: group.productKey,
      productName: row.product_name,
      brand: row.brand,
      imageUrl: row.image_hd_url ?? row.image_url,
      priceMin: priceOf(row.price_min),
      currency: row.currency?.trim() || null,
      merchantName: row.merchant_name,
      merchantUrl: affiliateUrl ?? row.merchant_url,
      isAffiliate: isAffiliateLink(affiliateUrl, row.merchant_url),
      finders: group.finders,
      confirmations: group.confirmations,
    };
    return [{ group, piece }];
  });
}

/** Les pièces déjà trouvées depuis une vidéo, sans aucun identifiant. Vidéo inconnue : []. Lecture impossible :
 * DatabaseReadError. */
export async function readFoundPieces(fastify: FastifyInstance, link: VideoLink, viewerId: string): Promise<VideoFoundPiece[]> {
  return (await piecesOf(fastify, await readGroups(fastify, link, viewerId))).map(({ piece }) => piece);
}

/** La page d'une pièce : la pièce montrée qui contient cette clé, et « Cette pièce dans d'autres boutiques » de la
 * recherche choisie, relue comme l'écran Résultat la montre (boutiques douteuses : retirées, mentions, ordre ;
 * FOUND_PIECE_ROWS_MAX lignes lues au plus). Comme la page look (lookPages.ts, buildLookContent) : seulement les offres
 * d'origine « shopping » (la même pièce dans d'autres boutiques), et seulement si la pièce est celle que la recherche a
 * identifiée (une de ces boutiques, ou la première proposition visuelle) ; les autres propositions visuelles sont des
 * pièces qui se ressemblent seulement : jamais présentées comme la même pièce. Jamais les résultats trouvés avec les
 * mots tapés d'une personne. Pièce non montrée : null. */
export async function readFoundPiece(fastify: FastifyInstance, link: VideoLink, viewerId: string, productKey: string): Promise<VideoFoundPieceDetail | null> {
  const groups = await readGroups(fastify, link, viewerId);
  const group = groups.find((candidate) => candidate.keys.includes(productKey));
  if (!group) return null;
  const [shown] = await piecesOf(fastify, [group]);
  if (!shown) return null;
  const days = parseDbRows(SEARCH_DAY_ROWS, await fastify.supabaseAdmin.from("product_searches").select("created_at").eq("id", group.searchId).limit(1), "Pièces trouvées : jour de la recherche");
  // Le jour de Paris, comme la page look : une recherche faite à 0 h 30 le 4 décembre est « du 4 décembre ».
  const notedOn = days[0] ? parisDayOf(days[0].created_at) : null;
  if (notedOn === null) throw new DatabaseReadError("Pièces trouvées : jour de la recherche illisible");
  const rows = parseDbRows(
    OFFER_ROWS,
    await fastify.supabaseAdmin.from("product_matches").select("*").eq("search_id", group.searchId).order("rank", { ascending: true }).limit(FOUND_PIECE_ROWS_MAX),
    "Pièces trouvées : boutiques"
  );
  // Chaque section jugée parmi toutes les propositions de la recherche, comme l'écran Résultat (searchRows.ts,
  // trustedMatches) : mêmes offres retirées, mêmes mentions, même ordre. Les résultats trouvés avec les mots tapés
  // d'une personne ne servent qu'à comparer les prix, comme sur son écran : jamais montrés.
  const originOf = (row: (typeof rows)[number]) => row.origin ?? "lens";
  const othersThan = (origin: string) => rows.filter((row) => originOf(row) !== origin).map(trustOfferOf);
  const shownLens = displayedSection(
    "lens",
    rows.filter((row) => originOf(row) === "lens"),
    othersThan("lens")
  );
  const shownShopping = displayedSection(
    "shopping",
    rows.filter((row) => originOf(row) === "shopping"),
    othersThan("shopping")
  ).filter(({ row }) => webUrlOrNull(row.merchant_url) !== null);
  const pieceKey = shown.piece.productKey;
  const identified = shownShopping.some(({ row }) => productKeyOf(row.merchant_url) === pieceKey) || (shownLens[0] !== undefined && productKeyOf(shownLens[0].row.merchant_url) === pieceKey);
  const seen = new Set([pieceKey]);
  const offered = (identified ? shownShopping : []).filter(({ row }) => {
    // Une boutique une seule fois, jamais la pièce elle-même.
    const key = productKeyOf(row.merchant_url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const affiliateUrls = await fetchAffiliateUrls(
    fastify,
    offered.map(({ row }) => row.id)
  );
  const offers: VideoPieceOffer[] = offered.map(({ row, review }) => {
    const affiliateUrl = affiliateUrls.get(row.id) ?? null;
    return {
      productName: row.product_name,
      brand: row.brand,
      imageUrl: row.image_hd_url ?? row.image_url,
      // Jamais le prix d'une page de liste (trustOfferOf, lib/listingPage.ts).
      priceValue: trustOfferOf(row).priceValue ?? null,
      currency: trustOfferOf(row).currency?.trim() || null,
      merchantName: row.merchant_name,
      merchantUrl: affiliateUrl ?? row.merchant_url,
      isAffiliate: isAffiliateLink(affiliateUrl, row.merchant_url),
      mark: review.mark,
    };
  });
  return { piece: shown.piece, offers, notedOn };
}

export type AttestOutcome = "attested" | "not_needed" | "spot_not_found";

/** « C'est bien cette pièce » sur ses propres résultats : le spot DE CE MEMBRE pour cette recherche et cette vidéo
 * (sinon « spot_not_found ») ; source certaine : rien à écrire (« not_needed ») ; sinon la clé de son élément de
 * meilleur rang est confirmée par video_confirm (0038). Lecture ou écriture impossible : DatabaseReadError. */
export async function attestVideoPiece(fastify: FastifyInstance, userId: string, link: VideoLink, searchId: string): Promise<AttestOutcome> {
  const sourceId = await sourceIdOf(fastify, link);
  if (!sourceId) return "spot_not_found";
  const spots = parseDbRows(
    z.array(z.object({ id: z.guid(), source: z.string() })),
    await fastify.supabaseAdmin.from("video_spots").select("id, source").eq("video_source_id", sourceId).eq("user_id", userId).eq("search_id", searchId).limit(1),
    "Attestation : spot"
  );
  const spot = spots[0];
  if (!spot) return "spot_not_found";
  if (isCertainSource(spot.source)) return "not_needed";
  const items = parseDbRows(
    z.array(z.object({ product_match_id: z.guid(), product_key: z.string().regex(/^[0-9a-f]{64}$/) })),
    await fastify.supabaseAdmin.from("video_spot_items").select("product_match_id, product_key").eq("video_spot_id", spot.id),
    "Attestation : éléments"
  );
  if (items.length === 0) return "spot_not_found";
  const ranks = await ranksOf(
    fastify,
    items.map((item) => item.product_match_id)
  );
  const counted = items.filter((item) => ranks.has(item.product_match_id));
  if (counted.length === 0) return "spot_not_found";
  const best = [...counted].sort((a, b) => {
    const rankA = ranks.get(a.product_match_id) ?? null;
    const rankB = ranks.get(b.product_match_id) ?? null;
    if (rankA !== rankB) return rankA === null ? 1 : rankB === null ? -1 : rankA - rankB;
    return a.product_key < b.product_key ? -1 : a.product_key > b.product_key ? 1 : 0;
  })[0]!;
  const outcome = await confirmVideoProduct(fastify, userId, link, best.product_key);
  return outcome === "ok" || outcome === "already_confirmed" ? "attested" : "spot_not_found";
}
