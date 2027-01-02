import { readFileSync } from "node:fs";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Vérification des prix la nuit (NIGHT_PRICE_CHECK_ENABLED, éteint par défaut),
// sans base ni réseau : quelles envies sont relues, dans quel ordre, ce que la
// page lue permet de dire, et ce qui part vers wish_observe. La comparaison
// elle-même (seuil, retour en stock) reste celle de la base.
const { switches, push } = vi.hoisted(() => ({ switches: { night: true }, push: { sent: [] as unknown[] } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key === "NIGHT_PRICE_CHECK_ENABLED" ? switches.night : target[key as keyof typeof target]) }) };
});
vi.mock("../src/lib/push.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/push.js")>()),
  pushAvailable: async () => true,
  sendPush: async (...args: unknown[]) => {
    push.sent.push(args[3]);
    return { delivered: 1, uncertain: false };
  },
}));

import { trackingKeyOf } from "../src/lib/alertKeys.js";
import { PublicImageError } from "../src/lib/publicImage.js";
import { noteHostOutcome, resetMerchantImageMemory } from "../src/lib/merchantImage.js";
import {
  NIGHT_PAGES_MAX,
  NIGHT_PAGES_PER_SHOP,
  NIGHT_SHOP_GAP_MS,
  nightReading,
  nightTick,
  planNight,
  readNightWishes,
  resetNightPrices,
  runNightPrices,
  startNightPrices,
  type NightTools,
  type NightWish,
} from "../src/lib/nightPrices.js";
import { ROBOTS_ALLOW_ALL, ROBOTS_REFUSE_ALL, parseRobots, type RobotsRules } from "../src/lib/robotsTxt.js";
import { alertsWaitForMorning, flushWishAlerts, parisHour, resetWishAlertsFlush, waitForWishAlertsFlush } from "../src/lib/wishAlertsSend.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";
import { fakeSupabase } from "./fakeSupabase.js";

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const VESTE = "https://boutique-une.example/vestes/nuage-07";
const SAC = "https://boutique-deux.example/sacs/lune";
/** 4 h du matin à Paris, le 5 janvier 2027. */
const NIGHT = new Date("2027-01-05T03:00:00Z");
const TODAY = "2027-01-05";
const YESTERDAY = "2027-01-04";
const hashOf = (url: string) => trackingKeyOf(url, null)!.hash;

let counter = 0;
const id = () => `e0000000-0000-4000-8000-${String((counter += 1)).padStart(12, "0")}`;

interface Seed {
  owner?: string;
  url?: string;
  drop?: boolean;
  restock?: boolean;
  tracking?: Record<string, unknown>;
}

function base(seeds: Seed[], alerts: Record<string, boolean> = { [ALICE]: true, [BOB]: true }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rows = seeds.map((seed) => ({ seed, wish: id(), owner: seed.owner ?? ALICE, url: seed.url ?? VESTE }));
  const answers = { events: 1, refuse: false, claimed: [] as unknown[] };
  const db = fakeSupabase({
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === "wish_alerts_version") return { data: 3, error: null };
      if (fn === "wish_observe") return answers.refuse ? { data: null, error: { code: "57014", message: "trop long" } } : { data: [{ matched: 1, events: answers.events }], error: null };
      if (fn === "wish_alerts_claim") return { data: args.p_limit === 0 ? [] : answers.claimed, error: null };
      return { data: 1, error: null };
    },
  });
  db.table("profiles").push(...Object.entries(alerts).map(([profile, enabled]) => ({ id: profile, price_alerts_enabled: enabled, help_others: true, locale: "fr" })));
  for (const { seed, wish, owner, url } of rows) {
    db.table("wishlist_items").push({ id: wish, user_id: owner, merchant_url: url, merchant_name: "Boutique", product_match_id: null });
    db.table("wish_watches").push({ wishlist_item_id: wish, user_id: owner, notify_price_drop: seed.drop ?? true, notify_restock: seed.restock ?? false, notify_sold_out: false });
    db.table("wish_tracking").push({
      wishlist_item_id: wish,
      user_id: owner,
      match_key_hash: hashOf(url),
      member_country: "fr",
      last_country: "fr",
      last_price: "89.90",
      last_currency: "EUR",
      last_seen_on: YESTERDAY,
      stock_state: "unknown",
      sold_out_source: null,
      bought_on: null,
      ...seed.tracking,
    });
  }
  return { db, calls, answers, rows, observed: () => calls.filter((call) => call.fn === "wish_observe") };
}

let server: FastifyInstance | null = null;
const lines: string[] = [];
function app(db: ReturnType<typeof fakeSupabase>): FastifyInstance {
  server = Fastify({ logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } } });
  server.decorate("supabaseAdmin", db.db as unknown as FastifyInstance["supabaseAdmin"]);
  return server;
}

type Offer = { price: number; currency: string; from: boolean; inStock: boolean | null } | null;
const offer = (fields: Partial<NonNullable<Offer>> = {}): Offer => ({ price: 69.9, currency: "EUR", from: false, inStock: true, ...fields });

/** Le dehors, simulé : l'heure avance seulement quand on attend. */
function outside(pages: Record<string, Offer | Error | { url: string; offer: Offer }> = {}, robots: Record<string, RobotsRules> = {}, start = NIGHT) {
  let now = start.getTime();
  const read: { url: string; at: number }[] = [];
  const asked: string[] = [];
  const tools: NightTools = {
    now: () => new Date(now),
    wait: async (ms) => void (now += ms),
    readPage: async (url) => {
      read.push({ url, at: now });
      const page = pages[url] ?? null;
      if (page instanceof Error) throw page;
      if (page && "url" in page) return { url: page.url, shop: { offer: page.offer } };
      return { url, shop: { offer: page as Offer } };
    },
    robots: async (url) => {
      asked.push(url);
      return robots[new URL(url).hostname] ?? ROBOTS_ALLOW_ALL;
    },
  };
  return { tools, read, asked, urls: () => read.map((entry) => entry.url) };
}

beforeEach(() => {
  switches.night = true;
  push.sent = [];
  lines.length = 0;
  counter = 0;
  resetWishAlertsProbe();
  resetMerchantImageMemory();
});
afterEach(async () => {
  vi.useRealTimers();
  await resetNightPrices();
  await resetWishAlertsFlush();
  await server?.close();
  server = null;
});

describe("quelles envies sont vérifiées", () => {
  it("cloche allumée, pas achetée, pas encore vue aujourd'hui, avec le lien et le pays d'une boutique suivie", async () => {
    const { db } = base([
      {},
      { drop: false, restock: true, url: SAC },
      { drop: false },
      { tracking: { bought_on: YESTERDAY } },
      { tracking: { last_seen_on: TODAY } },
      { tracking: { match_key_hash: null } },
      { tracking: { member_country: null, last_country: null } },
      // Le lien ne correspond plus à l'empreinte suivie.
      { tracking: { match_key_hash: hashOf(SAC) } },
      { url: "https://troisieme.example/p/1", tracking: { last_seen_on: null, member_country: null, last_country: "ch" } },
    ]);
    const wishes = await readNightWishes(app(db), TODAY);
    expect(wishes.map((wish) => [wish.url, wish.country])).toEqual([
      [VESTE, "fr"],
      [SAC, "fr"],
      ["https://troisieme.example/p/1", "ch"],
    ]);
    expect(wishes[0]).toMatchObject({ ownerId: ALICE, alerts: true, lastPrice: 89.9, lastCurrency: "EUR", soldOutBy: null });
  });

  it("alertes coupées dans les Réglages : la cloche compte toujours (la baisse se voit dans l'app), mais après les autres", async () => {
    const { db } = base([{ url: SAC, tracking: { last_seen_on: null } }, { owner: BOB }], { [ALICE]: false, [BOB]: true });
    const { pages } = planNight(await readNightWishes(app(db), TODAY));
    expect(pages.map((page) => page.url)).toEqual([VESTE, SAC]);
  });
});

const wish = (fields: Partial<NightWish> = {}): NightWish => ({
  ownerId: ALICE,
  country: "fr",
  key: hashOf(fields.url ?? VESTE),
  url: VESTE,
  merchantName: null,
  alerts: true,
  lastSeenOn: YESTERDAY,
  lastPrice: 89.9,
  lastCurrency: "EUR",
  soldOutBy: null,
  ...fields,
});

describe("l'ordre de la nuit", () => {
  it("la plus ancienne vue d'abord ; une page partagée n'apparaît qu'une fois ; une page qui ne donne rien passe après", () => {
    const old = "https://boutique-trois.example/p/9";
    const wishes = [wish(), wish({ url: SAC, lastSeenOn: "2026-12-20" }), wish({ url: old, lastSeenOn: null }), wish({ ownerId: BOB })];
    expect(planNight(wishes).pages.map((page) => [page.url, page.wishes.length])).toEqual([
      [old, 1],
      [SAC, 1],
      [VESTE, 2],
    ]);
    expect(planNight(wishes, new Map([[hashOf(old), 3]])).pages.map((page) => page.url)).toEqual([SAC, VESTE, old]);
  });

  it("100 pages par boutique et 1 500 par nuit au plus ; le reste est compté pour la nuit suivante", () => {
    const one = Array.from({ length: NIGHT_PAGES_PER_SHOP + 5 }, (_, i) => wish({ url: `https://une.example/p/${i}` }));
    expect(planNight(one)).toMatchObject({ left: 5 });
    const many = Array.from({ length: NIGHT_PAGES_MAX + 7 }, (_, i) => wish({ url: `https://b${i % 100}.example/p/${i}` }));
    const plan = planNight(many);
    expect(plan.pages).toHaveLength(NIGHT_PAGES_MAX);
    expect(plan.left).toBe(7);
  });
});

describe("ce que la page lue permet de dire (dans le doute, rien)", () => {
  const say = (fields: Partial<NonNullable<Offer>>, target = wish(), others = [target], url = target.url) => nightReading(target, url, { offer: offer(fields) }, others);

  it("un prix dans la devise du pays, et le stock", () => {
    expect(say({})).toEqual({ price: 69.9, currency: "EUR", inStock: true });
    expect(say({ inStock: null })).toEqual({ price: 69.9, currency: "EUR" });
  });

  it("page d'un autre pays (autre devise), ou sans prix : ni prix ni stock", () => {
    expect(say({ currency: "GBP" })).toBeNull();
    expect(say({ currency: "GBP" }, wish({ country: "gb" }))).toMatchObject({ price: 69.9, currency: "GBP" });
    expect(nightReading(wish(), VESTE, { offer: null }, [])).toBeNull();
  });

  it("arrivée ailleurs que sur le lien gardé (produit retiré, autre variante, autre pays) : rien ; même page écrite autrement : lue", () => {
    for (const url of ["https://boutique-une.example/vestes", "https://boutique-une.example/vestes/autre-08", "https://boutique-une.example/de/vestes/nuage-07", `${VESTE}?couleur=rouge`, "https://ailleurs.example/vestes/nuage-07"]) expect(say({}, wish(), [], url), url).toBeNull();
    const variant = wish({ url: `${VESTE}?variant=42` });
    expect(say({}, variant, [], VESTE)).toBeNull();
    expect(say({}, wish(), [], "https://www.boutique-une.example/vestes/nuage-07/?utm_source=x")).not.toBeNull();
  });

  it("« à partir de », ou cinq fois moins cher que le dernier prix vu : pas de prix, le stock seulement", () => {
    expect(say({ from: true })).toEqual({ price: null, currency: "EUR", inStock: true });
    expect(say({ price: 9.9 })).toEqual({ price: null, currency: "EUR", inStock: true });
    expect(say({ price: 9.9, inStock: null })).toBeNull();
    // Une vraie grosse baisse passe ; sans dernier prix connu, ou dans une autre devise, rien à comparer.
    expect(say({ price: 29.9 })).toMatchObject({ price: 29.9 });
    expect(say({ price: 9.9 }, wish({ lastPrice: null }))).toMatchObject({ price: 9.9 });
  });

  it("« en stock » ne contredit pas un signalement ; un retour annoncé par la boutique qui avait dit « épuisé » compte ; « épuisé » se dit toujours", () => {
    for (const soldOutBy of ["reported", "members"] as const) {
      const target = wish({ soldOutBy });
      expect(say({}, target), soldOutBy).toEqual({ price: 69.9, currency: "EUR" });
      expect(say({ inStock: false }, target), soldOutBy).toEqual({ price: 69.9, currency: "EUR", inStock: false });
      // Le signalement d'un autre membre du même pays compte aussi ; d'un autre pays, non.
      expect(say({}, wish(), [wish(), wish({ ownerId: BOB, soldOutBy })])).not.toHaveProperty("inStock");
      expect(say({}, wish(), [wish(), wish({ ownerId: BOB, soldOutBy, country: "ch" })])).toHaveProperty("inStock", true);
    }
    expect(say({}, wish({ soldOutBy: "shop" }), [wish({ soldOutBy: "shop" }), wish({ ownerId: BOB, soldOutBy: "reported" })])).toHaveProperty("inStock", true);
  });
});

describe("une nuit entière", () => {
  it("une seule lecture par page, une observation par membre, au nom de celui qui garde la pièce ; rien d'autre ne part", async () => {
    const { db, observed } = base([{}, { owner: BOB }, { url: SAC }]);
    const world = outside({ [VESTE]: offer(), [SAC]: offer({ price: 120, inStock: false }) });
    const summary = await runNightPrices(app(db), world.tools);
    expect(world.urls().sort()).toEqual([SAC, VESTE].sort());
    expect(observed().map((call) => call.args).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)).toEqual(
      [
        { p_batch: [{ k: hashOf(VESTE), m: "boutique", p: 6990, c: "EUR", n: "fr", s: true }], p_observer: ALICE },
        { p_batch: [{ k: hashOf(VESTE), m: "boutique", p: 6990, c: "EUR", n: "fr", s: true }], p_observer: BOB },
        { p_batch: [{ k: hashOf(SAC), m: "boutique", p: 12000, c: "EUR", n: "fr", s: false }], p_observer: ALICE },
      ].sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)
    );
    expect(summary).toEqual({ wishes: 3, pages: 2, read: 2, useful: 2, robotsRefused: 0, shopRefused: 0, failed: 0, matched: 3, events: 3, left: 0 });
    // La nuit ne notifie personne.
    expect(push.sent).toEqual([]);
  });

  it("le journal : des nombres seulement, jamais une adresse, une boutique, une envie ni un membre", async () => {
    const { db } = base([{}, { url: SAC }]);
    await runNightPrices(app(db), outside({ [VESTE]: offer(), [SAC]: new PublicImageError("Page injoignable") }).tools);
    const text = lines.join("\n");
    expect(text).toContain("Alertes prix : vérification de la nuit");
    expect(text).not.toMatch(/https?:|\.example|[0-9a-f]{8}-[0-9a-f]{4}|[0-9a-f]{64}|69[.,]9/);
  });

  it("lentement : 20 s au moins entre deux pages d'une boutique, plus si son robots.txt le demande ; robots.txt demandé une fois par boutique", async () => {
    const second = "https://boutique-une.example/vestes/nuage-08";
    const { db } = base([{}, { url: second }, { url: SAC }]);
    const world = outside({ [VESTE]: offer(), [second]: offer(), [SAC]: offer() });
    await runNightPrices(app(db), world.tools);
    const at = (host: string) => world.read.filter((entry) => entry.url.includes(host)).map((entry) => entry.at);
    const [first, next] = at("boutique-une");
    expect(next! - first!).toBeGreaterThanOrEqual(NIGHT_SHOP_GAP_MS);
    expect(world.asked).toHaveLength(2);

    const slow = outside({ [VESTE]: offer(), [second]: offer(), [SAC]: offer() }, { "boutique-une.example": parseRobots("User-agent: *\nCrawl-delay: 45") });
    await runNightPrices(server!, slow.tools);
    const times = slow.read.filter((entry) => entry.url.includes("boutique-une")).map((entry) => entry.at);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(45_000);
  });

  it("robots.txt refuse, ou boutique en pause : aucune page lue", async () => {
    const { db } = base([{}, { url: SAC }]);
    noteHostOutcome("boutique-deux.example", "refused", 403, NIGHT.getTime());
    const world = outside({ [VESTE]: offer(), [SAC]: offer() }, { "boutique-une.example": ROBOTS_REFUSE_ALL });
    expect(await runNightPrices(app(db), world.tools)).toMatchObject({ read: 0, robotsRefused: 1, shopRefused: 1, matched: 0 });
    expect(world.read).toEqual([]);
  });

  it("une boutique qui échoue 3 fois est laissée jusqu'au lendemain ; les autres continuent", async () => {
    const broken = Array.from({ length: 6 }, (_, i) => `https://boutique-une.example/p/${i}`);
    const { db } = base([...broken.map((url) => ({ url })), { url: SAC }]);
    const world = outside({ ...Object.fromEntries(broken.map((url) => [url, new PublicImageError("Page injoignable")])), [SAC]: offer() });
    expect(await runNightPrices(app(db), world.tools)).toMatchObject({ read: 1, useful: 1, failed: 6, left: 0 });
    expect(world.urls().filter((url) => url !== SAC)).toHaveLength(3);
  });

  it("à 7 h, la vérification s'arrête ; le reste attend la nuit suivante", async () => {
    const { db } = base([{}, { url: SAC }]);
    const world = outside({ [VESTE]: offer(), [SAC]: offer() }, {}, new Date("2027-01-05T05:59:59Z"));
    expect(await runNightPrices(app(db), world.tools)).toMatchObject({ read: 1, left: 1 });
  });

  it("la base refuse une observation : la nuit continue, rien n'est compté utile", async () => {
    const { db, answers } = base([{}, { url: SAC }]);
    answers.refuse = true;
    expect(await runNightPrices(app(db), outside({ [VESTE]: offer(), [SAC]: offer() }).tools)).toMatchObject({ read: 2, useful: 0, matched: 0, events: 0 });
  });

  it("base sans les alertes (0041 absente) : rien n'est lu", async () => {
    const world = outside({ [VESTE]: offer() });
    expect(await runNightPrices(app(fakeSupabase()), world.tools)).toBeNull();
    expect(world.read).toEqual([]);
  });

  it("retour annoncé par la boutique qui avait dit « épuisé » : le signalement du membre lui-même n'empêche plus son alerte", async () => {
    const { db, observed } = base([{ restock: true, tracking: { stock_state: "sold_out", sold_out_source: "shop" } }]);
    const mine = { user_id: ALICE, match_key_hash: hashOf(VESTE), country: "fr", in_streak: true };
    db.table("stock_reports").push({ id: id(), ...mine }, { id: id(), ...mine, user_id: BOB }, { id: id(), ...mine, match_key_hash: hashOf(SAC) });
    await runNightPrices(app(db), outside({ [VESTE]: offer() }).tools);
    expect(db.table("stock_reports").map((row) => row.in_streak)).toEqual([false, true, true]);
    expect(observed()[0]!.args.p_batch).toMatchObject([{ s: true }]);
  });

  it("sans rupture annoncée par la boutique, aucun signalement n'est touché", async () => {
    const { db } = base([{ restock: true, tracking: { stock_state: "sold_out", sold_out_source: "reported" } }]);
    db.table("stock_reports").push({ id: id(), user_id: ALICE, match_key_hash: hashOf(VESTE), country: "fr", in_streak: true });
    await runNightPrices(app(db), outside({ [VESTE]: offer() }).tools);
    expect(db.table("stock_reports")[0]!.in_streak).toBe(true);
  });
});

describe("l'horloge et les heures calmes", () => {
  const settle = async () => {
    for (let i = 0; i < 200; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };

  it("l'heure de Paris, été comme hiver", () => {
    expect(parisHour(new Date("2027-01-05T02:00:00Z"))).toBe(3);
    expect(parisHour(new Date("2027-07-05T01:00:00Z"))).toBe(3);
    expect(parisHour(new Date("2027-01-04T23:30:00Z"))).toBe(0);
  });

  it("une seule vérification par nuit ; rien entre 22 h et 3 h, ni entre 7 h et 9 h", async () => {
    const { db } = base([{}]);
    const target = app(db);
    for (const time of ["2027-01-04T21:30:00Z", "2027-01-05T01:59:00Z", "2027-01-05T06:30:00Z"]) {
      const world = outside({ [VESTE]: offer() }, {}, new Date(time));
      nightTick(target, world.tools);
      await settle();
      expect(world.read, time).toEqual([]);
    }
    const first = outside({ [VESTE]: offer() });
    nightTick(target, first.tools);
    nightTick(target, first.tools);
    await settle();
    expect(first.read).toHaveLength(1);
    const again = outside({ [VESTE]: offer() });
    nightTick(target, again.tools);
    await settle();
    expect(again.read).toEqual([]);
    const tomorrow = outside({ [VESTE]: offer() }, {}, new Date("2027-01-06T03:00:00Z"));
    nightTick(target, tomorrow.tools);
    await settle();
    expect(tomorrow.read).toHaveLength(1);
  });

  it("une lecture de la base impossible : réessayée au battement suivant", async () => {
    const { db } = base([{}]);
    const from = db.db.from;
    let broken = true;
    const target = app({ ...db, db: { ...db.db, from: (table: string) => (broken && table === "wish_watches" ? (() => { throw new Error("coupure"); })() : from(table)) } } as typeof db);
    const world = outside({ [VESTE]: offer() });
    nightTick(target, world.tools);
    await settle();
    expect(world.read).toEqual([]);
    broken = false;
    nightTick(target, world.tools);
    await settle();
    expect(world.read).toHaveLength(1);
  });

  it("une alerte née la nuit attend 9 h : de 22 h à 9 h, seulement l'entretien de la file ; le jour, elle part, même si personne n'ouvre l'app", async () => {
    const { db, calls, answers, rows } = base([{}]);
    answers.claimed = [{ event_id: id(), user_id: ALICE, wishlist_item_id: rows[0]!.wish, kind: "price_drop", locale: "fr" }];
    const target = app(db);
    const claims = () => calls.filter((call) => call.fn === "wish_alerts_claim").map((call) => call.args.p_limit);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const time of ["2027-01-04T21:00:00Z", "2027-01-05T03:00:00Z", "2027-01-05T07:59:00Z"]) {
      vi.setSystemTime(new Date(time));
      await flushWishAlerts(target);
    }
    expect(claims()).toEqual([0, 0, 0]);
    expect(push.sent).toEqual([]);
    vi.setSystemTime(new Date("2027-01-05T08:00:00Z"));
    nightTick(target, outside({}, {}, new Date("2027-01-05T08:00:00Z")).tools);
    await waitForWishAlertsFlush();
    expect(claims()).toEqual([0, 0, 0, 50]);
    expect(push.sent).toHaveLength(1);
  });

  it("interrupteur éteint : aucune horloge, et les alertes partent à toute heure comme avant", async () => {
    switches.night = false;
    const { db, calls } = base([{}]);
    const target = app(db);
    expect(startNightPrices(target)).toBe(false);
    expect(alertsWaitForMorning(NIGHT)).toBe(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NIGHT);
    await flushWishAlerts(target);
    expect(calls.filter((call) => call.fn === "wish_alerts_claim").map((call) => call.args.p_limit)).toEqual([50]);
    switches.night = true;
    expect(startNightPrices(target)).toBe(true);
    expect(startNightPrices(target)).toBe(false);
  });

  it("démarrée par server.ts, éteinte par défaut, jamais réglable par les outils", async () => {
    const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(source("../src/server.ts")).toMatch(/\.listen\([\s\S]*?startNightPrices\(fastify\);/);
    expect(source("../src/env.ts")).toMatch(/NIGHT_PRICE_CHECK_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value === "true"\)/);
    const { assertEditableVariable } = await import("../scripts/lib/render-guard.js");
    for (const service of ["spotto-api", "site"] as const) for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "NIGHT_PRICE_CHECK_ENABLED", value)).toThrow(/refusée/);
  });
});
