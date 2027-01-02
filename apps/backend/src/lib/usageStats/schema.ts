// Statistiques sur les pièces : la base a-t-elle les migrations 0066 ET 0076 (la
// case à part, version 2 de la sonde) ? Avec 0066 seule : rien. Même sonde que
// pour les formules (lib/formulas/formula.ts) : la fonction usage_stats_version,
// que seul le serveur peut appeler. Présente : mémorisé ; absente : relue au
// bout de 5 minutes ; illisible : de 30 secondes.
import type { FastifyInstance } from "fastify";
import { functionAbsent, SCHEMA_UNKNOWN_RETRY_MS, type SchemaState } from "../schemaState.js";

export type UsageDatabase = Pick<FastifyInstance, "supabaseAdmin" | "log">;

const SCHEMA_RETRY_MS = 5 * 60_000;
const USAGE_STATS_VERSION = 2;
let known: { state: SchemaState; at: number } | null = null;
let probe: Promise<SchemaState> | null = null;

async function probeSchema(fastify: UsageDatabase): Promise<SchemaState> {
  try {
    const { data, error } = await fastify.supabaseAdmin.rpc("usage_stats_version");
    if (!error && typeof data === "number" && data >= USAGE_STATS_VERSION) return "ready";
    // 0066 sans 0076 : la case n'existe pas encore dans la base.
    if (!error && typeof data === "number") return "absent";
    if (functionAbsent(error)) return "absent";
    fastify.log.warn({ code: error?.code ?? null }, "Statistiques d'usage : schéma inconnu, rien n'est noté");
  } catch {
    fastify.log.warn({ code: null }, "Statistiques d'usage : base injoignable, rien n'est noté");
  }
  return "unknown";
}

export async function usageStatsSchemaState(fastify: UsageDatabase, now: () => number = Date.now): Promise<SchemaState> {
  if (known) {
    const age = now() - known.at;
    if (known.state === "ready" || age < (known.state === "absent" ? SCHEMA_RETRY_MS : SCHEMA_UNKNOWN_RETRY_MS)) return known.state;
  }
  probe ??= probeSchema(fastify)
    .then((state) => {
      known = { state, at: now() };
      return state;
    })
    .finally(() => {
      probe = null;
    });
  return probe;
}

/** Tests seulement : oublie la sonde. */
export function resetUsageStatsProbe(): void {
  known = null;
  probe = null;
}
