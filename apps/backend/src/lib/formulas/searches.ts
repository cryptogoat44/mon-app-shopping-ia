// Le compteur de recherches d'un membre pour l'écran des formules
// (GET /api/membership) : le même calcul que GET /api/searches/capacity, pour
// que les deux écrans disent toujours le même nombre.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { FormulaCounter } from "@monapp/shared-types";
import { readSearchCounts, SearchCapacityError } from "../searchCapacity.js";
import { monthlyQuotaOf } from "../searchCapacityStatus.js";
import { formulasReady } from "./formula.js";

/** Recherches de la période : la part (bonus d'achat compris) et ce qu'il en
 * reste. null : aucun compteur à montrer (abonné, ou base sans 0063). Simple
 * lecture : rien n'est réservé, aucune ligne « Plafond recherches » au
 * journal. Lève une SearchCapacityError si la base ne répond pas, jamais
 * null : « pas de compteur » se lirait comme « sans limite ». */
export async function memberSearchCounter(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string): Promise<FormulaCounter | null> {
  if (!(await formulasReady(fastify))) return null;
  const { row, tier } = await readSearchCounts(fastify, log, userId);
  // Sans période : la sonde de 0053 n'a pas répondu, la lecture vient de l'ancienne fonction.
  if (!tier?.period) throw new SearchCapacityError("Compteur de la formule illisible");
  const quota = monthlyQuotaOf(row, tier, new Date());
  return quota ? { limit: quota.limit, remaining: quota.remaining } : null;
}
