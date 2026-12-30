// « Pièces qui plaisent » : la case peut-elle être proposée à ce membre, et son
// accord enregistré ? La même réponse pour les deux (GET et POST /api/consents) :
// - les statistiques sur les pièces sont allumées (USAGE_STATS_ENABLED) ;
// - la base a les migrations 0066 et 0076 ;
// - son pays les permet (listes/paysReglementes.ts : pas les États-Unis) ;
// - il est CONNU comme majeur (avis de l'avocat du 30 décembre 2026, point 14).
// Sinon l'app ne montre pas la case et ne réclame rien, surtout pas une date de
// naissance. Un refus et un retrait, eux, sont toujours enregistrés.
import { z } from "zod";
import { env } from "../../env.js";
import { usageStatsSchemaState, type UsageDatabase } from "./schema.js";

const AGE_ROW = z.object({ age_status: z.string().nullable() }).nullable();

/** Le membre est-il connu comme majeur ? Seulement s'il a déjà donné sa date de
 * naissance, pour l'essayage ou pour s'abonner : la base n'en garde que « adult »
 * (18 ans et plus, TRYON_MINIMUM_AGE=15 compris) ou « minor ». La case « au moins
 * 15 ans » de l'inscription ne dit rien de plus. La tranche d'âge d'Apple reste
 * sur l'iPhone et n'arrive jamais ici : aux États-Unis, d'où elle vient, ces
 * statistiques sont éteintes. Rien de noté, ou illisible : non. C'est ici, et
 * dans usage_consent_day (0076), qu'une autre preuve s'ajouterait. */
async function knownAdult(fastify: UsageDatabase, userId: string): Promise<boolean> {
  const { data, error } = await fastify.supabaseAdmin.from("tryon_profiles").select("age_status").eq("user_id", userId).maybeSingle();
  const row = error ? null : AGE_ROW.safeParse(data);
  return row?.success === true && row.data?.age_status === "adult";
}

/** `closed` : usageStatsClosedFor, déjà lu par la route. */
export async function pieceTrendsOffered(fastify: UsageDatabase, userId: string, closed: boolean): Promise<boolean> {
  return env.USAGE_STATS_ENABLED && !closed && (await usageStatsSchemaState(fastify)) === "ready" && (await knownAdult(fastify, userId));
}
