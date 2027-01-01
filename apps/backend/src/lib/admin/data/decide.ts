// « Données » : les décisions. Les mêmes fonctions de la base que la modération
// de l'app (migrations 0023, 0069 et 0073) : elles revérifient que le compte est
// administrateur, gardent la décision et préviennent le membre. Ici, rien que
// l'appel, et les photos qui quittent leur adresse publique avant la réponse.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { moderationFilesSchemaState, REMOVED_IMAGE_DAYS, settleAfterDecision } from "../../moderationFiles.js";
import { moveSuspendedAvatar } from "../../profileModeration.js";
import { filesStillPublic } from "../../removals.js";
import { AdminRefusal } from "../guard.js";
import { call, read, TIME, TIMEOUT_MS } from "../store.js";

const OUTCOME = z.array(z.object({ outcome: z.string(), action_id: z.guid().nullable() })).length(1);

/** Ce qui a changé entre l'écran et le clic : rien n'a été fait. */
const CHANGED = new Set(["already_handled", "already_hidden", "already_suspended", "already_undone", "not_undoable", "shared_copy"]);

function check(outcome: string): void {
  if (outcome === "ok") return;
  if (CHANGED.has(outcome)) throw new AdminRefusal(409, outcome);
  if (outcome.endsWith("_not_found")) throw new AdminRefusal(404, "not_found");
  throw new AdminRefusal(400, "invalid_body");
}

/** Vrai : une photo met encore un moment à quitter son adresse publique ; le serveur recommence seul. */
async function filesPending(fastify: FastifyInstance, actionId: string | null, suspended: boolean): Promise<boolean> {
  if (!actionId) return false;
  if ((await moderationFilesSchemaState(fastify)) === "ready") return (await settleAfterDecision(fastify, actionId)).filesPending;
  if (suspended) await moveSuspendedAvatar(fastify, fastify.log, actionId);
  return false;
}

export async function decide(fastify: FastifyInstance, adminId: string, decision: { action: "dismiss" | "hide" | "suspend"; type: string; ref: string; reason: string | null }): Promise<boolean> {
  const [row] = await call(fastify, "moderation_apply", { p_admin_id: adminId, p_action: decision.action, p_target_type: decision.type, p_target_id: decision.ref, p_reason: decision.reason, p_note: null }, OUTCOME);
  check(row!.outcome);
  return filesPending(fastify, row!.action_id, decision.action === "suspend");
}

const REPORTS = z.array(z.object({ target_type: z.string(), target_id: z.guid() })).max(1);
/** Ce que vise un signalement ; null : il n'existe pas. */
export async function findReport(fastify: FastifyInstance, id: string): Promise<{ type: string; ref: string } | null> {
  const query = fastify.supabaseAdmin.from("reports").select("target_type, target_id").eq("id", id).limit(1);
  const [row] = await read(query.abortSignal(AbortSignal.timeout(TIMEOUT_MS)), REPORTS);
  return row ? { type: row.target_type, ref: row.target_id } : null;
}

const ACTIONS = z.array(z.object({ id: z.guid(), action: z.string(), target_type: z.string(), target_user_id: z.guid().nullable() })).max(1);
/** La décision à défaire ; null : inconnue. */
export async function findAction(fastify: FastifyInstance, id: string): Promise<z.infer<typeof ACTIONS>[number] | null> {
  const query = fastify.supabaseAdmin.from("moderation_actions").select("id, action, target_type, target_user_id").eq("id", id).limit(1);
  return (await read(query.abortSignal(AbortSignal.timeout(TIMEOUT_MS)), ACTIONS))[0] ?? null;
}

export async function undo(fastify: FastifyInstance, adminId: string, actionId: string): Promise<boolean> {
  const [row] = await call(fastify, "moderation_undo", { p_admin_id: adminId, p_action_id: actionId, p_note: null }, OUTCOME);
  check(row!.outcome);
  return filesPending(fastify, row!.action_id, false);
}

// ---- Les demandes de retrait d'une image ----

const TAKEN = z.array(z.object({ outcome: z.string() })).length(1);

/** La photo et toutes ses copies quittent l'app ; gardées trente jours, puis effacées. */
export async function takeDown(fastify: FastifyInstance, adminId: string, request: string, target: { type: string; ref: string }): Promise<boolean> {
  const [row] = await call(fastify, "removal_take_down", { p_admin_id: adminId, p_request_id: request, p_target_type: target.type, p_target_id: target.ref, p_days: REMOVED_IMAGE_DAYS }, TAKEN);
  check(row!.outcome);
  return filesStillPublic(fastify);
}

export async function refuseRemoval(fastify: FastifyInstance, adminId: string, request: string, answer: string): Promise<void> {
  const query = fastify.supabaseAdmin
    .from("removal_requests")
    .update({ state: "refused", answer, handled_at: new Date().toISOString(), handled_by: adminId })
    .eq("id", request)
    .eq("state", "open")
    .select("id");
  if ((await read(query.abortSignal(AbortSignal.timeout(TIMEOUT_MS)), z.array(z.object({ id: z.guid() })))).length === 0) throw new AdminRefusal(409, "already_handled");
}

const ASKER = z.array(z.object({ contact_name: z.string().nullable(), contact_email: z.string().nullable(), created_at: TIME })).max(1);
/** Qui a demandé le retrait : lu seulement après un code. */
export async function removalAsker(fastify: FastifyInstance, request: string): Promise<{ name: string | null; email: string | null }> {
  const query = fastify.supabaseAdmin.from("removal_requests").select("contact_name, contact_email, created_at").eq("id", request).limit(1);
  const [row] = await read(query.abortSignal(AbortSignal.timeout(TIMEOUT_MS)), ASKER);
  return { name: row?.contact_name ?? null, email: row?.contact_email ?? null };
}
