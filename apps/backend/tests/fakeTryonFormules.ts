import { randomUUID } from "node:crypto";
import { monthKeyAt } from "../src/lib/tryon/calendar.js";
import type { Row, fakeSupabase } from "./fakeSupabase.js";
import { tryonRpc, type FakeTryonOptions } from "./fakeTryon.js";

// Les fonctions de l'essayage de la migration 0063 (tryon_remaining_v2,
// tryon_reserve_v2, tryon_finish, tryon_live_beat), imitées en mémoire pour
// les tests des routes : mêmes règles, mêmes réponses, dans le même ordre que
// le SQL (vérifié, lui, sur une vraie base Postgres jetable). Les fonctions
// de 0042 répondent toujours, comme sur la vraie base (tests/fakeTryon.ts).
// La formule du membre est donnée par le test ; la période aussi.

type Fake = ReturnType<typeof fakeSupabase>;
type RpcResult = { data: unknown; error: { code?: string; message: string } | null };

export interface FakeFormula {
  formula: "gratuit" | "video" | "miroir";
  photos: number;
  videos: number;
  liveSeconds: number;
  periodStart: string;
  periodEnd: string;
}

export interface FakeFormulasOptions extends FakeTryonOptions {
  formula: () => FakeFormula;
  now: () => Date;
}

/** Les colonnes que 0063 ajoute à tryon_events et tryon_profiles, vides. */
export const EVENT_0063 = {
  mode: "photo",
  formula: null,
  period_start: null,
  period_end: null,
  max_seconds: null,
  seconds: null,
  reserved_cost_usd: null,
  cost_usd: null,
  hold_until: null,
  live_started_at: null,
  live_beat_at: null,
  provider_job: null,
  unreported: false,
  delivered_at: null,
  offered: false,
};

const time = (value: unknown) => new Date(String(value)).getTime();
const cost4 = (value: number) => Math.round(value * 10_000) / 10_000;

export function formulasRpc(fake: () => Fake, options: FakeFormulasOptions) {
  const older = tryonRpc(fake, options);
  const table = (name: string) => fake().table(name);
  /** Chaque appel, pour vérifier ce que le serveur demande vraiment. */
  const calls: { fn: string; args: Record<string, unknown> }[] = [];

  function monthRow(month: string): Row {
    let row = table("tryon_usage_months").find((usage) => usage.month === month);
    if (!row) {
      row = { month, credits_used: 0, tries_succeeded: 0, photo_cost_usd: 0, live_cost_usd: 0, videos_succeeded: 0, live_seconds: 0 };
      table("tryon_usage_months").push(row);
    }
    return row;
  }

  function spend(event: Row, credits: number, cost: number, budget: number | null, threshold: number | null, seconds: number | null, succeeded: boolean): string[] {
    const month = monthRow(String(event.month));
    const photo = event.mode === "photo";
    const column = photo ? "photo_cost_usd" : "live_cost_usd";
    month.credits_used = Number(month.credits_used) + credits;
    month[column] = cost4(Number(month[column] ?? 0) + cost);
    if (photo && succeeded) month.tries_succeeded = Number(month.tries_succeeded) + 1;
    if (event.mode === "video" && succeeded) month.videos_succeeded = Number(month.videos_succeeded) + 1;
    if (event.mode === "direct") month.live_seconds = Number(month.live_seconds) + (seconds ?? 0);
    if (budget === null || threshold === null || cost <= 0) return [];
    const spent = Math.max(Number(month[column]), photo && credits > 0 ? (Number(month.credits_used) * cost) / credits : 0);
    const prefix = photo ? "" : "live_";
    const reached = [...(spent >= threshold * budget ? [`${prefix}budget_80`] : []), ...(spent + cost > budget ? [`${prefix}budget_100`] : [])];
    return reached.filter((kind) => {
      if (table("tryon_alerts").some((row) => row.kind === kind && row.period === event.month)) return false;
      table("tryon_alerts").push({ id: randomUUID(), kind, period: event.month, details: { spent_usd: spent, budget_usd: budget } });
      return true;
    });
  }

  function remaining(userId: unknown) {
    const formula = options.formula();
    const counted = table("tryon_events").filter(
      (row) => row.user_id === userId && row.status === "succeeded" && row.quota_source !== null && time(row.created_at) >= time(formula.periodStart) && time(row.created_at) <= options.now().getTime()
    );
    const of = (mode: string) => counted.filter((row) => row.mode === mode);
    const seconds = of("direct").reduce((sum, row) => sum + Number(row.seconds), 0);
    return {
      formula: formula.formula,
      period_end: formula.periodEnd,
      will_renew: null,
      photos_limit: formula.photos,
      photos_left: Math.max(formula.photos - of("photo").filter((row) => row.quota_source === "free").length, 0),
      videos_limit: formula.videos,
      videos_left: Math.max(formula.videos - of("video").length, 0),
      live_limit: formula.liveSeconds,
      live_left: Math.max(formula.liveSeconds - seconds, 0),
      bonus_photos: 0,
      photos_offered: offers(userId, options.now()).reduce((sum, grant) => sum + Number(grant.remaining), 0),
    };
  }

  /** Les essais offerts (0042) encore valables, du premier qui expire au dernier. */
  function offers(userId: unknown, at: Date): Row[] {
    return table("tryon_bonus_grants")
      .filter((grant) => grant.user_id === userId && Number(grant.remaining) > 0 && time(grant.expires_at) > at.getTime())
      .sort((a, b) => time(a.expires_at) - time(b.expires_at));
  }

  /** tryon_unreported_seconds : les trois premières fois de la période, ce qui a été vu ; ensuite, tout. */
  function unreportedSeconds(event: Row, seconds: number): number {
    const before = table("tryon_events").filter(
      (row) => row.user_id === event.user_id && row.mode === "direct" && row.unreported === true && row.id !== event.id && time(row.created_at) >= time(event.period_start) && time(row.created_at) < time(event.period_end)
    );
    return before.length >= 3 ? Number(event.max_seconds) : Math.min(seconds, Number(event.max_seconds));
  }

  function closeStale(at: Date): void {
    for (const event of table("tryon_events")) {
      if (event.status !== "pending" || time(event.hold_until) >= at.getTime()) continue;
      const direct = event.mode === "direct";
      const cost = event.mode === "photo" ? 0 : Number(event.reserved_cost_usd);
      const seconds = direct ? unreportedSeconds(event, event.live_started_at ? Math.ceil((time(event.live_beat_at) - time(event.live_started_at)) / 1000) + 10 : 0) : null;
      const ended = { unreported: direct, seconds, cost_usd: cost, finished_at: at.toISOString() };
      if (seconds) Object.assign(event, ended, { status: "succeeded", quota_source: "free" });
      else Object.assign(event, ended, { status: "failed", error_code: direct ? "not_started" : "expired" });
      if (cost > 0) spend(event, 0, cost, null, null, seconds ?? 0, false);
    }
  }

  const functions: Record<string, (args: Record<string, unknown>) => unknown> = {
    member_formulas_version: () => 1,
    tryon_remaining_v2: ({ p_user_id }) => [remaining(p_user_id)],

    tryon_reserve_v2: (args) => {
      const mode = String(args.p_mode);
      const photo = mode === "photo";
      const seconds = args.p_seconds as number | null;
      const hold = Number(args.p_hold_seconds);
      if (photo !== (seconds === null) || (seconds !== null && (!Number.isInteger(seconds) || seconds < 1 || seconds > 7200)) || !(Number(args.p_price_usd) > 0) || hold < 30 || hold > 10_800) {
        throw new Error("tryon_reserve_v2 : paramètres invalides");
      }
      const at = options.now();
      closeStale(at);
      const refused = (status: string, left: number | null = null) => [{ status, event_id: null, left_after: left, granted_seconds: null }];
      const profile = table("tryon_profiles").find((row) => row.user_id === args.p_user_id);
      const column = photo ? "consent" : "live_consent";
      const consents = profile && profile[`${column}_version`] === args.p_consent_version && profile[`${column}_accepted_at`] && !profile[`${column}_withdrawn_at`];
      if (!consents || profile.age_status === "minor" || (args.p_require_adult && profile.age_status !== "adult")) return refused("not_allowed");
      const pending = table("tryon_events").filter((row) => row.status === "pending");
      if (pending.some((row) => row.user_id === args.p_user_id && row.mode === mode)) return refused("in_progress");
      const quota = remaining(args.p_user_id);
      const [limit, left] = photo ? [quota.photos_limit, quota.photos_left] : mode === "video" ? [quota.videos_limit, quota.videos_left] : [quota.live_limit, quota.live_left];
      const offered = photo ? quota.photos_offered : 0;
      if (limit === 0 && offered === 0) return refused("not_included", 0);
      if (left + offered <= 0) return refused("quota_exhausted", 0);
      const granted = mode === "direct" ? Math.min(seconds!, left) : seconds;
      if (mode === "direct") {
        const notStarted = table("tryon_events").filter((row) => row.user_id === args.p_user_id && row.mode === "direct" && row.unreported === true && !row.live_started_at && time(row.created_at) > at.getTime() - 86_400_000);
        if (notStarted.length >= 3) return refused("unreported", left);
      }
      if (pending.filter((row) => row.mode === mode).length >= Number(args.p_max_in_flight)) return refused("busy", left);
      const month = monthKeyAt(at, String(args.p_timezone));
      const cost = Number(args.p_price_usd) * (granted ?? 1);
      const held = pending.filter((row) => (row.mode === "photo") === photo).reduce((sum, row) => sum + Number(row.reserved_cost_usd), 0);
      const usage = table("tryon_usage_months").find((row) => row.month === month);
      const spent = photo ? Math.max(Number(usage?.photo_cost_usd ?? 0), Number(usage?.credits_used ?? 0) * Number(args.p_price_usd)) : Number(usage?.live_cost_usd ?? 0);
      if (spent + held + cost > Number(args.p_budget_usd)) return refused("budget_reached", left);
      const formula = options.formula();
      const id = randomUUID();
      table("tryon_events").push({
        ...EVENT_0063,
        id,
        user_id: args.p_user_id,
        item_id: args.p_item_id,
        status: "pending",
        credits_used: 0,
        quota_source: null,
        bonus_grant_id: null,
        error_code: null,
        duration_ms: null,
        month,
        created_at: at.toISOString(),
        finished_at: null,
        mode,
        formula: formula.formula,
        period_start: formula.periodStart,
        period_end: formula.periodEnd,
        max_seconds: granted,
        reserved_cost_usd: cost4(cost),
        hold_until: new Date(at.getTime() + hold * 1000).toISOString(),
        offered: left <= 0,
      });
      return [{ status: "reserved", event_id: id, left_after: mode === "direct" ? left : Math.max(left - 1, 0), granted_seconds: granted }];
    },

    tryon_finish: (args) => {
      const code = args.p_error_code as string | null;
      const cost = Number(args.p_cost_usd);
      if ((args.p_outcome === "failed" && !/^[a-z][a-z0-9_]{0,39}$/.test(code ?? "")) || !(cost >= 0) || !(Number(args.p_budget_usd) > 0) || !(Number(args.p_alert_threshold) > 0)) {
        throw new Error("tryon_finish : paramètres invalides");
      }
      const at = options.now();
      const event = table("tryon_events").find((row) => row.id === args.p_event_id && row.user_id === args.p_user_id);
      const late = event?.status === "failed" && event.error_code === "expired" && time(event.finished_at) > at.getTime() - 30 * 60_000;
      if (!event || !(event.status === "pending" || late)) return [{ status: "not_found", counted: false, seconds: null, new_alerts: [] }];
      let outcome = String(args.p_outcome);
      let counted = event.status === "pending" && outcome === "succeeded";
      let seconds = args.p_seconds as number | null;
      let finalCost = cost;
      let finalCode = code;
      let unreported = false;
      let grant: Row | undefined;
      if (event.mode === "direct" && !event.live_started_at && outcome === "failed") {
        seconds = 0;
      } else if (event.mode === "direct") {
        finalCost = Number(event.reserved_cost_usd);
        unreported = !event.live_started_at || time(event.live_beat_at) < at.getTime() - 30_000;
        const elapsed = event.live_started_at ? Math.min(Number(event.max_seconds), Math.max(Math.ceil((at.getTime() - time(event.live_started_at)) / 1000), 1)) : Infinity;
        const seen = event.live_started_at ? Math.ceil((time(event.live_beat_at) - time(event.live_started_at)) / 1000) + 10 : 0;
        seconds = unreported ? Math.min(elapsed, unreportedSeconds(event, seen)) : elapsed;
        counted = seconds > 0;
        outcome = counted ? "succeeded" : "failed";
        finalCode = "not_started";
      } else if (counted && event.offered) {
        grant = offers(args.p_user_id, new Date(String(event.created_at)))[0];
        if (grant) grant.remaining = Number(grant.remaining) - 1;
        counted = grant !== undefined;
      }
      // Refermé entre-temps : son prix a déjà été compté.
      const already = Number(event.cost_usd ?? 0);
      finalCost = Math.max(finalCost - already, 0);
      const succeeded = outcome === "succeeded";
      Object.assign(event, {
        status: outcome,
        error_code: succeeded ? null : finalCode,
        credits_used: succeeded ? args.p_credits : 0,
        quota_source: grant ? "bonus" : counted ? "free" : null,
        bonus_grant_id: grant?.id ?? null,
        seconds: event.mode === "photo" ? null : seconds,
        unreported,
        cost_usd: already + finalCost,
        duration_ms: args.p_duration_ms,
        finished_at: at.toISOString(),
      });
      const alerts = spend(event, Number(args.p_credits), finalCost, Number(args.p_budget_usd), Number(args.p_alert_threshold), seconds, succeeded);
      return [{ status: outcome, counted, seconds, new_alerts: alerts }];
    },

    tryon_live_beat: ({ p_event_id, p_user_id }) => {
      const at = options.now();
      const event = table("tryon_events").find(
        (row) => row.id === p_event_id && row.user_id === p_user_id && row.mode === "direct" && row.status === "pending" && time(row.hold_until) >= at.getTime()
      );
      if (!event) return [];
      event.live_started_at ??= at.toISOString();
      event.live_beat_at = at.toISOString();
      const started = time(event.live_started_at);
      event.hold_until = new Date(started + (Number(event.max_seconds) + 30) * 1000).toISOString();
      return [{ elapsed_seconds: Math.min(Number(event.max_seconds), Math.ceil((at.getTime() - started) / 1000)), max_seconds: event.max_seconds }];
    },
  };

  const rpc = async (fn: string, args: Record<string, unknown> = {}): Promise<RpcResult> => {
    calls.push({ fn, args });
    // Comme la vraie : la fonction de 0042 refuse les deux alertes ajoutées par 0063.
    if (fn === "tryon_alert_once" && String(args.p_kind).startsWith("live_")) return { data: null, error: { code: "P0001", message: "tryon_alert_once : paramètres invalides" } };
    const run = functions[fn];
    if (!run) return older(fn, args);
    if (options.failing?.includes(fn)) return { data: null, error: { code: "XX000", message: "panne simulée" } };
    try {
      return { data: run(args), error: null };
    } catch (error) {
      return { data: null, error: { code: "P0001", message: error instanceof Error ? error.message : "erreur" } };
    }
  };
  return { rpc, calls };
}
