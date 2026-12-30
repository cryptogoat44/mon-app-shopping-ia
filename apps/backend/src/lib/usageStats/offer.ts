// « Pièces qui plaisent » : la case peut-elle être proposée à ce membre, et son
// accord enregistré ? La même réponse pour les deux (GET et POST /api/consents) :
// - les statistiques sur les pièces sont allumées (USAGE_STATS_ENABLED) ;
// - la base a les migrations 0066 et 0076 ;
// - son pays les permet (listes/paysReglementes.ts : pas les États-Unis).
// Sinon l'app ne montre pas la case et ne réclame rien. Un refus et un retrait,
// eux, sont toujours enregistrés.
import { env } from "../../env.js";
import { usageStatsSchemaState, type UsageDatabase } from "./schema.js";

/** `closed` : usageStatsClosedFor, déjà lu par la route. */
export async function pieceTrendsOffered(fastify: UsageDatabase, closed: boolean): Promise<boolean> {
  return env.USAGE_STATS_ENABLED && !closed && (await usageStatsSchemaState(fastify)) === "ready";
}
