// Le numéro de chaque essai chez le fournisseur (migration 0073) : FASHN efface
// la photo tout seul, mais garde une trace de la demande tant qu'on ne lui
// demande pas de l'effacer, numéro par numéro. Le serveur garde donc ces
// numéros, jamais une image, jusqu'à la demande groupée de chaque mois
// (scripts/fashn-effacement.ts). Compte supprimé, ou accord retiré : le numéro
// n'est plus relié à personne, et part avec la liste suivante.
// Jamais bloquant pour un essai ; sans 0073, rien n'est gardé.
import type { FastifyInstance } from "fastify";
import { schemaAbsent } from "../schemaState.js";
import type { TryonProviderName } from "./config.js";

type Db = FastifyInstance["supabaseAdmin"];
type Log = Pick<FastifyInstance["log"], "error">;

/** Note le numéro dès que le fournisseur a accepté l'essai, réussi ou non ensuite. Ne lève jamais d'erreur. */
export async function rememberProviderJob(db: Db, log: Log, provider: TryonProviderName, userId: string, job: string): Promise<void> {
  try {
    const { error } = await db.from("tryon_provider_jobs").insert({ job, provider, user_id: userId });
    if (error && !schemaAbsent(error)) log.error({ error }, "Essayage : numéro du fournisseur non gardé");
  } catch (error) {
    log.error({ error }, "Essayage : numéro du fournisseur non gardé");
  }
}

/** Accord retiré : les numéros ne sont plus reliés au membre. Ne lève jamais d'erreur. */
export async function releaseProviderJobs(db: Db, log: Log, provider: TryonProviderName, userId: string): Promise<void> {
  try {
    const { error } = await db.from("tryon_provider_jobs").update({ user_id: null }).eq("user_id", userId).eq("provider", provider);
    if (error && !schemaAbsent(error)) log.error({ error }, "Essayage : numéros du fournisseur non détachés");
  } catch (error) {
    log.error({ error }, "Essayage : numéros du fournisseur non détachés");
  }
}
