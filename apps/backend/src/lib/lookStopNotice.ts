// « Un motif à chaque retrait » (point 4 de l'avocat, migration facultative
// 0077) : l'auteur d'une page look arrêtée par la modération est prévenu dans
// l'app, avec le motif. La page est DÉJÀ arrêtée quand on arrive ici : une base
// muette ne la remet jamais en ligne, elle laisse une erreur au journal.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { ReportReason } from "@monapp/shared-types";
import { functionAbsent } from "./schemaState.js";

export async function tellLookAuthor(
  fastify: Pick<FastifyInstance, "supabaseAdmin">,
  log: FastifyBaseLogger,
  look: { id: string; user_id: string },
  decision: { adminId: string; reason: ReportReason }
): Promise<void> {
  const { data, error } = await fastify.supabaseAdmin.rpc("look_stop_notice", {
    p_admin_id: decision.adminId,
    p_look_id: look.id,
    p_user_id: look.user_id,
    p_reason: decision.reason,
    p_note: null,
  });
  if (functionAbsent(error)) {
    log.info("Page look arrêtée : auteur pas prévenu, migration 0077 absente");
    return;
  }
  // « already_told » : une page arrêtée deux fois de suite, un seul message.
  if (error || (data !== "ok" && data !== "already_told")) log.error({ code: error?.code ?? null }, "Page look arrêtée : son auteur n'a pas pu être prévenu");
}
