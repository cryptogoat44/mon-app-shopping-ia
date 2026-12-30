// Modération minimaliste (lot 5, section 5.B) : file des signalements
// regroupés par contenu, décisions (classer sans suite, masquer, suspendre) et
// leur annulation. Réservé aux administrateurs (`requireAdmin`, revérifié par
// les fonctions de la base) ; chaque décision est journalisée et appliquée en
// une seule transaction (migration 0023). Lot 5, partie B : retirer l'image
// copiée d'une envie partagée (lib/imageRemoval.ts, migration 0026). Lot
// modération des collections (migration 0034) : une collection se masque, se
// rétablit et voit son auteur suspendu comme les autres contenus ; « Retirer
// l'image » vise la copie d'UNE de ses envies. Lot « conformité Apple »
// (migration 0037) : retirer la bio ou la photo d'un profil. Retirer une
// pièce de la mémoire d'une vidéo : routes/videoLinks.ts (migration 0039).
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { BRAND } from "../lib/brand.js";
import {
  MODERATION_DECISIONS,
  MODERATION_NOTE_MAX_LENGTH,
  PROFILE_PARTS,
  REPORT_REASONS,
  REPORT_TARGET_TYPES,
  type ModerationDecisionResponse,
  type ModerationItem,
  type ModerationPage,
} from "@monapp/shared-types";
import { DatabaseReadError, INVALID_ID, idParamsSchema, parseInput } from "../lib/validation.js";
import { GENERIC_SERVER_ERROR } from "../lib/messages.js";
import { buildModerationItems, QUEUE_ROWS } from "../lib/moderationQueue.js";
import { eraseCollectionCopy, eraseCopiedImage, type ImageErasureRefusal } from "../lib/imageRemoval.js";
import { collectionModerationReady } from "../lib/collectionModeration.js";
import { AVATAR_BUCKET, moveSuspendedAvatar, profileModerationReady } from "../lib/profileModeration.js";
import { REMOVED_IMAGE_DAYS, moderationFilesSchemaState, removedFilesAway, settleAfterDecision } from "../lib/moderationFiles.js";
import { postExtrasReady } from "../lib/postExtras.js";
import { profileExtrasReady, profileExtrasShown } from "../lib/profileExtras.js";
import { emptyUserFolder } from "../lib/storage.js";
import { readResultImage, sendResultImage } from "../lib/tryon/resultFiles.js";
import { sharedImagePath, sharesSchemaState } from "../lib/tryon/shares.js";

const PAGE_SIZE = 20;

const queueQuerySchema = z.object({
  status: z.enum(["open", "handled"]).default("open"),
  cursor: z.string().datetime({ offset: true }).optional(),
});

const noteSchema = z.string().trim().max(MODERATION_NOTE_MAX_LENGTH).optional();

const decisionSchema = z
  .object({
    targetType: z.enum(REPORT_TARGET_TYPES),
    targetId: z.guid(),
    action: z.enum(MODERATION_DECISIONS),
    reason: z.enum(REPORT_REASONS).optional(),
    note: noteSchema,
  })
  .refine((d) => d.action === "dismiss" || d.reason !== undefined, "Un motif est obligatoire pour masquer ou suspendre.")
  .refine((d) => !(d.action === "hide" && d.targetType === "user"), "Un profil ne se masque pas : suspendez le compte.");

const undoSchema = z.object({ note: noteSchema });

// Une collection : `itemId`, l'envie de la collection dont la copie est retirée.
const removeImageSchema = z.union([
  z.object({ targetType: z.enum(["post", "piece"]), targetId: z.guid(), note: noteSchema }),
  z.object({ targetType: z.literal("collection"), targetId: z.guid(), itemId: z.guid(), note: noteSchema }),
]);

// Lot « conformité Apple » : un motif est obligatoire, comme pour masquer ou suspendre.
const removeProfilePartSchema = z.object({
  userId: z.guid(),
  part: z.enum(PROFILE_PARTS),
  reason: z.enum(REPORT_REASONS),
  note: noteSchema,
});

const OUTCOME = z.array(z.object({ outcome: z.string(), action_id: z.guid().nullable() })).length(1);

const INVALID_DECISION = { error: "invalid_body", message: "Décision invalide." };
/** « Avis » : l'image d'un essai effacée (30 jours, suppression) ou jamais signalée. */
const TRYON_IMAGE_GONE = { error: "tryon_image_gone", message: "Cette image n'est plus disponible." } as const;
const REFUSALS: Record<string, { status: number; error: string; message: string }> = {
  not_admin: { status: 404, error: "not_found", message: "Page introuvable." },
  invalid: { status: 400, ...INVALID_DECISION },
  target_not_found: { status: 404, error: "target_not_found", message: "Contenu introuvable." },
  already_hidden: { status: 409, error: "already_hidden", message: "Ce contenu est déjà masqué." },
  already_suspended: { status: 409, error: "already_suspended", message: "Ce compte est déjà suspendu." },
  already_undone: { status: 409, error: "already_undone", message: "Cette décision a déjà été annulée." },
  already_handled: { status: 409, error: "already_handled", message: "Ces signalements ont déjà été traités." },
  // Retrait d'une image copiée (lot 5, partie B).
  not_a_copy: { status: 409, error: "not_a_copy", message: "Cette image a été publiée par la personne elle-même : utilisez « Masquer »." },
  already_removed: { status: 409, error: "already_removed", message: "L'image a déjà été retirée." },
  // Lot modération des collections : l'envie n'a pas de copie (ses amis la voient déjà sans image).
  no_copy: { status: 409, error: "no_copy", message: `Cette envie n'a pas d'image copiée par ${BRAND} : il n'y a rien à retirer.` },
  collection_moderation_unavailable: {
    status: 404,
    error: "collection_moderation_unavailable",
    message: "Le signalement des collections n'est pas encore disponible.",
  },
  shared_copy: {
    status: 409,
    error: "shared_copy",
    message: "Cette image sert aussi à un autre contenu : rien n'a été effacé ni changé. Signalez ce cas à l'équipe technique.",
  },
  storage_failed: {
    status: 503,
    error: "storage_failed",
    message: "L'image n'a pas pu être effacée du stockage : rien n'a été changé. Réessayez dans un instant.",
  },
  not_undoable: { status: 409, error: "not_undoable", message: "Le retrait d'une image ne s'annule pas." },
  // Retrait d'une bio ou d'une photo de profil (lot « conformité Apple », migration 0037).
  profile_moderation_unavailable: {
    status: 404,
    error: "profile_moderation_unavailable",
    message: "Le retrait d'une bio ou d'une photo de profil n'est pas encore disponible.",
  },
  nothing_to_remove: { status: 409, error: "nothing_to_remove", message: "Il n'y a rien à retirer : la bio ou la photo de ce profil a déjà disparu." },
};

export default async function moderationRoutes(fastify: FastifyInstance) {
  const adminOnly = { preHandler: [fastify.requireAuth, fastify.requireAdmin] };

  fastify.get("/api/admin/moderation", adminOnly, async (request, reply) => {
    const query = parseInput(queueQuerySchema, request.query, reply, { error: "invalid_query", message: "Paramètre de liste invalide." });
    if (!query) return;
    const { data, error } = await fastify.supabaseAdmin.rpc("moderation_queue", {
      p_handled: query.status === "handled",
      p_before: query.cursor ?? null,
      p_limit: PAGE_SIZE + 1,
    });
    const rows = QUEUE_ROWS.safeParse(data);
    if (error || !rows.success) {
      request.log.error({ error }, "File de modération illisible");
      return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
    }
    const pageRows = rows.data.slice(0, PAGE_SIZE);
    let items: ModerationItem[];
    try {
      // Photos 2 à 5 (migration 0047) : sonde illisible, une erreur — jamais une publication signalée montrée sans toutes ses photos.
      // Lien en bio (migration 0049) : base illisible, sans le lien (le profil reste montré).
      items = await buildModerationItems(fastify, pageRows, {
        profileModeration: await profileModerationReady(fastify),
        postExtras: await postExtrasReady(fastify),
        profileExtras: await profileExtrasShown(fastify),
      });
    } catch (buildError) {
      request.log.error({ buildError }, "Aperçus de modération illisibles");
      return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
    }
    const page: ModerationPage = { items, nextCursor: rows.data.length > PAGE_SIZE ? (pageRows.at(-1)?.last_at ?? null) : null };
    return reply.send(page);
  });

  // « Avis » (0064) : l'image d'essai d'un message SIGNALÉ, pour la juger.
  // Jamais celle d'un message que personne n'a signalé. Lisible aussi quand le
  // message est masqué, ou supprimé par son auteur après le signalement, et
  // quand l'essayage est éteint ; effacée au bout de 30 jours, comme partout.
  fastify.get("/api/admin/moderation/messages/:id/tryon-image", adminOnly, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const reports = await fastify.supabaseAdmin.from("reports").select("id").eq("target_type", "message").eq("target_id", params.id).limit(1);
    if (reports.error) return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
    const reported = ((reports.data as unknown[] | null) ?? []).length > 0 && (await sharesSchemaState(fastify)) === "ready";
    const path = reported ? await sharedImagePath(fastify, params.id) : null;
    const image = path ? await readResultImage(fastify, path) : null;
    if (!image) return reply.code(404).send(TRYON_IMAGE_GONE);
    return sendResultImage(reply, image);
  });

  fastify.post("/api/admin/moderation/actions", adminOnly, async (request, reply) => {
    const parsed = decisionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(INVALID_DECISION);
    const decision = parsed.data;
    const { data, error } = await fastify.supabaseAdmin.rpc("moderation_apply", {
      p_admin_id: request.user!.id,
      p_action: decision.action,
      p_target_type: decision.targetType,
      p_target_id: decision.targetId,
      p_reason: decision.reason ?? null,
      p_note: decision.note || null,
    });
    // Compte suspendu, sans la migration 0069 : sa photo de profil change
    // d'adresse (l'ancienne, publique, ne doit plus la montrer). Avec 0069,
    // elle est rangée comme toutes les photos masquées. Jamais bloquant pour
    // la décision.
    const actionId = decidedAction(data, error);
    if (actionId && decision.action === "suspend" && (await moderationFilesSchemaState(fastify)) !== "ready") {
      await moveSuspendedAvatar(fastify, request.log, actionId);
    }
    return sendOutcome(request.log, reply, data, error, "Décision de modération", await filesAfter(actionId));
  });

  fastify.post("/api/admin/moderation/actions/:id/undo", adminOnly, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const body = parseInput(undoSchema, request.body ?? {}, reply, INVALID_DECISION);
    if (!body) return;
    const { data, error } = await fastify.supabaseAdmin.rpc("moderation_undo", {
      p_admin_id: request.user!.id,
      p_action_id: params.id,
      p_note: body.note || null,
    });
    return sendOutcome(request.log, reply, data, error, "Annulation d'une décision de modération", await filesAfter(decidedAction(data, error)));
  });

  // Sans la migration 0069, fichiers effacés D'ABORD (3 essais) ; la décision
  // n'est enregistrée qu'ensuite : un échec du stockage ne laisse jamais une
  // image « retirée » encore en ligne. Avec 0069, la décision d'abord, avec
  // les fichiers à garder 30 jours, puis leur rangement ; s'il échoue, la
  // réponse le dit (`filesPending`) et le serveur recommence tout seul.
  fastify.post("/api/admin/moderation/remove-image", adminOnly, async (request, reply) => {
    const body = parseInput(removeImageSchema, request.body, reply, INVALID_DECISION);
    if (!body) return;
    if (body.targetType === "collection" && !(await collectionModerationReady(fastify))) return sendRefusal(reply, "collection_moderation_unavailable");
    let refusal: ImageErasureRefusal | null;
    let keepFiles: boolean;
    try {
      keepFiles = await removedFilesKept();
      refusal =
        body.targetType === "collection"
          ? await eraseCollectionCopy(fastify, request.log, body.targetId, body.itemId, keepFiles)
          : await eraseCopiedImage(fastify, request.log, body.targetType, body.targetId, keepFiles);
    } catch (readError) {
      if (!(readError instanceof DatabaseReadError)) throw readError;
      request.log.error({ readError }, "Retrait d'image : lecture impossible");
      return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
    }
    if (refusal) return sendRefusal(reply, refusal);
    const { data, error } =
      body.targetType === "collection"
        ? await fastify.supabaseAdmin.rpc(keepFiles ? "moderation_remove_collection_image_kept" : "moderation_remove_collection_image", {
            p_admin_id: request.user!.id,
            p_collection_id: body.targetId,
            p_item_id: body.itemId,
            p_note: body.note || null,
            ...(keepFiles ? { p_days: REMOVED_IMAGE_DAYS } : {}),
          })
        : await fastify.supabaseAdmin.rpc(keepFiles ? "moderation_remove_image_kept" : "moderation_remove_image", {
            p_admin_id: request.user!.id,
            p_target_type: body.targetType,
            p_target_id: body.targetId,
            p_note: body.note || null,
            ...(keepFiles ? { p_days: REMOVED_IMAGE_DAYS } : {}),
          });
    return sendOutcome(request.log, reply, data, error, "Retrait d'une image copiée", await filesAfter(decidedAction(data, error)));
  });

  // Lot « conformité Apple » (migration 0037) : retirer la bio ou la photo
  // d'un profil. Photo, sans la migration 0069 : tous les fichiers du dossier
  // de la personne sont effacés D'ABORD (3 essais), comme « Supprimer ma
  // photo » (routes/me.ts) ; la décision n'est enregistrée qu'ensuite. Si le
  // stockage refuse, rien n'est changé : jamais une photo « retirée » encore
  // en ligne. Avec 0069 : la décision, puis la photo gardée 30 jours dans
  // l'espace privé, et les vieux fichiers du dossier effacés. La fonction
  // de la base vide la bio ou l'adresse, écrit la décision au journal,
  // prévient la personne et classe les signalements de son profil. Rien du
  // profil (ni bio, ni adresse) n'est écrit dans les journaux du serveur.
  fastify.post("/api/admin/moderation/remove-profile-part", adminOnly, async (request, reply) => {
    const body = parseInput(removeProfilePartSchema, request.body, reply, INVALID_DECISION);
    if (!body) return;
    if (!(await profileModerationReady(fastify))) return sendRefusal(reply, "profile_moderation_unavailable");
    let keepFiles = false;
    if (body.part === "avatar") {
      try {
        keepFiles = await removedFilesKept();
      } catch (readError) {
        request.log.error({ readError }, "Retrait d'une photo de profil : lecture impossible");
        return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
      }
    }
    if (body.part === "avatar" && !keepFiles) {
      const cleanup = await emptyUserFolder(fastify.supabaseAdmin.storage.from(AVATAR_BUCKET), AVATAR_BUCKET, body.userId);
      if (cleanup.failed > 0 || cleanup.unreadable) {
        request.log.warn({ bucket: AVATAR_BUCKET, failed: cleanup.failed, unreadable: cleanup.unreadable }, "Retrait d'une photo de profil : effacement refusé par le stockage");
        return sendRefusal(reply, "storage_failed");
      }
    }
    const { data, error } = await fastify.supabaseAdmin.rpc(keepFiles ? "moderation_remove_profile_part_kept" : "moderation_remove_profile_part", {
      p_admin_id: request.user!.id,
      p_user_id: body.userId,
      p_part: body.part,
      p_reason: body.reason,
      p_note: body.note || null,
      ...(keepFiles ? { p_days: REMOVED_IMAGE_DAYS } : {}),
    });
    const actionId = keepFiles ? decidedAction(data, error) : null;
    const files = await filesAfter(actionId);
    if (actionId) await emptyOldAvatars(request.log, body.userId, actionId);
    // Lien en bio (migration 0049) : retirer la bio le retire aussi. La
    // fonction recréée par 0049 vide la bio et le lien dans la même
    // transaction (et accepte un profil qui n'a qu'un lien). Ce qui suit n'est
    // qu'un filet, pour une base où 0037 aurait été relancée après 0049 (sa
    // fonction oublie le lien) : le serveur vide le lien lui-même. Journal
    // sans l'adresse. Échec (deux essais) : la décision est enregistrée, mais
    // l'administrateur l'apprend (500) ; suspendre le compte cache le lien.
    // Seule une base qui dit « pas de 0049 » dispense d'effacer : une sonde
    // illisible n'est jamais lue comme « pas de lien », on essaie quand même.
    const removed = OUTCOME.safeParse(data);
    const bioRemoved = body.part === "bio" && !error && removed.success && removed.data[0]!.outcome === "ok";
    if (bioRemoved && (await profileExtrasReady(fastify).catch(() => null)) !== false) {
      if (!(await clearProfileLink(body.userId))) {
        request.log.error("Retrait d'une bio : le lien du profil n'a pas pu être retiré");
        return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
      }
    }
    return sendOutcome(request.log, reply, data, error, body.part === "bio" ? "Retrait d'une bio" : "Retrait d'une photo de profil", files);
  });

  /** La base sait-elle garder les images retirées (0069) ? Illisible : une
   * erreur, jamais un effacement définitif à la place. */
  async function removedFilesKept(): Promise<boolean> {
    const state = await moderationFilesSchemaState(fastify);
    if (state === "unknown") throw new DatabaseReadError("Photos masquées : schéma illisible");
    return state === "ready";
  }

  /** Les photos de la décision quittent leur adresse publique, ou y reviennent
   * (0069), avant la réponse. Aucune décision, ou base sans 0069 : rien. */
  async function filesAfter(actionId: string | null): Promise<Pick<ModerationDecisionResponse, "filesPending">> {
    if (!actionId || (await moderationFilesSchemaState(fastify)) !== "ready") return {};
    return (await settleAfterDecision(fastify, actionId)).filesPending ? { filesPending: true } : {};
  }

  /** Photo retirée et bien rangée : les vieux fichiers restés dans son dossier
   * public partent aussi (comme « Supprimer ma photo »). Jamais tant que la
   * photo n'est pas à l'abri, ni si la personne en a déjà mis une autre. */
  async function emptyOldAvatars(log: FastifyInstance["log"], userId: string, actionId: string): Promise<void> {
    try {
      if (!(await removedFilesAway(fastify, actionId))) return;
      const { data, error } = await fastify.supabaseAdmin.from("profiles").select("avatar_url").eq("id", userId).maybeSingle();
      if (error || !data || (data as { avatar_url: string | null }).avatar_url !== null) return;
      const cleanup = await emptyUserFolder(fastify.supabaseAdmin.storage.from(AVATAR_BUCKET), AVATAR_BUCKET, userId);
      if (cleanup.failed > 0 || cleanup.unreadable) log.warn({ bucket: AVATAR_BUCKET, failed: cleanup.failed, unreadable: cleanup.unreadable }, "Photo de profil retirée : vieux fichiers restés");
    } catch {
      log.warn({ bucket: AVATAR_BUCKET }, "Photo de profil retirée : vieux fichiers non vérifiés");
    }
  }

  /** Vide le lien en bio d'un profil (deux essais). Vrai si c'est fait. */
  async function clearProfileLink(userId: string): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { error } = await fastify.supabaseAdmin.from("profiles").update({ link_url: null, updated_at: new Date().toISOString() }).eq("id", userId);
      if (!error) return true;
    }
    return false;
  }
}

function sendRefusal(reply: FastifyReply, outcome: string) {
  const refusal = REFUSALS[outcome] ?? { status: 500, error: "internal_error", message: GENERIC_SERVER_ERROR };
  return reply.code(refusal.status).send({ error: refusal.error, message: refusal.message });
}

/** La décision enregistrée, ou null (refus, erreur). */
function decidedAction(data: unknown, error: unknown): string | null {
  const parsed = OUTCOME.safeParse(data);
  return !error && parsed.success && parsed.data[0]!.outcome === "ok" ? parsed.data[0]!.action_id : null;
}

/** Résultat d'une fonction de la base : 200 avec l'identifiant de la décision
 * (et `filesPending` si une photo n'a pas encore bougé), ou le refus expliqué. */
function sendOutcome(
  log: FastifyInstance["log"],
  reply: FastifyReply,
  data: unknown,
  error: unknown,
  what: string,
  files: Pick<ModerationDecisionResponse, "filesPending"> = {}
) {
  const parsed = OUTCOME.safeParse(data);
  if (error || !parsed.success) {
    log.error({ error }, `${what} : réponse illisible`);
    return reply.code(500).send({ error: "internal_error", message: GENERIC_SERVER_ERROR });
  }
  const { outcome, action_id: actionId } = parsed.data[0]!;
  if (outcome === "ok" && actionId) {
    log.info({ outcome }, what);
    return reply.send({ actionId, ...files } satisfies ModerationDecisionResponse);
  }
  return sendRefusal(reply, outcome);
}
