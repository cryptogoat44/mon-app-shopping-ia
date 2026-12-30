// Statistiques d'usage : la base a-t-elle la migration 0066 ? Même sonde que
// pour les formules (lib/formulas/formula.ts) : la fonction usage_stats_version,
// que seul le serveur peut appeler. Présente : mémorisé ; absente : relue au
// bout de 5 minutes ; illisible : de 30 secondes.
import type { FastifyInstance } from "fastify";
import { functionAbsent, SCHEMA_UNKNOWN_RETRY_MS, type SchemaState } from "../schemaState.js";

export type UsageDatabase = Pick<FastifyInstance, "supabaseAdmin" | "log">;

const SCHEMA_RETRY_MS = 5 * 60_000;
let known: { state: SchemaState; at: number } | null = null;
let probe: Promise<SchemaState> | null = null;

async function probeSchema(fastify: UsageDatabase): Promise<SchemaState> {
  try {
    const { data, error } = await fastify.supabaseAdmin.rpc("usage_stats_version");
    if (!error && typeof data === "number" && data >= 1) return "ready";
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
