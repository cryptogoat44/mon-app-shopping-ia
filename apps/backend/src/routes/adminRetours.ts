// « Retours », étape 2 du site d'administration : lire les messages des membres et
// leur répondre. Tous les contrôles sont dans lib/admin/guard.ts. Ouvrir une
// conversation, répondre, annuler, ranger, mettre en sourdine : chaque geste
// s'inscrit au journal, avec le membre visé rangé à part, jamais un texte.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SUPPORT_TEXT_MAX_LENGTH } from "@monapp/shared-types";
import { adminRoute, AdminRefusal, type AdminContext } from "../lib/admin/guard.js";
import { cancelReply, closeRetour, findRetour, hasAddress, listRetours, muteMember, readRetour, repliesThisHour, writeReply, type RetourThread } from "../lib/admin/retours.js";
import { enter, readWaiting } from "../lib/admin/store.js";
import { announceSoon, cleanWritten } from "../lib/support.js";

const LIST_PAGE = 100;
/** Au-delà, dans la même heure, chaque réponse demande un code. */
const REPLIES_WITHOUT_CODE = 5;
/** Les réponses qui portent une adresse ou un numéro ont leur propre limite. */
const ADDRESS_LIMIT = { hour: 10, day: 30 };

const NUMBER = z.number().int().positive().max(1_000_000_000);
const conversation = (thread: RetourThread) => ({ newValue: `conversation_${thread.number}`, targetUserId: thread.user_id });

export default async function adminRetoursRoutes(fastify: FastifyInstance) {
  const find = async ({ body }: Pick<AdminContext<{ number: number }, "session">, "body">): Promise<RetourThread> => {
    const thread = await findRetour(fastify, body.number);
    if (!thread) throw new AdminRefusal(404, "not_found");
    return thread;
  };

  // ---- La liste : un sujet, un pseudo, le début du dernier message ----
  adminRoute(fastify, {
    path: "/retours",
    action: "retours",
    access: "session",
    level: 0,
    limit: { hour: 240, day: 1_500 },
    journal: { none: "la liste ; ouvrir une conversation, elle, s'inscrit" },
    body: z.object({ state: z.enum(["waiting", "answered", "closed"]) }).strict(),
    handler: async ({ reply, body, session }) => {
      const [rows, waiting] = await Promise.all([listRetours(fastify, body.state, LIST_PAGE + 1), readWaiting(fastify)]);
      return reply.send({
        now: new Date().toISOString(),
        waiting: waiting ? waiting.messages + waiting.data : 0,
        // Session en lecture seule (aucune alerte confirmée) : rien d'un membre.
        items: rows.slice(0, LIST_PAGE).map((row) => ({
          number: row.number,
          topic: row.topic,
          username: session.readOnly ? null : row.username,
          excerpt: session.readOnly ? null : row.excerpt,
          fromTeam: row.last_from_team,
          lastAt: row.last_at,
          waitingSince: row.waiting_since,
          dueAt: row.due_at,
        })),
        more: rows.length > LIST_PAGE,
      });
    },
  });

  adminRoute(fastify, {
    path: "/retours/ouvrir",
    action: "conversation_ouverte",
    access: "session",
    level: 1,
    limit: { hour: 60, day: 200 },
    journal: true,
    body: z.object({ number: NUMBER }).strict(),
    prepare: find,
    note: (_context, thread) => conversation(thread),
    handler: async ({ reply }, thread) => {
      const { messages, username, mutedUntil, decision } = await readRetour(fastify, thread);
      return reply.send({
        now: new Date().toISOString(),
        number: thread.number,
        topic: thread.topic,
        state: thread.state,
        language: thread.language,
        dueAt: thread.due_at,
        username,
        member: thread.user_id,
        mutedUntil,
        decision: decision && { action: decision.action, target: decision.target_type, reason: decision.reason, at: decision.created_at },
        attached: { version: thread.app_version, device: thread.device, screen: thread.screen, errorCode: thread.error_code, errorAt: thread.error_at },
        messages: messages.map((message) => ({ id: message.id, fromTeam: message.from_team, body: message.body, at: message.at, read: message.read_at !== null })),
      });
    },
  });

  // ---- Répondre : elle part dans dix secondes, même page fermée ----
  adminRoute(fastify, {
    path: "/retours/repondre",
    action: "reponse_envoyee",
    access: "session",
    level: 1,
    limit: { hour: 60, day: 200 },
    journal: true,
    body: z
      .object({ number: NUMBER, text: z.string().max(SUPPORT_TEXT_MAX_LENGTH).transform(cleanWritten).pipe(z.string().min(1)), code: z.string().optional() })
      .strict(),
    prepare: async (context) => {
      const thread = await find(context);
      const address = hasAddress(context.body.text);
      if (address) {
        const { verdict } = await enter(fastify, "reponse_avec_adresse", ADDRESS_LIMIT, null, context.pass.hash);
        if (verdict !== "ok") throw new AdminRefusal(429, "limited");
      }
      return { thread, code: address || (await repliesThisHour(fastify, REPLIES_WITHOUT_CODE, Date.now())) >= REPLIES_WITHOUT_CODE };
    },
    raise: (_context, { code }) => code,
    note: (_context, { thread }) => conversation(thread),
    handler: async ({ reply, body }, { thread }) => {
      const written = await writeReply(fastify, thread.id, body.text);
      if (written.outcome === "not_found") throw new AdminRefusal(404, "not_found");
      if (written.outcome === "pending") throw new AdminRefusal(409, "pending");
      announceSoon(fastify);
      return reply.send({ id: written.message_id, leavesAt: written.leaves_at, now: new Date().toISOString() });
    },
  });

  adminRoute(fastify, {
    path: "/retours/annuler",
    action: "reponse_annulee",
    access: "session",
    level: 1,
    limit: { hour: 60, day: 200 },
    journal: true,
    body: z.object({ number: NUMBER, id: z.guid() }).strict(),
    prepare: find,
    note: (_context, thread) => conversation(thread),
    handler: async ({ reply, body }) => {
      if (!(await cancelReply(fastify, body.id))) throw new AdminRefusal(409, "already_left");
      return reply.send({ cancelled: true });
    },
  });

  adminRoute(fastify, {
    path: "/retours/terminer",
    action: "conversation_rangee",
    access: "session",
    level: 1,
    limit: { hour: 60, day: 200 },
    journal: true,
    body: z.object({ number: NUMBER, closed: z.boolean() }).strict(),
    prepare: find,
    note: ({ body }, thread) => ({ ...conversation(thread), reason: body.closed ? "terminee" : "rouverte" }),
    handler: async ({ reply, body }, thread) => {
      await closeRetour(fastify, thread.id, body.closed);
      return reply.send({ closed: body.closed });
    },
  });

  adminRoute(fastify, {
    path: "/retours/sourdine",
    action: "messages_coupes",
    access: "session",
    level: 1,
    limit: { hour: 10, day: 20 },
    journal: true,
    body: z.object({ number: NUMBER, muted: z.boolean() }).strict(),
    prepare: find,
    note: ({ body }, thread) => ({ ...conversation(thread), reason: body.muted ? "coupes" : "retablis" }),
    handler: async ({ reply, body }, thread) => reply.send({ mutedUntil: await muteMember(fastify, thread.user_id, body.muted, Date.now()) }),
  });
}
