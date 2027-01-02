import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import type { ErrorEvent } from "@sentry/node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Awin prévient d'un achat (30 décembre 2026, routes/awinNotifications.ts), sans
// base ni réseau : l'adresse n'existe pas sans son secret, le message n'est
// jamais cru, et les relectures demandées sont regroupées.
const { switches } = vi.hoisted(() => ({ switches: { on: true, secret: undefined as string | undefined, token: "cle-inventee" as string | undefined } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  const values: Record<string, () => unknown> = { AFFILIATE_ENABLED: () => switches.on, AWIN_NOTIFY_SECRET: () => switches.secret, AWIN_PUBLISHER_ID: () => "424242", AWIN_API_TOKEN: () => switches.token };
  return { env: new Proxy(original.env, { get: (target, key) => (values[String(key)] ? values[String(key)]!() : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { CONSENT_VERSIONS } from "@monapp/shared-types";
import { resetAwin } from "../src/lib/affiliation/awin.js";
import { AWIN_SALES_ASKED_GAP_MS, askForAwinSales, refreshAwinSales } from "../src/lib/affiliation/awinSales.js";
import { forgetAffiliateChoice } from "../src/lib/affiliation/consent.js";
import { resetPurchasesProbe } from "../src/lib/affiliation/purchases.js";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { scrubEvent } from "../src/lib/sentry.js";
import awinNotificationsRoutes from "../src/routes/awinNotifications.js";
import reportedPurchasesRoutes, { REREAD_MS } from "../src/routes/reportedPurchases.js";
import { fakeSupabase } from "./fakeSupabase.js";

const SECRET = "s3cret-invente_".repeat(3);
const ADDRESS = `/api/affiliation/awin/${SECRET}`;
const ALICE = "a0000000-0000-4000-8000-000000000001";
const account = { publisherId: "424242", token: "cle-inventee" };

/** Un faux Awin : ses achats sont lus par nos appels, jamais par le message. */
function fakeAwin(answer: () => Promise<unknown> | unknown = () => []) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", (async (input: string | URL | Request) => {
    asked.push(String(input));
    return new Response(JSON.stringify(await answer()));
  }) as typeof fetch);
  return asked;
}
function server() {
  const calls: string[] = [];
  const db = fakeSupabase({
    rpc: async (fn) => {
      calls.push(fn);
      return fn === "member_formulas_version" ? { data: 1, error: null } : fn === "reported_purchases_version" ? { data: 2, error: null } : { data: null, error: { code: "PGRST202", message: "absente" } };
    },
  });
  return { calls, table: db.table, server: { supabaseAdmin: db.db, log: { info: () => {}, warn: () => {} } } as unknown as Pick<FastifyInstance, "supabaseAdmin" | "log"> };
}
async function appWith(from: ReturnType<typeof server>) {
  const app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", from.server.supabaseAdmin);
  await app.register(awinNotificationsRoutes);
  return app;
}

beforeEach(() => {
  Object.assign(switches, { on: true, secret: SECRET, token: "cle-inventee" });
  resetFormulasProbe();
  vi.useFakeTimers({ now: Date.parse("2026-12-30T11:00:00.000Z"), toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  await resetAwin();
  resetFormulasProbe();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("l'adresse donnée à Awin", () => {
  it("le bon secret : reçu, et les achats sont relus chez Awin ; le contenu du message ne compte pas", async () => {
    const asked = fakeAwin();
    const from = server();
    const app = await appWith(from);
    const lie = JSON.stringify({ transactionId: 1, clickRef: "a".repeat(32), commissionStatus: "approved", saleAmount: 9999 });
    const answer = await app.inject({ method: "POST", url: ADDRESS, headers: { "content-type": "application/json" }, payload: lie });
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toEqual({ received: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked[0]).toContain("https://api.awin.com/publishers/424242/transactions/?");
    expect(asked.join()).not.toContain("9999");
    expect(from.calls).not.toContain("grant_purchase_bonus");
    expect(from.calls).not.toContain("purchase_report");
  });

  it("quel que soit le format : JSON abîmé, formulaire, texte, vide", async () => {
    fakeAwin();
    const app = await appWith(server());
    for (const [type, payload] of [["application/json", "{pas du json"], ["application/x-www-form-urlencoded", "a=1&b=2"], ["text/xml", "<x/>"], [undefined, "sans type"], [undefined, undefined]] as const) {
      const answer = await app.inject({ method: "POST", url: ADDRESS, headers: type ? { "content-type": type } : {}, payload });
      expect(answer.statusCode, String(type)).toBe(200);
    }
  });

  it("mauvais secret, secret absent ou affiliation éteinte : la réponse d'une adresse inconnue, et rien n'est relu", async () => {
    const asked = fakeAwin();
    const app = await buildApp({ logger: false });
    const post = async (url: string) => {
      const { statusCode, body } = await app.inject({ method: "POST", url, headers: { "content-type": "application/json" }, payload: "{}" });
      return { statusCode, body };
    };
    const unknown = await post("/api/affiliation/n-existe-pas/x");
    expect(unknown.statusCode).toBe(404);
    for (const wrong of ["x", SECRET.slice(0, -1), `${SECRET}x`, SECRET.toUpperCase(), "%00", "é"]) expect(await post(`/api/affiliation/awin/${encodeURIComponent(wrong)}`), wrong).toEqual(unknown);
    switches.on = false;
    expect(await post(ADDRESS)).toEqual(unknown);
    Object.assign(switches, { on: true, secret: undefined });
    for (const secret of [SECRET, "undefined", "null"]) expect(await post(`/api/affiliation/awin/${secret}`)).toEqual(unknown);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
    await app.close();
  });

  it("le secret n'est jamais noté : ni dans le journal, ni chez Sentry", async () => {
    fakeAwin();
    const lines: string[] = [];
    const app = await buildApp({ logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } } });
    expect((await app.inject({ method: "POST", url: ADDRESS, payload: { a: 1 } })).statusCode).toBe(200);
    switches.on = false;
    expect((await app.inject({ method: "POST", url: ADDRESS, payload: { a: 1 } })).statusCode).toBe(404);
    expect(lines.join()).toContain("/api/affiliation/awin/:secret");
    expect(lines.join()).not.toContain(SECRET);
    const event = scrubEvent({ type: undefined, request: { method: "POST", url: `https://spotto-api.onrender.com${ADDRESS}?a=1` }, breadcrumbs: [{ category: "http", data: { url: `https://spotto-api.onrender.com${ADDRESS}` } }] } as ErrorEvent);
    expect(JSON.stringify(event)).not.toContain(SECRET);
    expect(event.request!.url).toBe("https://spotto-api.onrender.com/api/affiliation/awin/:secret");
    await app.close();
  });

  it("comparé par son empreinte, en temps constant ; un secret trop court ou mal écrit vaut « absent »", () => {
    const source = readFileSync(join(__dirname, "../src/routes/awinNotifications.ts"), "utf8");
    expect(source).toContain("timingSafeEqual(fingerprint(value), fingerprint(secret))");
    expect(source).not.toMatch(/secret === |=== secret(?!\w)|request\.body|_request\.body/);
    const pattern = /AWIN_NOTIFY_SECRET: z[\s\S]*?\((\/\^.*?\$\/)\.test/.exec(readFileSync(join(__dirname, "../src/env.ts"), "utf8"))![1]!;
    const accepted = new RegExp(pattern.slice(1, -1));
    expect([SECRET, "a".repeat(32), "a".repeat(100)].every((value) => accepted.test(value))).toBe(true);
    expect(["", "a".repeat(31), "a".repeat(101), `${SECRET}/`, `${SECRET} x`].some((value) => accepted.test(value))).toBe(false);
  });
});

describe("au retour d'une boutique partenaire", () => {
  async function member(consent: "granted" | "refused" | "none") {
    const from = server();
    if (consent !== "none")
      from.table("consents").push({ user_id: ALICE, type: "affiliate_links", granted_at: consent === "granted" ? "2026-12-30T10:00:00Z" : null, revoked_at: null, document_version: CONSENT_VERSIONS.affiliate_links, created_at: "2026-12-30T10:00:00Z" });
    forgetAffiliateChoice(ALICE);
    resetPurchasesProbe();
    const app = Fastify({ logger: false });
    app.decorateRequest("user", null);
    app.decorate("supabaseAdmin", from.server.supabaseAdmin);
    app.decorate("requireAuth", (async (request: { user: unknown }) => void (request.user = { id: ALICE, email: null })) as never);
    await app.register(reportedPurchasesRoutes);
    return async (query = "") => (await app.inject({ url: `/api/purchases/reported${query}` })).json();
  }

  it("avec son accord : la réponse part tout de suite, les achats sont relus, et l'app sait quand redemander", async () => {
    // Awin met longtemps à répondre : le membre, lui, n'attend pas.
    let answer: (rows: unknown) => void = () => {};
    const asked = fakeAwin(() => new Promise((resolve) => (answer = resolve)));
    const list = await member("granted");
    expect(await list("?from=shop")).toEqual({ purchases: [], askAgainInMs: REREAD_MS });
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked).toHaveLength(1);
    // Revenu de nouveau aussitôt : pas de deuxième relecture avant 30 secondes.
    expect(await list("?from=shop")).toEqual({ purchases: [], askAgainInMs: REREAD_MS + AWIN_SALES_ASKED_GAP_MS - 1 });
    expect(asked).toHaveLength(1);
    fakeAwin();
    answer([]);
  });

  it("sans accord, à une ouverture ordinaire, ou affiliation éteinte : rien n'est relu", async () => {
    const asked = fakeAwin();
    for (const consent of ["refused", "none"] as const) expect(await (await member(consent))("?from=shop"), consent).toEqual({ purchases: [] });
    const list = await member("granted");
    for (const query of ["", "?from=autre", "?from=shop&from=shop"]) expect(await list(query), query).toEqual({ purchases: [] });
    switches.on = false;
    expect(await list("?from=shop")).toEqual({ purchases: [] });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
  });
});

describe("les relectures demandées", () => {
  const recentReads = (asked: string[]) => asked.filter((url) => url.includes("/transactions/")).length;

  it("cent demandes ensemble : une relecture ; la suivante attend 30 secondes", async () => {
    const asked = fakeAwin();
    const from = server();
    // Le passage des 10 minutes vient d'avoir lieu : il a aussi lu les jours d'avant, une fois par jour.
    const first = refreshAwinSales(from.server, account);
    await vi.advanceTimersByTimeAsync(20_000);
    await first;
    const before = recentReads(asked);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    for (let index = 0; index < 100; index += 1) expect(askForAwinSales(from.server)).toBe(0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(recentReads(asked)).toBe(before + 1);
    expect(askForAwinSales(from.server)).toBe(AWIN_SALES_ASKED_GAP_MS - 5_000);
    await vi.advanceTimersByTimeAsync(24_000);
    expect(recentReads(asked)).toBe(before + 1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(recentReads(asked)).toBe(before + 2);
  });

  it("une heure de demandes sans arrêt : deux appels par minute au plus, sur les 20 qu'Awin accepte", async () => {
    const asked = fakeAwin();
    const from = server();
    for (let second = 0; second < 3_600; second += 1) {
      askForAwinSales(from.server);
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(recentReads(asked)).toBeLessThanOrEqual(125);
    expect(recentReads(asked)).toBeGreaterThan(110);
  });

  it("demandée pendant un passage long : une autre relecture suit, l'achat a pu arriver après la lecture", async () => {
    let answer: (rows: unknown) => void = () => {};
    let slow = true;
    const asked = fakeAwin(() => (slow ? new Promise((resolve) => (answer = resolve)) : []));
    const from = server();
    const long = refreshAwinSales(from.server, account);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(recentReads(asked)).toBe(1);
    askForAwinSales(from.server);
    askForAwinSales(from.server);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(recentReads(asked)).toBe(1);
    slow = false;
    answer([]);
    await vi.advanceTimersByTimeAsync(20_000);
    await long;
    // Le reste du premier passage (les jours d'avant, les réponses des boutiques), puis la relecture demandée.
    expect(recentReads(asked)).toBe(4);
  });

  it("affiliation éteinte ou compte absent : rien n'est demandé", async () => {
    const asked = fakeAwin();
    const from = server();
    switches.on = false;
    expect(askForAwinSales(from.server)).toBeNull();
    Object.assign(switches, { on: true, token: undefined });
    expect(askForAwinSales(from.server)).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
  });

  it("éteinte par défaut, hors de la liste des réglages modifiables par les scripts, expliquée dans .env.example et SETUP.md", () => {
    const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
    expect(read(".env.example")).toContain("# AWIN_NOTIFY_SECRET=\n");
    expect(read("../../SETUP.md")).toMatch(/\| `AWIN_NOTIFY_SECRET` \| non \|/);
    expect(read("scripts/lib/render-guard.ts")).not.toContain("AWIN_NOTIFY_SECRET");
  });
});
