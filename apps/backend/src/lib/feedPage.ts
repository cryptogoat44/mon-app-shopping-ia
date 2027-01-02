import type { FastifyInstance } from "fastify";
import { ID_BATCH_SIZE, chunks, readAll, readBatches, type RowsRead } from "./pagedReads.js";
import { shownPosts } from "./visibility.js";

// Une page du fil, quel que soit le nombre de comptes suivis (lot « vitesse
// du serveur », 31 décembre 2026).
//
// Avant : tous les comptes suivis dans l'adresse d'UNE requête. Au-delà
// d'environ 410 abonnements, l'adresse était trop longue : une erreur, après
// 7 s. Maintenant : les comptes suivis sont lus par lots de 150, chaque lot
// rend ses publications les plus récentes, et la page est la tête de leur
// fusion.
//
// Pourquoi c'est exactement la même page : chaque publication n'a qu'un
// auteur, et chaque auteur n'est que dans un lot (ses propres publications,
// dans le premier). Une publication ne peut donc venir que d'un seul lot
// (jamais de doublon), et une publication de la page est forcément parmi les
// `limit` plus récentes de SON lot (jamais de trou). Le curseur (« avant cette
// date ») s'applique à chaque lot. Un seul lot en échec : une erreur, jamais
// une page à laquelle il manquerait des comptes.
// Jusqu'à 150 abonnements : une seule requête, celle d'avant.

export interface FeedPageQuery {
  viewerId: string;
  followeeIds: readonly string[];
  /** Publications à écarter (signalées par le lecteur), filtre « (a,b) » ; null : aucune. */
  excluded: string | null;
  /** Seulement les publications d'avant cette date (curseur de la page précédente). */
  before?: string;
  limit: number;
}

/** Les comptes suivis par ce membre, tous (au-delà de 1 000, la base coupe une
 * lecture simple sans le dire). Lecture impossible : une erreur. */
export async function readFolloweeIds(fastify: FastifyInstance, viewerId: string): Promise<string[]> {
  const rows = await readAll<{ followee_id: string }>(
    "Abonnements du fil",
    () => fastify.supabaseAdmin.from("follows").select("followee_id", { count: "exact" }).eq("follower_id", viewerId),
    ["followee_id"]
  );
  return rows.map((row) => row.followee_id);
}

/** Une date de la base en microsecondes. La base en donne jusqu'à six
 * chiffres et retire les zéros de la fin ; Date.parse s'arrête aux millièmes. */
function microseconds(createdAt: string): number {
  const fraction = /\.(\d+)/.exec(createdAt)?.[1] ?? "";
  return Date.parse(createdAt.replace(/\.\d+/, "")) * 1000 + Number(fraction.slice(0, 6).padEnd(6, "0"));
}

/** Les `limit` publications les plus récentes montrées dans le fil de ce
 * membre : les siennes (toutes, même privées) et celles des comptes qu'il suit
 * (publiques et « abonnés »). Lignes telles que lues, à valider par l'appelant. */
export async function readFeedPage(fastify: FastifyInstance, query: FeedPageQuery): Promise<RowsRead<{ created_at: string }>> {
  const others = query.followeeIds.filter((id) => id !== query.viewerId);
  const lots = others.length > 0 ? chunks(others, ID_BATCH_SIZE) : [[]];
  const read = await readBatches(lots, (lot: string[], index) => {
    // Les identifiants viennent de notre base, jamais du client.
    const visibility = [
      ...(index === 0 ? [`user_id.eq.${query.viewerId}`] : []),
      ...(lot.length > 0 ? [`and(user_id.in.(${lot.join(",")}),privacy.in.(public,followers))`] : []),
    ].join(",");
    let builder = shownPosts(fastify, "*").or(visibility).order("created_at", { ascending: false }).limit(query.limit);
    if (query.excluded) builder = builder.not("id", "in", query.excluded);
    if (query.before) builder = builder.lt("created_at", query.before);
    return builder;
  });
  if (read.error || !read.data || lots.length === 1) return read;
  const at = new Map(read.data.map((row) => [row, microseconds(row.created_at)]));
  return { data: read.data.sort((a, b) => at.get(b)! - at.get(a)!).slice(0, query.limit), error: null };
}
