// Statistiques d'usage : l'accord du membre (USAGE_TRENDS_CONSENT_VERSIONS,
// paquet partagé). Seul son DERNIER choix sur les statistiques compte, et
// seulement s'il a accepté le texte qui annonce la pièce, la marque, le prix et
// le jour : l'ancien accord « statistiques d'usage » promet le contraire.
//
// Cette lecture évite seulement des écritures inutiles : la base relit
// elle-même l'accord à chaque ligne (usage_event_record, 0066). Mémoire courte,
// vidée dès qu'un choix est enregistré sur ce serveur.
import { z } from "zod";
import { USAGE_TRENDS_CONSENT_VERSIONS, type ConsentType } from "@monapp/shared-types";
import type { UsageDatabase } from "./schema.js";

const CHOICE_FRESH_MS = 5 * 60_000;
const MEMBERS_MAX = 5_000;
const ROWS = z.array(z.object({ granted_at: z.string().nullable(), document_version: z.string().nullable() }));

const known = new Map<string, { at: number; agreed: boolean }>();
/** Change à chaque nouveau choix : une lecture partie avant n'est plus gardée. */
let generation = 0;

/** Ce choix, tout juste enregistré, vaut-il accord pour les statistiques sur les pièces ? */
export function opensUsageStats(choice: { type: ConsentType; version?: string | undefined; granted?: boolean | undefined }): boolean {
  return choice.type === "analytics" && choice.granted !== false && choice.version !== undefined && USAGE_TRENDS_CONSENT_VERSIONS.includes(choice.version);
}

/** Vrai si le membre a accepté. Lecture impossible : faux, sans le retenir. */
export async function usageStatsAgreed(fastify: UsageDatabase, userId: string, now: number = Date.now()): Promise<boolean> {
  const cached = known.get(userId);
  if (cached && now - cached.at < CHOICE_FRESH_MS) return cached.agreed;
  const startedAt = generation;
  const { data, error } = await fastify.supabaseAdmin
    .from("consents")
    .select("granted_at, document_version")
    .eq("user_id", userId)
    .eq("type", "analytics")
    .order("created_at", { ascending: false })
    .limit(1);
  const rows = error ? null : ROWS.safeParse(data);
  if (!rows?.success) return false;
  const latest = rows.data[0];
  const agreed = latest !== undefined && latest.granted_at !== null && latest.document_version !== null && USAGE_TRENDS_CONSENT_VERSIONS.includes(latest.document_version);
  if (startedAt !== generation) return false;
  if (known.size >= MEMBERS_MAX) known.clear();
  known.set(userId, { at: now, agreed });
  return agreed;
}

/** Nouveau choix enregistré (POST /api/consents) : relu à la prochaine action. */
export function forgetUsageStatsChoice(userId: string): void {
  generation += 1;
  known.delete(userId);
}

/** Tests seulement : oublie tout. */
export function resetUsageStatsChoices(): void {
  generation += 1;
  known.clear();
}
