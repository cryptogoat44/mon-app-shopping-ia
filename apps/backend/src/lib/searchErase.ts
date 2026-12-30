// Effacer l'historique de ses recherches (lot « effacer l'historique »,
// demande du fondateur du 29 novembre 2026, migration FACULTATIVE 0059).
//
// Le membre efface une recherche (appui long sur sa case) ou tout son
// historique (« Effacer » sur l'accueil, ligne dans Réglages). Pour chaque
// recherche visée, dans cet ordre (jamais à moitié visible : la marque
// d'abord, le nettoyage ensuite ; une panne laisse une recherche déjà
// invisible, que l'appel suivant termine) :
//  1. marquée effacée (product_searches.erased_at) et vidée de ce qu'elle dit
//     du membre : lien de la vidéo, mots, message d'erreur, image analysée,
//     image de la vidéo. Restent sa date et ses colonnes techniques, lues par
//     le compte des limites (serpapi_quota_v2, 0053) et par le disjoncteur
//     (lib/searchBreaker.ts) : effacer ne rend jamais de recherches gratuites ;
//  2. sa page look partagée (0057, si la base l'a) s'arrête : la copie de son
//     image est effacée, la page supprimée ;
//  3. son « spot » vidéo (« pièces déjà repérées », 0038) est supprimé ;
//  4. ses propositions sont supprimées, SAUF celles que le membre a gardées
//     (Envies, Vault, pièce taguée dans une publication, pièce envoyée à un
//     ami, envie jointe à un message) : elles restent intactes, avec leur
//     image, leur lien et leurs alertes ;
//  5. une recherche d'un mois civil précédent (heure de Paris) dont aucune
//     pièce n'est gardée est supprimée tout de suite (elle ne compte plus dans
//     aucune limite) ; une recherche jamais lancée (« pending » de plus d'une
//     heure) aussi : elle ne compte jamais.
// Une recherche effacée du mois en cours (ou dont une pièce est gardée) reste
// une ligne sans contenu, invisible partout ; purgeErasedSearches la supprime
// à la première recherche ou au premier effacement du membre fait un mois
// civil plus tard, si aucune de ses pièces n'est encore gardée.
// Avec les trois formules (0063), le mois de chaque membre est glissant : une
// recherche compte encore après la fin du mois civil. La ligne sans contenu est
// alors gardée au moins 60 jours (countedSince).
//
// Sans 0059 (sonde ci-dessous) : rien ne change, les routes répondent
// « indisponible » et l'app ne montre aucun bouton d'effacement.
// Aucun appel payant, aucune IA : seulement la base et le stockage.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { chunks, readAll } from "./pagedReads.js";
import { lookPagesReady, removeLookImages } from "./lookPages.js";
import { parisMidnight } from "./searchCapacityStatus.js";
import { COMPLEMENT_RUNNING_MAX_MS } from "./deferredComplement.js";
import { formulasReady } from "./formulas/formula.js";
import { schemaAbsent, SCHEMA_UNKNOWN_RETRY_MS, type SchemaState } from "./schemaState.js";

/** Sonde refaite au plus toutes les 5 minutes tant que 0059 manque. */
const SCHEMA_RETRY_MS = 5 * 60_000;

let schemaReadyAt: number | null = null;
let schemaMissingAt: number | null = null;
let schemaUnknownAt: number | null = null;
let schemaProbe: Promise<boolean> | null = null;

async function probeSchema(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">): Promise<SchemaState> {
  let code: string | null = null;
  try {
    const { error } = await fastify.supabaseAdmin.from("product_searches").select("erased_at").limit(0);
    if (!error) return "ready";
    code = error.code ?? null;
    if (schemaAbsent(error)) {
      fastify.log.warn({ code }, "Effacement de l'historique indisponible : migration 0059 absente, aucun bouton d'effacement");
      return "absent";
    }
  } catch {
    // Base injoignable : dit juste après.
  }
  fastify.log.warn({ code }, "Effacement de l'historique indisponible : schéma illisible, aucun bouton d'effacement");
  return "unknown";
}

/** La base a-t-elle la migration 0059 ? Mémorisé une fois vu ; absent, un
 * avertissement, puis la sonde n'est refaite qu'au bout de 5 minutes ; base
 * illisible : non aussi, mais seulement 30 secondes. */
export async function searchEraseReady(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, now: () => number = Date.now): Promise<boolean> {
  if (schemaReadyAt !== null) return true;
  if (schemaMissingAt !== null && now() - schemaMissingAt < SCHEMA_RETRY_MS) return false;
  if (schemaUnknownAt !== null && now() - schemaUnknownAt < SCHEMA_UNKNOWN_RETRY_MS) return false;
  schemaProbe ??= probeSchema(fastify)
    .then((state) => {
      if (state === "ready") schemaReadyAt = now();
      else if (state === "absent") schemaMissingAt = now();
      else schemaUnknownAt = now();
      return state === "ready";
    })
    .finally(() => {
      schemaProbe = null;
    });
  return schemaProbe;
}

/** Tests seulement : oublie la sonde. */
export function resetSearchEraseProbe(): void {
  schemaReadyAt = null;
  schemaMissingAt = null;
  schemaUnknownAt = null;
  schemaProbe = null;
}

/** Une ligne de recherche lue avec toutes ses colonnes (`select("*")`) est-elle
 * effacée ? Sans 0059, la colonne n'existe pas : jamais. Les routes qui
 * partent d'une recherche la traitent alors comme inexistante. */
export function isErasedRow(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const erasedAt = (data as { erased_at?: unknown }).erased_at;
  return erasedAt !== undefined && erasedAt !== null;
}

/** Colonnes qui disent quelque chose du membre, vidées à l'effacement. */
export const ERASED_PERSONAL_COLUMNS = ["source_url", "query", "error_message", "screenshot_url", "thumbnail_url"] as const;

/** Une recherche préparée il y a moins d'une heure peut encore être lancée :
 * jamais effacée (comme une recherche « en cours »). */
export const ERASE_PENDING_GRACE_MS = 60 * 60_000;

/** Le début du mois civil en cours, heure de Paris (comme serpapi_quota_v2). */
export function parisMonthStart(now: Date): Date {
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).format(now);
  return parisMidnight(`${month}-01`);
}

/** Avec 0063 : la plus longue période d'un membre (31 jours), et le délai de
 * grâce qu'Apple peut y ajouter (28 jours au plus). */
const COUNTED_DAYS_MAX = 60;

/** Avant cet instant, une recherche ne compte plus dans aucune limite : le mois
 * civil ; avec 0063, jamais moins que la plus longue période d'un membre. */
async function countedSince(fastify: FastifyInstance, now: Date): Promise<Date> {
  const month = parisMonthStart(now);
  if (!(await formulasReady(fastify))) return month;
  return new Date(Math.min(month.getTime(), now.getTime() - COUNTED_DAYS_MAX * 24 * 3_600_000));
}

/** Une recherche par mots (« Que cherchez-vous ? », un appel payant) partie
 * depuis moins de 2 minutes et sans issue encore : en cours. */
export const ERASE_TEXT_RUNNING_MS = 2 * 60_000;

// Lue avec toutes ses colonnes (`*`) : celles de la recherche par mots (0028)
// et des boutiques ensuite (0031) peuvent manquer sur une vieille base.
const CANDIDATE = z.object({
  id: z.string(),
  status: z.string(),
  created_at: z.string(),
  text_requested_at: z.string().nullable().optional(),
  text_status: z.string().nullable().optional(),
  complement_deferred: z.string().nullable().optional(),
  complement_deferred_at: z.string().nullable().optional(),
});
const CANDIDATES = z.array(CANDIDATE);

/** Recherche à laisser telle quelle (409 pour une seule) : lancée (« en
 * cours »), préparée il y a moins d'une heure, ou dont une étape payante est
 * en vol — recherche par mots verrouillée sans issue, boutiques ensuite
 * « running » — : ses propositions arriveraient sinon dans une recherche
 * effacée. Une étape restée bloquée (serveur redémarré) ne bloque pas
 * l'effacement au-delà de 2 minutes (1 minute pour les boutiques ensuite). */
export function searchStillRunning(row: z.infer<typeof CANDIDATE>, now: number): boolean {
  if (row.status === "processing") return true;
  if (row.status === "pending") return Date.parse(row.created_at) > now - ERASE_PENDING_GRACE_MS;
  if (row.text_requested_at && !row.text_status && Date.parse(row.text_requested_at) > now - ERASE_TEXT_RUNNING_MS) return true;
  return row.complement_deferred === "running" && !!row.complement_deferred_at && Date.parse(row.complement_deferred_at) > now - COMPLEMENT_RUNNING_MAX_MS;
}
const MATCH_REFS = z.array(z.object({ id: z.string(), search_id: z.string() }));
const LOOK_ROWS = z.array(z.object({ image_path: z.string().nullable() }));

/** Où une proposition peut être gardée, et par quelle colonne. Les tables
 * des messages (0032) peuvent manquer sur une vieille base : ignorées. */
const KEPT_IN: readonly { table: string; column: string; optional: boolean }[] = [
  { table: "wishlist_items", column: "product_match_id", optional: false },
  { table: "vault_items", column: "product_match_id", optional: false },
  { table: "post_tagged_pieces", column: "product_match_id", optional: false },
  { table: "piece_sends", column: "product_match_id", optional: false },
  { table: "messages", column: "wish_product_match_id", optional: true },
];

/** Table ou colonne absente (base sans la migration). */
function missingSchema(error: { code?: string } | null): boolean {
  return error?.code === "42P01" || error?.code === "42703" || error?.code === "PGRST205";
}

/** Les propositions gardées quelque part, parmi `matchIds`. Lecture
 * impossible : une erreur (rien n'est effacé sans savoir ce qui est gardé). */
export async function keptMatches(fastify: FastifyInstance, matchIds: readonly string[]): Promise<Set<string>> {
  const kept = new Set<string>();
  if (matchIds.length === 0) return kept;
  for (const { table, column, optional } of KEPT_IN) {
    for (const part of chunks(matchIds)) {
      const { data, error } = await fastify.supabaseAdmin.from(table).select(column).in(column, part);
      if (error) {
        if (optional && missingSchema(error)) break;
        throw new Error(`Effacement : lecture de ${table} impossible`);
      }
      for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
        const id = row[column];
        if (typeof id === "string") kept.add(id);
      }
    }
  }
  return kept;
}

/** Les propositions de ces recherches (identifiant et recherche). */
async function matchesOf(fastify: FastifyInstance, searchIds: readonly string[]): Promise<Map<string, string>> {
  const bySearch = new Map<string, string>();
  for (const part of chunks(searchIds)) {
    const rows = await readAll("Effacement : propositions", () => fastify.supabaseAdmin.from("product_matches").select("id, search_id", { count: "exact" }).in("search_id", part), ["id"]);
    const parsed = MATCH_REFS.safeParse(rows);
    if (!parsed.success) throw new Error("Effacement : propositions illisibles");
    for (const row of parsed.data) bySearch.set(row.id, row.search_id);
  }
  return bySearch;
}

/** Pages look de ces recherches (0057) : la copie de chaque image effacée,
 * puis la page supprimée. Sans 0057 : rien. Le stockage refuse : la page
 * est arrêtée quand même (une copie restée n'est liée à rien et ne dit rien
 * du membre ; journalisé par removeLookImages). */
async function stopLookPages(fastify: FastifyInstance, userId: string, searchIds: readonly string[]): Promise<void> {
  if (searchIds.length === 0 || !(await lookPagesReady(fastify))) return;
  for (const part of chunks(searchIds)) {
    const { data, error } = await fastify.supabaseAdmin.from("shared_looks").select("image_path").eq("user_id", userId).in("search_id", part);
    if (error) throw new Error("Effacement : pages look illisibles");
    const rows = LOOK_ROWS.safeParse(data ?? []);
    if (!rows.success) throw new Error("Effacement : pages look illisibles");
    await removeLookImages(
      fastify,
      rows.data.map((row) => row.image_path)
    );
    const { error: deleteError } = await fastify.supabaseAdmin.from("shared_looks").delete().eq("user_id", userId).in("search_id", part);
    if (deleteError) throw new Error("Effacement : pages look non arrêtées");
  }
}

/** Spots vidéo de ces recherches (0038 ; sans elle : rien). */
async function removeVideoSpots(fastify: FastifyInstance, userId: string, searchIds: readonly string[]): Promise<void> {
  for (const part of chunks(searchIds)) {
    const { error } = await fastify.supabaseAdmin.from("video_spots").delete().eq("user_id", userId).in("search_id", part);
    if (error && !missingSchema(error)) throw new Error("Effacement : spots vidéo non supprimés");
    if (error) return;
  }
}

/** Supprime ces recherches du membre (et, par cascade en base, ce qui en dépend encore). */
async function deleteSearchRows(fastify: FastifyInstance, userId: string, ids: readonly string[], onlyStatus?: string): Promise<void> {
  for (const part of chunks(ids)) {
    let query = fastify.supabaseAdmin.from("product_searches").delete().eq("user_id", userId).in("id", part);
    if (onlyStatus) query = query.eq("status", onlyStatus);
    const { error } = await query;
    if (error) throw new Error("Effacement : recherches non supprimées");
  }
}

/** Recherches déjà effacées, d'un mois civil précédent (60 jours au moins
 * avec 0063), dont plus aucune pièce n'est gardée : supprimées pour de bon (elles ne comptent plus dans
 * aucune limite). Appelée à chaque recherche préparée et au début de chaque
 * effacement. Sans 0059 : rien. Renvoie le nombre de recherches supprimées. */
export async function purgeErasedSearches(fastify: FastifyInstance, userId: string, now = new Date()): Promise<number> {
  if (!(await searchEraseReady(fastify))) return 0;
  const before = await countedSince(fastify, now);
  const rows = await readAll(
    "Effacement : recherches effacées",
    () =>
      fastify.supabaseAdmin
        .from("product_searches")
        .select("id", { count: "exact" })
        .eq("user_id", userId)
        .not("erased_at", "is", null)
        .lt("created_at", before.toISOString()),
    ["id"]
  );
  const ids = (rows as { id: string }[]).map((row) => row.id);
  if (ids.length === 0) return 0;
  const matches = await matchesOf(fastify, ids);
  const kept = await keptMatches(fastify, [...matches.keys()]);
  const keptSearches = new Set([...kept].map((matchId) => matches.get(matchId)));
  const gone = ids.filter((id) => !keptSearches.has(id));
  await deleteSearchRows(fastify, userId, gone);
  return gone.length;
}

/** « Résultat incohérent » (routes/matchFeedback.ts) : la proposition
 * vient-elle d'une recherche effacée ? Sans 0059 : jamais (aucune lecture de
 * plus). null : lecture impossible. Seulement pour les routes qui partent
 * d'une recherche : une pièce gardée reste à soi partout ailleurs. */
export async function matchOfErasedSearch(fastify: FastifyInstance, matchId: string): Promise<boolean | null> {
  if (!(await searchEraseReady(fastify))) return false;
  const { data: match, error } = await fastify.supabaseAdmin.from("product_matches").select("search_id").eq("id", matchId).maybeSingle();
  const searchId = (match as { search_id?: unknown } | null)?.search_id;
  if (error) return null;
  if (typeof searchId !== "string") return false;
  const { data: search, error: searchError } = await fastify.supabaseAdmin.from("product_searches").select("erased_at").eq("id", searchId).maybeSingle();
  if (searchError) return null;
  return isErasedRow(search);
}

export type EraseTarget = { ids: readonly string[] } | { all: true };

export interface EraseOutcome {
  /** Recherches marquées effacées (ou supprimées tout de suite). */
  erased: number;
  /** Recherches du membre en cours (ou préparées il y a moins d'une heure) : laissées telles quelles. */
  running: number;
}

/** Efface des recherches du membre `userId` (toujours filtrées sur lui : la
 * recherche d'un autre membre est ignorée, comme une inexistante). Sans
 * 0059, appeler cette fonction est une erreur (les routes vérifient avant).
 * Lecture ou écriture impossible : une erreur, après ce qui a déjà été fait
 * (chaque recherche déjà marquée reste invisible ; un nouvel appel termine). */
export async function eraseSearches(fastify: FastifyInstance, userId: string, target: EraseTarget, now = new Date()): Promise<EraseOutcome> {
  if (!(await searchEraseReady(fastify))) throw new Error("Effacement : migration 0059 absente");
  const db = fastify.supabaseAdmin;
  // D'abord, comme à chaque recherche préparée : les recherches effacées des mois précédents qui peuvent partir.
  await purgeErasedSearches(fastify, userId, now);

  const candidates: z.infer<typeof CANDIDATES> = [];
  if ("all" in target) {
    const rows = await readAll("Effacement : recherches", () => db.from("product_searches").select("*", { count: "exact" }).eq("user_id", userId), ["id"]);
    const parsed = CANDIDATES.safeParse(rows);
    if (!parsed.success) throw new Error("Effacement : recherches illisibles");
    candidates.push(...parsed.data);
  } else {
    for (const part of chunks([...new Set(target.ids)])) {
      const { data, error } = await db.from("product_searches").select("*").eq("user_id", userId).in("id", part);
      const parsed = CANDIDATES.safeParse(data ?? []);
      if (error || !parsed.success) throw new Error("Effacement : recherches illisibles");
      candidates.push(...parsed.data);
    }
  }

  const isRunning = (row: z.infer<typeof CANDIDATE>) => searchStillRunning(row, now.getTime());
  const running = candidates.filter(isRunning).length;
  const neverRun = candidates.filter((row) => row.status === "pending" && !isRunning(row)).map((row) => row.id);
  const finished = candidates.filter((row) => row.status !== "pending" && row.status !== "processing" && !isRunning(row));
  const finishedIds = finished.map((row) => row.id);
  if (finishedIds.length === 0 && neverRun.length === 0) return { erased: 0, running };

  // 1. La marque et les colonnes personnelles vidées : invisibles tout de suite.
  //    Jamais une recherche passée « en cours » entre-temps.
  const blank = Object.fromEntries(ERASED_PERSONAL_COLUMNS.map((column) => [column, null]));
  for (const part of chunks(finishedIds)) {
    const { error } = await db
      .from("product_searches")
      .update({ ...blank, erased_at: now.toISOString() })
      .eq("user_id", userId)
      .in("id", part)
      .is("erased_at", null)
      .neq("status", "processing");
    if (error) throw new Error("Effacement : recherches non marquées");
  }

  const touched = [...finishedIds, ...neverRun];
  // 2. et 3. Page look et spot vidéo.
  await stopLookPages(fastify, userId, touched);
  await removeVideoSpots(fastify, userId, touched);

  // 4. Les propositions non gardées.
  const matches = await matchesOf(fastify, touched);
  const kept = await keptMatches(fastify, [...matches.keys()]);
  const dropped = [...matches.keys()].filter((id) => !kept.has(id));
  for (const part of chunks(dropped)) {
    const { error } = await db.from("product_matches").delete().in("id", part);
    if (error) throw new Error("Effacement : propositions non supprimées");
  }

  // 5. Supprimées tout de suite : jamais lancées, ou d'un mois précédent sans pièce gardée.
  const keptSearches = new Set([...kept].map((matchId) => matches.get(matchId)));
  const before = (await countedSince(fastify, now)).getTime();
  const past = finished.filter((row) => Date.parse(row.created_at) < before && !keptSearches.has(row.id)).map((row) => row.id);
  await deleteSearchRows(fastify, userId, neverRun, "pending");
  await deleteSearchRows(fastify, userId, past);
  return { erased: touched.length, running };
}
