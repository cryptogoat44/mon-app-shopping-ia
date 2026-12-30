import type { FastifyInstance } from "fastify";
import { minimumAgeFor, type CountryRules } from "@monapp/shared-types";
import { memberCountries, requestCountries, usageStatsClosedIn } from "../lib/memberCountry.js";

// Ce qui dépend du pays, lu par l'app à l'ouverture (lot « États-Unis », 30
// décembre 2026) : l'âge minimum et les statistiques d'usage. Sans compte, pour
// l'inscription : d'après l'appareil. Avec un jeton : le pays du compte aussi
// (un membre américain sur un navigateur français). Le serveur applique ces
// règles de toute façon ; l'app s'en sert pour ne pas proposer ce qui est fermé.
export default async function countryRulesRoutes(fastify: FastifyInstance) {
  fastify.get("/api/country-rules", async (request, reply) => {
    if (request.headers.authorization !== undefined) {
      await fastify.requireAuth(request, reply);
      if (reply.sent) return reply;
    }
    const countries = request.user === null ? requestCountries(request) : await memberCountries(fastify, request, request.user.id);
    const rules: CountryRules = { minimumAge: minimumAgeFor(countries), usageStats: !usageStatsClosedIn(countries) };
    return reply.header("Cache-Control", "no-store").send(rules);
  });
}
