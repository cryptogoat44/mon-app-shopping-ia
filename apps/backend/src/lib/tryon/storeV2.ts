// Essayage : lectures et écritures avec les trois formules (migration 0063),
// pour la photo, la vidéo et le direct. À n'appeler que si la base l'a
// (lib/formulas/formula.ts, formulasReady) ; sinon, lib/tryon/store.ts et les
// fonctions de 0042, comme avant. Mêmes règles : clé du serveur, réponses
// vérifiées (zod), erreurs au message fixe (TryonStoreError), et toutes les
// décisions (quota, un essai à la fois, budget, dépense) dans la base, en une
// transaction.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { FORMULAS } from "../formulas/formula.js";
import type { AgeStatus } from "./ageGate.js";
import type { TryonLiveAlertKind } from "./alerts.js";
import { LIVE_PROFILE_ROW, type TryonProfileRow } from "./consent.js";
import type { TryonFailureCode } from "./failures.js";
import { standingLiveConsent, storedLiveConsent, type LiveFeature } from "./liveConsent.js";
import { MISSING_TABLE_CODES, storedDuration, TryonStoreError } from "./store.js";

type Db = FastifyInstance["supabaseAdmin"];
export type TryonMode = "photo" | "video" | "direct";

const COUNT = z.number().int().min(0);
/** Colonne absente (base sans 0063), selon Postgres ou PostgREST. */
const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"]);

// ---- Ce qu'il reste ----

const REMAINING_ROWS = z
  .array(
    z.object({
      formula: z.enum(FORMULAS),
      period_end: z.string(),
      photos_limit: COUNT,
      photos_left: COUNT,
      videos_limit: COUNT,
      videos_left: COUNT,
      live_limit: COUNT,
      live_left: COUNT,
      photos_offered: COUNT,
    })
  )
  .length(1);

/** Quotas et restes de la période en cours (secondes pour le direct). */
export interface FormulaRemaining {
  periodEnd: Date;
  /** `offered` : essais offerts (0042) encore valables, pris une fois le quota épuisé. */
  photos: { limit: number; left: number; offered: number };
  videos: { limit: number; left: number };
  live: { limit: number; left: number };
}

export async function readFormulaRemaining(db: Db, userId: string, subscriptions: boolean): Promise<FormulaRemaining> {
  const { data, error } = await db.rpc("tryon_remaining_v2", { p_user_id: userId, p_subscriptions: subscriptions });
  const parsed = REMAINING_ROWS.safeParse(data);
  if (error || !parsed.success) throw new TryonStoreError("lecture des essais restants", error?.code);
  const row = parsed.data[0]!;
  return {
    periodEnd: new Date(row.period_end),
    photos: { limit: row.photos_limit, left: row.photos_left, offered: row.photos_offered },
    videos: { limit: row.videos_limit, left: row.videos_left },
    live: { limit: row.live_limit, left: row.live_left },
  };
}

// ---- Réserver, terminer ----

export const V2_REFUSALS = ["not_allowed", "in_progress", "not_included", "quota_exhausted", "unreported", "busy", "budget_reached"] as const;
export type V2Refusal = (typeof V2_REFUSALS)[number];
const RESERVE_ROWS = z
  .array(
    z.object({
      status: z.enum(["reserved", ...V2_REFUSALS]),
      event_id: z.guid().nullable(),
      left_after: z.number().int().nullable(),
      granted_seconds: z.number().int().nullable(),
    })
  )
  .length(1);

export interface V2ReservationRequest {
  userId: string;
  itemId: string;
  mode: TryonMode;
  subscriptions: boolean;
  requireAdult: boolean;
  consentVersion: string;
  /** Secondes filmées (vidéo) ou voulues (direct) ; null pour une photo. */
  seconds: number | null;
  /** Prix d'une photo, ou d'une seconde. */
  priceUsd: number;
  budgetUsd: number;
  maxInFlight: number;
  /** Au-delà, la base referme l'essai resté en cours. */
  holdSeconds: number;
  timeZone: string;
}

/** `leftAfter` : essais (ou secondes) restants, celui-ci compté sauf en direct. */
export type V2Reservation = { status: "reserved"; eventId: string; leftAfter: number; grantedSeconds: number | null } | { status: V2Refusal };

export async function reserveV2(db: Db, request: V2ReservationRequest): Promise<V2Reservation> {
  const { data, error } = await db.rpc("tryon_reserve_v2", {
    p_user_id: request.userId,
    p_item_id: request.itemId,
    p_mode: request.mode,
    p_subscriptions: request.subscriptions,
    p_require_adult: request.requireAdult,
    p_consent_version: request.consentVersion,
    p_seconds: request.seconds,
    p_price_usd: request.priceUsd,
    p_budget_usd: request.budgetUsd,
    p_max_in_flight: request.maxInFlight,
    p_hold_seconds: request.holdSeconds,
    p_timezone: request.timeZone,
  });
  const parsed = RESERVE_ROWS.safeParse(data);
  if (error || !parsed.success) throw new TryonStoreError("réservation d'un essai", error?.code);
  const row = parsed.data[0]!;
  if (row.status !== "reserved") return { status: row.status };
  if (!row.event_id || row.left_after === null || (request.mode !== "photo" && row.granted_seconds === null)) throw new TryonStoreError("réservation d'un essai");
  return { status: "reserved", eventId: row.event_id, leftAfter: row.left_after, grantedSeconds: row.granted_seconds };
}

const FINISH_ROWS = z
  .array(
    z.object({
      status: z.enum(["succeeded", "failed", "not_found"]),
      counted: z.boolean(),
      seconds: z.number().int().nullable(),
      new_alerts: z.array(z.enum(["budget_80", "budget_100", "live_budget_80", "live_budget_100"])),
    })
  )
  .length(1);

export interface V2Outcome {
  eventId: string;
  userId: string;
  /** null : réussi ; sinon le code de l'échec. */
  failure: TryonFailureCode | null;
  credits: number;
  /** Ce que le fournisseur facture, ou a pu facturer malgré l'échec. */
  costUsd: number;
  /** Secondes d'une vidéo ; null pour une photo (et ignoré pour un direct : horloge de la base). */
  seconds: number | null;
  durationMs: number | null;
  budgetUsd: number;
  alertThreshold: number;
  timeZone: string;
}

/** « not_found » : l'essai était déjà terminé (il ne se compte jamais deux fois). */
export type V2Finish = { status: "succeeded" | "failed" | "not_found"; counted: boolean; seconds: number | null; newAlerts: z.infer<typeof FINISH_ROWS>[number]["new_alerts"] };

export async function finishV2(db: Db, outcome: V2Outcome): Promise<V2Finish> {
  const { data, error } = await db.rpc("tryon_finish", {
    p_event_id: outcome.eventId,
    p_user_id: outcome.userId,
    p_outcome: outcome.failure === null ? "succeeded" : "failed",
    p_error_code: outcome.failure,
    p_credits: outcome.credits,
    p_cost_usd: roundCost(outcome.costUsd),
    p_seconds: outcome.seconds,
    p_duration_ms: outcome.durationMs === null ? null : storedDuration(outcome.durationMs),
    p_budget_usd: outcome.budgetUsd,
    p_alert_threshold: outcome.alertThreshold,
    p_timezone: outcome.timeZone,
  });
  const parsed = FINISH_ROWS.safeParse(data);
  if (error || !parsed.success) throw new TryonStoreError("fin d'un essai", error?.code);
  const row = parsed.data[0]!;
  return { status: row.status, counted: row.counted, seconds: row.seconds, newAlerts: row.new_alerts };
}

/** Un prix en dollars, à la précision de la base (4 décimales). */
export function roundCost(usd: number): number {
  return Math.round(usd * 10_000) / 10_000;
}

// ---- Un essai vidéo ou direct ----

const EVENT_COLUMNS = "id, user_id, status, mode, error_code, seconds, max_seconds, provider_job, created_at";
const EVENT_ROW = z.object({
  id: z.guid(),
  user_id: z.guid(),
  status: z.enum(["pending", "succeeded", "failed"]),
  mode: z.enum(["photo", "video", "direct"]),
  error_code: z.string().nullable(),
  seconds: z.number().int().nullable(),
  max_seconds: z.number().int().nullable(),
  provider_job: z.string().nullable(),
  created_at: z.string(),
});
export type TryonEventRow = z.infer<typeof EVENT_ROW>;

/** L'essai de CE membre, ou null (inexistant ou à quelqu'un d'autre : même réponse). */
export async function readTryonEvent(db: Db, eventId: string, userId: string, mode: "video" | "direct"): Promise<TryonEventRow | null> {
  const { data, error } = await db.from("tryon_events").select(EVENT_COLUMNS).eq("id", eventId).eq("user_id", userId).eq("mode", mode).maybeSingle();
  if (error) throw new TryonStoreError("lecture d'un essai", error.code);
  if (data === null) return null;
  const parsed = EVENT_ROW.safeParse(data);
  if (!parsed.success) throw new TryonStoreError("lecture d'un essai");
  return parsed.data;
}

/** Vidéos en cours, les plus anciennes d'abord : d'un seul membre (`userId`),
 * ou seulement celles créées avant une date (`before`). Sans date, aucune
 * comparaison d'horloges : celle du serveur peut retarder sur celle de la base. */
export async function readPendingVideos(db: Db, limit: number, only: { userId?: string; before?: Date } = {}): Promise<TryonEventRow[]> {
  let query = db.from("tryon_events").select(EVENT_COLUMNS).eq("status", "pending").eq("mode", "video");
  if (only.userId !== undefined) query = query.eq("user_id", only.userId);
  if (only.before !== undefined) query = query.lt("created_at", only.before.toISOString());
  const { data, error } = await query.order("created_at", { ascending: true }).limit(limit);
  const parsed = z.array(EVENT_ROW).safeParse(data ?? []);
  if (error || !parsed.success) throw new TryonStoreError("lecture des vidéos en cours", error?.code);
  return parsed.data;
}

const UPDATED_ROWS = z.array(z.object({ id: z.guid() }));

/** Range le numéro de l'essai chez le fournisseur : c'est lui qui permet de
 * retrouver la vidéo, même après un redémarrage du serveur. */
export async function saveProviderJob(db: Db, eventId: string, userId: string, job: string): Promise<void> {
  const { data, error } = await db.from("tryon_events").update({ provider_job: job }).eq("id", eventId).eq("user_id", userId).eq("status", "pending").select("id");
  const parsed = UPDATED_ROWS.safeParse(data);
  if (error || !parsed.success || parsed.data.length !== 1) throw new TryonStoreError("enregistrement d'une vidéo", error?.code);
}

/** La vidéo part vers le membre, pour la première fois : elle est décomptée pour de bon. */
export async function markVideoDelivered(db: Db, eventId: string, userId: string, at: Date): Promise<void> {
  const { error } = await db.from("tryon_events").update({ delivered_at: at.toISOString() }).eq("id", eventId).eq("user_id", userId).eq("mode", "video").is("delivered_at", null);
  if (error) throw new TryonStoreError("réception d'une vidéo", error.code);
}

/** Une vidéo réussie que le membre n'a jamais reçue n'est plus décomptée de
 * son quota ; son coût reste dans la dépense. Faux : elle avait été reçue. */
export async function uncountLostVideo(db: Db, eventId: string, userId: string): Promise<boolean> {
  const { data, error } = await db
    .from("tryon_events")
    .update({ quota_source: null })
    .eq("id", eventId)
    .eq("user_id", userId)
    .eq("mode", "video")
    .eq("status", "succeeded")
    .is("delivered_at", null)
    .select("id");
  const parsed = UPDATED_ROWS.safeParse(data);
  if (error || !parsed.success) throw new TryonStoreError("décompte d'une vidéo", error?.code);
  return parsed.data.length === 1;
}

// ---- Direct ----

const BEAT_ROWS = z.array(z.object({ elapsed_seconds: COUNT, max_seconds: z.number().int().min(1) })).max(1);

/** Signe de vie d'un direct (le premier le fait commencer) ; null s'il n'est plus en cours. */
export async function beatLive(db: Db, eventId: string, userId: string): Promise<{ elapsedSeconds: number; maxSeconds: number } | null> {
  const { data, error } = await db.rpc("tryon_live_beat", { p_event_id: eventId, p_user_id: userId });
  const parsed = BEAT_ROWS.safeParse(data);
  if (error || !parsed.success) throw new TryonStoreError("suivi d'un direct", error?.code);
  const row = parsed.data[0];
  return row ? { elapsedSeconds: row.elapsed_seconds, maxSeconds: row.max_seconds } : null;
}

/** La pièce portée maintenant : un signalement porte sur elle. Faux si le direct est terminé. */
export async function moveLivePiece(db: Db, eventId: string, userId: string, itemId: string): Promise<boolean> {
  const { data, error } = await db.from("tryon_events").update({ item_id: itemId }).eq("id", eventId).eq("user_id", userId).eq("mode", "direct").eq("status", "pending").select("id");
  const parsed = UPDATED_ROWS.safeParse(data);
  if (error || !parsed.success) throw new TryonStoreError("changement de pièce d'un direct", error?.code);
  return parsed.data.length === 1;
}

// ---- Consentement propre à la vidéo et au direct ----

export async function readLiveProfile(db: Db, userId: string): Promise<TryonProfileRow | null> {
  const { data, error } = await db
    .from("tryon_profiles")
    .select("age_status, age_checked_at, age_minimum, live_consent_version, live_consent_accepted_at, live_consent_withdrawn_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new TryonStoreError("lecture du profil d'essayage", error.code);
  if (data === null) return null;
  const parsed = LIVE_PROFILE_ROW.safeParse(data);
  if (!parsed.success) throw new TryonStoreError("lecture du profil d'essayage");
  return parsed.data;
}

/** L'âge à 15 ans (TRYON_MINIMUM_AGE=15), d'après une date de naissance reçue :
 * trop jeune, le refus est noté avec l'âge demandé ; assez âgé, un ancien refus
 * pour moins de 18 ans est effacé (rien d'autre à garder). */
export async function recordAgeAtFifteen(db: Db, userId: string, status: AgeStatus, at: Date): Promise<void> {
  const profiles = db.from("tryon_profiles");
  const { error } = await (status === "minor"
    ? profiles.upsert({ user_id: userId, age_status: "minor", age_checked_at: at.toISOString(), age_minimum: 15 }, { onConflict: "user_id" })
    : profiles.update({ age_status: null, age_checked_at: null, age_minimum: null }).eq("user_id", userId).eq("age_status", "minor"));
  if (error) throw new TryonStoreError("enregistrement du statut d'âge", error.code);
}

/** Enregistre le consentement de la photo, même sans profil : à 15 ans, aucune
 * porte d'âge ne l'a créé (age_status reste vide, 0063 le permet). */
export async function acceptConsentV2(db: Db, userId: string, version: string, at: Date): Promise<void> {
  const values = { consent_version: version, consent_accepted_at: at.toISOString(), consent_withdrawn_at: null };
  const { error } = await db.from("tryon_profiles").upsert({ user_id: userId, ...values }, { onConflict: "user_id" });
  if (error) throw new TryonStoreError("enregistrement du consentement", error.code);
}

/** Remplace les accords de la vidéo et du direct par ceux-ci, seulement s'ils
 * n'ont pas changé depuis leur lecture (`before`) : deux gestes au même moment
 * ne rendent jamais un accord que le membre vient de retirer. */
async function replaceLiveConsent(db: Db, userId: string, before: string, values: Record<string, string>): Promise<boolean> {
  const { data, error } = await db
    .from("tryon_profiles")
    .update(values)
    .eq("user_id", userId)
    .eq("live_consent_version", before)
    .is("live_consent_withdrawn_at", null)
    .select("user_id");
  if (error) throw new TryonStoreError("enregistrement du consentement", error.code);
  return (data ?? []).length > 0;
}

/** Enregistre l'accord d'UN mode ; celui de l'autre reste, s'il est donné avec
 * le même texte. */
export async function acceptLiveConsent(db: Db, userId: string, feature: LiveFeature, version: string, at: Date): Promise<void> {
  const accepted = at.toISOString();
  const standing = standingLiveConsent(await readLiveProfile(db, userId));
  if (standing?.version === version) {
    const both = storedLiveConsent(version, [...standing.features, feature]);
    if (await replaceLiveConsent(db, userId, standing.stored, { live_consent_version: both, live_consent_accepted_at: accepted })) return;
  }
  const values = { live_consent_version: storedLiveConsent(version, [feature]), live_consent_accepted_at: accepted, live_consent_withdrawn_at: null };
  const { error } = await db.from("tryon_profiles").upsert({ user_id: userId, ...values }, { onConflict: "user_id" });
  if (error) throw new TryonStoreError("enregistrement du consentement", error.code);
}

/** Retire l'accord d'UN mode ; celui de l'autre reste. Base sans 0063 (ni table,
 * ni colonnes) : rien n'a pu être accepté. */
export async function withdrawLiveConsent(db: Db, userId: string, feature: LiveFeature, at: Date): Promise<void> {
  let standing;
  try {
    standing = standingLiveConsent(await readLiveProfile(db, userId));
  } catch (error) {
    if (error instanceof TryonStoreError && (MISSING_TABLE_CODES.has(error.code ?? "") || MISSING_COLUMN_CODES.has(error.code ?? ""))) return;
    throw error;
  }
  if (!standing?.features.includes(feature)) return;
  const others = standing.features.filter((kept) => kept !== feature);
  if (others.length > 0 && (await replaceLiveConsent(db, userId, standing.stored, { live_consent_version: storedLiveConsent(standing.version, others) }))) return;
  const { error } = await db
    .from("tryon_profiles")
    .update({ live_consent_withdrawn_at: at.toISOString() })
    .eq("user_id", userId)
    .is("live_consent_withdrawn_at", null)
    .not("live_consent_accepted_at", "is", null);
  if (error) throw new TryonStoreError("retrait du consentement", error.code);
}

/** Note une alerte du budget de la vidéo et du direct : vrai si elle est
 * nouvelle. Écrite directement dans la table (unique par sorte et par mois) :
 * tryon_alert_once (0042) refuse ces deux sortes, que 0063 a ajoutées. */
export async function recordLiveAlertOnce(db: Db, kind: TryonLiveAlertKind, period: string, details: Record<string, string | number>): Promise<boolean> {
  const { error } = await db.from("tryon_alerts").insert({ kind, period, details });
  if (error?.code === "23505") return false;
  if (error) throw new TryonStoreError("enregistrement d'une alerte", error.code);
  return true;
}
