// L'essayage fermé dans le pays du membre (src/listes/paysReglementes.ts) : à
// placer après `requireAuth` sur toute route qui commence, publie ou envoie un
// essai. Même réponse que l'interrupteur éteint : l'app la connaît déjà.
// Restent ouvertes à tous : retirer son accord, effacer, signaler, et finir un
// essai déjà lancé.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { tryonClosedFor, videoAndMirrorClosedFor } from "../memberCountry.js";
import { FEATURE_DISABLED } from "./replies.js";

export function tryonCountryGuard(fastify: FastifyInstance) {
  return async function requireOpenCountry(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (await tryonClosedFor(fastify, request, request.user!.id)) await reply.code(503).send(FEATURE_DISABLED);
  };
}

/** La même garde pour la vidéo et le miroir, ouverts dans moins de pays. */
export function videoAndMirrorCountryGuard(fastify: FastifyInstance) {
  return async function requireOpenCountry(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (await videoAndMirrorClosedFor(fastify, request, request.user!.id)) await reply.code(503).send(FEATURE_DISABLED);
  };
}
