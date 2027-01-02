// Statistiques d'usage : le calcul des tendances (usage_trends_compute, 0066 puis 0076).
// À partir de 3 h (Paris), une fois par jour : la purge du détail, puis chaque
// mois TERMINÉ qui manque. La base décide seule quels mois : un mois déjà
// calculé ne l'est plus jamais, et le mois en cours jamais. Un serveur endormi
// la nuit rattrape au réveil. Même forme que lib/nightPrices.ts.
//
// INTERRUPTEUR : USAGE_STATS_ENABLED. Éteint : aucune horloge, aucun calcul.
// Journal : le nombre de mois calculés, rien d'autre.
import { USAGE_TRENDS_CONSENT_VERSIONS } from "@monapp/shared-types";
import { env } from "../../env.js";
import { parisDay } from "../wishAlerts.js";
import { parisHour } from "../wishAlertsSend.js";
import { USAGE_RETENTION_MONTHS } from "./record.js";
import { usageStatsSchemaState, type UsageDatabase } from "./schema.js";

export const TRENDS_FROM_HOUR = 3;
/** Un regard à l'horloge toutes les 10 minutes. */
export const TRENDS_TICK_MS = 10 * 60_000;
/** Essais par jour, au plus, quand la base refuse. */
export const TRENDS_ATTEMPTS = 3;

let timer: NodeJS.Timeout | null = null;
let running: Promise<void> | null = null;
let day: { on: string; attempts: number; done: boolean } | null = null;

/** Un passage d'horloge. Ne lève jamais d'erreur. */
export async function trendsTick(fastify: UsageDatabase, now: Date = new Date()): Promise<void> {
  const today = parisDay(now);
  if (!env.USAGE_STATS_ENABLED || running || today === null || parisHour(now) < TRENDS_FROM_HOUR) return;
  if (day?.on !== today) day = { on: today, attempts: 0, done: false };
  if (day.done || day.attempts >= TRENDS_ATTEMPTS) return;
  running = compute(fastify, day).finally(() => {
    running = null;
  });
  await running;
}

async function compute(fastify: UsageDatabase, current: { attempts: number; done: boolean }): Promise<void> {
  try {
    if ((await usageStatsSchemaState(fastify)) !== "ready") return;
    current.attempts += 1;
    const { data, error } = await fastify.supabaseAdmin.rpc("usage_trends_compute", { p_versions: [...USAGE_TRENDS_CONSENT_VERSIONS], p_months: USAGE_RETENTION_MONTHS });
    if (error) return void fastify.log.warn({ code: error.code ?? null }, "Statistiques d'usage : tendances non calculées");
    current.done = true;
    if (typeof data === "number" && data > 0) fastify.log.info({ mois: data }, "Statistiques d'usage : tendances calculées");
  } catch {
    fastify.log.warn({ code: null }, "Statistiques d'usage : tendances non calculées");
  }
}

/** Démarre l'horloge (server.ts). Interrupteur éteint : rien. */
export function startUsageTrends(fastify: UsageDatabase, everyMs: number = TRENDS_TICK_MS): boolean {
  if (!env.USAGE_STATS_ENABLED || timer) return false;
  timer = setInterval(() => void trendsTick(fastify), everyMs);
  timer.unref?.();
  return true;
}

/** Tests seulement : arrête l'horloge et oublie le jour. */
export async function resetUsageTrends(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  if (running) await running;
  day = null;
}
