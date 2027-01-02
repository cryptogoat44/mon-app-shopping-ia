// Les trois formules : la purge des données de plus de 13 mois (fonction
// formulas_purge, migration 0063 : consommation de chaque période, bonus
// d'achat, références des liens, messages d'Apple déjà traités), QUEL QUE
// SOIT l'interrupteur des abonnements : la durée promise au membre tient même
// quand plus rien ne s'y écrit. Lancée au passage par la route des recherches
// (routes/searches.ts), à côté des autres purges. Sans 0063 : rien. Ne lève
// jamais d'erreur ; le journal ne garde que le code de la base.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { purchasesReady } from "../affiliation/purchases.js";
import { FORMULA_RETENTION_MONTHS, formulasReady } from "./formula.js";

export async function purgeFormulas(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, log: Pick<FastifyBaseLogger, "warn">): Promise<void> {
  try {
    if (!(await formulasReady(fastify))) return;
    const { error } = await fastify.supabaseAdmin.rpc("formulas_purge", { p_months: FORMULA_RETENTION_MONTHS });
    if (error) log.warn({ code: error.code ?? null }, "Formules : purge impossible");
    // Les achats signalés (0068, qui demande 0063) : la même durée.
    if (!(await purchasesReady(fastify))) return;
    const purchases = await fastify.supabaseAdmin.rpc("reported_purchases_purge", { p_months: FORMULA_RETENTION_MONTHS });
    if (purchases.error) log.warn({ code: purchases.error.code ?? null }, "Achats signalés : purge impossible");
  } catch {
    log.warn({ code: null }, "Formules : purge impossible");
  }
}
