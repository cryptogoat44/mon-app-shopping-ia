// Affiliation : l'accord du membre. Un réseau d'affiliation dépose un témoin
// (« cookie ») dans le navigateur pour rattacher un achat à Spotto : la CNIL
// demande un accord pour cela (cnil.fr, questions-réponses sur les traceurs ;
// Conseil d'État, 8 avril 2022, n° 452668). ⚠️ À faire relire par l'avocat.
//
// - Aucun accord, un refus, ou une lecture impossible : liens directs, et tout
//   le reste de l'app est identique.
// - L'accord se donne une fois, avant la première boutique ouverte ; il se
//   retire dans Réglages → Vos données.
// - Rangé dans `consents` (migration 0062, une valeur de plus). Sans elle :
//   aucune question, liens directs partout.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ACCEPTED_CONSENT_VERSIONS } from "@monapp/shared-types";

/** Le dernier choix du membre : accord, refus, ou « jamais répondu ». */
export type AffiliateChoice = "granted" | "refused" | "none";

const CHOICE_FRESH_MS = 10 * 60_000;
const MEMBERS_MAX = 5_000;
const ROWS = z.array(z.object({ granted_at: z.string().nullable(), document_version: z.string().nullable() }));

const known = new Map<string, { at: number; choice: AffiliateChoice }>();

/** Le choix du membre, ou null quand il ne peut pas être lu (0062 absente, base en panne) : comme un refus, sans rien demander. */
export async function affiliateChoice(fastify: Pick<FastifyInstance, "supabaseAdmin">, userId: string, now: number = Date.now()): Promise<AffiliateChoice | null> {
  const cached = known.get(userId);
  if (cached && now - cached.at < CHOICE_FRESH_MS) return cached.choice;
  const { data, error } = await fastify.supabaseAdmin
    .from("consents")
    .select("granted_at, document_version")
    .eq("user_id", userId)
    .eq("type", "affiliate_links")
    .order("created_at", { ascending: false })
    .limit(1);
  const rows = error ? null : ROWS.safeParse(data);
  if (!rows?.success) return null;
  const latest = rows.data[0];
  // Un texte plus ancien que ceux encore valables : la question se repose.
  const current = latest?.document_version != null && ACCEPTED_CONSENT_VERSIONS.affiliate_links.includes(latest.document_version);
  const choice: AffiliateChoice = !latest || !current ? "none" : latest.granted_at === null ? "refused" : "granted";
  if (known.size >= MEMBERS_MAX) known.clear();
  known.set(userId, { at: now, choice });
  return choice;
}

/** Nouveau choix enregistré (POST /api/consents) : relu à la prochaine réponse. */
export function forgetAffiliateChoice(userId: string): void {
  known.delete(userId);
}
