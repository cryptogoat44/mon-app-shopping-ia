import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AnswerReportedPurchaseResponse, ReportedPurchases } from "@monapp/shared-types";
import { env } from "../env.js";
import { askForAwinSales } from "../lib/affiliation/awinSales.js";
import { affiliateChoice } from "../lib/affiliation/consent.js";
import { bonusOfOrder, purchasesReady, waitingPurchases } from "../lib/affiliation/purchases.js";
import { statsCountry } from "../lib/memberCountry.js";
import { recordNetworkPurchaseUsage, recordUsage } from "../lib/usageStats/record.js";
import { INVALID_ID, idParamsSchema, parseInput } from "../lib/validation.js";
import { guessVaultCategory } from "../lib/vaultCategory.js";
import { markPurchase } from "../lib/wishAlerts.js";

/** Le temps laissé à la relecture d'Awin une fois commencée, avant que l'app ne redemande. */
export const REREAD_MS = 8_000;
const FROM_SHOP = z.object({ from: z.literal("shop") });
const answerSchema = z.object({ answer: z.enum(["yes", "no"]) });
const ANSWERED = z.array(z.object({ vault_item_id: z.string(), already: z.boolean() })).max(1);
const TITLE_MAX = 120;
const NOTHING = { purchases: [] } satisfies ReportedPurchases;

/** 120 caractères au plus (la limite de Mes achats), jamais coupé au milieu d'un emoji. */
const vaultTitle = (name: string) => name.trim().slice(0, TITLE_MAX).replace(/[\uD800-\uDBFF]$/, "");

// L'achat qui s'ajoute tout seul (lib/affiliation/purchases.ts, migrations
// 0068 et 0071). L'app demande, à chaque ouverture, les achats que les boutiques
// partenaires ont signalés : `sure`, elle l'ajoute et fête l'achat ; sinon elle
// demande d'abord « C'est bien cette pièce ? ». Affiliation éteinte ou une
// migration absente : aucun.
// De retour d'une boutique partenaire, elle le dit (« ?from=shop ») : pour un
// membre qui a donné son accord, le serveur demande aussi une relecture chez
// Awin (regroupée et limitée, awinSales.ts), sans la faire attendre, et l'app
// redemande une fois. L'achat arrive plus tard ? Le membre est prévenu par une
// notification (purchaseNotice.ts).
export default async function reportedPurchasesRoutes(fastify: FastifyInstance) {
  fastify.get("/api/purchases/reported", { preHandler: fastify.requireAuth }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (!env.AFFILIATE_ENABLED || !(await purchasesReady(fastify))) return reply.send(NOTHING);
    const userId = request.user!.id;
    const fromShop = FROM_SHOP.safeParse(request.query).success && (await affiliateChoice(fastify, userId)) === "granted";
    const startsIn = fromShop ? askForAwinSales(fastify) : null;
    const waiting = await waitingPurchases(fastify, userId);
    const purchases = waiting.map(({ shown }) => shown);
    return reply.send((startsIn === null ? { purchases } : { purchases, askAgainInMs: startsIn + REREAD_MS }) satisfies ReportedPurchases);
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
    if (!yes) return reply.send({ vaultItemId: null, alreadyInVault: false, verified: false, reported: false, bonus: null } satisfies AnswerReportedPurchaseResponse);
    const added = rows.data[0];
    if (!added) return gone();
    if (!added.already) {
      // Comme « Je l'ai achetée » (routes/vault.ts) : plus d'alerte de prix pour cette pièce.
      await markPurchase(fastify, request.log, userId, { merchantUrl: waiting.merchantUrl, merchantName: waiting.shown.merchantName });
      // Statistiques : la pièce seulement si le membre l'a dit lui-même ; signalé par le réseau, le jour seul.
      if (waiting.shown.sure) recordNetworkPurchaseUsage(fastify, { userId, at: new Date() });
      else recordUsage(fastify, { userId, kind: "achat", country: statsCountry(request), piece: { matchId: waiting.shown.matchId }, source: "membre" });
    }
    const bonus = await bonusOfOrder(fastify, userId, waiting.order);
    return reply.send({ vaultItemId: added.vault_item_id, alreadyInVault: added.already, verified: waiting.verified, reported: waiting.reported, bonus } satisfies AnswerReportedPurchaseResponse);
  });
}
