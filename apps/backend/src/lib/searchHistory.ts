// « Récemment spottées » en entier (retours du build 2, lot « historique ») :
// GET /api/searches reçoit deux paramètres FACULTATIFS, `before` (la suite de
// l'historique, plus ancienne que cette date) et `q` (une recherche dans
// l'historique, 2 à 60 caractères). Une app qui n'envoie que `limit` passe
// par l'ancien chemin, inchangé (routes/searches.ts).
//
// Vie privée : les mots de `q` servent seulement à filtrer l'historique de la
// personne qui les tape (ses propres recherches, filtre user_id). Ils ne sont
// ni enregistrés ni écrits dans les journaux : le journal ne note que la route
// déclarée (lib/logPrivacy.ts), une erreur n'y laisse que son code, et rien
// ici ne les passe au journal. Les anciens textes tapés (colonne `query`,
// avant le 27 octobre 2026) ne sont PAS fouillés : seuls le nom de la pièce,
// sa marque et sa boutique le sont.
//
// Une recherche n'apparaît qu'avec une proposition encore montrée (boutiques
// douteuses : keptMatchRows juge toutes les propositions de la recherche
// ensemble). Avec `q`, c'est la PREMIÈRE proposition gardée qui correspond aux
// mots, pas forcément la meilleure : l'app la met en grand à la réouverture.
// Retour du fondateur sur le build 15 (29 décembre 2026) : parmi elles, celle
// que la personne a rangée passe d'abord (`owned` ; lib/keptPieces.ts, shownProposal).
//
// Lectures complètes (lib/pagedReads.ts) : listes d'identifiants par paquets,
// chaque lecture de propositions lue en entier (« Max rows » de Supabase).
// Les mots tapés ne quittent JAMAIS notre serveur : aucune lecture de la base
// ne les porte (pas de filtre `ilike`, qui les mettrait dans l'adresse de la
// demande et donc dans les journaux de Supabase). Les propositions sont lues
// par identifiant de recherche, et le tri se fait ici (matchesHistoryQuery),
// sur les propositions gardées seulement.
//
// Vitesse (lot 7 « fluidité », audit du 18 décembre 2026, cause n° 2 : une
// recherche dans l'historique prenait 4,5 s, 12 à 20 lectures de la base
// l'une après l'autre) : les paquets de propositions d'un tour partent
// ENSEMBLE (5 au plus à la fois) ; pour `q`, le parcours ne lit que les
// colonnes qui servent à trouver la proposition, et la ligne entière n'est
// relue que pour les propositions trouvées, en même temps que leurs
// recherches. Mêmes réponses qu'avant (mêmes lignes, même ordre, mêmes
// limites, même suite) : seules les attentes changent.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { NOTHING_OWNED, shownProposal, type OwnedPieces } from "./keptPieces.js";
import { chunks, readAll } from "./pagedReads.js";
import { keptMatchRows, MATCH_ROW, parseMatchRows, parseSearchRows, type MatchRow, type SearchRow } from "./searchRows.js";
import { DatabaseReadError } from "./validation.js";
import { isErasedRow, searchEraseReady } from "./searchErase.js";

export const HISTORY_QUERY_MIN = 2;
export const HISTORY_QUERY_MAX = 60;

/** Paramètres de GET /api/searches. `before` : date ISO avec fuseau (celle
 * que la réponse donne dans `createdAt`). `q` : les blancs autour retirés,
 * 2 à 60 caractères, sans caractère de contrôle. */
export const recentSearchesQuerySchema = z.object({
  limit: z.coerce.number().int().positive().optional(),
  before: z.iso.datetime({ offset: true }).optional(),
  q: z
    .string()
    .trim()
    .min(HISTORY_QUERY_MIN)
    .max(HISTORY_QUERY_MAX)
    .regex(/^[^\u0000-\u001f\u007f]+$/)
    .optional(),
});

/** Recherches lues à la fois pour chercher dans l'historique (identifiants seulement). */
export const HISTORY_SCAN_BATCH = 100;
/** Au plus tant de recherches parcourues par demande (12 mois d'historique
 * dépassent rarement quelques centaines) : au-delà, la page s'arrête là. */
export const HISTORY_SCAN_MAX = 5000;
/** Suite de l'historique sans `q` : au plus tant de lectures de `limit`
 * recherches pour remplir une page (des recherches sans proposition montrée). */
const PAGE_SCAN_ROUNDS = 5;
/** Recherches dont on relit toutes les propositions d'un coup. */
const MATCH_READ_CHUNK = 20;
/** Lectures de propositions lancées en même temps, au plus (lot 7) : les 5
 * paquets d'un tour de 100 recherches (HISTORY_SCAN_BATCH / MATCH_READ_CHUNK)
 * partent ensemble au lieu de l'un après l'autre ; jamais plus, quelle que
 * soit la longueur de la liste. */
export const MATCH_READS_AT_ONCE = 5;

/** Recherche dans l'historique (`q`, lot 7) : ce qu'il faut lire de CHAQUE
 * proposition parcourue pour trouver celle à montrer : son rang, de quoi
 * juger les boutiques douteuses (keptMatchRows : boutique, prix, devise) et
 * de quoi chercher les mots (matchesHistoryQuery : nom, marque, boutique).
 * Toutes ces colonnes existent depuis 0001 : aucune ne manque sur une base
 * plus ancienne. La ligne entière (« * », la réponse en a besoin) n'est
 * relue que pour les propositions trouvées (20 au plus par page). */
const SCAN_ROW = MATCH_ROW.pick({
  id: true,
  search_id: true,
  rank: true,
  product_name: true,
  brand: true,
  merchant_name: true,
  merchant_url: true,
  price_min: true,
  currency: true,
});
type ScanRow = z.infer<typeof SCAN_ROW>;
const SCAN_ROWS = z.array(SCAN_ROW);
/** Les colonnes demandées à la base : exactement celles de SCAN_ROW. */
export const HISTORY_SCAN_COLUMNS = Object.keys(SCAN_ROW.shape).join(", ");

/** La recherche exacte : les mots se trouvent, sans tenir compte de la
 * casse, dans le nom de la pièce, sa marque ou sa boutique. */
export function matchesHistoryQuery(match: Pick<MatchRow, "product_name" | "brand" | "merchant_name">, q: string): boolean {
  const needle = q.toLowerCase();
  return [match.product_name, match.brand, match.merchant_name].some((value) => typeof value === "string" && value.toLowerCase().includes(needle));
}

/** Une ligne de l'historique : la recherche et la proposition à montrer. */
export interface HistoryEntry {
  row: SearchRow;
  match: MatchRow;
}

const SEARCH_REFS = z.array(z.object({ id: z.string(), created_at: z.string() }));

/** `work` sur chaque élément, `atOnce` à la fois au plus ; les résultats dans
 * l'ordre des éléments (jamais celui des réponses). Une erreur : plus rien
 * n'est lancé et elle est renvoyée (les lectures déjà parties finissent sans
 * effet). */
async function atMost<T, R>(atOnce: number, items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const lane = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index]!).catch((error: unknown) => {
        failed = true;
        throw error;
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, lane));
  return results;
}

/** Toutes les propositions de ces recherches, par rang (lecture complète) :
 * `columns` lues, `parse` les vérifie. Les paquets partent ensemble
 * (MATCH_READS_AT_ONCE au plus) ; leurs lignes sont rangées dans l'ordre des
 * paquets, comme quand ils étaient lus l'un après l'autre. Le compte exact
 * reste demandé : readAll s'en sert pour ne jamais rendre une liste coupée
 * par « Max rows » (il passe par l'index unique search_id, rank de 0001). */
async function allMatches<R extends { search_id: string; rank: number }>(
  fastify: FastifyInstance,
  searchIds: readonly string[],
  columns: string,
  parse: (rows: unknown) => R[] | null
): Promise<Map<string, R[]>> {
  const parts = await atMost(MATCH_READS_AT_ONCE, chunks(searchIds, MATCH_READ_CHUNK), async (part) => {
    const rows = await readAll(
      "Historique : propositions",
      () => fastify.supabaseAdmin.from("product_matches").select(columns, { count: "exact" }).in("search_id", part),
      ["search_id", "rank", "id"]
    );
    const matches = parse(rows);
    if (!matches) throw new DatabaseReadError("Historique : propositions illisibles");
    return matches;
  });
  const bySearch = new Map<string, R[]>();
  for (const matches of parts) {
    for (const match of matches) {
      const list = bySearch.get(match.search_id);
      if (list) list.push(match);
      else bySearch.set(match.search_id, [match]);
    }
  }
  for (const list of bySearch.values()) list.sort((a, b) => a.rank - b.rank);
  return bySearch;
}

function parseScanRows(data: unknown): ScanRow[] | null {
  const parsed = SCAN_ROWS.safeParse(data ?? []);
  return parsed.success ? parsed.data : null;
}

/** Les propositions trouvées par `q`, relues en entier (« * » : la réponse a
 * besoin de toutes leurs colonnes), par identifiant ; lecture complète.
 * Absente (sa recherche effacée entre les deux lectures) : pas dans la table. */
async function shownMatches(fastify: FastifyInstance, matchIds: readonly string[]): Promise<Map<string, MatchRow>> {
  if (matchIds.length === 0) return new Map();
  const rows = await readAll(
    "Historique : propositions trouvées",
    () => fastify.supabaseAdmin.from("product_matches").select("*", { count: "exact" }).in("id", matchIds),
    ["id"]
  );
  const matches = parseMatchRows(rows);
  if (!matches) throw new DatabaseReadError("Historique : propositions illisibles");
  return new Map(matches.map((match) => [match.id, match]));
}

/** Recherches réussies de la personne, des plus récentes aux plus anciennes,
 * plus anciennes que `before` s'il est donné. Jamais une recherche effacée
 * (`hideErased` : la base a la colonne de 0059, lib/searchErase.ts). */
function completedSearches(fastify: FastifyInstance, userId: string, columns: string, before: string | undefined, limit: number, hideErased: boolean) {
  let query = fastify.supabaseAdmin.from("product_searches").select(columns).eq("user_id", userId).eq("status", "completed");
  if (hideErased) query = query.is("erased_at", null);
  if (before) query = query.lt("created_at", before);
  return query.order("created_at", { ascending: false }).limit(limit);
}

/** La suite de l'historique (`before`, sans `q`) : la proposition à montrer
 * de chaque recherche, comme l'ancien chemin, `limit` lignes au plus. */
async function historyPage(fastify: FastifyInstance, userId: string, limit: number, before: string | undefined, owned: OwnedPieces | Promise<OwnedPieces>): Promise<HistoryEntry[]> {
  const entries: HistoryEntry[] = [];
  let cursor = before;
  const hideErased = await searchEraseReady(fastify);
  for (let round = 0; round < PAGE_SCAN_ROUNDS && entries.length < limit; round += 1) {
    const { data, error } = await completedSearches(fastify, userId, "*", cursor, limit, hideErased);
    if (error) throw new DatabaseReadError("Historique : recherches illisibles");
    // Lues avec toutes leurs colonnes : une recherche effacée est écartée même
    // si la sonde de 0059 a échoué (panne passagère), comme dans historySearch.
    const rows = parseSearchRows(Array.isArray(data) ? data.filter((row) => !isErasedRow(row)) : data);
    if (!rows) throw new DatabaseReadError("Historique : recherches illisibles");
    const matches = await allMatches(
      fastify,
      rows.map((row) => row.id),
      "*",
      parseMatchRows
    );
    const mine = await owned;
    for (const row of rows) {
      const top = shownProposal(keptMatchRows(matches.get(row.id) ?? []), mine);
      if (top && entries.length < limit) entries.push({ row, match: top });
    }
    // Une lecture plus courte que demandé n'est pas la fin (« Max rows ») : seule une lecture vide l'est.
    // Une page faite seulement de recherches effacées n'est pas la fin non plus.
    const last: unknown = Array.isArray(data) ? data[data.length - 1] : undefined;
    const lastCreatedAt = typeof last === "object" && last !== null ? (last as { created_at?: unknown }).created_at : undefined;
    if (typeof lastCreatedAt !== "string") break;
    cursor = lastCreatedAt;
  }
  return entries;
}

/** Une recherche dans l'historique (`q`, et `before` pour la suite). */
async function historySearch(fastify: FastifyInstance, userId: string, limit: number, before: string | undefined, q: string, owned: OwnedPieces | Promise<OwnedPieces>): Promise<HistoryEntry[]> {
  const entries: HistoryEntry[] = [];
  let cursor = before;
  const hideErased = await searchEraseReady(fastify);
  for (let scanned = 0; scanned < HISTORY_SCAN_MAX && entries.length < limit; ) {
    const { data, error } = await completedSearches(fastify, userId, "id, created_at", cursor, HISTORY_SCAN_BATCH, hideErased);
    if (error) throw new DatabaseReadError("Historique : recherches illisibles");
    const parsed = SEARCH_REFS.safeParse(data ?? []);
    if (!parsed.success) throw new DatabaseReadError("Historique : recherches illisibles");
    const batch = parsed.data;
    scanned += batch.length;
    // Une lecture plus courte que demandé n'est pas la fin (« Max rows ») : seule une lecture vide l'est.
    if (batch.length === 0) break;

    // Les propositions lues par identifiant (sans les mots), seulement les
    // colonnes du tri ; dans l'ordre de l'historique, la première proposition
    // GARDÉE qui correspond, ici (celle que la personne a rangée d'abord).
    const ids = batch.map((ref) => ref.id);
    const matches = await allMatches(fastify, ids, HISTORY_SCAN_COLUMNS, parseScanRows);
    const mine = await owned;
    const hits = new Map<string, ScanRow>();
    for (const id of ids) {
      const hit = shownProposal(
        keptMatchRows(matches.get(id) ?? []).filter((match) => matchesHistoryQuery(match, q)),
        mine
      );
      if (hit) hits.set(id, hit);
    }
    const candidates = ids.filter((id) => hits.has(id));

    for (const part of chunks(candidates, MATCH_READ_CHUNK)) {
      if (entries.length >= limit) break;
      // Les recherches et leurs propositions trouvées (lignes entières), lues en même temps.
      const [{ data: searchData, error: searchError }, shown] = await Promise.all([
        fastify.supabaseAdmin.from("product_searches").select("*").in("id", part).eq("user_id", userId),
        shownMatches(
          fastify,
          part.map((id) => hits.get(id)!.id)
        ),
      ]);
      if (searchError) throw new DatabaseReadError("Historique : recherches illisibles");
      // Effacée entre les deux lectures : ignorée.
      const rows = parseSearchRows(Array.isArray(searchData) ? searchData.filter((row) => !isErasedRow(row)) : searchData);
      if (!rows) throw new DatabaseReadError("Historique : recherches illisibles");
      const rowById = new Map(rows.map((row) => [row.id, row]));
      for (const id of part) {
        const row = rowById.get(id);
        const hit = shown.get(hits.get(id)!.id);
        if (row && hit && hit.search_id === row.id && entries.length < limit) entries.push({ row, match: hit });
      }
    }
    cursor = batch[batch.length - 1]!.created_at;
  }
  return entries;
}

/** Une page de l'historique pour les nouveaux paramètres. Lecture impossible
 * ou incomplète : DatabaseReadError (jamais une page partielle présentée
 * comme complète). `owned` : les pièces rangées par la personne, déjà en route. */
export function readHistory(
  fastify: FastifyInstance,
  userId: string,
  options: { limit: number; before?: string; q?: string },
  owned: OwnedPieces | Promise<OwnedPieces> = NOTHING_OWNED
): Promise<HistoryEntry[]> {
  return options.q !== undefined ? historySearch(fastify, userId, options.limit, options.before, options.q, owned) : historyPage(fastify, userId, options.limit, options.before, owned);
}
