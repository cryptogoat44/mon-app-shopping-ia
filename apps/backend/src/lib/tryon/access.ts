// Envoyer à un ami ou publier l'image d'un essai déjà fait : le membre doit
// encore pouvoir essayer. Accord retiré depuis, conditions changées, âge
// refusé : l'image ne va nulle part.
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { formulasReady } from "../formulas/formula.js";
import { TRYON_CONSENT_VERSION } from "./config.js";
import { accessRefusal } from "./consent.js";
import { accessRefusalBody, type TryonErrorBody } from "./replies.js";
import { readTryonProfile } from "./store.js";

/** Le refus à renvoyer (403), ou null. La même règle d'âge que pour essayer
 * (routes/tryon.ts) : 15 ans seulement si c'est réglé et avec 0063. */
export async function resultRefusal(fastify: FastifyInstance, userId: string, minimumAge: 15 | 18 = env.TRYON_MINIMUM_AGE): Promise<TryonErrorBody | null> {
  const requireAdult = minimumAge === 18 || !(await formulasReady(fastify));
  const profile = await readTryonProfile(fastify.supabaseAdmin, userId, !requireAdult);
  const refusal = accessRefusal(profile, TRYON_CONSENT_VERSION, requireAdult);
  return refusal && accessRefusalBody(refusal, requireAdult);
}
