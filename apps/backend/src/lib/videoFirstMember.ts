// « L'affichage dès le premier membre » (décision du fondateur du 26 décembre 2026) : sous une vidéo, le membre suivant
// voit aussi la pièce qu'UN SEUL membre a trouvée, quand sa recherche est partie de notre lecteur. Ce que rendent GET
// /api/video-links/lookup et « Garder » (POST /api/video-links/keep), derrière l'interrupteur VIDEO_FIRST_MEMBER_ENABLED,
// ÉTEINT par défaut : éteint, la réponse et les lectures sont exactement celles d'avant (la règle des deux membres).
// Lecture seule des tables de 0038 et 0039 : aucune migration, la fonction video_products n'est pas touchée.
//
// Allumé, la liste montrée est une ADDITION :
// - toutes les pièces trouvées par au moins VIDEO_MEMORY_MIN_MEMBERS membres (video_products), comme avant ;
// - plus UNE carte par lien certain (isCertainSpot : recherche partie de notre lecteur depuis CERTAIN_RULE.since) d'un
//   AUTRE membre : le premier résultat de sa recherche que l'on peut montrer (jamais un résultat trouvé avec ses mots
//   tapés, ni une boutique masquée). Ses autres résultats, qui se ressemblent seulement, attendent un deuxième membre.
//   Premier résultat retiré par la modération : cette recherche ne donne rien, jamais le suivant à sa place.
// L'ordre : d'abord les pièces qu'une recherche partie du lecteur a placées en premier (la vraie pièce avant ses
// ressemblances ; la recherche de la personne qui regarde compte ici, sans lui montrer sa propre pièce), puis les
// autres ; dans chaque partie : confirmations, membres, récence — jamais d'après une commission.
//
// Comme video_products : comptes suspendus écartés, et jamais aucun identifiant de membre, de spot, de recherche ni de
// résultat dans la réponse.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { VideoLink, VideoProduct } from "@monapp/shared-types";
import { VIDEO_PRODUCTS_LIMIT } from "@monapp/shared-types";
import { keptMatchRows } from "./searchRows.js";
import { DatabaseReadError, parseDbRows, webUrlOrNull } from "./validation.js";
import { CERTAIN_SOURCES, CONFIRMATION_ROWS, CONFIRMATIONS_MAX, ITEM_ROWS, PRICE, SPOT_ROWS, USER_ROWS, certainSince, isCertainSpot, sourceIdOf } from "./videoFoundPieces.js";
import { SPOT_ITEMS_MAX, readVideoProductRows, toVideoProducts, type VideoProductRow } from "./videoMemory.js";

/** Liens certains lus au plus par vidéo, les plus récents : 10 résultats chacun, sous les 1 000 lignes que la base rend
 * au plus en une lecture. */
export const FIRST_MEMBER_SPOTS_MAX = 50;
/** Pièces d'au moins deux membres lues au plus avant la fusion (le maximum de video_products) : une pièce au-delà des
 * VIDEO_PRODUCTS_LIMIT premières ne doit pas passer pour celle d'un seul membre. */
const MERGED_ROWS_MAX = 50;
/** Les rangs qu'un spot peut rattacher (lib/videoMemory.ts). */
const RANKS = Array.from({ length: SPOT_ITEMS_MAX }, (_, index) => index + 1);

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

type Server = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Ce qu'apportent les liens certains d'une vidéo. */
export interface FirstMembers {
  /** Les pièces d'autres membres, de la plus récente à la plus ancienne. */
  lone: VideoProductRow[];
  /** Les clés placées en premier par une recherche partie du lecteur, celle de la personne qui regarde comprise. */
  top: ReadonlySet<string>;
}

/** Les membres suspendus parmi `userIds` (aucun identifiant : aucune lecture). */
async function suspendedAmong(fastify: Server, userIds: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Set();
  const rows = parseDbRows(USER_ROWS, await fastify.supabaseAdmin.from("suspensions").select("user_id").in("user_id", unique), "Premier membre : suspensions");
  return new Set(rows.map((row) => row.user_id));
}

/** Le premier résultat montrable de chaque lien certain de la vidéo. Lecture impossible : DatabaseReadError. */
async function readFirstMembers(fastify: Server, link: VideoLink, viewerId: string, since: string): Promise<FirstMembers> {
  const none: FirstMembers = { lone: [], top: new Set() };
  const from = Date.parse(since);
  if (!Number.isFinite(from)) return none;
  const sourceId = await sourceIdOf(fastify, link);
  if (!sourceId) return none;
  const spots = parseDbRows(
    SPOT_ROWS,
    await fastify.supabaseAdmin
      .from("video_spots")
      .select("id, user_id, source, search_id, created_at")
      .eq("video_source_id", sourceId)
      .in("source", [...CERTAIN_SOURCES])
      .gte("created_at", new Date(from).toISOString())
      .order("created_at", { ascending: false })
      .limit(FIRST_MEMBER_SPOTS_MAX),
    "Premier membre : spots"
  ).filter((spot) => isCertainSpot({ source: spot.source, createdAt: spot.created_at }, since));
  if (spots.length === 0) return none;

  // La personne attend la réponse : ces quatre lectures partent ensemble.
  const db = fastify.supabaseAdmin;
  const [items, matches, suspended, confirmations] = await Promise.all([
    (async () =>
      parseDbRows(
        ITEM_ROWS,
        await db.from("video_spot_items").select("video_spot_id, product_match_id, product_key").in(
          "video_spot_id",
          spots.map((spot) => spot.id)
        ),
        "Premier membre : éléments"
      ))(),
    (async () =>
      parseDbRows(
        FIRST_ROWS,
        await db
          .from("product_matches")
          .select(FIRST_COLUMNS)
          .in(
            "search_id",
            spots.map((spot) => spot.search_id)
          )
          .in("rank", RANKS)
          .order("rank", { ascending: true }),
        "Premier membre : résultats"
      ))(),
    suspendedAmong(
      fastify,
      spots.map((spot) => spot.user_id)
    ),
    (async () =>
      parseDbRows(
        CONFIRMATION_ROWS,
        await db.from("video_item_confirmations").select("user_id, product_key").eq("video_source_id", sourceId).limit(CONFIRMATIONS_MAX),
        "Premier membre : confirmations"
      ))(),
  ]);

  const attached = new Map(items.map((item) => [`${item.video_spot_id} ${item.product_match_id}`, item.product_key]));
  // Rangés par rang : la première ligne montrable d'une recherche est son premier résultat.
  const firstOf = new Map<string, (typeof matches)[number]>();
  for (const match of matches) {
    if (firstOf.has(match.search_id) || match.origin === "words" || webUrlOrNull(match.merchant_url) === null || keptMatchRows([match]).length === 0) continue;
    firstOf.set(match.search_id, match);
  }

  const top = new Set<string>();
  const found = new Map<string, { match: (typeof matches)[number]; at: number; finders: Set<string> }>();
  for (const spot of spots) {
    if (suspended.has(spot.user_id)) continue;
    const match = firstOf.get(spot.search_id);
    // Détaché du spot (retiré par la modération) : rien, jamais le résultat suivant.
    const key = match && attached.get(`${spot.id} ${match.id}`);
    if (!match || key === undefined) continue;
    top.add(key);
    if (spot.user_id === viewerId) continue;
    const known = found.get(key);
    // Spots du plus récent au plus ancien : la ligne montrée est la plus récente.
    if (known) known.finders.add(spot.user_id);
    else found.set(key, { match, at: Date.parse(spot.created_at), finders: new Set([spot.user_id]) });
  }

  // « C'est bien cette pièce » : jamais de la personne qui l'a trouvée, ni d'un compte suspendu (comme video_products).
  const counted = confirmations.filter((row) => found.has(row.product_key) && !found.get(row.product_key)!.finders.has(row.user_id));
  const silent = await suspendedAmong(
    fastify,
    counted.map((row) => row.user_id)
  );
  const lone = [...found]
    .sort(([keyA, a], [keyB, b]) => b.at - a.at || (keyA < keyB ? -1 : 1))
    .map(([key, { match, finders }]): VideoProductRow => {
      const mine = counted.filter((row) => row.product_key === key);
      return {
        product_key: key,
        product_match_id: match.id,
        product_name: match.product_name,
        brand: match.brand,
        image_url: match.image_url,
        image_hd_url: match.image_hd_url,
        price_min: match.price_min,
        currency: match.currency,
        merchant_name: match.merchant_name,
        merchant_url: match.merchant_url,
        confirmations: mine.filter((row) => !silent.has(row.user_id)).length,
        appearances: finders.size,
        confirmed_by_viewer: mine.some((row) => row.user_id === viewerId),
      };
    });
  return { lone, top };
}

/** Les pièces d'au moins deux membres (dans l'ordre de la base), et celles d'un seul qui n'y sont pas déjà. Logique
 * PURE ; le tri est stable : à égalité, l'ordre de la base, puis celui de `lone` (récence). */
export function withFirstMembers(rows: readonly VideoProductRow[], first: FirstMembers): VideoProductRow[] {
  const known = new Set(rows.map((row) => row.product_key));
  const part = (row: VideoProductRow) => (first.top.has(row.product_key) ? 0 : 1);
  return [...rows, ...first.lone.filter((row) => !known.has(row.product_key))].sort(
    (a, b) => part(a) - part(b) || b.confirmations - a.confirmations || b.appearances - a.appearances
  );
}

/** Toutes les pièces d'une vidéo que la personne `viewerId` peut voir, sans coupe (usage interne : contient
 * l'identifiant des résultats) ; « Garder » y relit la pièce demandée. Interrupteur éteint : exactement
 * readVideoProductRows. Pièces d'un seul membre illisibles : noté au journal, et celles d'au moins deux membres
 * restent. Mémoire illisible : DatabaseReadError. */
export async function readShownRows(fastify: FastifyInstance, link: VideoLink, viewerId: string): Promise<VideoProductRow[]> {
  const since = certainSince();
  if (since === null) return readVideoProductRows(fastify, link, viewerId);
  const [rows, first] = await Promise.all([
    readVideoProductRows(fastify, link, viewerId, MERGED_ROWS_MAX),
    readFirstMembers(fastify, link, viewerId, since).catch((error: unknown) => {
      if (!(error instanceof DatabaseReadError)) throw error;
      fastify.log.error({ error }, "Liens vidéo : pièces d'un seul membre illisibles");
      return null;
    }),
  ]);
  return first ? withFirstMembers(rows, first) : rows;
}

/** Les pièces déjà repérées dans une vidéo, telles que l'app les reçoit : VIDEO_PRODUCTS_LIMIT au plus. */
export async function readShownProducts(fastify: FastifyInstance, link: VideoLink, viewerId: string): Promise<VideoProduct[]> {
  return toVideoProducts(fastify, (await readShownRows(fastify, link, viewerId)).slice(0, VIDEO_PRODUCTS_LIMIT));
}
