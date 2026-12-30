// Le pays du membre, retenu à chaque ouverture de l'app et à l'inscription
// (lib/memberCountry.ts). Un membre qui arrive dans un pays où les statistiques
// d'usage sont éteintes : le détail déjà noté est effacé, comme au retrait de
// l'accord. Ne lève jamais d'erreur ; à l'ouverture, personne ne l'attend.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { noteMemberCountry } from "./memberCountry.js";
import { forgetUsage } from "./usageStats/record.js";

export async function memberSeen(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, request: Pick<FastifyRequest, "headers">, userId: string): Promise<void> {
  if (await noteMemberCountry(fastify, request, userId)) forgetUsage(fastify, userId);
}
