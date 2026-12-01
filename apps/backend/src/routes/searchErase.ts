// Effacer l'historique de ses recherches (lot « effacer l'historique »,
// migration FACULTATIVE 0059) : trois routes ADDITIVES, enregistrées par
// routes/searches.ts (les apps déjà installées ne les appellent pas).
//  - GET /api/searches/erase-status → { available } : sans 0059, false, et
//    l'app ne montre aucun bouton d'effacement (un serveur plus ancien répond
//    400 à cette adresse, lue par lui comme un identifiant : l'app cache tout).
//  - DELETE /api/searches/:id : une recherche. 204 quand elle est effacée,
//    déjà effacée, inexistante OU d'un autre membre (même réponse : rien n'est
//    dit d'une recherche qui n'est pas la vôtre) ; 409 si elle est en cours
//    (lancée, préparée il y a moins d'une heure, ou recherche par mots /
//    boutiques ensuite en vol : lib/searchErase.ts, searchStillRunning).
//  - DELETE /api/searches avec le corps { "scope": "all" } (obligatoire : un
//    appel vide n'efface rien) : tout l'historique du membre, sauf une
//    recherche en cours. 204.
// Sans 0059 : 503 « indisponible », aucune écriture. 30 demandes par heure et
// par membre. Aucun appel payant, aucune IA (lib/searchErase.ts).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { HISTORY_ERASE_UNAVAILABLE_ERROR, SEARCH_RUNNING_ERROR, type HistoryEraseStatus } from "@monapp/shared-types";
import { eraseSearches, searchEraseReady } from "../lib/searchErase.js";
import { INVALID_ID, idParamsSchema, parseInput } from "../lib/validation.js";

const UNAVAILABLE = { error: HISTORY_ERASE_UNAVAILABLE_ERROR, message: "L'effacement de l'historique n'est pas encore disponible." } as const;
const RUNNING = { error: SEARCH_RUNNING_ERROR, message: "Cette recherche est en cours : réessayez dans un instant." } as const;
const FAILED = { error: "internal_error", message: "Une erreur est survenue, réessayez." } as const;

const eraseAllSchema = z.object({ scope: z.literal("all") }).strict();

export default async function searchEraseRoutes(fastify: FastifyInstance) {
  fastify.get("/api/searches/erase-status", { preHandler: fastify.requireAuth }, async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return reply.send({ available: await searchEraseReady(fastify) } satisfies HistoryEraseStatus);
  });

  fastify.delete(
    "/api/searches/:id",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("historyErase")], config: { rateLimitName: "historyErase" } },
    async (request, reply) => {
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      if (!(await searchEraseReady(fastify))) return reply.code(503).send(UNAVAILABLE);
      try {
        const outcome = await eraseSearches(fastify, request.user!.id, { ids: [params.id] });
        if (outcome.running > 0) return reply.code(409).send(RUNNING);
      } catch {
        // Seulement la nature de la panne : jamais un identifiant ni un contenu.
        request.log.error("Effacement d'une recherche impossible");
        return reply.code(500).send(FAILED);
      }
      return reply.code(204).send();
    }
  );

  fastify.delete(
    "/api/searches",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("historyErase")], config: { rateLimitName: "historyErase" } },
    async (request, reply) => {
      const body = parseInput(eraseAllSchema, request.body ?? {}, reply, { error: "invalid_body", message: "Requête invalide." });
      if (!body) return;
      if (!(await searchEraseReady(fastify))) return reply.code(503).send(UNAVAILABLE);
      try {
        await eraseSearches(fastify, request.user!.id, { all: true });
      } catch {
        request.log.error("Effacement de l'historique impossible");
        return reply.code(500).send(FAILED);
      }
      return reply.code(204).send();
    }
  );
}
