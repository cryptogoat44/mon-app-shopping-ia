import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSearchCapacity, parseSearchMonthlyQuotaError, SEARCH_CAPACITY_ERRORS, SEARCH_MONTHLY_QUOTA_ERROR } from "@monapp/shared-types";
import { env } from "../src/env.js";
import { resetAlertsForTests } from "../src/lib/alerts.js";
import { collectExport } from "../src/lib/exportData.js";
import { renderExportHtml } from "../src/lib/exportHtml.js";
import { resetPurchasesProbe } from "../src/lib/affiliation/purchases.js";
import { FORMULA_RETENTION_MONTHS, resetFormulasProbe, type FormulaName } from "../src/lib/formulas/formula.js";
import { purgeFormulas } from "../src/lib/formulas/purge.js";
import { memberSearchCounter } from "../src/lib/formulas/searches.js";
import { reducedCap, resetMemberQuotasProbe } from "../src/lib/memberQuotas.js";
import { capacityReachedBody, readSearchCounts, reserveSearch, SEARCH_CAPACITY_MESSAGES, SearchCapacityError } from "../src/lib/searchCapacity.js";
import { nextParisMonthStart, parisMidnight } from "../src/lib/searchCapacityStatus.js";
import { resetTryonSchemaProbe } from "../src/lib/tryon/schema.js";
import searchCapacityRoutes from "../src/routes/searchCapacity.js";
import { fixture, lookups, sectionHtml, STORAGE, visibleText } from "./exportFixture.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

// Les trois formules et les recherches (migration 0063), sans base ni réseau.
// serpapi_quota_v3 est imitée en mémoire, avec les mêmes comptes et le même
// ordre de refus que le SQL ; le SQL lui-même est vérifié par
// formulesMigration.test.ts et, sur une base Postgres locale et jetable, par
// supabase/verifications/0063-essai.sql. La règle la plus importante : sans
// 0063, le serveur appelle exactement les fonctions d'avant.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BRUNO = "b0000000-0000-4000-8000-000000000002";
const PROBES = ["member_quotas_version", "member_formulas_version"];
const CAPS = { SERPAPI_DAILY_CAP: 1000, SERPAPI_MONTHLY_CAP: 10_000, SERPAPI_USER_DAILY_CAP: 8, SERPAPI_RENEWAL_DAY: 1 };
const SETTINGS_KEYS = ["SUBSCRIPTIONS_ENABLED", "SUBSCRIBER_MONTHLY_SEARCH_CAP", "SUBSCRIBER_RESERVE_PERCENT", ...Object.keys(CAPS)] as const;
const saved = Object.fromEntries(SETTINGS_KEYS.map((key) => [key, env[key as keyof typeof env]]));

/** 30 décembre 2026, 13 h à Paris. */
const NOW = new Date("2026-12-30T12:00:00Z");
const ABSENT = { data: null, error: { code: "PGRST202", message: "absente" } };
const TIMEOUT = { data: null, error: { code: "57014", message: "délai dépassé" } };

/** Les réglages de formula_settings (0063). */
const FORMULA_SETTINGS: Record<FormulaName, { searches: number; perDay: number | null; shown: boolean }> = {
  gratuit: { searches: 250, perDay: 50, shown: true },
  // Aucune part du jour pour une formule payante (50 avant).
  video: { searches: 500, perDay: null, shown: false },
  miroir: { searches: 500, perDay: null, shown: false },
};

interface Member {
  formula: FormulaName;
  /** Recherches de la période, dont celles du jour. */
  period: number;
  today: number;
  /** Appels du jour, quand une recherche en prend plusieurs (`today` sinon). */
  calls?: number;
  bonus: number;
  /** Fin de la période (l'inscription d'Alice : un 15 ; l'abonnement de Bruno : un 9 à 18 h 30). */
  end: string;
}

type Base = "0063" | "0053" | "rien" | "0063 illisible" | "0053 illisible";

/** La base imitée : les membres, les appels du jour et du mois, et les trois fonctions des recherches. */
function database(state: Base = "0063") {
  const members: Record<string, Member> = {
    [ALICE]: { formula: "gratuit", period: 0, today: 0, bonus: 0, end: "2027-01-14T23:00:00+00:00" },
    [BRUNO]: { formula: "miroir", period: 0, today: 0, bonus: 0, end: "2027-01-09T17:30:00+00:00" },
  };
  const service = { day: 0, month: 0 };
  const settings = structuredClone(FORMULA_SETTINGS);
  const rpcCalls: [string, Record<string, unknown>][] = [];
  const extra: { v3?: { data: unknown; error: { message: string } | null } } = {};

  function quota(p: Record<string, unknown>, caps: { percent: number; month: number | null; day: number | null; dayPercent?: number }) {
    const member = members[String(p.p_user_id)]!;
    const base = { day_count: service.day, month_count: service.month, user_day_count: member.today, next_renewal: "2027-01-01", user_month_count: member.period };
    const refused =
      service.month >= reducedCap(Number(p.p_monthly_cap), caps.percent)
        ? "month"
        : caps.month !== null && member.period >= caps.month
          ? "user_month"
          : caps.day !== null && member.today >= caps.day
            ? "user"
            : service.day >= reducedCap(Number(p.p_daily_cap), caps.dayPercent ?? caps.percent)
              ? "day"
              : null;
    if (refused) return { allowed: false, refused_by: refused, reservation_id: null, ...base };
    const added = p.p_reserve ? 1 : 0;
    service.day += added;
    service.month += added;
    return {
      allowed: true,
      refused_by: null,
      reservation_id: p.p_reserve ? service.day : null,
      ...base,
      day_count: service.day,
      month_count: service.month,
      user_day_count: member.today + added,
      user_month_count: member.period + added,
    };
  }

  function quotaV3(p: Record<string, unknown>) {
    const member = members[String(p.p_user_id)]!;
    const formula = p.p_subscriptions ? member.formula : "gratuit";
    const { searches, shown } = settings[formula];
    // Comme le SQL : une part du jour ne dépasse jamais le tiers du plafond du jour du
    // service ; sans part du jour, qui a pris ce tiers (en appels) laisse la réserve aux autres.
    const third = Math.ceil(Number(p.p_daily_cap) / 3);
    const perDay = settings[formula].perDay === null ? null : Math.min(settings[formula].perDay, third);
    const cap = searches + member.bonus;
    const percent = p.p_subscriptions && formula === "gratuit" ? Number(p.p_reserve_percent) : 0;
    return {
      ...quota(p, { percent, month: cap, day: perDay, dayPercent: perDay === null && (member.calls ?? member.today) >= third ? Number(p.p_reserve_percent) : percent }),
      month_resets_on: new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date(member.end)),
      formula,
      user_month_cap: cap,
      user_day_cap: perDay,
      user_month_shown: shown,
      user_month_bonus: member.bonus,
      period_end: member.end,
      user_day_calls: member.calls ?? member.today,
    };
  }

  const fake = fakeSupabase({
    rpc: async (fn, args) => {
      rpcCalls.push([fn, args]);
      if (fn === "member_quotas_version") return state === "0053 illisible" ? TIMEOUT : state === "rien" ? ABSENT : { data: 1, error: null };
      if (fn === "member_formulas_version") return state === "0063 illisible" ? TIMEOUT : state.startsWith("0063") || state === "0053 illisible" ? { data: 1, error: null } : ABSENT;
      if (fn === "serpapi_quota_v3" && state === "0063") return extra.v3 ?? { data: [quotaV3(args)], error: null };
      if (fn === "serpapi_quota_v2" && state !== "rien") {
        const month = args.p_user_monthly_cap === null ? null : Number(args.p_user_monthly_cap);
        return { data: [{ ...quota(args, { percent: Number(args.p_reserve_percent), month, day: Number(args.p_user_daily_cap) }), month_resets_on: "2027-01-01" }], error: null };
      }
      if (fn === "serpapi_quota") {
        const row: Row = quota(args, { percent: 0, month: null, day: Number(args.p_user_daily_cap) });
        delete row.user_month_count;
        return { data: [row], error: null };
      }
      if (fn === "tryon_version" && state === "0063") return { data: 1, error: null };
      return ABSENT;
    },
  });
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const fastify = { supabaseAdmin: fake.db as unknown as SupabaseClient, log } as unknown as FastifyInstance;
  return { fake, fastify, log, members, service, settings, rpcCalls, extra, quotaCalls: () => rpcCalls.filter(([fn]) => !PROBES.includes(fn)) };
}

type FakeBase = ReturnType<typeof database>;
const reserve = (base: FakeBase, userId: string, searchId = "nouvelle") => reserveSearch(base.fastify, base.log as never, userId, searchId);
const counter = (base: FakeBase, userId: string) => memberSearchCounter(base.fastify, base.log as never, userId);
const settings = (values: Partial<Record<(typeof SETTINGS_KEYS)[number], unknown>>) => Object.assign(env, values);

/** GET /api/searches/capacity, comme l'app l'appelle (`older` : une app d'avant la part du mois). */
async function capacity(base: FakeBase, userId: string, older = false) {
  const app = Fastify({ logger: false });
  app.decorateRequest("user", null);
  app.decorate("supabaseAdmin", base.fastify.supabaseAdmin);
  app.decorate("requireAuth", async (request: FastifyRequest, _reply: FastifyReply) => {
    request.user = { id: userId, email: null };
  });
  app.decorate("rateLimit", () => async () => undefined);
  await app.register(searchCapacityRoutes);
  const response = await app.inject({ method: "GET", url: `/api/searches/capacity${older ? "" : "?v=2"}` });
  await app.close();
  return response;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetMemberQuotasProbe();
  resetFormulasProbe();
  resetPurchasesProbe();
  resetTryonSchemaProbe();
  resetAlertsForTests();
  settings({ ...CAPS, SUBSCRIPTIONS_ENABLED: false, SUBSCRIBER_MONTHLY_SEARCH_CAP: undefined, SUBSCRIBER_RESERVE_PERCENT: undefined });
});

afterEach(() => {
  Object.assign(env, saved);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("quelle fonction de la base compte les recherches", () => {
  it("avec 0063 : serpapi_quota_v3, qui trouve seule la formule ; aucune lecture des droits, aucune part donnée par le serveur", async () => {
    const base = database();
    const from = vi.spyOn(base.fake.db, "from");
    expect(await reserve(base, ALICE)).toEqual({ allowed: true, reservationId: 1 });
    expect(base.quotaCalls()).toEqual([
      ["serpapi_quota_v3", { p_daily_cap: 1000, p_monthly_cap: 10_000, p_renewal_day: 1, p_user_id: ALICE, p_reserve: true, p_subscriptions: false, p_reserve_percent: 0, p_exclude_search: "nouvelle" }],
    ]);
    expect(from).not.toHaveBeenCalled();
  });

  it("abonnements allumés : la base le sait, avec la réserve réglée (30 % par défaut)", async () => {
    settings({ SUBSCRIPTIONS_ENABLED: true });
    const base = database();
    await reserve(base, ALICE);
    settings({ SUBSCRIBER_RESERVE_PERCENT: "45" });
    await reserve(base, ALICE);
    expect(base.quotaCalls().map(([, args]) => [args.p_subscriptions, args.p_reserve_percent])).toEqual([
      [true, 30],
      [true, 45],
    ]);
  });

  it("sans 0063 : serpapi_quota_v2 avec exactement ses paramètres d'avant (100 par mois civil, 8 par jour)", async () => {
    for (const state of ["0053", "0063 illisible"] as const) {
      resetMemberQuotasProbe();
      resetFormulasProbe();
      const base = database(state);
      await reserve(base, ALICE);
      expect(base.quotaCalls(), state).toEqual([
        [
          "serpapi_quota_v2",
          { p_daily_cap: 1000, p_monthly_cap: 10_000, p_user_daily_cap: 8, p_renewal_day: 1, p_user_id: ALICE, p_reserve: true, p_exclude_search: "nouvelle", p_user_monthly_cap: 100, p_reserve_percent: 0 },
        ],
      ]);
      const body = (await capacity(base, ALICE)).json();
      expect(body.monthlyQuota, state).toEqual({ limit: 100, used: 0, remaining: 100, resetsOn: "2027-01-01", resetsAt: "2026-12-31T23:00:00.000Z" });
      expect(body.user.limit, state).toBe(8);
    }
  });

  it("sans 0053 : serpapi_quota, et 0063 (qui la demande) n'est même pas cherchée", async () => {
    const base = database("rien");
    await reserve(base, ALICE);
    expect(base.rpcCalls.map(([fn]) => fn)).toEqual(["member_quotas_version", "serpapi_quota"]);
  });

  it("réponse sans la formule ou sans la fin de la période : illisible, aucune recherche ne part sur des quotas devinés", async () => {
    const good = { allowed: true, refused_by: null, day_count: 1, month_count: 1, user_day_count: 1, next_renewal: "2027-01-01", reservation_id: 1 };
    const more = { user_month_count: 1, month_resets_on: "2027-01-15", formula: "gratuit", user_month_cap: 250, user_day_cap: 50, user_month_shown: true, period_end: "2027-01-14T23:00:00+00:00", user_day_calls: 1 };
    const base = database();
    // Sans part du jour (null) aussi : une formule payante.
    for (const right of [more, { ...more, formula: "video", user_day_cap: null }]) {
      base.extra.v3 = { data: [{ ...good, ...right }], error: null };
      expect(await reserve(base, ALICE)).toMatchObject({ allowed: true });
    }
    for (const wrong of [good, { ...good, ...more, formula: "or" }, { ...good, ...more, period_end: "bientôt" }, { ...good, ...more, user_day_cap: 0 }, { ...good, ...more, user_month_cap: null }]) {
      base.extra.v3 = { data: [wrong], error: null };
      await expect(reserve(base, ALICE), JSON.stringify(wrong)).rejects.toBeInstanceOf(SearchCapacityError);
    }
    base.extra.v3 = { data: null, error: { message: "base injoignable" } };
    expect((await capacity(base, ALICE)).statusCode).toBe(503);
    expect(base.log.error).toHaveBeenCalledWith(expect.anything(), "Plafond des recherches illisible");
  });
});

describe("la part du jour vient de la base, plus de SERPAPI_USER_DAILY_CAP", () => {
  it("permis : la 9e et la 50e recherche du jour ; refusé : la 51e, avec le même motif qu'avant", async () => {
    const base = database();
    Object.assign(base.members[ALICE]!, { period: 8, today: 8 });
    expect(await reserve(base, ALICE)).toMatchObject({ allowed: true });
    Object.assign(base.members[ALICE]!, { period: 49, today: 49 });
    expect(await reserve(base, ALICE)).toMatchObject({ allowed: true });
    Object.assign(base.members[ALICE]!, { period: 50, today: 50 });
    expect(await reserve(base, ALICE)).toEqual({ allowed: false, limit: "user", resumesOn: null });
  });

  it("le compteur de l'app montre cette part, et la suit dès qu'elle est changée dans la base", async () => {
    const base = database();
    Object.assign(base.members[ALICE]!, { period: 12, today: 12 });
    expect((await capacity(base, ALICE)).json()).toMatchObject({ user: { used: 12, limit: 50, remaining: 38 }, remainingToday: 38, service: { status: "open" } });
    base.settings.gratuit.perDay = 15;
    expect((await capacity(base, ALICE)).json()).toMatchObject({ user: { used: 12, limit: 15, remaining: 3 }, remainingToday: 3 });
    // Épuisée : 0, et le service, lui, reste ouvert (le cas de tests/searchCapacityRoute.test.ts, sans toucher aux réglages d'une vraie base).
    Object.assign(base.members[ALICE]!, { period: 15, today: 15 });
    expect((await capacity(base, ALICE)).json()).toMatchObject({ user: { used: 15, limit: 15, remaining: 0 }, remainingToday: 0, service: { status: "open" } });
  });

  it("petit plafond du service (25 par jour, 225 par mois) : un compte gratuit en prend 9 par jour, pas tout ; et le journal dit une fois que le plafond du mois est trop bas", async () => {
    settings({ SERPAPI_DAILY_CAP: 25, SERPAPI_MONTHLY_CAP: 225 });
    const base = database();
    Object.assign(base.members[ALICE]!, { period: 9, today: 9 });
    expect(await reserve(base, ALICE)).toEqual({ allowed: false, limit: "user", resumesOn: null });
    expect(await reserve(base, BRUNO)).toMatchObject({ allowed: true });
    expect(base.log.warn.mock.calls.filter(([, message]) => String(message).includes("SERPAPI_MONTHLY_CAP"))).toEqual([[{ monthlyCap: 225 }, expect.any(String)]]);
    expect((await capacity(base, ALICE)).json()).toMatchObject({ user: { used: 9, limit: 9, remaining: 0 }, service: { status: "open" } });
  });
});

describe("compte gratuit : la part de sa période, bonus d'achat compris", () => {
  it("250, plus 100 par achat ; reprise à la fin de SA période, pas le 1er ; l'app installée relit la même forme", async () => {
    const base = database();
    Object.assign(base.members[ALICE]!, { period: 260, today: 3, bonus: 100 });
    const body = (await capacity(base, ALICE)).json();
    expect(body.monthlyQuota).toEqual({ limit: 350, used: 260, remaining: 90, resetsOn: "2027-01-15", resetsAt: "2027-01-14T23:00:00.000Z" });
    expect(parseSearchCapacity(body)?.monthlyQuota).toEqual(body.monthlyQuota);
    // Le jour annoncé est bien celui de l'instant annoncé, à Paris.
    expect(parisMidnight(body.monthlyQuota.resetsOn).toISOString()).toBe(body.monthlyQuota.resetsAt);
    expect(body.monthlyQuota.resetsOn).not.toBe(nextParisMonthStart(NOW));
    expect(await counter(base, ALICE)).toEqual({ limit: 350, remaining: 90 });
  });

  it("épuisée : le refus « part du mois » d'avant, avec le jour de sa période ; une app plus ancienne reçoit le code qu'elle connaît, avec le même jour", async () => {
    const base = database();
    Object.assign(base.members[ALICE]!, { period: 250, today: 0 });
    const refused = await reserve(base, ALICE);
    expect(refused).toEqual({ allowed: false, limit: "user_month", resumesOn: "2027-01-15" });
    if (refused.allowed) throw new Error("refus attendu");
    expect(capacityReachedBody(refused, true)).toEqual({ error: SEARCH_MONTHLY_QUOTA_ERROR, message: SEARCH_CAPACITY_MESSAGES.user_month, resumesOn: "2027-01-15" });
    expect(parseSearchMonthlyQuotaError(capacityReachedBody(refused, true))).not.toBeNull();
    expect(capacityReachedBody(refused, false)).toEqual({ error: SEARCH_CAPACITY_ERRORS.month, message: SEARCH_CAPACITY_MESSAGES.user_month, resumesOn: "2027-01-15" });

    expect((await capacity(base, ALICE)).json()).toMatchObject({ monthlyQuota: { limit: 250, remaining: 0 }, remainingToday: 0, service: { status: "open" } });
    expect((await capacity(base, ALICE, true)).json()).toMatchObject({ service: { status: "paused", reason: "month", reopensAt: "2027-01-14T23:00:00.000Z" }, remainingToday: 0 });
  });

  it("un achat signalé rouvre aussitôt les recherches", async () => {
    const base = database();
    Object.assign(base.members[ALICE]!, { period: 250 });
    expect(await reserve(base, ALICE)).toMatchObject({ allowed: false });
    base.members[ALICE]!.bonus = 100;
    expect(await reserve(base, ALICE)).toMatchObject({ allowed: true });
  });
});

describe("abonné : aucun compteur montré, un plafond d'usage appliqué quand même", () => {
  beforeEach(() => void settings({ SUBSCRIPTIONS_ENABLED: true }));

  it("monthlyQuota null, rien de son abonnement dans la réponse ; ce qui reste aujourd'hui est ce que le plafond caché lui laisse", async () => {
    const base = database();
    Object.assign(base.members[BRUNO]!, { period: 300, today: 10 });
    const response = await capacity(base, BRUNO);
    expect(response.json()).toMatchObject({ monthlyQuota: null, remainingToday: 200, user: { used: 10, limit: 210, remaining: 200 } });
    expect(Object.keys(response.json()).sort()).toEqual(["monthlyQuota", "remainingToday", "service", "user"]);
    expect(response.body).not.toMatch(/miroir|formula|shown|500|2027-01-09/);
    expect(await counter(base, BRUNO)).toBeNull();
    base.members[BRUNO]!.period = 497;
    expect((await capacity(base, BRUNO)).json()).toMatchObject({ monthlyQuota: null, remainingToday: 3 });
  });

  it("à 500 : le refus « part du mois » existant, avec la fin de sa période payée", async () => {
    const base = database();
    base.members[BRUNO]!.period = 499;
    expect(await reserve(base, BRUNO)).toMatchObject({ allowed: true });
    base.members[BRUNO]!.period = 500;
    expect(await reserve(base, BRUNO)).toEqual({ allowed: false, limit: "user_month", resumesOn: "2027-01-09" });
  });

  it("aucune limite du jour : la 61e recherche de la journée passe, et aucune app n'y lit une limite", async () => {
    const base = database();
    Object.assign(base.members[BRUNO]!, { period: 60, today: 60 });
    expect(await reserve(base, BRUNO)).toMatchObject({ allowed: true });
    const status = (await capacity(base, BRUNO, true)).json();
    expect(status).toMatchObject({ user: { used: 60, remaining: 440 }, service: { status: "open" }, remainingToday: 440 });
    // La forme que les apps installées savent lire : des nombres entiers, jamais null.
    expect(parseSearchCapacity(status)?.user).toEqual(status.user);
    // Le plafond du mois atteint ne se lit jamais comme une limite du jour épuisée.
    base.members[BRUNO]!.period = 500;
    expect((await capacity(base, BRUNO)).json()).toMatchObject({ user: { remaining: 1 }, remainingToday: 0, service: { status: "open" } });
  });

  it("qui a pris le tiers du jour à lui seul laisse la réserve aux autres abonnés, un jour presque plein seulement", async () => {
    const other = "c0000000-0000-4000-8000-000000000003";
    const base = database();
    base.members[other] = { ...base.members[BRUNO]!, formula: "video" };
    Object.assign(base.members[BRUNO]!, { period: 334, today: 334 });
    base.service.day = 690;
    // Le service a encore de la place : aucun refus, et l'app annonce ce qui peut vraiment passer.
    expect((await capacity(base, BRUNO)).json()).toMatchObject({ service: { status: "open" }, remainingToday: 10 });
    expect(await reserve(base, BRUNO)).toMatchObject({ allowed: true });
    base.service.day = 700;
    expect(await reserve(base, BRUNO)).toEqual({ allowed: false, limit: "day", resumesOn: null });
    expect((await capacity(base, BRUNO)).json()).toMatchObject({ service: { status: "paused", reason: "day" }, remainingToday: 0, user: { remaining: 166 } });
    expect(await reserve(base, other)).toMatchObject({ allowed: true });
    // L'alerte dit vrai : Spotter n'est pas fermé à tous.
    const alerts = base.log.warn.mock.calls.filter(([, message]) => message === "Alerte").map(([fields]) => fields);
    expect(alerts).toEqual([{ alerte: "plafond_recherches", plafond: "tiers_day" }]);
    expect(JSON.stringify(base.log)).not.toContain(BRUNO);
  });

  it("ce tiers se compte en appels : à trois par recherche, il est pris trois fois plus tôt, et l'app l'annonce", async () => {
    const voieC = vi.spyOn(env, "VOIE_C_ENABLED", "get").mockReturnValue(true);
    try {
      const base = database();
      Object.assign(base.members[BRUNO]!, { period: 100, today: 100, calls: 300 });
      base.service.day = 700;
      // 34 appels avant le tiers (334) : 12 recherches au moins passent encore.
      expect((await capacity(base, BRUNO)).json()).toMatchObject({ service: { status: "open" }, remainingToday: 12 });
      expect(await reserve(base, BRUNO)).toMatchObject({ allowed: true });
      Object.assign(base.members[BRUNO]!, { period: 112, today: 112, calls: 336 });
      expect(await reserve(base, BRUNO)).toEqual({ allowed: false, limit: "day", resumesOn: null });
      expect((await capacity(base, BRUNO)).json()).toMatchObject({ service: { status: "paused", reason: "day" }, remainingToday: 0 });
    } finally {
      voieC.mockRestore();
    }
  });

  it("une limite du jour réglée à la main pour une formule payante est appliquée", async () => {
    const base = database();
    base.settings.miroir.perDay = 40;
    Object.assign(base.members[BRUNO]!, { period: 40, today: 40 });
    expect(await reserve(base, BRUNO)).toEqual({ allowed: false, limit: "user", resumesOn: null });
    expect((await capacity(base, BRUNO)).json()).toMatchObject({ user: { used: 40, limit: 40, remaining: 0 }, remainingToday: 0 });
  });

  it("abonnements coupés : le même membre est un compte gratuit, avec son compteur", async () => {
    settings({ SUBSCRIPTIONS_ENABLED: false });
    const base = database();
    base.members[BRUNO]!.period = 40;
    expect(await counter(base, BRUNO)).toEqual({ limit: 250, remaining: 210 });
  });

  it("la réserve arrête un compte gratuit à 70 %, jamais un abonné ; mêmes alertes qu'avec 0053", async () => {
    const base = database();
    base.service.day = 700;
    expect(await reserve(base, ALICE)).toEqual({ allowed: false, limit: "day", resumesOn: null });
    expect((await capacity(base, ALICE)).json()).toMatchObject({ service: { status: "paused", reason: "day" }, remainingToday: 0 });
    expect(await reserve(base, BRUNO)).toMatchObject({ allowed: true });
    expect((await capacity(base, BRUNO)).json()).toMatchObject({ service: { status: "open" }, remainingToday: 299 });
    const alerts = base.log.warn.mock.calls.filter(([, message]) => message === "Alerte").map(([fields]) => fields);
    expect(alerts).toEqual([{ alerte: "plafond_recherches", plafond: "reserve_day" }]);
  });

  it("journal : la même ligne qu'avant, ni la formule, ni ses parts, ni le compte", async () => {
    const base = database();
    // Une part du jour propre à la formule trahirait l'abonné : le journal garde SERPAPI_USER_DAILY_CAP.
    base.settings.miroir.perDay = 77;
    await reserve(base, ALICE);
    await reserve(base, BRUNO);
    const lines = base.log.info.mock.calls.filter(([, message]) => message === "Plafond recherches").map(([fields]) => fields as Row);
    expect(lines).toEqual([
      { provider: "serpapi", step: "search", outcome: "reserved", limit: null, day: 1, month: 1, user: 1, dayCap: 1000, monthCap: 10_000, userCap: 8, renewalDay: 1, userMonth: 1 },
      { provider: "serpapi", step: "search", outcome: "reserved", limit: null, day: 2, month: 2, user: 1, dayCap: 1000, monthCap: 10_000, userCap: 8, renewalDay: 1, userMonth: 1 },
    ]);
    expect(JSON.stringify(base.log)).not.toContain(BRUNO);
  });
});

describe("memberSearchCounter : le compteur de l'écran des formules", () => {
  it("ne réserve rien et n'écrit aucune ligne « Plafond recherches »", async () => {
    const base = database();
    expect(await counter(base, ALICE)).toEqual({ limit: 250, remaining: 250 });
    expect(base.service).toEqual({ day: 0, month: 0 });
    expect(base.quotaCalls().map(([fn, args]) => [fn, args.p_reserve])).toEqual([["serpapi_quota_v3", false]]);
    expect(base.log.info).not.toHaveBeenCalled();
  });

  it("jamais moins de zéro, même si la part a été baissée depuis", async () => {
    const base = database();
    base.members[ALICE]!.period = 240;
    base.settings.gratuit.searches = 200;
    expect(await counter(base, ALICE)).toEqual({ limit: 200, remaining: 0 });
  });

  it("sans 0063 : null, sans lire aucun compteur", async () => {
    const base = database("0053");
    expect(await counter(base, ALICE)).toBeNull();
    expect(base.quotaCalls()).toEqual([]);
  });

  it("base illisible : une erreur, jamais null (« sans compteur » se lirait « sans limite »)", async () => {
    const base = database();
    base.extra.v3 = { data: null, error: { message: "base injoignable" } };
    await expect(counter(base, ALICE)).rejects.toBeInstanceOf(SearchCapacityError);
    // La sonde de 0053 n'a pas répondu : la lecture vient de l'ancienne fonction, sans période.
    resetMemberQuotasProbe();
    resetFormulasProbe();
    await expect(counter(database("0053 illisible"), ALICE)).rejects.toBeInstanceOf(SearchCapacityError);
  });
});

describe("purgeFormulas : 13 mois, sans jamais lever d'erreur", () => {
  /** Une base dont formulas_purge répond, échoue ou lève. */
  function purgeBase(migrated: boolean, purge: "ok" | "error" | "throws" = "ok", purchases = false) {
    const calls: [string, Record<string, unknown>][] = [];
    const fake = fakeSupabase({
      rpc: async (fn, args) => {
        calls.push([fn, args]);
        if (fn === "member_formulas_version") return migrated ? { data: 1, error: null } : ABSENT;
        if (fn === "reported_purchases_version") return purchases ? { data: 2, error: null } : ABSENT;
        if (purge === "throws") throw new Error("connexion perdue");
        return purge === "error" ? TIMEOUT : { data: null, error: null };
      },
    });
    const log = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
    return { fastify: { supabaseAdmin: fake.db, log } as unknown as FastifyInstance, log, purges: () => calls.filter(([fn]) => fn.endsWith("_purge")) };
  }

  it("avec 0063 : formulas_purge(13), même abonnements coupés ; sans 0063 : rien n'est appelé", async () => {
    const base = purgeBase(true);
    await purgeFormulas(base.fastify, base.log);
    expect(FORMULA_RETENTION_MONTHS).toBe(13);
    expect(base.purges()).toEqual([["formulas_purge", { p_months: 13 }]]);
    expect(base.log.warn).not.toHaveBeenCalled();
    resetFormulasProbe();
    const without = purgeBase(false);
    await purgeFormulas(without.fastify, without.log);
    expect(without.purges()).toEqual([]);
  });

  it("avec 0068 : les achats signalés aussi, la même durée ; jamais sans 0063", async () => {
    const base = purgeBase(true, "ok", true);
    await purgeFormulas(base.fastify, base.log);
    expect(base.purges()).toEqual([["formulas_purge", { p_months: 13 }], ["reported_purchases_purge", { p_months: 13 }]]);
    resetFormulasProbe();
    const without = purgeBase(false, "ok", true);
    await purgeFormulas(without.fastify, without.log);
    expect(without.purges()).toEqual([]);
  });

  it("purge refusée ou base injoignable : jamais d'erreur ; le journal ne garde que le code", async () => {
    for (const purge of ["error", "throws"] as const) {
      resetFormulasProbe();
      const base = purgeBase(true, purge);
      await expect(purgeFormulas(base.fastify, base.log)).resolves.toBeUndefined();
      expect(base.log.warn.mock.calls).toEqual([[{ code: purge === "error" ? "57014" : null }, "Formules : purge impossible"]]);
    }
  });
});

describe("export des données : l'abonnement, les bonus, la consommation et les mois des références", () => {
  const SECRETS = { transaction: "2000000123456789", ref: "0123456789abcdef0123456789abcdef", job: "travail-du-fournisseur" };

  function filled(state: Base) {
    const base = database(state);
    const { fake } = base;
    fake.table("profiles").push({ id: ALICE, username: "alice", display_name: "Alice" });
    fake.table("member_entitlements").push({
      user_id: ALICE,
      entitlement: "video",
      expires_at: null,
      source: "manual",
      updated_at: "2026-12-09T17:31:00+00:00",
    });
    for (const user of [ALICE, BRUNO]) {
      fake.table("apple_transactions").push({
        user_id: user,
        entitlement: "miroir",
        started_at: "2026-12-09T17:30:00+00:00",
        ends_at: "2027-01-09T17:30:00+00:00",
        revoked_at: null,
        will_renew: true,
        renews_as: "video",
        renewal_signed_at: "2026-12-10T08:00:00+00:00",
        used_searches: 12,
        used_photos: 3,
        used_videos: 1,
        used_live_seconds: 40,
        transaction_id: SECRETS.transaction,
        original_transaction_id: SECRETS.transaction,
        product_id: "miroir.mois",
        environment: "Production",
        signed_at: "2026-12-09T17:30:30+00:00",
        updated_at: "2026-12-09T17:31:00+00:00",
      });
      fake.table("purchase_bonuses").push({ id: randomUUID(), user_id: user, network: "reseau", order_ref: `CMD-${user === ALICE ? "A" : "B"}`, searches: 100, photos: 0, granted_at: "2026-12-12T10:00:00+00:00" });
      fake.table("reward_refs").push({ ref: SECRETS.ref, user_id: user, month: "2026-12", created_at: "2026-12-02T10:00:00+00:00" });
      fake.table("member_usage").push({
        user_id: user,
        period_start: "2026-12-09T17:30:00+00:00",
        period_end: "2027-01-09T17:30:00+00:00",
        formula: "miroir",
        searches: 31,
        search_calls: 70,
        photos: 4,
        videos: 2,
        live_seconds: 95,
        tryon_cost_usd: 3.2,
        updated_at: "2026-12-29T10:00:00+00:00",
      });
    }
    fake.table("tryon_profiles").push({ user_id: ALICE, age_status: "adult", age_checked_at: null, consent_version: "v1", consent_accepted_at: null, consent_withdrawn_at: null, live_consent_version: "v2", live_consent_accepted_at: "2026-12-10T10:00:00+00:00", live_consent_withdrawn_at: null });
    fake.table("tryon_events").push({ id: randomUUID(), user_id: ALICE, status: "succeeded", quota_source: "free", mode: "direct", formula: "miroir", seconds: 95, provider_job: SECRETS.job, created_at: "2026-12-11T10:00:00+00:00" });
    return base;
  }

  it("avec 0063 : tout y est, pour ce membre seulement ; jamais un numéro de transaction, une référence de lien ni un numéro de travail", async () => {
    const base = filled("0063");
    const { data, failures } = await collectExport(base.fastify, ALICE, null);
    expect(failures).toEqual([]);
    // Un droit donné à la main reste à part des périodes payées chez Apple.
    expect(data.memberEntitlements).toEqual([{ entitlement: "video", expires_at: null, source: "manual", updated_at: "2026-12-09T17:31:00+00:00" }]);
    expect(data.applePeriods).toEqual([
      {
        entitlement: "miroir",
        started_at: "2026-12-09T17:30:00+00:00",
        ends_at: "2027-01-09T17:30:00+00:00",
        revoked_at: null,
        will_renew: true,
        renews_as: "video",
        renewal_signed_at: "2026-12-10T08:00:00+00:00",
        used_searches: 12,
        used_photos: 3,
        used_videos: 1,
        used_live_seconds: 40,
        product_id: "miroir.mois",
        environment: "Production",
        signed_at: "2026-12-09T17:30:30+00:00",
        updated_at: "2026-12-09T17:31:00+00:00",
      },
    ]);
    expect(data.purchaseBonuses).toEqual([{ id: expect.any(String), network: "reseau", order_ref: "CMD-A", searches: 100, photos: 0, granted_at: "2026-12-12T10:00:00+00:00" }]);
    expect(data.memberUsage).toHaveLength(1);
    expect(data.memberUsage![0]).toMatchObject({ formula: "miroir", searches: 31, search_calls: 70, photos: 4, videos: 2, live_seconds: 95, tryon_cost_usd: 3.2 });
    expect(data.rewardRefs).toEqual([{ month: "2026-12", created_at: "2026-12-02T10:00:00+00:00" }]);
    // Le mois civil ne compte plus rien : pas de compteur du mois à côté de la vraie période.
    expect(data.monthlyQuota).toBeNull();
    expect(data.tryonProfile).toMatchObject({ live_consent_version: "v2", live_consent_accepted_at: "2026-12-10T10:00:00+00:00" });
    expect(data.tryonEvents[0]).toMatchObject({ mode: "direct", formula: "miroir", seconds: 95 });
    const json = JSON.stringify(data);
    for (const secret of [...Object.values(SECRETS), "CMD-B", BRUNO]) expect(json).not.toContain(secret);
    // Ajoutées à la suite : les anciennes clés gardent leur ordre. Après elles, seulement les messages à l'équipe (0078, 31 décembre 2026).
    expect(Object.keys(data).slice(-7)).toEqual(["tryonVotes", "applePeriods", "purchaseBonuses", "memberUsage", "rewardRefs", "supportThreads", "supportMessages"]);
  });

  // Avant : trois clés vides de plus. Sans 0063, le fichier est celui d'avant, à l'octet près.
  it("sans 0063 : aucune clé de plus, colonnes et compteur du mois d'avant", async () => {
    const { data, failures } = await collectExport(filled("0053").fastify, ALICE, null);
    expect(failures).toEqual([]);
    expect(Object.keys(data).slice(-3)).toEqual(["tryonVotes", "supportThreads", "supportMessages"]);
    for (const key of ["applePeriods", "purchaseBonuses", "memberUsage", "rewardRefs"]) expect(data).not.toHaveProperty(key);
    expect(Object.keys(data.memberEntitlements[0]!).sort()).toEqual(["entitlement", "expires_at", "source", "updated_at"]);
    expect(data.monthlyQuota).toMatchObject({ month: "2026-12", searches_counted: 0 });
  });

  it("fichier lisible, en français et en anglais : la formule, la période, les compteurs, le bonus", () => {
    // 30 décembre 2026 (l'avocat) : la référence du mois est celle des liens affiliés, avec ou sans récompense.
    const text = (locale: "fr" | "en", data = fixture()) =>
      visibleText(sectionHtml(renderExportHtml(data, lookups(), { locale, timeZone: "Europe/Paris", storageOrigin: STORAGE }), "account")).replace(/\s+/g, " ");
    const french = text("fr");
    for (const part of ["Vos périodes d'abonnement (1)", "Formule du prochain renouvellement Spotto Vidéo", "Se renouvelle automatiquement Oui", "Votre consommation, période par période (2)", "Compte gratuit", "Miroir en direct (secondes) 754", "Vos bonus d'achat (1)", "CMD-2026-118", "Recherches ajoutées 100", "Vos liens affiliés (2)"]) {
      expect(french).toContain(part);
    }
    const english = text("en");
    for (const part of ["Your subscription periods (1)", "Plan at the next renewal Spotto Video", "Your usage, period by period (2)", "Free account", "Your purchase bonuses (1)", "Your affiliate links (2)"]) expect(english).toContain(part);
    // Coût et appels au fournisseur : dans la version technique seulement.
    expect(french).not.toMatch(/9,4312|Coût estimé|fournisseur/);
    // Rien de 0063 : aucun titre vide.
    const before = text("fr", { ...fixture(), applePeriods: undefined, purchaseBonuses: undefined, memberUsage: undefined, rewardRefs: undefined });
    expect(before).not.toMatch(/périodes|consommation|bonus|récompense|liens affiliés/);
  });
});
