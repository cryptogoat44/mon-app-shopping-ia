import Fastify, { type FastifyInstance } from "fastify";
import { env } from "../src/env.js";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { resetMemberCountries } from "../src/lib/memberCountry.js";
import { resetMemberQuotasProbe } from "../src/lib/memberQuotas.js";
import { scrubLogLine, withoutErrorDetails } from "../src/lib/logPrivacy.js";
import type { TryonConfigState } from "../src/lib/tryon/config.js";
import { readLiveConfig, type LiveConfigState } from "../src/lib/tryon/liveConfig.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import membershipRoutes from "../src/routes/membership.js";
import { TRUSTED_ROOT } from "./fakeApple.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Les fonctions des formules (migration 0063) imitées en mémoire, juste assez
// pour les routes : la formule d'un membre d'après ses périodes payées (une
// ligne par transaction d'Apple), et les quatre réponses de subscription_apply
// (un compte supprimé, deleteAccount, ne laisse que ses achats en cours, sans lui).
// Les vraies règles sont vérifiées sur une base Postgres
// (supabase/verifications/0063-essai.sql).

export const ALICE = "a0000000-0000-4000-8000-000000000001";
export const BOB = "b0000000-0000-4000-8000-000000000002";
const PERIOD_END = "2031-04-30T22:00:00+00:00";
const QUOTAS = {
  gratuit: { searches: 250, photos: 5, videos: 0, live_seconds: 0 },
  video: { searches: 500, photos: 100, videos: 30, live_seconds: 0 },
  miroir: { searches: 500, photos: 200, videos: 50, live_seconds: 1800 },
};
type Rpc = NonNullable<FakeDbOptions["rpc"]>;

/** Les interrupteurs lus par ces routes, remis comme avant après chaque test. */
const SWITCHES = ["SUBSCRIPTIONS_ENABLED", "SUBSCRIPTIONS_SANDBOX_ENABLED", "AFFILIATE_ENABLED", "PURCHASE_REWARDS_ENABLED"] as const;
const before = Object.fromEntries(SWITCHES.map((key) => [key, env[key]]));
export function switches(values: Partial<Record<(typeof SWITCHES)[number], boolean>> = {}): void {
  Object.assign(env, Object.fromEntries(SWITCHES.map((key) => [key, false])), values);
}
export function restoreSwitches(): void {
  Object.assign(env, before);
}

/** Vidéo et direct : les interrupteurs donnés, avec le faux fournisseur (ou celui donné). */
export function liveSwitches(video: boolean, live: boolean, provider?: string): LiveConfigState {
  const others = {
    DECART_API_KEY: undefined,
    TRYON_LIVE_MONTHLY_BUDGET_USD: undefined,
    TRYON_VIDEO_PRICE_PER_SECOND_USD: undefined,
    TRYON_LIVE_PRICE_PER_SECOND_USD: undefined,
    TRYON_LIVE_SESSION_MAX_SECONDS: undefined,
  };
  return readLiveConfig({ ...others, TRYON_VIDEO_ENABLED: video, TRYON_LIVE_ENABLED: live, TRYON_LIVE_PROVIDER: provider ?? "mock" }, false);
}

export interface MembershipSetup {
  userId?: string | null;
  /** Base sans 0063. */
  without0063?: boolean;
  /** Fonctions ou tables en panne ; se change pendant le test. */
  down?: Set<string>;
  tryonConfig?: TryonConfigState;
  liveConfig?: LiveConfigState;
  /** Ce que member_quota_change (0074) répond ; absent : base sans 0074. */
  quotaChange?: Row[];
  db?: FakeDbOptions;
  /** Le pays gardé avec les comptes ; par défaut, la France. */
  country?: string;
}

export async function membershipApp(setup: MembershipSetup = {}) {
  resetMemberCountries();
  resetFormulasProbe();
  resetMemberQuotasProbe();
  const down = setup.down ?? new Set<string>();
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const failure = { code: "57014", message: "panne simulée" };

  const ms = (value: unknown) => Date.parse(String(value));
  /** apple_periods : la vraie fin de chaque période (remboursement, période suivante du même abonnement). */
  const periods = () =>
    fake.table("apple_transactions").map((row) => {
      const next = fake.table("apple_transactions").filter((other) => other.original_transaction_id === row.original_transaction_id && ms(other.started_at) > ms(row.started_at));
      const end = Math.min(ms(row.ends_at), row.revoked_at ? ms(row.revoked_at) : Infinity, ...next.map((other) => ms(other.started_at)));
      return { ...row, expires_at: new Date(end).toISOString() } as Row;
    });
  const accountExists = (userId: unknown) => fake.table("profiles").some((row) => row.id === userId);
  const running = (userId: unknown): Row | undefined =>
    periods()
      .filter((row) => row.user_id === userId && ms(row.started_at) <= Date.now() && ms(row.expires_at) > Date.now())
      .sort((a, b) => Number(b.entitlement === "miroir") - Number(a.entitlement === "miroir") || ms(b.started_at) - ms(a.started_at))[0];
  /** Les bonus d'achat reçus, ajoutés aux recherches de la période. */
  const bonusOf = (userId: unknown) => fake.table("purchase_bonuses").reduce((sum, row) => sum + (row.user_id === userId ? Number(row.searches) : 0), 0);
  const formulaOf = (userId: unknown) => (running(userId)?.entitlement ?? "gratuit") as keyof typeof QUOTAS;
  const nextFormula = (formula: string, row: Row | undefined) => (formula !== "gratuit" && row?.will_renew === true && row.renews_as !== formula ? (row.renews_as ?? null) : null);
  const functions: Record<string, (args: Record<string, unknown>) => unknown> = {
    member_formulas_version: () => 1,
    member_quotas_version: () => 1,
    member_formula: ({ p_user_id, p_subscriptions }) => {
      const formula = p_subscriptions ? formulaOf(p_user_id) : "gratuit";
      return [
        {
          formula,
          period_start: "2031-03-31T22:00:00+00:00",
          period_end: PERIOD_END,
          ...QUOTAS[formula],
          searches: QUOTAS[formula].searches + bonusOf(p_user_id),
          searches_per_day: formula === "gratuit" ? 50 : null,
          searches_shown: formula === "gratuit",
          bonus_searches: bonusOf(p_user_id),
          bonus_photos: 0,
          gain_searches: 100,
          gain_photos: formula === "gratuit" ? 5 : 0,
          will_renew: formula === "gratuit" ? null : (running(p_user_id)?.will_renew ?? null),
          paid: formula !== "gratuit",
          next_formula: nextFormula(formula, running(p_user_id)),
          used_searches: 0,
          used_photos: 0,
          used_videos: 0,
          used_live_seconds: 0,
        },
      ];
    },
    // Trois recherches déjà faites dans la période (simple lecture : aucune place prise).
    serpapi_quota_v3: ({ p_user_id, p_subscriptions }) => {
      const formula = p_subscriptions ? formulaOf(p_user_id) : "gratuit";
      return [
        {
          allowed: true,
          refused_by: null,
          reservation_id: null,
          day_count: 3,
          month_count: 3,
          user_day_count: 3,
          next_renewal: "2031-05-01",
          user_month_count: 3,
          month_resets_on: "2031-05-01",
          formula,
          user_month_cap: QUOTAS[formula].searches + bonusOf(p_user_id),
          user_day_cap: formula === "gratuit" ? 50 : null,
          user_month_shown: formula === "gratuit",
          user_month_bonus: bonusOf(p_user_id),
          period_end: PERIOD_END,
          user_day_calls: 3,
        },
      ];
    },
    tryon_remaining_v2: ({ p_user_id, p_subscriptions }) => {
      const { photos, videos, live_seconds } = QUOTAS[p_subscriptions ? formulaOf(p_user_id) : "gratuit"];
      return [{ photos_limit: photos, photos_left: Math.max(photos - 2, 0), videos_limit: videos, videos_left: videos, live_limit: live_seconds, live_left: live_seconds, photos_offered: 0 }];
    },
    // L'âge, noté une seule fois (0042, commun avec l'essayage).
    tryon_set_age: ({ p_user_id, p_status }) => {
      if (fake.table("tryon_profiles").some((row) => row.user_id === p_user_id && row.age_status)) return false;
      fake.table("tryon_profiles").push({ user_id: p_user_id, age_status: p_status, age_checked_at: new Date().toISOString(), consent_version: null, consent_accepted_at: null, consent_withdrawn_at: null });
      return true;
    },
    subscription_apply: (args) => {
      const rows = fake.table("apple_transactions");
      const row = rows.find((entry) => entry.transaction_id === args.p_transaction_id);
      const sameSubscription = periods().filter((entry) => entry.original_transaction_id === args.p_original_transaction_id && entry.user_id !== null);
      const lastEnd = Math.max(...sameSubscription.map((entry) => Math.min(ms(entry.ends_at), entry.revoked_at ? ms(entry.revoked_at) : Infinity)));
      const asked = accountExists(args.p_user_id) ? args.p_user_id : null;
      let owner = row?.user_id ?? null;
      // Période nouvelle : au membre de la dernière connue ; après une vraie interruption, à celui qui paie (jamais si le payeur est un compte supprimé).
      if (owner === null && !(asked !== null && !args.p_from_deleted && ms(args.p_period_started_at) > lastEnd)) {
        owner = [...sameSubscription].sort((a, b) => ms(b.started_at) - ms(a.started_at))[0]?.user_id ?? null;
      }
      if (owner !== null && asked !== null && owner !== asked) return "other_member";
      const app = args.p_will_renew === null;
      // Gardé sans compte : passe à qui le reprend.
      if ((owner ?? asked) !== null) for (const entry of rows) if (entry.original_transaction_id === args.p_original_transaction_id && entry.user_id === null) entry.user_id = owner ?? asked;
      if (row && ms(row.signed_at) > ms(args.p_signed_at)) {
        if (!app && (!row.renewal_signed_at || ms(row.renewal_signed_at) <= ms(args.p_signed_at))) {
          Object.assign(row, { will_renew: args.p_will_renew, renews_as: args.p_renews_as, renewal_signed_at: args.p_signed_at, ends_at: ms(row.ends_at) > ms(args.p_expires_at) ? row.ends_at : args.p_expires_at });
        }
        return "stale";
      }
      const userId = owner ?? asked;
      if (userId === null && args.p_revoked_at === null && !row) return "unknown";
      const values = {
        transaction_id: args.p_transaction_id,
        original_transaction_id: args.p_original_transaction_id,
        user_id: userId,
        entitlement: args.p_entitlement,
        product_id: args.p_product_id,
        environment: args.p_environment,
        started_at: args.p_period_started_at,
        ends_at: app && row && ms(row.ends_at) > ms(args.p_expires_at) ? row.ends_at : args.p_expires_at,
        revoked_at: app ? (args.p_revoked_at ?? row?.revoked_at ?? null) : args.p_revoked_at,
        will_renew: args.p_will_renew ?? row?.will_renew ?? null,
        renews_as: app ? (row?.renews_as ?? null) : args.p_renews_as,
        renewal_signed_at: app ? (row?.renewal_signed_at ?? null) : args.p_signed_at,
        signed_at: args.p_signed_at,
      };
      if (row) Object.assign(row, values);
      else rows.push(values);
      return userId === null ? "unknown" : "applied";
    },
  };
  const rpc: Rpc = async (fn, args) => {
    calls.push({ fn, args });
    if (down.has(fn)) return { data: null, error: failure };
    if (fn === "member_quota_change" && setup.quotaChange) return { data: setup.quotaChange, error: null };
    if (setup.without0063 || !functions[fn]) return { data: null, error: { code: "PGRST202", message: "absente" } };
    return { data: functions[fn]!(args), error: null };
  };
  const fake = fakeSupabase({ failRead: (table) => (down.has(table) ? failure : null), failWrite: (table) => (down.has(table) ? failure : null), ...setup.db, rpc });
  fake.table("profiles").push({ id: ALICE }, { id: BOB });
  // Leur pays : la France, seule où la vidéo et le miroir (donc les formules qui les promettent) sont ouverts.
  fake.table("member_country").push(...[ALICE, BOB].map((user_id) => ({ user_id, country: setup.country ?? "FR" })));
  fake.table("formula_settings").push(
    ...(["video", "miroir", "gratuit"] as const).map((formula) => ({ formula, ...QUOTAS[formula], live_minutes: QUOTAS[formula].live_seconds / 60 }))
  );

  const lines: string[] = [];
  const app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void lines.push(line) }, formatters: { log: withoutErrorDetails }, hooks: { streamWrite: scrubLogLine } } });
  const userId = setup.userId === undefined ? ALICE : setup.userId;
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request, reply) => {
    if (!userId) return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id: userId, email: null };
  });
  await app.register(rateLimitPlugin);
  await app.register(membershipRoutes, { trustedRoot: TRUSTED_ROOT, tryonConfig: setup.tryonConfig ?? { state: "off" }, liveConfig: setup.liveConfig ?? { state: "off" } });
  await app.ready();
  const applied = () => calls.filter((call) => call.fn === "subscription_apply").map((call) => call.args);
  /** La dernière période payée ; `expires_at` : sa vraie fin. */
  const subscription = () => periods().sort((a, b) => ms(b.started_at) - ms(a.started_at))[0];
  /** Le compte part avec tout ce qui parle de lui ; seuls restent ses achats en cours, sans lui (apple_transactions_release). */
  const deleteAccount = (id: string) => {
    for (const row of fake.table("apple_transactions")) if (row.user_id === id && ms(row.ends_at) > Date.now()) row.user_id = null;
    for (const [name, key] of [["profiles", "id"], ["apple_transactions", "user_id"]] as const) {
      const rows = fake.table(name);
      rows.splice(0, rows.length, ...rows.filter((row) => row[key] !== id));
    }
  };
  return { app, fake, down, calls, applied, lines, subscription, deleteAccount };
}
