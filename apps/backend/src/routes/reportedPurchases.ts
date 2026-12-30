import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AnswerReportedPurchaseResponse, ReportedPurchases } from "@monapp/shared-types";
import { env } from "../env.js";
import { bonusOfOrder, purchasesReady, waitingPurchases } from "../lib/affiliation/purchases.js";
import { deviceCountry } from "../lib/locale.js";
import { recordNetworkPurchaseUsage, recordUsage } from "../lib/usageStats/record.js";
import { INVALID_ID, idParamsSchema, parseInput } from "../lib/validation.js";
import { guessVaultCategory } from "../lib/vaultCategory.js";
import { markPurchase } from "../lib/wishAlerts.js";

const answerSchema = z.object({ answer: z.enum(["yes", "no"]) });
const ANSWERED = z.array(z.object({ vault_item_id: z.string(), already: z.boolean() })).max(1);
const TITLE_MAX = 120;
const NOTHING = { purchases: [] } satisfies ReportedPurchases;

/** 120 caractères au plus (la limite de Mes achats), jamais coupé au milieu d'un emoji. */
const vaultTitle = (name: string) => name.trim().slice(0, TITLE_MAX).replace(/[\uD800-\uDBFF]$/, "");

// L'achat qui s'ajoute tout seul (lib/affiliation/purchases.ts, migration
// 0068). L'app demande, à chaque ouverture, les achats que les boutiques
// partenaires ont signalés : `sure`, elle l'ajoute et fête l'achat ; sinon elle
// demande d'abord « C'est bien cette pièce ? ». Affiliation éteinte ou 0068
// absente : aucun.
export default async function reportedPurchasesRoutes(fastify: FastifyInstance) {
  fastify.get("/api/purchases/reported", { preHandler: fastify.requireAuth }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (!env.AFFILIATE_ENABLED || !(await purchasesReady(fastify))) return reply.send(NOTHING);
    const waiting = await waitingPurchases(fastify, request.user!.id);
    return reply.send({ purchases: waiting.map(({ shown }) => shown) } satisfies ReportedPurchases);
  });

  fastify.post("/api/purchases/reported/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const body = parseInput(answerSchema, request.body, reply, { error: "invalid_body", message: "Requête invalide." });
    if (!body) return;
    const userId = request.user!.id;
    const gone = () => reply.code(404).send({ error: "purchase_not_found", message: "Pièce introuvable." });
    if (!(await purchasesReady(fastify))) return gone();
    const [waiting] = await waitingPurchases(fastify, userId, params.id);
    if (!waiting) return gone();

    const yes = body.answer === "yes";
    const { data, error } = await fastify.supabaseAdmin.rpc("purchase_answer", {
      p_user_id: userId,
      p_id: params.id,
      p_yes: yes,
      p_title: vaultTitle(waiting.shown.title),
      p_image_url: waiting.shown.imageUrl,
      p_category: yes ? await guessVaultCategory(fastify, request.log, waiting.shown.matchId) : "other",
    });
    const rows = ANSWERED.safeParse(data);
    if (error || !rows.success) {
      request.log.error({ code: error?.code ?? null }, "Achat signalé : réponse non enregistrée");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    if (!yes) return reply.send({ vaultItemId: null, alreadyInVault: false, verified: false, bonus: null } satisfies AnswerReportedPurchaseResponse);
    const added = rows.data[0];
    if (!added) return gone();
    if (!added.already) {
      // Comme « Je l'ai achetée » (routes/vault.ts) : plus d'alerte de prix pour cette pièce.
      await markPurchase(fastify, request.log, userId, { merchantUrl: waiting.merchantUrl, merchantName: waiting.shown.merchantName });
      // Statistiques : la pièce seulement si le membre l'a dit lui-même ; signalé par le réseau, le jour seul.
      if (waiting.shown.sure) recordNetworkPurchaseUsage(fastify, { userId, at: new Date() });
      else recordUsage(fastify, { userId, kind: "achat", country: deviceCountry(request), piece: { matchId: waiting.shown.matchId }, source: "membre" });
    }
    const bonus = await bonusOfOrder(fastify, userId, waiting.order);
    return reply.send({ vaultItemId: added.vault_item_id, alreadyInVault: added.already, verified: waiting.proves, bonus } satisfies AnswerReportedPurchaseResponse);
  });
}
