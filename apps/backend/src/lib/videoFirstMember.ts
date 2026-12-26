// « L'affichage dès le premier membre » (décision du fondateur du 26 décembre 2026) : sous une vidéo, le membre suivant
// voit aussi la pièce qu'UN SEUL membre a trouvée, quand sa recherche est partie de notre lecteur. Ce que rendent GET
// /api/video-links/lookup et « Garder » (POST /api/video-links/keep), derrière le réglage VIDEO_FIRST_MEMBER_SINCE,
// ÉTEINT par défaut : éteint, la réponse et les lectures sont exactement celles d'avant (la règle des deux membres).
// Lecture seule des tables de 0038 et 0039 : aucune migration, la fonction video_products n'est pas touchée.
//
// Allumé, la liste montrée est une ADDITION :
// - toutes les pièces trouvées par au moins VIDEO_MEMORY_MIN_MEMBERS membres (video_products), comme avant ;
// - plus UNE carte par lien certain (isCertainSpot : recherche partie de notre lecteur depuis certainSince) d'un AUTRE
//   membre : le premier résultat de sa recherche que l'on peut montrer (readFirstShown, la même règle que la carte
//   « À voir dans Instagram »). Ses autres résultats, qui se ressemblent seulement, attendent un deuxième membre.
//   Premier résultat retiré par la modération : cette recherche ne donne rien, jamais le suivant à sa place.
// L'ordre : d'abord les pièces que d'autres membres ont confirmées (« C'est bien cette pièce ») ; puis celles qu'une
// recherche partie du lecteur a placées en premier (la vraie pièce avant ses ressemblances ; la recherche de la personne
// qui regarde compte ici, sans lui montrer sa propre pièce) ; puis les autres ; à égalité : confirmations, membres,
// récence — jamais d'après une commission. Les cartes d'un seul membre ne prennent jamais plus de LONE_CARDS_MAX places
// à celles d'au moins deux membres.
//
// Comme video_products : comptes suspendus écartés, et jamais aucun identifiant de membre, de spot, de recherche ni de
// résultat dans la réponse.
import type { FastifyInstance } from "fastify";
import type { VideoLink, VideoProduct } from "@monapp/shared-types";
import { VIDEO_PRODUCTS_LIMIT } from "@monapp/shared-types";
import { DatabaseReadError, parseDbRows } from "./validation.js";
import {
  CERTAIN_SOURCES,
  CONFIRMATION_ROWS,
  CONFIRMATIONS_MAX,
  ITEM_ROWS,
  SPOT_ROWS,
  USER_ROWS,
  certainSince,
  chunks,
  isCertainSpot,
  readFirstShown,
  sourceIdOf,
  type FirstShown,
} from "./videoFoundPieces.js";
import { readVideoProductRows, toVideoProducts, type VideoProductRow } from "./videoMemory.js";

/** Liens certains lus au plus par vidéo, les plus récents : 10 résultats chacun, sous les 1 000 lignes que la base rend
 * au plus en une lecture. */
export const FIRST_MEMBER_SPOTS_MAX = 50;
/** Pièces d'au moins deux membres lues au plus avant la fusion (le maximum de video_products) : une pièce au-delà des
 * VIDEO_PRODUCTS_LIMIT premières ne doit pas passer pour celle d'un seul membre. */
const MERGED_ROWS_MAX = 50;
/** Cartes d'un seul membre montrées au plus, tant que des pièces d'au moins deux membres attendent une place. */
export const LONE_CARDS_MAX = 6;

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
  const parts = await Promise.all(
    chunks(unique).map(async (part) => parseDbRows(USER_ROWS, await fastify.supabaseAdmin.from("suspensions").select("user_id").in("user_id", part), "Premier membre : suspensions"))
  );
  return new Set(parts.flat().map((row) => row.user_id));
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
  const [items, firstOf, suspended, confirmations] = await Promise.all([
    (async () =>
      parseDbRows(
        ITEM_ROWS,
        await db.from("video_spot_items").select("video_spot_id, product_match_id, product_key").in(
          "video_spot_id",
          spots.map((spot) => spot.id)
        ),
        "Premier membre : éléments"
      ))(),
    readFirstShown(
      fastify,
      spots.map((spot) => spot.search_id)
    ),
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

  const top = new Set<string>();
  const found = new Map<string, { match: FirstShown; at: number; finders: Set<string> }>();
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
 * PURE ; le tri est stable : à égalité, l'ordre de la base, puis celui de `lone` (récence). Au-delà de
 * VIDEO_PRODUCTS_LIMIT, les cartes d'un seul membre cèdent la place, sauf LONE_CARDS_MAX d'entre elles. */
export function withFirstMembers(rows: readonly VideoProductRow[], first: FirstMembers): VideoProductRow[] {
  const known = new Set(rows.map((row) => row.product_key));
  const part = (row: VideoProductRow) => (row.confirmations > 0 ? 0 : first.top.has(row.product_key) ? 1 : 2);
  let places = Math.max(LONE_CARDS_MAX, VIDEO_PRODUCTS_LIMIT - rows.length);
  return [...rows, ...first.lone.filter((row) => !known.has(row.product_key))]
    .sort((a, b) => part(a) - part(b) || b.confirmations - a.confirmations || b.appearances - a.appearances)
    .filter((row) => known.has(row.product_key) || places-- > 0)
    .slice(0, VIDEO_PRODUCTS_LIMIT);
}

/** Les pièces déjà repérées dans une vidéo, telles que l'app les reçoit : VIDEO_PRODUCTS_LIMIT au plus. Réglage absent :
 * exactement readVideoProductRows. Pièces d'un seul membre illisibles : noté au journal, et celles d'au moins deux membres
 * restent. Mémoire illisible : DatabaseReadError. */
export async function readShownProducts(fastify: FastifyInstance, link: VideoLink, viewerId: string): Promise<VideoProduct[]> {
  const since = certainSince();
  if (since === null) return toVideoProducts(fastify, await readVideoProductRows(fastify, link, viewerId));
  const [rows, first] = await Promise.all([
    readVideoProductRows(fastify, link, viewerId, MERGED_ROWS_MAX),
    readFirstMembers(fastify, link, viewerId, since).catch((error: unknown): FirstMembers => {
      if (!(error instanceof DatabaseReadError)) throw error;
      fastify.log.error({ error }, "Liens vidéo : pièces d'un seul membre illisibles");
      return { lone: [], top: new Set() };
    }),
  ]);
  return toVideoProducts(fastify, withFirstMembers(rows, first));
}

/** « Garder » : la pièce `productKey` de cette vidéo, si la personne `viewerId` peut la voir, même au-delà des cartes
 * montrées (usage interne : contient l'identifiant du résultat) ; sinon null. Lecture impossible : DatabaseReadError,
 * jamais « pas repérée dans cette vidéo » alors qu'on n'a pas pu lire. */
export async function readShownRow(fastify: FastifyInstance, link: VideoLink, viewerId: string, productKey: string): Promise<VideoProductRow | null> {
  const since = certainSince();
  const wanted = (row: VideoProductRow) => row.product_key === productKey;
  const known = (await readVideoProductRows(fastify, link, viewerId, since === null ? undefined : MERGED_ROWS_MAX)).find(wanted);
  if (known || since === null) return known ?? null;
  return (await readFirstMembers(fastify, link, viewerId, since)).lone.find(wanted) ?? null;
}
