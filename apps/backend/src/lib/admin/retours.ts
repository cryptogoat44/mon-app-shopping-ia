// « Retours » : ce que le fondateur lit et répond (migration 0078). Les écritures
// passent par les fonctions de la migration, sauf la mise en sourdine. Une base
// muette n'est jamais une boîte vide : AdminDbError (store.ts), donc un refus.
import { z } from "zod";
import { SUPPORT_TOPICS } from "@monapp/shared-types";
import { MUTE_DAYS, REPLY_DELAY_SECONDS } from "../support.js";
import { call, read, TIME, TIMEOUT_MS, type Db } from "./store.js";

const STATE = z.enum(["waiting", "answered", "closed"]);
const TOPIC = z.enum(SUPPORT_TOPICS);
export type RetourState = z.infer<typeof STATE>;
const soon = () => AbortSignal.timeout(TIMEOUT_MS);

/** Un compte tout neuf n'a pas encore de pseudo : null, jamais un refus de toute la liste. */
const USERNAME = z.string().nullable();

const LISTED = z.array(
  z.object({ number: z.number().int(), topic: TOPIC, username: USERNAME, last_at: TIME, waiting_since: TIME.nullable(), due_at: TIME.nullable(), excerpt: z.string(), last_from_team: z.boolean() })
);
export const listRetours = (fastify: Db, state: RetourState, limit: number) => call(fastify, "support_list", { p_state: state, p_user: null, p_limit: limit }, LISTED);

const THREAD = z
  .array(
    z.object({
      id: z.guid(),
      number: z.number().int(),
      user_id: z.guid(),
      topic: TOPIC,
      language: z.enum(["fr", "en"]),
      state: STATE,
      due_at: TIME.nullable(),
      app_version: z.string().nullable(),
      device: z.string().nullable(),
      screen: z.string().nullable(),
      error_code: z.string().nullable(),
      error_at: TIME.nullable(),
    })
  )
  .max(1);
export type RetourThread = z.infer<typeof THREAD>[number];

export async function findRetour(fastify: Db, number: number): Promise<RetourThread | null> {
  const columns = "id, number, user_id, topic, language, state, due_at, app_version, device, screen, error_code, error_at";
  const rows = await read(fastify.supabaseAdmin.from("support_threads").select(columns).eq("number", number).limit(1).abortSignal(soon()), THREAD);
  return rows[0] ?? null;
}

const MESSAGES = z.array(z.object({ id: z.guid(), from_team: z.boolean(), body: z.string(), at: TIME, read_at: TIME.nullable() }));
const DECISIONS = z.array(z.object({ action: z.string(), target_type: z.string(), reason: z.string().nullable(), created_at: TIME }));

/** Les messages, le pseudo, la sourdine et, pour une contestation, la dernière décision prise sur ce compte. */
export async function readRetour(fastify: Db, thread: RetourThread) {
  const db = fastify.supabaseAdmin;
  const [messages, profiles, mutes, decisions] = await Promise.all([
    read(db.from("support_messages").select("id, from_team, body, at, read_at").eq("thread_id", thread.id).order("at").limit(500).abortSignal(soon()), MESSAGES),
    read(db.from("profiles").select("username").eq("id", thread.user_id).limit(1).abortSignal(soon()), z.array(z.object({ username: USERNAME })).length(1)),
    read(db.from("support_mutes").select("until").eq("user_id", thread.user_id).gt("until", new Date().toISOString()).limit(1).abortSignal(soon()), z.array(z.object({ until: TIME }))),
    thread.topic === "decision"
      ? read(
          db
            .from("moderation_actions")
            .select("action, target_type, reason, created_at")
            .eq("target_user_id", thread.user_id)
            .in("action", ["hide", "suspend"])
            .order("created_at", { ascending: false })
            .limit(1)
            .abortSignal(soon()),
          DECISIONS
        )
      : [],
  ]);
  return { messages, username: profiles[0]!.username, mutedUntil: mutes[0]?.until ?? null, decision: decisions[0] ?? null };
}

/** Réponses écrites depuis une heure, comptées jusqu'à `enough`. */
export async function repliesThisHour(fastify: Db, enough: number, now: number): Promise<number> {
  const rows = await read(
    fastify.supabaseAdmin
      .from("support_messages")
      .select("id")
      .eq("from_team", true)
      .gte("at", new Date(now - 60 * 60_000).toISOString())
      .limit(enough)
      .abortSignal(soon()),
    z.array(z.object({ id: z.guid() }))
  );
  return rows.length;
}

const REPLIED = z.array(z.object({ outcome: z.enum(["ok", "not_found", "pending"]), message_id: z.guid().nullable(), leaves_at: TIME.nullable() })).length(1);

export async function writeReply(fastify: Db, threadId: string, body: string) {
  return (await call(fastify, "support_reply", { p_thread: threadId, p_body: body, p_delay: REPLY_DELAY_SECONDS }, REPLIED))[0]!;
}

/** Faux : elle est déjà partie. */
export async function cancelReply(fastify: Db, messageId: string): Promise<boolean> {
  return (await call(fastify, "support_cancel", { p_message: messageId }, z.guid().nullable())) !== null;
}

export async function closeRetour(fastify: Db, threadId: string, closed: boolean): Promise<void> {
  await call(fastify, "support_close", { p_thread: threadId, p_closed: closed }, z.literal(true));
}

/** « Ne plus recevoir ses messages », 30 jours, ou de nouveau. Rend la date de fin. */
export async function muteMember(fastify: Db, userId: string, muted: boolean, now: number): Promise<string | null> {
  const mutes = fastify.supabaseAdmin.from("support_mutes");
  const until = new Date(now + MUTE_DAYS * 24 * 60 * 60_000).toISOString();
  await read(muted ? mutes.upsert({ user_id: userId, until }).abortSignal(soon()) : mutes.delete().eq("user_id", userId).abortSignal(soon()), z.unknown());
  return muted ? until : null;
}

/** Une adresse de site, un e-mail ou un numéro de téléphone : ce dont une session
 * volée se servirait pour tromper un membre. Au moindre doute, oui : un code de plus. */
export function hasAddress(text: string): boolean {
  const flat = text.normalize("NFKC").toLowerCase();
  return /:\/\/|www\.|@|\bpoint\s+(com|fr|net|org|app|io|ai)\b|[\p{L}\p{N}-]\.\p{L}{2,}/u.test(flat) || /(?:\d[\s().-]*){9,}/.test(flat);
}
