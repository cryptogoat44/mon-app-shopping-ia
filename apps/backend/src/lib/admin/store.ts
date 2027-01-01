// La base du site d'administration (migration 0070). Le serveur ne fait que
// lire ces tables : toutes les écritures passent par les fonctions de la
// migration. Chaque réponse est relue avec zod. Une base muette n'est JAMAIS un
// « oui » : AdminDbError, donc un refus.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SUPPORT_TOPICS } from "@monapp/shared-types";
import { functionAbsent, schemaAbsent } from "../schemaState.js";

export const TIMEOUT_MS = 6_000;
/** Lu pendant qu'un membre signale un contenu : il n'attend pas la base. */
const ABSENCE_TIMEOUT_MS = 1_500;
export type Db = Pick<FastifyInstance, "supabaseAdmin">;

/** absent : la migration 0070 manque ; unavailable : la base n'a pas répondu. */
export class AdminDbError extends Error {
  constructor(readonly why: "absent" | "unavailable") {
    super("Base du site d'administration");
  }
}

export async function call<T>(fastify: Db, fn: string, args: Record<string, unknown>, answer: z.ZodType<T>): Promise<T> {
  let result: { data: unknown; error: { code?: string } | null };
  try {
    result = await fastify.supabaseAdmin.rpc(fn, args).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
  } catch {
    throw new AdminDbError("unavailable");
  }
  if (result.error) throw new AdminDbError(functionAbsent(result.error) || schemaAbsent(result.error) ? "absent" : "unavailable");
  const parsed = answer.safeParse(result.data);
  if (!parsed.success) throw new AdminDbError("unavailable");
  return parsed.data;
}

export const TIME = z.string().refine((value) => !Number.isNaN(Date.parse(value)));
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const one = <T extends z.ZodRawShape>(shape: T) => z.array(z.object(shape)).length(1).transform((rows) => rows[0]!);

const ENTER = one({
  verdict: z.enum(["ok", "limited", "stopped", "locked", "session_none", "session_closed"]),
  session_id: z.number().int().nullable(),
  opened_at: TIME.nullable(),
  expires_at: TIME.nullable(),
  code_fresh: z.boolean(),
  read_only: z.boolean().nullable(),
  locked_until: TIME.nullable(),
  stopped_at: TIME.nullable(),
  absence_since: TIME.nullable(),
  absence_until: DAY.nullable(),
});
export type EnterAnswer = z.infer<typeof ENTER>;

/** Contrôles 4, 5 et 6 en un seul passage : limites, frein, session. */
export function enter(fastify: Db, action: string, limit: { hour: number; day: number }, tokenHash: string | null, passHash: string): Promise<EnterAnswer> {
  return call(fastify, "admin_enter", { p_action: action, p_hour: limit.hour, p_day: limit.day, p_token_hash: tokenHash, p_gate_hash: passHash }, ENTER);
}

/** Qui agit, et d'où : pour le journal. Des mots de listes fermées. */
export interface Actor {
  sessionId: number | null;
  device: string | null;
  country: string | null;
}

/** g : un geste ; c : une connexion ; l : une consultation (migration 0079). */
export type JournalKind = "g" | "c" | "l";

export interface JournalLine extends Actor {
  kind: JournalKind;
  action: string;
  outcome: "done" | "refused" | "failed";
  accountId: string | null;
  reason?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  codeAsked?: boolean;
  targetUserId?: string | null;
  about?: number | null;
}

export function writeJournal(fastify: Db, line: JournalLine): Promise<number> {
  return call(
    fastify,
    "admin_note",
    {
      p_kind: line.kind,
      p_action: line.action,
      p_outcome: line.outcome,
      p_session: line.sessionId,
      p_account: line.accountId,
      p_reason: line.reason ?? null,
      p_old: line.oldValue ?? null,
      p_new: line.newValue ?? null,
      p_code: line.codeAsked ?? false,
      p_device: line.device,
      p_country: line.country,
      p_target: line.targetUserId ?? null,
      p_about: line.about ?? null,
    },
    z.number().int().positive()
  );
}

export function beginAttempt(fastify: Db, codeHash: string | null, evenStopped = false): Promise<"ok" | "used" | "locked" | "stopped"> {
  return call(fastify, "admin_attempt", { p_code_hash: codeHash, p_even_stopped: evenStopped }, z.enum(["ok", "used", "locked", "stopped"]));
}

export function failAttempt(fastify: Db, action: string, actor: Actor): Promise<{ left_count: number; locked: boolean }> {
  return call(
    fastify,
    "admin_attempt_failed",
    { p_action: action, p_session: actor.sessionId, p_device: actor.device, p_country: actor.country },
    one({ left_count: z.number().int(), locked: z.boolean() })
  );
}

export async function undoAttempt(fastify: Db, codeHash: string | null): Promise<void> {
  await call(fastify, "admin_attempt_undo", { p_code_hash: codeHash }, z.unknown());
}

export async function codeRight(fastify: Db, sessionId: number | null, fresh: boolean): Promise<void> {
  await call(fastify, "admin_code_right", { p_session: sessionId, p_fresh: fresh }, z.unknown());
}

export interface OpenedSession {
  id: number;
  openedAt: string;
  expiresAt: string;
  replaced: boolean;
}

/** Une session est-elle ouverte en ce moment ? Pour le dire dans l'alerte. */
export async function sessionIsOpen(fastify: Db, now: number): Promise<boolean> {
  const rows = await read(
    fastify.supabaseAdmin.from("admin_sessions").select("id").is("closed_at", null).gt("expires_at", new Date(now).toISOString()).limit(1).abortSignal(AbortSignal.timeout(TIMEOUT_MS)),
    z.array(z.object({ id: z.number().int() }))
  );
  return rows.length > 0;
}

/** null : le site vient d'être arrêté ou freiné, rien ne s'ouvre. */
export async function openSession(fastify: Db, tokenHash: string, passHash: string, accountId: string, actor: Actor, readOnly: boolean): Promise<OpenedSession | null> {
  const rows = await call(
    fastify,
    "admin_open_session",
    { p_token_hash: tokenHash, p_gate_hash: passHash, p_account: accountId, p_device: actor.device, p_country: actor.country, p_read_only: readOnly },
    z.array(z.object({ session_id: z.number().int(), opened_at: TIME, expires_at: TIME, replaced: z.boolean() })).max(1)
  );
  const row = rows[0];
  return row ? { id: row.session_id, openedAt: row.opened_at, expiresAt: row.expires_at, replaced: row.replaced } : null;
}

export function closeSessions(fastify: Db, reason: string, note = false): Promise<number> {
  return call(fastify, "admin_close_sessions", { p_reason: reason, p_note: note }, z.number().int());
}

export async function stopEverything(fastify: Db): Promise<void> {
  await call(fastify, "admin_stop", {}, z.unknown());
}

export async function setAbsence(fastify: Db, until: string | null): Promise<void> {
  await call(fastify, "admin_set_absence", { p_until: until }, z.unknown());
}

/** Le compte est-il dans la table admins, et l'empreinte de son mot de passe ; null : pas inscrit. */
export async function checkAccount(fastify: Db, userId: string): Promise<{ passwordMark: string | null } | null> {
  const rows = await call(fastify, "admin_account_check", { p_user: userId }, z.array(z.object({ registered: z.literal(true), password_mark: z.string().nullable() })).max(1));
  return rows[0] ? { passwordMark: rows[0].password_mark } : null;
}

const NUMBERS = one({
  reports: z.number().int().nonnegative(),
  oldest_report: TIME.nullable(),
  month_calls: z.number().int().nonnegative(),
  day_calls: z.number().int().nonnegative(),
  week_calls: z.number().int().nonnegative(),
  week_days: z.coerce.number().nonnegative(),
  next_renewal: DAY,
});
const REMOVALS = z.array(z.object({ due_at: TIME }));
/** Les messages des membres qui attendent une réponse (migration 0078), des
 * dates seulement ; les demandes sur leurs données à part : la loi donne un mois. */
export interface WaitingRetours {
  messages: number;
  oldest_message: string | null;
  data: number;
  data_due: string | null;
}
/** Les nombres de la base, les demandes de retrait d'une image qui attendent
 * (migration 0073), et les messages ; null : sans 0078, « Pas encore en service ». */
export type AdminNumbers = z.infer<typeof NUMBERS> & { removals: number; removal_due: string | null; waiting: WaitingRetours | null };

export async function readNumbers(fastify: Db, renewalDay: number): Promise<AdminNumbers> {
  const [numbers, removals, waiting] = await Promise.all([call(fastify, "admin_numbers", { p_renewal_day: renewalDay }, NUMBERS), readRemovals(fastify), readWaiting(fastify)]);
  return { ...numbers, removals: removals.length, removal_due: removals[0]?.due_at ?? null, waiting };
}

const WAITING = z.array(z.object({ topic: z.enum(SUPPORT_TOPICS), waiting_since: TIME.nullable(), due_at: TIME.nullable() }));

export async function readWaiting(fastify: Db): Promise<WaitingRetours | null> {
  let rows: z.infer<typeof WAITING>;
  try {
    const query = fastify.supabaseAdmin.from("support_threads").select("topic, waiting_since, due_at").eq("state", "waiting").order("waiting_since").limit(1_000);
    rows = await read(query.abortSignal(AbortSignal.timeout(TIMEOUT_MS)), WAITING);
  } catch (error) {
    if (error instanceof AdminDbError && error.why === "absent") return null;
    throw error;
  }
  const messages = rows.filter((row) => row.topic !== "data");
  const data = rows.filter((row) => row.topic === "data");
  const due = data.flatMap((row) => (row.due_at ? [row.due_at] : [])).sort((a, b) => Date.parse(a) - Date.parse(b));
  return { messages: messages.length, oldest_message: messages[0]?.waiting_since ?? null, data: data.length, data_due: due[0] ?? null };
}

/** Les délais des demandes ouvertes, le plus proche d'abord. Sans 0073, personne n'a pu en envoyer. */
async function readRemovals(fastify: Db): Promise<z.infer<typeof REMOVALS>> {
  let result: { data: unknown; error: { code?: string } | null };
  try {
    result = await fastify.supabaseAdmin.from("removal_requests").select("due_at").eq("state", "open").order("due_at").limit(1_000).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
  } catch {
    throw new AdminDbError("unavailable");
  }
  if (schemaAbsent(result.error)) return [];
  const parsed = REMOVALS.safeParse(result.data);
  if (result.error || !parsed.success) throw new AdminDbError("unavailable");
  return parsed.data;
}

export function checkJournal(fastify: Db): Promise<{ complete: boolean; first_n: number; last_n: number }> {
  return call(fastify, "admin_journal_check", {}, one({ complete: z.boolean(), first_n: z.number().int(), last_n: z.number().int() }));
}

export function purgeJournal(fastify: Db): Promise<number> {
  return call(fastify, "admin_purge", {}, z.number().int());
}

/** Le passage du matin ou du soir n'a lieu qu'une fois par jour : vrai pour le premier. */
export function claimDaily(fastify: Db, which: "matin" | "soir", day: string): Promise<boolean> {
  return call(fastify, "admin_claim_daily", { p_which: which, p_day: day }, z.boolean());
}

const JOURNAL_ROWS = z.array(
  z.object({
    n: z.number().int(),
    at: TIME,
    kind: z.enum(["g", "c", "l"]),
    action: z.string(),
    outcome: z.enum(["done", "refused", "failed"]),
    reason: z.string().nullable(),
    old_value: z.string().nullable(),
    new_value: z.string().nullable(),
    code_asked: z.boolean(),
    device: z.string().nullable(),
    country: z.string().nullable(),
    about: z.number().int().nullable(),
  })
);
export type JournalRow = z.infer<typeof JOURNAL_ROWS>[number];

export async function read<T>(query: PromiseLike<{ data: unknown; error: { code?: string } | null }>, answer: z.ZodType<T>): Promise<T> {
  let result: { data: unknown; error: { code?: string } | null };
  try {
    result = await query;
  } catch {
    throw new AdminDbError("unavailable");
  }
  if (result.error) throw new AdminDbError(schemaAbsent(result.error) ? "absent" : "unavailable");
  const parsed = answer.safeParse(result.data);
  if (!parsed.success) throw new AdminDbError("unavailable");
  return parsed.data;
}

/** Une page du journal, la plus récente d'abord. Sans le membre visé : il est rangé à part (readJournalMembers). */
export function readJournal(fastify: Db, options: { before: number | null; kind: JournalKind | null; limit: number }): Promise<JournalRow[]> {
  let query = fastify.supabaseAdmin.from("admin_journal").select("n, at, kind, action, outcome, reason, old_value, new_value, code_asked, device, country, about");
  if (options.kind) query = query.eq("kind", options.kind);
  if (options.before !== null) query = query.lt("n", options.before);
  return read(query.order("n", { ascending: false }).limit(options.limit).abortSignal(AbortSignal.timeout(TIMEOUT_MS)), JOURNAL_ROWS);
}

const TARGET_ROWS = z.array(z.object({ n: z.number().int(), user_id: z.guid() }));

/** Le membre visé par ces lignes : numéro de ligne → nom d'utilisateur (null :
 * pas encore choisi). Une ligne sans réponse : aucun membre, ou un compte supprimé. */
export async function readJournalMembers(fastify: Db, lines: readonly number[]): Promise<Map<number, string | null>> {
  if (lines.length === 0) return new Map();
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const targets = await read(fastify.supabaseAdmin.from("admin_journal_targets").select("n, user_id").in("n", [...lines]).abortSignal(signal), TARGET_ROWS);
  if (targets.length === 0) return new Map();
  const ids = [...new Set(targets.map((row) => row.user_id))];
  const names = new Map((await read(fastify.supabaseAdmin.from("profiles").select("id, username").in("id", ids).abortSignal(signal), z.array(z.object({ id: z.guid(), username: z.string().nullable() })))).map((row) => [row.id, row.username]));
  return new Map(targets.flatMap((row) => (names.has(row.user_id) ? [[row.n, names.get(row.user_id) ?? null] as const] : [])));
}

const SESSION_ROWS = z.array(z.object({ id: z.number().int(), opened_at: TIME, closed_at: TIME.nullable(), device: z.string().nullable(), country: z.string().nullable() }));
export type SessionRow = z.infer<typeof SESSION_ROWS>[number];

/** La session d'avant celle-ci, et les entrées refusées sur sept jours. */
export async function readLastVisit(fastify: Db, sessionId: number, now: number): Promise<{ previous: SessionRow | null; refusals: string[] }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const [sessions, refusals] = await Promise.all([
    read(
      fastify.supabaseAdmin.from("admin_sessions").select("id, opened_at, closed_at, device, country").lt("id", sessionId).order("id", { ascending: false }).limit(1).abortSignal(signal),
      SESSION_ROWS
    ),
    read(
      fastify.supabaseAdmin
        .from("admin_journal")
        .select("at")
        .eq("action", "code_refuse")
        .gte("at", new Date(now - 7 * 86_400_000).toISOString())
        .order("n", { ascending: false })
        .limit(200)
        .abortSignal(signal),
      z.array(z.object({ at: TIME }))
    ),
  ]);
  return { previous: sessions[0] ?? null, refusals: refusals.map((row) => row.at) };
}

const ABSENCE_ROWS = z.array(z.object({ absence_since: TIME.nullable(), absence_until: DAY.nullable() })).length(1);

export async function readAbsence(fastify: Db): Promise<{ since: string | null; until: string | null }> {
  const rows = await read(fastify.supabaseAdmin.from("admin_state").select("absence_since, absence_until").limit(1).abortSignal(AbortSignal.timeout(ABSENCE_TIMEOUT_MS)), ABSENCE_ROWS);
  return { since: rows[0]!.absence_since, until: rows[0]!.absence_until };
}
