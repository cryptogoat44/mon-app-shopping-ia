// Demander le retrait d'une image (migration 0073) : le formulaire, ouvert à
// tous et sans compte, le suivi avec le numéro, et les réponses du fondateur.
// Le reste (alertes, délais, effacement) : lib/removals.ts.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  REMOVAL_KINDS,
  REMOVAL_NAME_MAX_LENGTH,
  REMOVAL_TEXT_MAX_LENGTH,
  type AdminRemoval,
  type AdminRemovalDecision,
  type RemovalReceipt,
  type RemovalStatus,
} from "@monapp/shared-types";
import { requestLocale } from "../lib/locale.js";
import { GENERIC_SERVER_ERROR } from "../lib/messages.js";
import { REMOVED_IMAGE_DAYS } from "../lib/moderationFiles.js";
import { alertRemovalAsked, cleanReference, filesStillPublic, newReference } from "../lib/removals.js";
import { schemaAbsent } from "../lib/schemaState.js";
import { INVALID_ID, idParamsSchema, parseDbRows, parseInput } from "../lib/validation.js";

const CLOSED = {
  error: "removal_unavailable",
  message: "Ce formulaire n'est pas disponible pour le moment. Écrivez-nous à l'adresse de nos mentions légales.",
} as const;
const INVALID_REQUEST = { error: "invalid_body", message: "Votre demande est incomplète. Vérifiez chaque champ." };
const UNKNOWN_REFERENCE = { error: "not_found", message: "Aucune demande ne porte ce numéro. Vérifiez-le." } as const;
const UNKNOWN_REQUEST = { error: "not_found", message: "Cette demande n'existe pas." } as const;
const ALREADY_ANSWERED = { error: "already_handled", message: "Cette demande a déjà reçu une réponse." } as const;
const INVALID_DECISION = { error: "invalid_body", message: "Décision invalide." };
const NOT_ADMIN = { error: "not_found", message: "Page introuvable." } as const;
const UNKNOWN_CONTENT = { error: "target_not_found", message: "Contenu introuvable." } as const;
const FAILED = { error: "internal_error", message: GENERIC_SERVER_ERROR } as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const createSchema = z
  .object({
    kind: z.enum(REMOVAL_KINDS),
    location: text(REMOVAL_TEXT_MAX_LENGTH),
    work: text(REMOVAL_TEXT_MAX_LENGTH).optional(),
    name: text(REMOVAL_NAME_MAX_LENGTH),
    email: z.string().trim().max(320).pipe(z.email()),
    statement: z.literal(true),
  })
  .refine((asked) => asked.kind !== "copyright" || asked.work !== undefined);

const decisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("remove"), targetType: z.enum(["post", "piece", "message", "collection", "user"]), targetId: z.guid() }),
  z.object({ decision: z.literal("done") }),
  z.object({ decision: z.literal("refuse"), answer: text(1000) }),
]);

const STATE = z.enum(["open", "removed", "refused"]);
const RECEIPT_ROWS = z.array(z.object({ reference: z.string(), due_at: z.string() })).length(1);
const STATUS_COLUMNS = "reference, state, created_at, due_at, handled_at, answer";
const STATUS_ROW = z.object({ reference: z.string(), state: STATE, created_at: z.string(), due_at: z.string(), handled_at: z.string().nullable(), answer: z.string().nullable() });
const ADMIN_COLUMNS = `id, kind, language, location, work, contact_name, contact_email, taken_down, ${STATUS_COLUMNS}`;
const ADMIN_ROWS = z.array(
  STATUS_ROW.extend({
    id: z.guid(),
    kind: z.enum(REMOVAL_KINDS),
    language: z.enum(["fr", "en"]),
    location: z.string().nullable(),
    work: z.string().nullable(),
    contact_name: z.string().nullable(),
    contact_email: z.string().nullable(),
    taken_down: z.number(),
  })
);
const TAKEN_DOWN = z.array(z.object({ outcome: z.string(), contents: z.number(), files: z.number() })).length(1);
const DECIDED_ROWS = z.array(z.object({ state: STATE, taken_down: z.number() }));

const statusOf = (row: z.infer<typeof STATUS_ROW>): RemovalStatus => ({
  reference: row.reference,
  state: row.state,
  createdAt: row.created_at,
  dueAt: row.due_at,
  handledAt: row.handled_at,
  answer: row.answer,
});

const adminView = (row: z.infer<typeof ADMIN_ROWS>[number]): AdminRemoval => ({
  ...statusOf(row),
  id: row.id,
  kind: row.kind,
  language: row.language,
  hoursLeft: row.state === "open" ? Math.floor((Date.parse(row.due_at) - Date.now()) / 3_600_000) : null,
  location: row.location,
  work: row.work,
  name: row.contact_name,
  email: row.contact_email,
  takenDown: row.taken_down,
});

export default async function removalsRoutes(fastify: FastifyInstance) {
  const adminOnly = { preHandler: [fastify.requireAuth, fastify.requireAdmin] };
  const table = () => fastify.supabaseAdmin.from("removal_requests");

  fastify.post("/api/removal-requests", { preHandler: [fastify.rateLimit("removalCreateGlobal")], config: { rateLimitName: "removalCreateGlobal" as const } }, async (request, reply) => {
    const asked = parseInput(createSchema, request.body, reply, INVALID_REQUEST);
    if (!asked) return;
    const written = await table()
      .insert({
        reference: newReference(),
        kind: asked.kind,
        location: asked.location,
        work: asked.kind === "copyright" ? asked.work : null,
        contact_name: asked.name,
        contact_email: asked.email,
        language: requestLocale(request),
      })
      .select("reference, due_at");
    if (schemaAbsent(written.error)) return reply.code(503).send(CLOSED);
    const receipt = RECEIPT_ROWS.safeParse(written.data);
    if (written.error || !receipt.success) {
      request.log.error({ error: written.error }, "Demande de retrait non enregistrée");
      return reply.code(500).send(FAILED);
    }
    alertRemovalAsked(fastify, asked.kind);
    const [row] = receipt.data;
    return reply.code(201).send({ reference: row!.reference, dueAt: row!.due_at } satisfies RemovalReceipt);
  });

  fastify.get("/api/removal-requests/:reference", { preHandler: [fastify.rateLimit("removalStatusGlobal")], config: { rateLimitName: "removalStatusGlobal" as const } }, async (request, reply) => {
    void reply.header("Cache-Control", "no-store");
    const reference = cleanReference((request.params as { reference: string }).reference);
    if (!reference) return reply.code(404).send(UNKNOWN_REFERENCE);
    const found = await table().select(STATUS_COLUMNS).eq("reference", reference).limit(1);
    if (schemaAbsent(found.error)) return reply.code(503).send(CLOSED);
    const [row] = parseDbRows(z.array(STATUS_ROW), found, "Demande de retrait");
    return row ? reply.send(statusOf(row)) : reply.code(404).send(UNKNOWN_REFERENCE);
  });

  fastify.get("/api/admin/removals", adminOnly, async (request, reply) => {
    void reply.header("Cache-Control", "no-store");
    const open = await table().select(ADMIN_COLUMNS).eq("state", "open").order("due_at").limit(200);
    if (schemaAbsent(open.error)) return reply.code(503).send(CLOSED);
    const handled = await table().select(ADMIN_COLUMNS).neq("state", "open").order("handled_at", { ascending: false }).limit(50);
    return reply.send({ items: [open, handled].flatMap((rows) => parseDbRows(ADMIN_ROWS, rows, "Demandes de retrait").map(adminView)) });
  });

  fastify.post("/api/admin/removals/:id/decision", adminOnly, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const body = parseInput(decisionSchema, request.body, reply, INVALID_DECISION);
    if (!body) return;
    const adminId = request.user!.id;

    if (body.decision === "remove") {
      const { data, error } = await fastify.supabaseAdmin.rpc("removal_take_down", {
        p_admin_id: adminId,
        p_request_id: params.id,
        p_target_type: body.targetType,
        p_target_id: body.targetId,
        p_days: REMOVED_IMAGE_DAYS,
      });
      const taken = TAKEN_DOWN.safeParse(data);
      if (error || !taken.success) {
        request.log.error({ error }, "Retrait d'une image et de ses copies impossible");
        return reply.code(500).send(FAILED);
      }
      const { outcome } = taken.data[0]!;
      if (outcome === "not_admin") return reply.code(404).send(NOT_ADMIN);
      if (outcome === "request_not_found") return reply.code(404).send(UNKNOWN_REQUEST);
      if (outcome !== "ok") return reply.code(404).send(UNKNOWN_CONTENT);
      const filesPending = await filesStillPublic(fastify);
      const [row] = parseDbRows(DECIDED_ROWS, await table().select("state, taken_down").eq("id", params.id), "Demande de retrait");
      return reply.send({ state: "removed", takenDown: row?.taken_down ?? 0, filesPending } satisfies AdminRemovalDecision);
    }

    const closed = await table()
      .update({
        state: body.decision === "done" ? "removed" : "refused",
        answer: body.decision === "refuse" ? body.answer : null,
        handled_at: new Date().toISOString(),
        handled_by: adminId,
      })
      .eq("id", params.id)
      .eq("state", "open")
      .select("state, taken_down");
    const [row] = parseDbRows(DECIDED_ROWS, closed, "Demande de retrait");
    if (row) return reply.send({ state: row.state, takenDown: row.taken_down, filesPending: false } satisfies AdminRemovalDecision);
    const known = parseDbRows(DECIDED_ROWS, await table().select("state, taken_down").eq("id", params.id), "Demande de retrait");
    return known.length > 0 ? reply.code(409).send(ALREADY_ANSWERED) : reply.code(404).send(UNKNOWN_REQUEST);
  });
}
