// Le mode absence (site d'administration, ou arrêt d'urgence) : tout contenu
// signalé se masque dès le premier signalement, au lieu de trois, en attendant
// le retour du fondateur. La règle vit dans la base (admin_state, 0070).
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { AUTO_HIDE_DISTINCT_REPORTERS } from "../autoHide.js";
import { parisNow } from "./clock.js";
import { stopHash } from "./config.js";
import { isStoppedInMemory } from "./stopFlag.js";
import { readAbsence } from "./store.js";

/** Le mode absence est-il allumé ? Il s'éteint seul le jour du retour. */
export function absenceActive(since: string | null, until: string | null, now = Date.now()): boolean {
  return since !== null && (until === null || until > parisNow(now).day);
}

/** Combien de personnes différentes masquent un contenu. Site d'administration
 * jamais installé : la base n'est même pas lue. État illisible : la règle de
 * tous les jours, jamais une erreur pour la personne qui signale. */
export async function autoHideThreshold(fastify: Pick<FastifyInstance, "supabaseAdmin">): Promise<number> {
  if (!env.ADMIN_SITE_ENABLED && !stopHash()) return AUTO_HIDE_DISTINCT_REPORTERS;
  if (isStoppedInMemory()) return 1;
  try {
    const { since, until } = await readAbsence(fastify);
    return absenceActive(since, until) ? 1 : AUTO_HIDE_DISTINCT_REPORTERS;
  } catch {
    return AUTO_HIDE_DISTINCT_REPORTERS;
  }
}
