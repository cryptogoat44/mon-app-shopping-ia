// Les trois formules (décisions du fondateur du 30 décembre 2026, migration
// 0063) : gratuit, vidéo, miroir. Quotas, période et bonus sont comptés par la
// base (member_formula) ; les nombres se règlent dans la table
// formula_settings, sans nouvelle version de l'app ni mise en ligne.
// Ici : la sonde de 0063 et la lecture de la formule d'un membre. Sans 0063,
// tout fonctionne comme avant (100 recherches et 5 essais par mois civil).
import type { FastifyInstance } from "fastify";
import type { QuotaDrop } from "@monapp/shared-types";
import { z } from "zod";
import { env } from "../../env.js";
import { functionAbsent, SCHEMA_UNKNOWN_RETRY_MS, type SchemaState } from "../schemaState.js";

type Database = Pick<FastifyInstance, "supabaseAdmin" | "log">;

export const FORMULAS = ["gratuit", "video", "miroir"] as const;
export type FormulaName = (typeof FORMULAS)[number];
/** Consommation, bonus, références et messages d'Apple : gardés 13 mois. */
export const FORMULA_RETENTION_MONTHS = 13;

const SCHEMA_RETRY_MS = 5 * 60_000;
let known: { state: SchemaState; at: number } | null = null;
let probe: Promise<SchemaState> | null = null;
let absenceLogged = false;

async function probeSchema(fastify: Database): Promise<SchemaState> {
  try {
    const { data, error } = await fastify.supabaseAdmin.rpc("member_formulas_version");
    if (!error && typeof data === "number" && data >= 1) return "ready";
    if (functionAbsent(error)) {
      if (!absenceLogged) fastify.log.warn({ code: error?.code ?? null }, "Formules coupées : migration 0063 absente, quotas comme avant");
      absenceLogged = true;
      return "absent";
    }
    fastify.log.warn({ code: error?.code ?? null }, "Formules : schéma inconnu, quotas comme avant");
  } catch {
    fastify.log.warn({ code: null }, "Formules : base injoignable, quotas comme avant");
  }
  return "unknown";
}

/** La base a-t-elle 0063 ? Présente : mémorisé ; absente : relu au bout de 5 minutes ; illisible : de 30 secondes. */
export async function formulasSchemaState(fastify: Database, now: () => number = Date.now): Promise<SchemaState> {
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

export async function formulasReady(fastify: Database, now: () => number = Date.now): Promise<boolean> {
  return (await formulasSchemaState(fastify, now)) === "ready";
}

/** Tests seulement : oublie la sonde. */
export function resetFormulasProbe(): void {
  known = null;
  probe = null;
  absenceLogged = false;
}

const FORMULA_ROWS = z
  .array(
    z.object({
      formula: z.enum(FORMULAS),
      period_start: z.string(),
      period_end: z.string(),
      searches: z.number().int().min(0),
      searches_per_day: z.number().int().min(1).nullable(),
      searches_shown: z.boolean(),
      photos: z.number().int().min(0),
      videos: z.number().int().min(0),
      live_seconds: z.number().int().min(0),
      bonus_searches: z.number().int().min(0),
      bonus_photos: z.number().int().min(0),
      gain_searches: z.number().int().min(0),
      gain_photos: z.number().int().min(0),
      will_renew: z.boolean().nullable(),
      paid: z.boolean(),
      next_formula: z.enum(["video", "miroir"]).nullable(),
    })
  )
  .length(1);

export interface MemberFormula {
  formula: FormulaName;
  periodStart: Date;
  periodEnd: Date;
  /** Quotas de la période, bonus d'achat compris. */
  searches: number;
  /** null : aucune limite du jour (les formules payantes). */
  searchesPerDay: number | null;
  /** Faux : aucun compteur affiché (base sans la migration 0073). */
  searchesShown: boolean;
  photos: number;
  videos: number;
  liveSeconds: number;
  /** Ce qu'apporte chaque achat signalé par un réseau. */
  gain: { searches: number; photos: number };
  /** L'abonnement se renouvelle-t-il ? null : inconnu, compte gratuit, ou droit donné à la main. */
  willRenew: boolean | null;
  /** Apple fait payer ce membre en ce moment, même si `formula` lui est offerte par-dessus ; faux : rien n'est prélevé. */
  paid: boolean;
  /** L'autre formule que le prochain renouvellement ouvrira ; null : la même, ou rien. */
  nextFormula: "video" | "miroir" | null;
}

/** La formule d'un membre. Lève une erreur si la base ne répond pas ; à n'appeler qu'avec 0063 (formulasReady). */
export async function readMemberFormula(fastify: Database, userId: string): Promise<MemberFormula> {
  const { data, error } = await fastify.supabaseAdmin.rpc("member_formula", { p_user_id: userId, p_subscriptions: env.SUBSCRIPTIONS_ENABLED });
  const rows = FORMULA_ROWS.safeParse(data);
  if (error || !rows.success) throw new Error("Formule du membre illisible");
  const row = rows.data[0]!;
  return {
    formula: row.formula,
    periodStart: new Date(row.period_start),
    periodEnd: new Date(row.period_end),
    searches: row.searches,
    searchesPerDay: row.searches_per_day,
    searchesShown: row.searches_shown,
    photos: row.photos,
    videos: row.videos,
    liveSeconds: row.live_seconds,
    gain: { searches: row.gain_searches, photos: row.gain_photos },
    willRenew: row.will_renew,
    paid: row.paid,
    nextFormula: row.next_formula,
  };
}

const QUOTA = z.number().int().min(0);
const CHANGE_ROWS = z
  .array(z.object({ searches: QUOTA, next_searches: QUOTA, photos: QUOTA, next_photos: QUOTA, videos: QUOTA, next_videos: QUOTA, live_minutes: QUOTA, next_live_minutes: QUOTA }))
  .max(1);

/** Ce qui baissera au prochain renouvellement de cet abonné (migration 0074) ; vide : rien, ou base sans 0074 (une baisse y
 * compte tout de suite, comme avant). Illisible : rien non plus, sa formule se lit quand même, et ce sera dit à la prochaine lecture. */
export async function readQuotaDrops(fastify: Database, userId: string): Promise<QuotaDrop[]> {
  const { data, error } = await fastify.supabaseAdmin.rpc("member_quota_change", { p_user_id: userId, p_subscriptions: env.SUBSCRIPTIONS_ENABLED });
  if (functionAbsent(error)) return [];
  const rows = CHANGE_ROWS.safeParse(data);
  if (error || !rows.success) {
    fastify.log.warn({ code: error?.code ?? null }, "Baisse à venir illisible : non annoncée cette fois");
    return [];
  }
  return rows.data.flatMap((row): QuotaDrop[] => [
    { kind: "photos", from: row.photos, to: row.next_photos },
    { kind: "videos", from: row.videos, to: row.next_videos },
    { kind: "live", from: row.live_minutes, to: row.next_live_minutes },
    { kind: "searches", from: row.searches, to: row.next_searches },
  ]).filter((drop) => drop.to < drop.from);
}
