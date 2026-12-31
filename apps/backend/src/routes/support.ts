// « Nous écrire », côté membre (migration 0078, SUPPORT_FORM_ENABLED). Lire ses
// conversations reste possible formulaire fermé, et compte suspendu : aucune de
// ces routes ne demande un compte actif. Ce que lit le fondateur :
// routes/adminRetours.ts.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  SUPPORT_TEXT_MAX_LENGTH,
  SUPPORT_TEXT_MIN_LENGTH,
  SUPPORT_TOPICS,
  type SupportConversation,
  type SupportOverview,
  type SupportReceipt,
} from "@monapp/shared-types";
import { requestLocale } from "../lib/locale.js";
import { GENERIC_SERVER_ERROR } from "../lib/messages.js";
import { cleanWritten, supportDetailsSchema, supportEnabled, supportOpen, supportSchemaState } from "../lib/support.js";
import { INVALID_ID, idParamsSchema, parseDbRows, parseInput } from "../lib/validation.js";

const CLOSED = { error: "support_unavailable", message: "Ce formulaire n'est pas disponible pour le moment. Écrivez-nous par e-mail." } as const;
const UNKNOWN = { error: "not_found", message: "Cette conversation n'existe pas." } as const;
const INVALID = { error: "invalid_body", message: "Écrivez entre 10 et 2 000 caractères." };
const FAILED = { error: "internal_error", message: GENERIC_SERVER_ERROR } as const;
const WAIT = {
  minute: { error: "support_limit", message: "Votre message précédent vient de partir. Réessayez dans une minute." },
  day: { error: "support_limit", message: "Vous avez envoyé cinq messages en un jour. Réessayez demain." },
  muted: { error: "support_muted", message: "Vous ne pouvez pas nous écrire ici pour le moment. Une demande sur vos données passe toujours." },
} as const;

const written = (min: number) => z.string().max(SUPPORT_TEXT_MAX_LENGTH).transform(cleanWritten).pipe(z.string().min(min));
const createSchema = z.object({ topic: z.enum(SUPPORT_TOPICS), body: written(SUPPORT_TEXT_MIN_LENGTH), details: supportDetailsSchema });
const nextSchema = z.object({ body: written(1) });

const LISTED = z.array(
  z.object({
    id: z.guid(),
    topic: z.enum(SUPPORT_TOPICS),
    state: z.enum(["waiting", "answered", "closed"]),
    last_at: z.string(),
    excerpt: z.string(),
    last_from_team: z.boolean(),
    unread: z.boolean(),
  })
);
const THREAD = z.array(z.object({ id: z.guid(), topic: z.enum(SUPPORT_TOPICS), state: z.string() })).max(1);
const MESSAGES = z.array(z.object({ id: z.guid(), from_team: z.boolean(), body: z.string(), at: z.string() }));
const WRITTEN = z.array(z.object({ outcome: z.enum(["ok", "muted", "not_found", "minute", "day"]), thread_id: z.guid().nullable(), retry_at: z.string().nullable() })).length(1);
const LIST_MAX = 50;
const MESSAGES_MAX = 500;

export default async function supportRoutes(fastify: FastifyInstance) {
  const member = { preHandler: [fastify.requireAuth] };
  const db = fastify.supabaseAdmin;

  fastify.get("/api/support", member, async (request, reply) => {
    void reply.header("Cache-Control", "no-store");
    const state = await supportSchemaState(fastify);
    if (state !== "ready") return reply.send({ open: false, threads: [] } satisfies SupportOverview);
    const rows = parseDbRows(LISTED, await db.rpc("support_list", { p_state: null, p_user: request.user!.id, p_limit: LIST_MAX }), "Conversations avec l'équipe");
    return reply.send({
      open: supportEnabled(),
      threads: rows.map((row) => ({ id: row.id, topic: row.topic, closed: row.state === "closed", lastAt: row.last_at, excerpt: row.excerpt, lastFromTeam: row.last_from_team, unread: row.unread })),
    } satisfies SupportOverview);
  });

  fastify.get("/api/support/:id", member, async (request, reply) => {
    void reply.header("Cache-Control", "no-store");
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    if ((await supportSchemaState(fastify)) !== "ready") return reply.code(404).send(UNKNOWN);
    const [thread] = parseDbRows(THREAD, await db.from("support_threads").select("id, topic, state").eq("id", params.id).eq("user_id", request.user!.id), "Conversation avec l'équipe");
    if (!thread) return reply.code(404).send(UNKNOWN);
    // Une réponse encore annulable n'existe pas pour lui.
    const now = new Date().toISOString();
    const messages = parseDbRows(
      MESSAGES,
      await db.from("support_messages").select("id, from_team, body, at").eq("thread_id", thread.id).lte("at", now).order("at").limit(MESSAGES_MAX),
      "Messages avec l'équipe"
    );
    const read = await db.from("support_messages").update({ read_at: now }).eq("thread_id", thread.id).eq("from_team", true).is("read_at", null).lte("at", now);
    if (read.error) request.log.warn({ code: read.error.code ?? null }, "Retours : lecture non notée");
    return reply.send({
      id: thread.id,
      topic: thread.topic,
      closed: thread.state === "closed",
      messages: messages.map(({ id, from_team, body, at }) => ({ id, fromTeam: from_team, body, at })),
    } satisfies SupportConversation);
  });

  async function write(request: FastifyRequest, reply: FastifyReply, asked: { thread: string | null; topic: string | null; body: string; details: object }) {
    if (!(await supportOpen(fastify))) return reply.code(503).send(CLOSED);
    const { data, error } = await db.rpc("support_write", {
      p_user: request.user!.id,
      p_thread: asked.thread,
      p_topic: asked.topic,
      p_language: requestLocale(request),
      p_body: asked.body,
      p_details: asked.details,
    });
    const answer = WRITTEN.safeParse(data);
    if (error || !answer.success) {
      request.log.error({ code: error?.code ?? null }, "Message à l'équipe non enregistré");
      return reply.code(500).send(FAILED);
    }
    const { outcome, thread_id, retry_at } = answer.data[0]!;
    if (outcome === "not_found") return reply.code(404).send(UNKNOWN);
    if (outcome !== "ok") return reply.code(429).send({ ...WAIT[outcome], retryAt: retry_at });
    return reply.code(201).send({ id: thread_id! } satisfies SupportReceipt);
  }

  fastify.post("/api/support", member, async (request, reply) => {
    const asked = parseInput(createSchema, request.body, reply, INVALID);
    if (asked) return write(request, reply, { thread: null, ...asked });
  });

  fastify.post("/api/support/:id/messages", member, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const asked = parseInput(nextSchema, request.body, reply, INVALID);
    if (asked) return write(request, reply, { thread: params.id, topic: null, body: asked.body, details: {} });
  });
}
