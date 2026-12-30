import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AffiliationLinkResponse, AffiliationStatus } from "@monapp/shared-types";
import { env } from "../env.js";
import { affiliateChoice } from "../lib/affiliation/consent.js";
import { affiliateLinkFor, affiliateSites } from "../lib/affiliation/programmes.js";
import { parseInput, webUrlSchema } from "../lib/validation.js";

const linkSchema = z.object({ url: webUrlSchema });

export default async function affiliationRoutes(fastify: FastifyInstance) {
  // Devant quelles boutiques demander l'accord ? Éteinte, sans programme
  // actif, sans la migration 0062 ou une fois le choix fait : aucune.
  fastify.get("/api/affiliation/status", { preHandler: fastify.requireAuth }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const sites = env.AFFILIATE_ENABLED ? affiliateSites() : [];
    const choice = sites.length > 0 ? await affiliateChoice(fastify, request.user!.id) : null;
    return reply.send({ askFor: choice === "none" ? sites : [], granted: choice === "granted" } satisfies AffiliationStatus);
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
      const link = env.AFFILIATE_ENABLED && (await affiliateChoice(fastify, request.user!.id)) === "granted" ? affiliateLinkFor(body.url) : null;
      return reply.send({ url: link ?? body.url, isAffiliate: link !== null } satisfies AffiliationLinkResponse);
    }
  );
}
