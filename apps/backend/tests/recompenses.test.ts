import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Récompenses (affiliation, 30 décembre 2026, migration 0063), sans base ni
// réseau : la référence du mois dans les liens, les achats relus chez Awin, un
// bonus par commande, et la preuve que sans 0063 rien ne change.
const { switches } = vi.hoisted(() => ({ switches: { on: true, rewards: true, publisher: "424242" as string | undefined, token: "cle-inventee" as string | undefined } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  const values: Record<string, () => unknown> = { AFFILIATE_ENABLED: () => switches.on, PURCHASE_REWARDS_ENABLED: () => switches.rewards, AWIN_PUBLISHER_ID: () => switches.publisher, AWIN_API_TOKEN: () => switches.token };
  return { env: new Proxy(original.env, { get: (target, key) => (values[String(key)] ? values[String(key)]!() : target[key as keyof typeof target]) }) };
});

import { CONSENT_VERSIONS } from "@monapp/shared-types";
import { refreshAwin, resetAwin, startAwin } from "../src/lib/affiliation/awin.js";
import { AWIN_CALL_GAP_MS } from "../src/lib/affiliation/awinApi.js";
import { AWIN_SALES_MS, readAwinSale, readAwinSales, refreshAwinSales } from "../src/lib/affiliation/awinSales.js";
import { forgetAffiliateChoice } from "../src/lib/affiliation/consent.js";
import { clickReference, resetProgrammes } from "../src/lib/affiliation/programmes.js";
import { addAffiliateLinksToReplies } from "../src/lib/affiliation/replyLinks.js";
import { REWARD_REF, giveBonuses, resetRewards, rewardReference } from "../src/lib/affiliation/rewards.js";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import affiliationRoutes from "../src/routes/affiliation.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

const SRC = join(__dirname, "../src");
const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const PAGE = "https://www.maison-riviere.example/vestes/nuage-07";
const OTHER_PAGE = "https://www.maison-riviere.example/sacs/12";
const REF_A = "a".repeat(32);
const REF_B = "b".repeat(32);
const HOUR = 60 * 60_000;
const NOW = Date.parse("2026-12-30T11:00:00.000Z");
const account = { publisherId: "424242", token: "cle-inventee" };

/** Une base avec (ou sans) 0063 : la sonde, et un bonus par commande comme grant_purchase_bonus. */
function base(options: FakeDbOptions & { without0063?: boolean; failGrant?: (order: unknown) => boolean } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const reads: string[] = [];
  const lines: { level: string; values: unknown }[] = [];
  const db = fakeSupabase({
    ...options,
    failRead: (table, columns) => {
      reads.push(table);
      return options.failRead?.(table, columns) ?? null;
    },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (options.without0063) return { data: null, error: { code: "PGRST202", message: "absente" } };
      if (fn === "member_formulas_version") return { data: 1, error: null };
      if (fn !== "grant_purchase_bonus" || options.failGrant?.(args.p_order_ref)) return { data: null, error: { code: "XX000", message: `panne pour ${String(args.p_user_id)}` } };
      const bonuses = db.table("purchase_bonuses");
      const granted = !bonuses.some((row) => row.network === args.p_network && row.order_ref === args.p_order_ref);
      if (granted) bonuses.push({ user_id: args.p_user_id, network: args.p_network, order_ref: args.p_order_ref });
      return { data: [{ granted, searches: 100, photos: 5 }], error: null };
    },
  });
  const log = { info: (...values: unknown[]) => void lines.push({ level: "info", values }), warn: (...values: unknown[]) => void lines.push({ level: "warn", values }) };
  const server = { supabaseAdmin: db.db, log } as unknown as Pick<FastifyInstance, "supabaseAdmin" | "log">;
  const grants = () => calls.filter((call) => call.fn === "grant_purchase_bonus").map((call) => call.args);
  return { ...db, server, calls, grants, reads, lines };
}

beforeEach(() => {
  Object.assign(switches, { on: true, rewards: true, publisher: "424242", token: "cle-inventee" });
  resetProgrammes([{ boutique: "Maison Rivière", adresses: ["maison-riviere.example"], reseau: "awin", lien: "https://www.awin1.com/cread.php?awinmid=77&awinaffid=424242&clickref={ref}&cons=1&ued={page}" }]);
  resetFormulasProbe();
  resetRewards();
  for (const member of [ALICE, BOB]) forgetAffiliateChoice(member);
});
afterEach(async () => {
  await resetAwin();
  resetProgrammes();
  resetFormulasProbe();
});

describe("la référence du mois", () => {
  it("32 caractères au hasard, une par membre, gardée en base avec le mois et en mémoire", async () => {
    const { server, table, reads } = base();
    const alice = await rewardReference(server, ALICE, NOW);
    const bob = await rewardReference(server, BOB, NOW);
    expect(alice).toMatch(REWARD_REF);
    expect(bob).toMatch(REWARD_REF);
    expect(alice).not.toBe(bob);
    expect(table("reward_refs")).toEqual([
      { ref: alice, user_id: ALICE, month: "2026-12" },
      { ref: bob, user_id: BOB, month: "2026-12" },
    ]);
    const before = reads.length;
    expect(await rewardReference(server, ALICE, NOW + 1)).toBe(alice);
    expect(reads).toHaveLength(before);
    // Après un redémarrage : la même, relue.
    resetRewards();
    expect(await rewardReference(server, ALICE, NOW)).toBe(alice);
    expect(table("reward_refs")).toHaveLength(2);
  });

  it("une nouvelle chaque mois, à minuit heure de Paris", async () => {
    const { server, table } = base();
    const december = await rewardReference(server, ALICE, Date.parse("2026-12-31T22:59:59Z"));
    const january = await rewardReference(server, ALICE, Date.parse("2026-12-31T23:00:00Z"));
    expect(january).not.toBe(december);
    expect(table("reward_refs").map((row) => row.month)).toEqual(["2026-12", "2027-01"]);
  });

  it("plusieurs réponses en même temps : une seule création", async () => {
    const { server, table } = base();
    const refs = await Promise.all(Array.from({ length: 5 }, () => rewardReference(server, ALICE, NOW)));
    expect(new Set(refs).size).toBe(1);
    expect(table("reward_refs")).toHaveLength(1);
  });

  it("créée au même instant par un autre serveur : c'est la sienne qui compte", async () => {
    const db = base({
      failWrite: (name) => {
        if (name !== "reward_refs") return null;
        db.table("reward_refs").push({ ref: REF_B, user_id: ALICE, month: "2026-12" });
        return { code: "23505", message: "doublon" };
      },
    });
    expect(await rewardReference(db.server, ALICE, NOW)).toBe(REF_B);
  });

  it("sans 0063 : aucune, et la table n'est pas demandée ; base en panne : aucune, puis un nouvel essai ; le journal ne dit jamais de qui", async () => {
    const without = base({ without0063: true });
    expect(await rewardReference(without.server, ALICE, NOW)).toBeNull();
    expect(without.reads).toEqual([]);
    resetFormulasProbe();
    let broken = true;
    const down = base({ failRead: (table) => (broken && table === "reward_refs" ? { code: "57014", message: `panne pour ${ALICE}` } : null) });
    expect(await rewardReference(down.server, ALICE, NOW)).toBeNull();
    expect(down.lines).toHaveLength(1);
    expect(JSON.stringify(down.lines)).toContain("57014");
    expect(JSON.stringify(down.lines)).not.toContain(ALICE);
    broken = false;
    expect(await rewardReference(down.server, ALICE, NOW)).toMatch(REWARD_REF);
    const refused = base({ failWrite: () => ({ code: "23503", message: "compte supprimé" }) });
    expect(await rewardReference(refused.server, BOB, NOW)).toBeNull();
  });
});

describe("la référence dans les liens", () => {
  const consent = (user: string, granted = true): Row => ({
    user_id: user,
    type: "affiliate_links",
    granted_at: granted ? "2026-12-30T10:00:00Z" : null,
    revoked_at: null,
    document_version: CONSENT_VERSIONS.affiliate_links,
    created_at: "2026-12-30T10:00:00Z",
  });
  async function appWith(db: ReturnType<typeof base>) {
    const app = Fastify({ logger: false });
    app.decorateRequest("user", null);
    app.decorate("supabaseAdmin", db.db as never);
    app.decorate("requireAuth", (async () => {}) as never);
    app.decorate("rateLimit", (() => async () => {}) as never);
    app.addHook("onRequest", async (request) => {
      const id = request.headers["x-membre"];
      request.user = typeof id === "string" ? { id, email: null } : null;
    });
    addAffiliateLinksToReplies(app);
    // La même liste pour tous, comme une liste gardée en mémoire par le serveur.
    const shared = { pieces: [{ merchantUrl: PAGE, isAffiliate: false }, { merchantUrl: "https://autre.example/p", isAffiliate: false }, { merchantUrl: OTHER_PAGE, affiliateUrl: OTHER_PAGE }] };
    app.get("/pieces", async () => shared);
    app.get("/ailleurs", async () => ({ merchantUrl: "https://autre.example/p", isAffiliate: false }));
    await app.register(affiliationRoutes);
    const get = async (member: string | null, url = "/pieces") => (await app.inject({ url, headers: member ? { "x-membre": member } : {} })).json();
    return { app, get, shared };
  }
  const refOf = (link: string) => new URL(link).searchParams.get("clickref");

  it("les liens d'un membre portent SA référence, la même partout ; la page arrive entière, l'ordre et la liste commune ne changent pas", async () => {
    const db = base();
    db.table("consents").push(consent(ALICE), consent(BOB));
    const { get, shared } = await appWith(db);
    const before = structuredClone(shared);
    const alice = await get(ALICE);
    const stored = db.table("reward_refs")[0]!;
    expect(alice.pieces[0]).toMatchObject({ isAffiliate: true, directUrl: PAGE });
    expect([refOf(alice.pieces[0].merchantUrl), refOf(alice.pieces[2].affiliateUrl)]).toEqual([stored.ref, stored.ref]);
    expect(new URL(alice.pieces[0].merchantUrl).searchParams.get("ued")).toBe(PAGE);
    expect(alice.pieces[1]).toEqual(before.pieces[1]);
    expect(alice.pieces[2].merchantUrl).toBe(OTHER_PAGE);
    expect(JSON.stringify(alice)).not.toContain(ALICE);
    const bob = await get(BOB);
    expect(refOf(bob.pieces[0].merchantUrl)).not.toBe(stored.ref);
    expect(shared).toEqual(before);
    // La base ne reçoit aucun lien : la référence, et rien d'autre.
    expect([...db.tables.keys()].sort()).toEqual(["consents", "reward_refs"]);
  });

  it("une réponse suivante ne lit plus rien ; sans accord, sans compte ou sans boutique affiliée, aucune référence n'est créée", async () => {
    const db = base();
    db.table("consents").push(consent(ALICE), consent(BOB, false));
    const { get } = await appWith(db);
    await get(ALICE, "/ailleurs");
    expect((await get(BOB)).pieces[0]).toEqual({ merchantUrl: PAGE, isAffiliate: false });
    expect((await get(null)).pieces[0]).toEqual({ merchantUrl: PAGE, isAffiliate: false });
    expect(db.table("reward_refs")).toEqual([]);
    await get(ALICE);
    const reads = db.reads.length;
    const calls = db.calls.length;
    await get(ALICE);
    expect([db.reads.length, db.calls.length]).toEqual([reads, calls]);
    expect(db.table("reward_refs")).toHaveLength(1);
  });

  it("sans 0063, ou base en panne : l'empreinte de la page, comme avant", async () => {
    for (const options of [{ without0063: true }, { failRead: (table: string) => (table === "reward_refs" ? { code: "57014", message: "trop lent" } : null) }]) {
      resetFormulasProbe();
      forgetAffiliateChoice(ALICE);
      const db = base(options);
      db.table("consents").push(consent(ALICE));
      const { get } = await appWith(db);
      const reply = await get(ALICE);
      expect(refOf(reply.pieces[0].merchantUrl)).toBe(clickReference(PAGE));
      expect(refOf(reply.pieces[2].affiliateUrl)).toBe(clickReference(OTHER_PAGE));
      expect(db.table("reward_refs")).toEqual([]);
    }
  });

  it("le lien donné juste après l'accord porte la même référence ; une page sans programme n'en crée pas", async () => {
    const db = base();
    db.table("consents").push(consent(ALICE));
    const { app, get } = await appWith(db);
    const ask = async (url: string) => (await app.inject({ method: "POST", url: "/api/affiliation/link", headers: { "x-membre": ALICE }, payload: { url } })).json();
    expect(await ask("https://autre.example/p")).toEqual({ url: "https://autre.example/p", isAffiliate: false });
    expect(await ask("https://fr.vestiairecollective.com/p/1")).toMatchObject({ isAffiliate: false });
    expect(db.table("reward_refs")).toEqual([]);
    const given = await ask(PAGE);
    expect(given.isAffiliate).toBe(true);
    expect(refOf(given.url)).toBe(refOf((await get(ALICE)).pieces[0].merchantUrl));
  });
});

/** Un achat tel qu'Awin le décrit (champs de sa documentation ; commission et boutique présentes, jamais lues). */
const sale = (over: Row = {}): Row => ({
  id: 259630312,
  url: "https://boutique.example",
  advertiserId: 77,
  publisherId: 424242,
  commissionStatus: "pending",
  commissionAmount: { amount: 5.59, currency: "EUR" },
  saleAmount: { amount: 55.96, currency: "EUR" },
  clickRefs: { clickRef: REF_A },
  clickDate: "2026-12-29T12:18:00",
  transactionDate: "2026-12-30T09:04:00",
  orderRef: "CMD-1001",
  ...over,
});
/** Awin en mémoire : les achats par période, les programmes (aucun), et chaque adresse demandée. */
function web(answer: (period: "recent" | "older") => unknown) {
  const asked: URL[] = [];
  const fake = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    asked.push(url);
    if (!url.pathname.endsWith("/transactions/")) return new Response("[]");
    const body = answer(asDate(url, "endDate") - asDate(url, "startDate") > 4 * 24 * HOUR ? "older" : "recent");
    return typeof body === "number" ? new Response("{}", { status: body }) : new Response(JSON.stringify(body));
  }) as typeof fetch;
  const sales = () => asked.filter((url) => url.pathname.endsWith("/transactions/"));
  return { fetch: fake, asked, sales };
}
const asDate = (url: URL, name: string) => Date.parse(`${url.searchParams.get(name)}Z`);

describe("Awin : lire un achat signalé", () => {
  it("en attente ou accepté, avec notre référence : il compte ; refusé, effacé ou inconnu : non", () => {
    expect(readAwinSale(sale())).toMatchObject({ reference: REF_A, counted: true, numbered: true });
    expect(readAwinSale(sale({ commissionStatus: "Approved" }))?.counted).toBe(true);
    for (const commissionStatus of ["declined", "deleted", "", "autre"]) expect(readAwinSale(sale({ commissionStatus }))?.counted, commissionStatus).toBe(false);
  });

  it("la référence d'une page, celle d'un autre, ou aucune : pas une récompense", () => {
    for (const clickRefs of [{ clickRef: clickReference(PAGE) }, { clickRef: ALICE }, { clickRef: "" }, { clickRef: null }, {}, null, undefined]) expect(readAwinSale(sale({ clickRefs }))?.reference, JSON.stringify(clickRefs)).toBeNull();
    expect(readAwinSale(sale({ clickRefs: { clickRef: ` ${REF_A.toUpperCase()} ` } }))?.reference).toBe(REF_A);
  });

  it("un champ illisible : rien", () => {
    for (const over of [{ id: undefined }, { id: 0 }, { id: "abc" }, { advertiserId: null }, { commissionStatus: 1 }, { clickRefs: "texte" }, { clickRefs: { clickRef: 12 } }, { orderRef: { ref: "x" } }, { transactionDate: 1 }])
      expect(readAwinSale(sale(over)), JSON.stringify(over)).toBeNull();
    for (const row of [null, "texte", [], 4]) expect(readAwinSale(row)).toBeNull();
  });

  it("une commande : ses lignes ont la même empreinte ; une autre commande, une autre boutique, un autre membre : une autre", () => {
    const order = (over: Row = {}) => readAwinSale(sale(over))!.order;
    expect(order({ id: 2, transactionDate: "2026-12-30T09:07:00", commissionStatus: "approved", saleAmount: { amount: 1, currency: "EUR" } })).toBe(order());
    expect(order({ orderRef: 1001 })).toBe(order({ orderRef: "1001" }));
    expect(new Set([order(), order({ orderRef: "CMD-1002" }), order({ advertiserId: 78 }), order({ clickRefs: { clickRef: REF_B } })]).size).toBe(4);
    // Sans numéro de commande : la minute ; sans elle, le numéro de l'achat.
    const unnumbered = { orderRef: null, transactionDate: "2026-12-30T09:04:10" };
    expect(readAwinSale(sale(unnumbered))?.numbered).toBe(false);
    expect(order({ ...unnumbered, id: 2, transactionDate: "2026-12-30T09:04:55" })).toBe(order(unnumbered));
    expect(order({ ...unnumbered, transactionDate: "2026-12-30T09:05:00" })).not.toBe(order(unnumbered));
    expect(order({ orderRef: " ", transactionDate: null })).not.toBe(order({ id: 2, orderRef: " ", transactionDate: null }));
    // Rien de lisible : ni la commande, ni la boutique, ni la référence du membre.
    expect(order()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("la demande : deux périodes qui se suivent, 31 jours en tout, dates sans fuseau et fuseau à part", async () => {
    const awin = web(() => []);
    const tools = { fetch: awin.fetch, wait: async () => {}, now: () => NOW };
    await readAwinSales(account, "recent", tools);
    await readAwinSales(account, "older", tools);
    expect(awin.asked[0]!.href).toBe("https://api.awin.com/publishers/424242/transactions/?startDate=2026-12-27T11%3A00%3A00&endDate=2026-12-30T11%3A00%3A00&timezone=UTC&dateType=transaction");
    expect(asDate(awin.asked[1]!, "endDate")).toBe(asDate(awin.asked[0]!, "startDate"));
    expect(NOW - asDate(awin.asked[1]!, "startDate")).toBe(31 * 24 * HOUR);
  });
});

describe("un bonus par commande", () => {
  const withRefs = (options: Parameters<typeof base>[0] = {}) => {
    const db = base(options);
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" }, { ref: REF_B, user_id: BOB, month: "2026-11" });
    return db;
  };
  const tools = (awin: ReturnType<typeof web>, now: () => number = () => NOW) => ({ fetch: awin.fetch, wait: async () => {}, now });

  it("les achats comptés donnent un bonus au bon membre : le réseau et l'empreinte de la commande, rien d'autre", async () => {
    const db = withRefs();
    const rows = [
      sale(),
      sale({ id: 2 }), // une autre ligne de la même commande
      sale({ id: 3, orderRef: "CMD-2", commissionStatus: "approved", clickRefs: { clickRef: REF_B } }),
      sale({ id: 4, orderRef: "CMD-3", commissionStatus: "declined" }),
      sale({ id: 5, orderRef: "CMD-4", clickRefs: { clickRef: "c".repeat(32) } }), // compte supprimé
      sale({ id: 6, orderRef: "CMD-5", clickRefs: { clickRef: clickReference(PAGE) } }),
      { illisible: true },
    ];
    await refreshAwinSales(db.server, account, tools(web((period) => (period === "recent" ? rows : []))));
    // p_subscriptions : le même interrupteur que partout ailleurs (coupé ici) ;
    // sans lui, un abonné récompensé l'était comme un compte gratuit.
    expect(db.grants()).toEqual([
      { p_user_id: ALICE, p_network: "awin", p_order_ref: readAwinSale(rows[0])!.order, p_subscriptions: false },
      { p_user_id: BOB, p_network: "awin", p_order_ref: readAwinSale(rows[2])!.order, p_subscriptions: false },
    ]);
    expect(db.lines[0]).toEqual({ level: "info", values: [{ period: "recent", read: 7, unclear: 1, orders: 3, given: 2, already: 0, unknown: 1, failed: 0 }, "Achats Awin relus"] });
    const journal = JSON.stringify(db.lines);
    for (const secret of [ALICE, BOB, REF_A, REF_B, "CMD-", "boutique", "55.96", "cle-inventee"]) expect(journal, secret).not.toContain(secret);
  });

  it("relu toutes les heures, le même achat ne donne rien de plus ; refusé ensuite, le bonus reste", async () => {
    const db = withRefs();
    let status = "pending";
    let now = NOW;
    const awin = web(() => [sale({ commissionStatus: status })]);
    await refreshAwinSales(db.server, account, tools(awin, () => now));
    now += HOUR;
    await refreshAwinSales(db.server, account, tools(awin, () => now));
    status = "declined";
    now += HOUR;
    await refreshAwinSales(db.server, account, tools(awin, () => now));
    expect(db.grants()).toHaveLength(1);
    expect(db.table("purchase_bonuses")).toHaveLength(1);
  });

  it("deux serveurs au même instant : la base ne donne qu'une fois ; le même numéro chez un autre réseau est une autre commande", async () => {
    const order = readAwinSale(sale())!.order;
    // L'autre serveur donne le bonus juste après notre lecture des bonus déjà donnés.
    const race = withRefs({
      failRead: (table) => {
        if (table === "reward_refs") race.table("purchase_bonuses").push({ user_id: ALICE, network: "awin", order_ref: order });
        return null;
      },
    });
    expect(await giveBonuses(race.server, "awin", new Map([[order, REF_A]]))).toEqual({ given: 0, already: 1, unknown: 0, failed: 0 });
    const other = withRefs();
    other.table("purchase_bonuses").push({ user_id: ALICE, network: "autre", order_ref: order });
    expect(await giveBonuses(other.server, "awin", new Map([[order, REF_A]]))).toEqual({ given: 1, already: 0, unknown: 0, failed: 0 });
  });

  it("un bonus refusé par la base n'empêche pas les autres, et sera redemandé", async () => {
    const first = readAwinSale(sale())!.order;
    let broken = true;
    const db = withRefs({ failGrant: (order) => broken && order === first });
    const awin = web((period) => (period === "recent" ? [sale(), sale({ id: 9, orderRef: "CMD-9" })] : []));
    await refreshAwinSales(db.server, account, tools(awin));
    expect(db.table("purchase_bonuses")).toHaveLength(1);
    expect(db.lines[0]!.values).toMatchObject([{ given: 1, failed: 1 }, {}]);
    broken = false;
    await refreshAwinSales(db.server, account, tools(awin));
    expect(db.table("purchase_bonuses")).toHaveLength(2);
    expect(JSON.stringify(db.lines)).not.toContain(ALICE);
  });

  it("plus de cent commandes : lues par paquets, aucune oubliée", async () => {
    const db = withRefs();
    const orders = new Map(Array.from({ length: 230 }, (_, index) => [`commande-${index}`, index % 2 ? REF_A : REF_B] as const));
    expect(await giveBonuses(db.server, "awin", orders)).toEqual({ given: 230, already: 0, unknown: 0, failed: 0 });
    expect(await giveBonuses(db.server, "awin", orders)).toEqual({ given: 0, already: 230, unknown: 0, failed: 0 });
  });
});

describe("quand Awin est lu", () => {
  const tools = (awin: ReturnType<typeof web>, now: () => number = () => NOW) => ({ fetch: awin.fetch, wait: async () => {}, now });

  it("les 3 derniers jours à chaque passage, les jours d'avant une fois par jour", async () => {
    const db = base();
    const awin = web(() => []);
    let now = NOW;
    const passes = [];
    for (let pass = 0; pass <= 24 * 6; pass += 1) {
      const before = awin.sales().length;
      await refreshAwinSales(db.server, account, tools(awin, () => now));
      passes.push(awin.sales().length - before);
      now += AWIN_SALES_MS;
    }
    // Toutes les 10 minutes depuis le 30 décembre 2026 : la pièce achetée s'ajoute vite.
    expect(AWIN_SALES_MS).toBe(HOUR / 6);
    expect(passes).toEqual([2, ...Array(143).fill(1), 2]);
  });

  // Consigne du fondateur du 30 décembre 2026 (après relecture juridique) : un interrupteur à part, éteint par défaut.
  it("récompense éteinte : les achats sont relus, aucun bonus n'est donné ni même cherché", async () => {
    const db = base();
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" });
    const awin = web(() => [sale()]);
    switches.rewards = false;
    await refreshAwinSales(db.server, account, tools(awin));
    expect(awin.sales()).not.toHaveLength(0);
    expect(db.grants()).toEqual([]);
    expect(db.reads).not.toContain("purchase_bonuses");
    switches.rewards = true;
    await refreshAwinSales(db.server, account, tools(awin));
    expect(db.grants()).toHaveLength(1);
  });

  it("l'interrupteur : seule la valeur exacte « true » allume, et aucun outil ne peut le changer", () => {
    expect(readFileSync(join(SRC, "env.ts"), "utf8")).toMatch(/PURCHASE_REWARDS_ENABLED: z\s+\.string\(\)\s+\.optional\(\)\s+\.transform\(\(value\) => value === "true"\)/);
    expect(readFileSync(join(SRC, "../scripts/lib/render-guard.ts"), "utf8")).not.toContain("PURCHASE_REWARDS_ENABLED");
  });

  it("sans 0063 : rien n'est demandé à Awin ni donné", async () => {
    const db = base({ without0063: true });
    const awin = web(() => [sale()]);
    await refreshAwinSales(db.server, account, tools(awin));
    expect(awin.asked).toEqual([]);
    expect(db.grants()).toEqual([]);
    expect(db.reads).toEqual([]);
  });

  it("Awin en panne, réponse illisible ou base muette : un avertissement, aucun bonus, et le passage suivant reprend", async () => {
    let answer: unknown = 503;
    let muted = false;
    const db = base({ failRead: (table) => (muted && table === "purchase_bonuses" ? { code: "57014", message: "trop lent" } : null) });
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" });
    const awin = web(() => answer);
    const pass = () => refreshAwinSales(db.server, account, tools(awin));
    await pass();
    expect(db.lines.at(-1)).toMatchObject({ level: "warn", values: [{ status: 503 }, "Récompenses : achats Awin non relus, nouvel essai dans 10 minutes"] });
    answer = { error: "autre forme" };
    await pass();
    answer = [sale()];
    muted = true;
    await pass();
    expect(db.lines.map((line) => line.level)).toEqual(["warn", "warn", "warn"]);
    expect(db.grants()).toEqual([]);
    muted = false;
    await pass();
    expect(db.grants()).toHaveLength(1);
    expect(JSON.stringify(db.lines)).not.toContain("cle-inventee");
  });

  it("les jours d'avant illisibles : les 3 derniers jours sont déjà récompensés, et la période est redemandée à l'heure suivante", async () => {
    const db = base();
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" });
    const awin = web((period) => (period === "recent" ? [sale()] : 500));
    await refreshAwinSales(db.server, account, tools(awin));
    expect(db.grants()).toHaveLength(1);
    await refreshAwinSales(db.server, account, tools(awin, () => NOW + HOUR));
    expect(awin.sales()).toHaveLength(4);
  });

  it("programmes et achats passent dans la même file : jamais deux appels à moins de 3,5 secondes", async () => {
    let clock = NOW;
    const starts: number[] = [];
    const fake = (async (input: string | URL | Request) => {
      starts.push(clock);
      const url = String(input);
      if (url.includes("programmes?")) return new Response(JSON.stringify([1, 2, 3].map((id) => ({ id, name: `B${id}`, displayUrl: `https://b${id}.test` }))));
      return new Response(url.includes("programmedetails") ? JSON.stringify({ deeplinkEnabled: true }) : "[]");
    }) as typeof fetch;
    const shared = { fetch: fake, wait: async (ms: number) => void (clock += ms), now: () => clock };
    const db = base();
    await Promise.all([refreshAwin(db.server, account, shared), refreshAwinSales(db.server, account, shared)]);
    expect(starts).toHaveLength(6);
    starts.slice(1).forEach((start, index) => expect(start - starts[index]!).toBeGreaterThanOrEqual(AWIN_CALL_GAP_MS));
  });

  it("le démarrage lit les achats aussitôt ; interrupteur éteint ou compte absent : ni Awin ni la base", async () => {
    const db = base();
    const awin = web(() => []);
    switches.on = false;
    expect(startAwin(db.server, tools(awin))).toBe(false);
    Object.assign(switches, { on: true, token: undefined });
    expect(startAwin(db.server, tools(awin))).toBe(false);
    expect([awin.asked, db.calls, db.reads]).toEqual([[], [], []]);
    switches.token = "cle-inventee";
    expect(startAwin(db.server, tools(awin))).toBe(true);
    await vi.waitFor(() => expect(awin.sales()).toHaveLength(2));
  });
});

describe("ce qui ne doit jamais arriver", () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((file) => file.endsWith(".ts")).map((file) => file.split("\\").join("/"));
  const using = (pattern: RegExp) => files.filter((file) => pattern.test(readFileSync(join(SRC, file), "utf8"))).sort();

  it("la référence ne va que dans la réponse au membre : aucune recherche, aucun classement, aucun cache ne la connaît", () => {
    expect(using(/rewardReference\(/)).toEqual(["lib/affiliation/replyLinks.ts", "lib/affiliation/rewards.ts", "routes/affiliation.ts"]);
    expect(using(/"grant_purchase_bonus"/)).toEqual(["lib/affiliation/rewards.ts"]);
    expect(using(/from\("reward_refs"\)\s*\.(?:insert|upsert|update)/)).toEqual(["lib/affiliation/rewards.ts"]);
  });

  // Depuis le 30 décembre 2026 (l'achat s'ajoute tout seul), le montant est lu pour le comparer au prix de la pièce, puis
  // oublié : tests/achatsSignales.test.ts vérifie qu'il ne va ni en base ni au journal.
  it("jamais la commission ni la boutique : ces champs ne sont pas même lus", () => {
    const code = readFileSync(join(SRC, "lib/affiliation/awinSales.ts"), "utf8");
    expect(code).not.toMatch(/commissionAmount|siteName|advertiserName/);
  });

  it("le script de contrôle ne montre que des nombres pour les achats", () => {
    const script = readFileSync(join(SRC, "../scripts/verifier-affiliation.ts"), "utf8");
    const lines = script.slice(script.indexOf("function salesLines"), script.indexOf("async function main"));
    expect(lines).toContain("avec une référence de récompense");
    for (const shown of lines.matchAll(/\$\{([^}]+)\}/g)) expect(shown[1], shown[1]).toMatch(/\.(?:length|size)$/);
  });
});
