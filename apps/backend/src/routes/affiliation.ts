import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AffiliationLinkResponse, AffiliationStatus } from "@monapp/shared-types";
import { env } from "../env.js";
import { affiliateChoice } from "../lib/affiliation/consent.js";
import { affiliateLinkFor, affiliateSites } from "../lib/affiliation/programmes.js";
import { pieceReference } from "../lib/affiliation/pieceReference.js";
import { purchasesReady } from "../lib/affiliation/purchases.js";
import { rewardReference } from "../lib/affiliation/rewards.js";
import { parseInput, webUrlSchema } from "../lib/validation.js";

// `matchId` : la proposition ouverte, pour l'ajouter aux achats une fois payée ; une app plus ancienne ne la dit pas.
const linkSchema = z.object({ url: webUrlSchema, matchId: z.guid().optional() });

export default async function affiliationRoutes(fastify: FastifyInstance) {
  // Devant quelles boutiques demander l'accord ? Éteinte, sans programme
  // actif, sans la migration 0062, une fois l'accord donné ou dans le mois qui
  // suit un refus : aucune. Sans 0063, 0068 et 0071 non plus : la question dit
  // que la pièce achetée s'ajoute à Mes achats, et ce serait faux.
  fastify.get("/api/affiliation/status", { preHandler: fastify.requireAuth }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const sites = env.AFFILIATE_ENABLED ? affiliateSites() : [];
    const choice = sites.length > 0 ? await affiliateChoice(fastify, request.user!.id) : null;
    const partners = sites.length > 0 && (await purchasesReady(fastify)) ? sites : [];
    return reply.send({
      askFor: choice === "none" ? partners : [],
      networks: [...new Set(partners.map(({ network }) => network))],
      granted: choice === "granted",
    } satisfies AffiliationStatus);
  });

  // Le lien d'UNE boutique, juste après l'accord : la pièce est déjà à l'écran
  // avec son lien direct, et c'est elle que le membre est en train d'ouvrir.
  // Sans accord ou sans programme pour ce site : le lien reçu, tel quel. Le
  // serveur n'ouvre jamais cette adresse.
  fastify.post(
    "/api/affiliation/link",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("affiliationLink")], config: { rateLimitName: "affiliationLink" as const } },
    async (request, reply) => {
      const body = parseInput(linkSchema, request.body, reply, { error: "invalid_body", message: "Lien invalide." });
      if (!body) return;
      const granted = env.AFFILIATE_ENABLED && affiliateLinkFor(body.url) !== null && (await affiliateChoice(fastify, request.user!.id)) === "granted";
      const reference = granted ? await rewardReference(fastify, request.user!.id) : null;
      const piece = reference !== null && body.matchId && (await purchasesReady(fastify)) ? pieceReference(body.matchId, reference) : null;
      const link = granted ? affiliateLinkFor(body.url, undefined, reference, piece) : null;
      return reply.send({ url: link ?? body.url, isAffiliate: link !== null } satisfies AffiliationLinkResponse);
    }
  );
}
