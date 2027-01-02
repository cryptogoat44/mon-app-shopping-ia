import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// L'achat qui s'ajoute tout seul (30 décembre 2026, migration 0068), sans base
// ni réseau : la référence de la pièce dans le lien, l'achat signalé comparé à
// la pièce, et la route de l'app. Les fonctions de la base, elles, passent sur
// une vraie base d'essai : supabase/verifications/0068-essai.sql.
const { switches } = vi.hoisted(() => ({ switches: { on: true, push: false } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key === "AFFILIATE_ENABLED" || key === "PURCHASE_REWARDS_ENABLED" ? switches.on : key === "PUSH_ENABLED" ? switches.push : target[key as keyof typeof target]) }) };
});

import { CONSENT_VERSIONS, isPurchasesPushData, PURCHASES_PUSH_DATA } from "@monapp/shared-types";
import { awinLink } from "../src/lib/affiliation/awin.js";
import { acceptedOrders, lostOrders, ordersWithPiece, readAwinSale, refreshAwinSales, resetAwinSales } from "../src/lib/affiliation/awinSales.js";
import { resetAwinQueue } from "../src/lib/affiliation/awinApi.js";
import { forgetAffiliateChoice } from "../src/lib/affiliation/consent.js";
import { matchOfReference, pieceReference } from "../src/lib/affiliation/pieceReference.js";
import { resetProgrammes } from "../src/lib/affiliation/programmes.js";
import { PURCHASE_PUSH_TEXT } from "../src/lib/affiliation/purchaseNotice.js";
import { judgeSale, resetPurchasesProbe } from "../src/lib/affiliation/purchases.js";
import { addAffiliateLinksToReplies } from "../src/lib/affiliation/replyLinks.js";
import { resetRewards } from "../src/lib/affiliation/rewards.js";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { resetPushProbe } from "../src/lib/push.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";
import accountRoutes from "../src/routes/account.js";
import affiliationRoutes from "../src/routes/affiliation.js";
import reportedPurchasesRoutes from "../src/routes/reportedPurchases.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

const SRC = join(__dirname, "../src");
const ALICE = "a0000000-0000-4000-8000-000000000001";
const MATCH = "33333333-3333-4333-8333-333333333333";
const OTHER_MATCH = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";
const PURCHASE = "66666666-6666-4666-8666-666666666666";
const REF_A = "a".repeat(32);
const REF_B = "b".repeat(32);
const PAGE = "https://www.maison-riviere.example/escarpins/nuage-07";
const NOW = Date.parse("2026-12-30T11:00:00.000Z");
const account = { publisherId: "424242", token: "cle-inventee" };

function base(options: FakeDbOptions & { without0068?: boolean; without0071?: boolean; answer?: unknown; noted?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const lines: { level: string; values: unknown }[] = [];
  const db = fakeSupabase({
    ...options,
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === "member_formulas_version") return { data: 1, error: null };
      if (fn === "reported_purchases_version") return options.without0068 ? { data: null, error: { code: "PGRST202", message: "absente" } } : { data: options.without0071 ? 1 : 2, error: null };
      if (fn === "grant_purchase_bonus") return { data: [{ granted: true, searches: 100, photos: 5 }], error: null };
      if (fn === "purchase_report") {
        db.table("reported_purchases").push({ network: args.p_network, order_ref: args.p_order_ref });
        return { data: options.noted ?? (args.p_sure ? "ready" : "to_confirm"), error: null };
      }
      if (fn === "wish_alerts_version") return { data: 1, error: null };
      if (fn === "purchase_withdraw" || fn === "purchase_accept") return { data: (args.p_order_refs as string[]).length, error: null };
      if (fn === "purchase_answer") return { data: options.answer ?? (args.p_yes ? [{ vault_item_id: ITEM, already: false }] : []), error: null };
      return { data: null, error: { code: "PGRST202", message: "absente" } };
    },
  });
  const log = { info: (...values: unknown[]) => void lines.push({ level: "info", values }), warn: (...values: unknown[]) => void lines.push({ level: "warn", values }) };
  const server = { supabaseAdmin: db.db, log } as unknown as Pick<FastifyInstance, "supabaseAdmin" | "log">;
  const called = (fn: string) => calls.filter((call) => call.fn === fn).map((call) => call.args);
  return { ...db, server, calls, called, lines };
}

const sale = (over: Row = {}): Row => ({
  id: 1,
  advertiserId: 77,
  commissionStatus: "pending",
  saleAmount: { amount: 100, currency: "EUR" },
  clickRefs: { clickRef: REF_A, clickRef2: pieceReference(MATCH, REF_A) },
  transactionDate: "2026-12-30T09:04:00",
  orderRef: "CMD-1001",
  ...over,
});
const orderOf = (row: Row) => readAwinSale(row)!.order;

beforeEach(() => {
  switches.on = true;
  switches.push = false;
  resetProgrammes([{ boutique: "Maison Rivière", adresses: ["maison-riviere.example"], reseau: "awin", lien: "https://www.awin1.com/cread.php?awinmid=77&awinaffid=424242&clickref={ref}&clickref2={piece}&cons=1&ued={page}" }]);
  resetFormulasProbe();
  resetPurchasesProbe();
  resetRewards();
  forgetAffiliateChoice(ALICE);
});
afterEach(async () => {
  await resetAwinSales();
  await resetAwinQueue();
  resetProgrammes();
  resetFormulasProbe();
  resetPurchasesProbe();
});

describe("la référence de la pièce", () => {
  it("rend la proposition avec la référence du membre ; différente pour chaque membre et chaque mois, sans rien montrer", () => {
    const piece = pieceReference(MATCH, REF_A)!;
    expect(piece).toMatch(/^[a-f0-9]{32}$/);
    expect(matchOfReference(piece, REF_A)).toBe(MATCH);
    expect(pieceReference(MATCH.toUpperCase(), REF_A)).toBe(piece);
    expect(pieceReference(MATCH, REF_B)).not.toBe(piece);
    expect(pieceReference(OTHER_MATCH, REF_A)).not.toBe(piece);
    expect(piece).not.toContain("3333");
  });

  it("refusé : une référence d'une autre forme ; avec celle d'un autre membre, une proposition que personne n'a", () => {
    for (const wrong of ["", "abc", MATCH, "z".repeat(32)]) expect(matchOfReference(wrong, REF_A), wrong).toBeNull();
    expect(pieceReference("pas-un-numero", REF_A)).toBeNull();
    expect(matchOfReference(pieceReference(MATCH, REF_A)!, REF_B)).not.toBe(MATCH);
  });

  it("le lien d'Awin : la deuxième référence seulement quand la pièce est connue", () => {
    expect(new URL(awinLink(77, "424242", PAGE, REF_A, REF_B)).searchParams.get("clickref2")).toBe(REF_B);
    expect(awinLink(77, "424242", PAGE, REF_A)).not.toContain("clickref2");
  });
});

describe("les liens d'une réponse", () => {
  async function appWith(db: ReturnType<typeof base>, reply: unknown) {
    const app = Fastify({ logger: false });
    app.decorateRequest("user", null);
    app.decorate("supabaseAdmin", db.db as never);
    app.decorate("requireAuth", (async () => {}) as never);
    app.decorate("rateLimit", (() => async () => {}) as never);
    app.addHook("onRequest", async (request) => void (request.user = { id: ALICE, email: null }));
    addAffiliateLinksToReplies(app);
    app.get("/reponse", async () => reply);
    await app.register(affiliationRoutes);
    db.table("consents").push({ user_id: ALICE, type: "affiliate_links", granted_at: "2026-12-30T10:00:00Z", revoked_at: null, document_version: CONSENT_VERSIONS.affiliate_links, created_at: "2026-12-30T10:00:00Z" });
    return app;
  }
  const matchIn = (link: string) => {
    const query = new URL(link).searchParams;
    return matchOfReference(query.get("clickref2") ?? "", query.get("clickref") ?? "");
  };

  it("Résultat (son propre numéro), Envies et Mes achats (productMatchId) : chaque lien dit SA pièce ; sans proposition, aucune", async () => {
    const db = base();
    const app = await appWith(db, {
      matches: [{ id: MATCH, merchantUrl: PAGE, affiliateUrl: PAGE }],
      wish: { id: ITEM, productMatchId: OTHER_MATCH, merchantUrl: PAGE, affiliateUrl: null },
      byHand: { id: ITEM, productMatchId: null, merchantUrl: PAGE, affiliateUrl: null },
      post: { id: ITEM, merchantUrl: PAGE, isAffiliate: false },
    });
    const reply = (await app.inject({ url: "/reponse" })).json();
    expect(matchIn(reply.matches[0].affiliateUrl)).toBe(MATCH);
    expect(matchIn(reply.wish.affiliateUrl)).toBe(OTHER_MATCH);
    expect(new URL(reply.byHand.affiliateUrl).searchParams.get("clickref2")).toBe("");
    expect(new URL(reply.post.merchantUrl).searchParams.get("clickref2")).toBe("");
    // Le numéro de la proposition n'est jamais lisible dans un lien.
    expect(reply.matches[0].affiliateUrl).not.toContain(MATCH.replaceAll("-", ""));
  });

  it("juste après l'accord : la pièce que dit l'app ; une app plus ancienne ne la dit pas, le lien part quand même", async () => {
    const app = await appWith(base(), {});
    const ask = async (payload: object) => (await app.inject({ method: "POST", url: "/api/affiliation/link", payload })).json();
    expect(matchIn((await ask({ url: PAGE, matchId: MATCH })).url)).toBe(MATCH);
    expect(await ask({ url: PAGE })).toMatchObject({ isAffiliate: true });
  });

  it("sans la migration 0068 : aucune référence de pièce ne part chez le réseau", async () => {
    const app = await appWith(base({ without0068: true }), { matches: [{ id: MATCH, merchantUrl: PAGE, affiliateUrl: PAGE }] });
    const link = new URL((await app.inject({ url: "/reponse" })).json().matches[0].affiliateUrl);
    expect(link.searchParams.get("clickref")).toMatch(/^[a-f0-9]{32}$/);
    expect(link.searchParams.get("clickref2")).toBe("");
  });
});

describe("est-ce bien cette pièce ?", () => {
  it.each([
    ["le prix exact", 100, 100, { sure: true, proves: true }],
    ["hors taxes", 100, 83.33, { sure: true, proves: true }],
    ["hors taxes et remise de 25 %", 100, 62.5, { sure: true, proves: true }],
    ["la livraison en plus", 60, 66.9, { sure: true, proves: true }],
    ["un panier plus cher : à demander", 100, 240, { sure: false, proves: true }],
    ["autre chose, bien moins cher : à demander, jamais « vérifié »", 100, 19.9, { sure: false, proves: false }],
    ["montant illisible", 100, null, { sure: false, proves: false }],
    ["prix inconnu", null, 100, { sure: false, proves: false }],
    ["montant nul ou négatif", 100, 0, { sure: false, proves: false }],
  ])("%s", (_name, price, amount, expected) => expect(judgeSale(price, "EUR", amount, "EUR")).toEqual(expected));

  it("une autre monnaie, ou aucune : à demander", () => {
    for (const currency of ["USD", null]) expect(judgeSale(100, "EUR", 100, currency)).toEqual({ sure: false, proves: false });
    expect(judgeSale(100, "eur", 100, "EUR").sure).toBe(true);
  });

  it("une commande en plusieurs lignes : les montants s'ajoutent ; un montant illisible ou deux monnaies : inconnu", () => {
    const amount = (...rows: Row[]) => ordersWithPiece(rows.map(readAwinSale)).map((order) => order.amount);
    expect(amount(sale(), sale({ id: 2, saleAmount: { amount: 40, currency: "EUR" } }))).toEqual([140]);
    expect(amount(sale(), sale({ id: 2, saleAmount: { amount: 40, currency: "USD" } }))).toEqual([null]);
    expect(amount(sale(), sale({ id: 2, saleAmount: "?" }), sale({ id: 3 }))).toEqual([null]);
    expect(amount(sale({ saleAmount: undefined }))).toEqual([null]);
    // Refusée, sans pièce, ou d'un autre lien : pas une pièce à ajouter.
    expect(amount(sale({ commissionStatus: "declined" }), sale({ clickRefs: { clickRef: REF_A } }), sale({ clickRefs: { clickRef2: REF_B } }))).toEqual([]);
  });

  it("retournée : seulement quand plus aucune ligne de la commande ne compte", () => {
    const lost = (...rows: Row[]) => lostOrders(rows.map(readAwinSale));
    expect(lost(sale({ commissionStatus: "declined" }))).toEqual([orderOf(sale())]);
    expect(lost(sale({ commissionStatus: "declined" }), sale({ id: 2 }))).toEqual([]);
    expect(lost(sale())).toEqual([]);
  });
});

describe("signalé, puis accepté", () => {
  const accepted = (...rows: Row[]) => acceptedOrders(rows.map(readAwinSale));
  it("acceptée : au moins une ligne l'est, et plus aucune n'attend ; une ligne refusée ne retient rien", () => {
    const yes = { commissionStatus: "Approved" };
    expect(accepted(sale(yes))).toEqual([orderOf(sale())]);
    expect(accepted(sale(yes), sale({ id: 2, commissionStatus: "declined" }))).toEqual([orderOf(sale())]);
    expect(accepted(sale(yes), sale({ id: 2 }))).toEqual([]);
    expect(accepted(sale(), sale({ orderRef: "CMD-2", commissionStatus: "declined" }))).toEqual([]);
    // Un statut inconnu ne vaut ni l'un ni l'autre.
    expect(accepted(sale({ commissionStatus: "validated" }))).toEqual([]);
  });
});

describe("un passage chez Awin", () => {
  /** Awin en mémoire : les achats (3 derniers jours), et les réponses des boutiques. */
  const web = (recent: Row[], validated: Row[] = []) => {
    const asked: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const query = new URL(String(input)).searchParams;
      const days = (Date.parse(`${query.get("endDate")}Z`) - Date.parse(`${query.get("startDate")}Z`)) / 86_400_000;
      asked.push(`${query.get("dateType")} ${days}`);
      return new Response(JSON.stringify(query.get("dateType") === "validation" ? validated : days > 3 ? [] : recent));
    }) as typeof globalThis.fetch;
    return { asked, tools: { fetch, wait: async () => {}, now: () => NOW } };
  };
  const ready = (options: Parameters<typeof base>[0] = {}) => {
    const db = base(options);
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" });
    db.table("product_matches").push({ id: MATCH, price_min: "120.00", currency: "EUR", merchant_url: PAGE });
    return db;
  };

  it("la pièce est retrouvée et notée une fois, pour le bon membre ; ni le montant ni la boutique ne vont en base ou au journal", async () => {
    const db = ready();
    const { tools } = web([sale(), sale({ id: 9, orderRef: "CMD-2", saleAmount: { amount: 512.34, currency: "EUR" } })]);
    await refreshAwinSales(db.server, account, tools);
    await refreshAwinSales(db.server, account, tools);
    expect(db.called("purchase_report")).toEqual([
      { p_user_id: ALICE, p_network: "awin", p_order_ref: orderOf(sale()), p_match_id: MATCH, p_sure: true, p_proves: true },
      { p_user_id: ALICE, p_network: "awin", p_order_ref: orderOf(sale({ orderRef: "CMD-2" })), p_match_id: MATCH, p_sure: false, p_proves: true },
    ]);
    const written = JSON.stringify([db.lines, db.calls]);
    for (const secret of ["512.34", "CMD-", "EUR"]) expect(written, secret).not.toContain(secret);
    for (const secret of [ALICE, MATCH, REF_A]) expect(JSON.stringify(db.lines), secret).not.toContain(secret);
  });

  it.each([
    ["une autre pièce de la même boutique : à demander", "https://fr.maison-riviere.example/bottes/pluie-3", 2, false],
    ["la même page, avec un suivi en plus : elle seule", `${PAGE}?utm_source=essai`, 2, true],
    ["une autre boutique : sans effet", "https://www.atelier-nord.example/veste", 2, true],
    ["il y a plus d'un mois : sans effet", "https://www.maison-riviere.example/bottes/pluie-3", 40, true],
  ])("le membre a aussi ouvert %s", async (_name, url, days, sure) => {
    const db = ready();
    db.table("affiliate_clicks").push({ user_id: ALICE, clicked_at: new Date(Date.now() - days * 86_400_000).toISOString(), affiliate_links: { product_matches: { merchant_url: url } } });
    await refreshAwinSales(db.server, account, web([sale()]).tools);
    expect(db.called("purchase_report")[0]).toMatchObject({ p_sure: sure, p_proves: true });
  });

  it("les pièces ouvertes ne se laissent pas lire : à demander, dans le doute", async () => {
    const db = ready({ failRead: (table) => (table === "affiliate_clicks" ? { code: "57014", message: "trop lent" } : null) });
    await refreshAwinSales(db.server, account, web([sale()]).tools);
    expect(db.called("purchase_report")[0]).toMatchObject({ p_sure: false, p_proves: true });
  });

  it("référence inventée, recherche effacée ou compte supprimé : rien, et le bonus des autres passe", async () => {
    const db = ready();
    const { tools } = web([
      sale({ clickRefs: { clickRef: REF_A, clickRef2: "c".repeat(32) } }),
      sale({ orderRef: "CMD-2", clickRefs: { clickRef: REF_B, clickRef2: pieceReference(MATCH, REF_B) } }),
      sale({ orderRef: "CMD-3", clickRefs: { clickRef: REF_A, clickRef2: pieceReference(OTHER_MATCH, REF_A) } }),
    ]);
    await refreshAwinSales(db.server, account, tools);
    expect(db.called("purchase_report")).toEqual([]);
    expect(db.called("grant_purchase_bonus")).toHaveLength(2);
  });

  it("refusée ou retournée, même longtemps après : relue une fois par jour d'après la réponse de la boutique", async () => {
    const db = ready();
    const old = sale({ orderRef: "CMD-OLD", commissionStatus: "declined", transactionDate: "2026-11-02T09:00:00" });
    const { tools, asked } = web([sale()], [old]);
    await refreshAwinSales(db.server, account, tools);
    // Les réponses des 31 derniers jours, en un seul appel : c'est le plus qu'Awin accepte (0071, consigne du 30 décembre 2026).
    expect(asked).toEqual(["transaction 3", "transaction 28", "validation 31"]);
    expect(db.called("purchase_withdraw")).toEqual([{ p_network: "awin", p_order_refs: [orderOf(old)] }]);
    expect(db.called("purchase_accept")).toEqual([]);
    await refreshAwinSales(db.server, account, tools);
    expect(asked).toHaveLength(4);
  });

  it("acceptée pour de bon, même des semaines après : la base l'apprend, sans noter de nouvel achat ; en attente, jamais", async () => {
    const db = ready();
    const old = sale({ orderRef: "CMD-OLD", commissionStatus: "approved", transactionDate: "2026-11-02T09:00:00" });
    await refreshAwinSales(db.server, account, web([sale(), sale({ orderRef: "CMD-2", commissionStatus: "approved" })], [old]).tools);
    expect(db.called("purchase_accept")).toEqual([
      { p_network: "awin", p_order_refs: [orderOf(sale({ orderRef: "CMD-2" }))] },
      { p_network: "awin", p_order_refs: [orderOf(old)] },
    ]);
    // Un achat ancien n'est jamais noté par sa seule réponse : il l'a été quand il a été signalé.
    expect(db.called("purchase_report").map((args) => args.p_order_ref)).toEqual([orderOf(sale()), orderOf(sale({ orderRef: "CMD-2" }))]);
  });

  it("avec 0068 mais sans 0071 : comme sans aucune des deux, un achat signalé ne passe jamais pour vérifié", async () => {
    const db = ready({ without0071: true });
    await refreshAwinSales(db.server, account, web([sale()]).tools);
    expect(db.called("purchase_report")).toEqual([]);
    expect(db.called("grant_purchase_bonus")).toHaveLength(1);
  });

  it("sans 0068 : les bonus comme avant, aucune pièce lue ni notée, aucune demande de plus à Awin", async () => {
    const db = ready({ without0068: true });
    const { tools, asked } = web([sale()]);
    await refreshAwinSales(db.server, account, tools);
    expect(asked).toEqual(["transaction 3", "transaction 28"]);
    expect(db.called("grant_purchase_bonus")).toHaveLength(1);
    expect(db.called("purchase_report")).toEqual([]);
  });

  it("base muette pour les pièces : le bonus est donné quand même, un avertissement, et le passage suivant reprend", async () => {
    let broken = true;
    const db = ready({ failRead: (table) => (broken && table === "reported_purchases" ? { code: "57014", message: `panne pour ${ALICE}` } : null) });
    const { tools } = web([sale()]);
    await refreshAwinSales(db.server, account, tools);
    expect(db.called("grant_purchase_bonus")).toHaveLength(1);
    expect(db.lines.some((line) => line.level === "warn")).toBe(true);
    expect(JSON.stringify(db.lines)).not.toContain(ALICE);
    broken = false;
    await refreshAwinSales(db.server, account, tools);
    expect(db.called("purchase_report")).toHaveLength(1);
  });
});

describe("« La boutique nous signale votre achat. »", () => {
  const SHOES = "ExponentPushToken[telephone-de-alice]";
  let sent: Record<string, unknown>[] = [];

  /** Un passage avec ces ventes ; `awin` répond aussi à la place d'Expo. */
  async function pass(options: Parameters<typeof base>[0] & { locale?: string | null; messages?: boolean; suspended?: boolean; sales?: Row[] } = {}, times = 1) {
    sent = [];
    vi.stubGlobal("fetch", async (input: unknown, init?: RequestInit) => {
      if (!String(input).startsWith("https://exp.host/")) throw new Error("Adresse inattendue dans un test");
      const messages = JSON.parse(String(init?.body)) as Record<string, unknown>[];
      sent.push(...messages);
      return Response.json({ data: messages.map(() => ({ status: "ok" })) });
    });
    resetPushProbe();
    resetWishAlertsProbe();
    const db = base(options);
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" });
    db.table("product_matches").push({ id: MATCH, price_min: "120.00", currency: "EUR", merchant_url: PAGE });
    db.table("profiles").push({ id: ALICE, locale: options.locale ?? "fr" });
    db.table("push_tokens").push({ token: SHOES, user_id: ALICE, notify_messages: options.messages ?? true, updated_at: "2026-12-30T10:00:00Z" });
    if (options.suspended) db.table("suspensions").push({ user_id: ALICE });
    const fetch = (async (input: string | URL | Request) => {
      const query = new URL(String(input)).searchParams;
      const recent = query.get("dateType") !== "validation" && Date.parse(`${query.get("endDate")}Z`) - Date.parse(`${query.get("startDate")}Z`) <= 3 * 86_400_000;
      return new Response(JSON.stringify(recent ? (options.sales ?? [sale()]) : []));
    }) as typeof globalThis.fetch;
    for (let turn = 0; turn < times; turn += 1) await refreshAwinSales(db.server, account, { fetch, wait: async () => {}, now: () => NOW });
    return db;
  }
  beforeEach(() => void (switches.push = true));
  afterEach(() => vi.unstubAllGlobals());

  it("une fois par achat, sans la pièce, la boutique ni le montant ; dans la langue du membre", async () => {
    await pass({}, 2);
    expect(sent).toEqual([{ to: SHOES, title: expect.any(String), body: PURCHASE_PUSH_TEXT.fr, data: { screen: "purchases" }, sound: "default" }]);
    expect(PURCHASE_PUSH_TEXT.fr).toBe("La boutique nous signale votre achat.");
    expect(isPurchasesPushData(PURCHASES_PUSH_DATA)).toBe(true);
    await pass({ locale: "en" });
    expect(sent.map((message) => message.body)).toEqual([PURCHASE_PUSH_TEXT.en]);
  });

  it("plusieurs achats au même passage : une seule notification ; dans le doute sur la pièce aussi", async () => {
    await pass({ sales: [sale(), sale({ id: 9, orderRef: "CMD-2", saleAmount: { amount: 512.34, currency: "EUR" } })] });
    expect(sent).toHaveLength(1);
    await pass({ sales: [sale({ saleAmount: { amount: 512.34, currency: "EUR" } })] });
    expect(sent).toHaveLength(1);
  });

  it.each([
    ["notifications coupées sur le serveur", () => void (switches.push = false), {}],
    ["cet appareil ne reçoit pas les notifications", () => {}, { messages: false }],
    ["compte suspendu", () => {}, { suspended: true }],
    ["pièce déjà dans Mes achats : rien n'attend", () => {}, { noted: "added" }],
    ["une commande sans la pièce", () => {}, { sales: [sale({ clickRefs: { clickRef: REF_A } })] }],
  ])("rien : %s", async (_name, arrange, options) => {
    arrange();
    await pass(options);
    expect(sent).toEqual([]);
  });

  it("Expo ou la base en panne : l'achat reste noté, le bonus donné, sans nouvel essai ; le journal ne dit pas qui", async () => {
    const db = await pass({ failRead: (table) => (table === "suspensions" ? { code: "57014", message: `panne pour ${ALICE}` } : null) });
    expect(sent).toEqual([]);
    expect(db.called("purchase_report")).toHaveLength(1);
    expect(db.called("grant_purchase_bonus")).toHaveLength(1);
    expect(db.lines.some((line) => line.level === "warn")).toBe(true);
    for (const secret of [ALICE, MATCH, SHOES]) expect(JSON.stringify(db.lines), secret).not.toContain(secret);
  });
});

describe("ce que l'app demande", () => {
  const waiting = (over: Row = {}): Row => ({
    id: PURCHASE,
    user_id: ALICE,
    state: "ready",
    network: "awin",
    order_ref: "c".repeat(64),
    proves: true,
    accepted: false,
    reported_at: "2026-12-30T10:00:00Z",
    product_matches: { id: MATCH, product_name: "Escarpins en cuir", image_url: "https://images.example/e.jpg", image_hd_url: "https://images.example/e-hd.jpg", merchant_name: "Maison Rivière", merchant_url: PAGE },
    ...over,
  });
  async function appWith(db: ReturnType<typeof base>) {
    db.table("product_matches").push({ id: MATCH, search_id: ITEM, product_name: "Escarpins en cuir" });
    const app = Fastify({ logger: false });
    app.decorateRequest("user", null);
    app.decorate("supabaseAdmin", db.db as never);
    app.decorate("requireAuth", (async (request: { user: unknown }) => void (request.user = { id: ALICE, email: null })) as never);
    await app.register(reportedPurchasesRoutes);
    const list = async () => (await app.inject({ url: "/api/purchases/reported" })).json();
    const answer = (payload: object, id = PURCHASE) => app.inject({ method: "POST", url: `/api/purchases/reported/${id}`, payload });
    return { list, answer };
  }

  it("ses achats en attente, avec leur pièce ; jamais ceux d'un autre, ni ceux déjà ajoutés ou écartés", async () => {
    const db = base();
    db.table("reported_purchases").push(
      waiting(),
      waiting({ id: ITEM, state: "to_confirm", reported_at: "2026-12-30T10:01:00Z" }),
      waiting({ id: "1", user_id: "un autre" }),
      waiting({ id: "2", state: "added" }),
      waiting({ id: "3", state: "dismissed" }),
      waiting({ id: "4", product_matches: null })
    );
    const piece = { matchId: MATCH, title: "Escarpins en cuir", imageUrl: "https://images.example/e.jpg", imageHdUrl: "https://images.example/e-hd.jpg", merchantName: "Maison Rivière" };
    expect(await (await appWith(db)).list()).toEqual({ purchases: [{ id: PURCHASE, sure: true, ...piece }, { id: ITEM, sure: false, ...piece }] });
  });

  it("affiliation éteinte, 0068 absente ou base muette : aucun, jamais une erreur", async () => {
    const db = base();
    db.table("reported_purchases").push(waiting());
    switches.on = false;
    expect(await (await appWith(db)).list()).toEqual({ purchases: [] });
    switches.on = true;
    resetPurchasesProbe();
    expect(await (await appWith(base({ without0068: true }))).list()).toEqual({ purchases: [] });
    resetPurchasesProbe();
    expect(await (await appWith(base({ failRead: () => ({ code: "57014", message: "trop lent" }) }))).list()).toEqual({ purchases: [] });
  });

  it("« oui » : ajoutée, rangée toute seule d'après son titre ; « non » : écartée, aucune pièce", async () => {
    const db = base();
    db.table("reported_purchases").push(waiting());
    const { answer } = await appWith(db);
    expect((await answer({ answer: "yes" })).json()).toEqual({ vaultItemId: ITEM, alreadyInVault: false, verified: false, reported: true, bonus: null });
    expect((await answer({ answer: "no" })).json()).toEqual({ vaultItemId: null, alreadyInVault: false, verified: false, reported: false, bonus: null });
    expect(db.called("purchase_answer")).toEqual([
      { p_user_id: ALICE, p_id: PURCHASE, p_yes: true, p_title: "Escarpins en cuir", p_image_url: "https://images.example/e.jpg", p_category: "shoes" },
      { p_user_id: ALICE, p_id: PURCHASE, p_yes: false, p_title: "Escarpins en cuir", p_image_url: "https://images.example/e.jpg", p_category: "other" },
    ]);
  });

  it("la mention et la récompense : seulement ce que la base dit de CETTE commande et de CE membre", async () => {
    const yes = async (over: Row, bonus: Row | null, options: Parameters<typeof base>[0] = {}) => {
      const db = base(options);
      db.table("reported_purchases").push(waiting(over));
      if (bonus) db.table("purchase_bonuses").push({ user_id: ALICE, network: "awin", order_ref: "c".repeat(64), searches: 100, photos: 5, ...bonus });
      return (await (await appWith(db)).answer({ answer: "yes" })).json();
    };
    expect(await yes({}, {})).toMatchObject({ verified: false, reported: true, bonus: { searches: 100, photos: 5 } });
    // Acceptée par la boutique avant que le membre n'ouvre l'app : « Achat vérifié » tout de suite, jamais les deux.
    expect(await yes({ accepted: true }, {})).toMatchObject({ verified: true, reported: false });
    for (const accepted of [true, false]) expect(await yes({ state: "to_confirm", proves: false, accepted }, {})).toMatchObject({ verified: false, reported: false, bonus: { searches: 100, photos: 5 } });
    // Plafond du mois atteint (0 et 0), autre commande, autre membre, ou base muette : aucune annonce.
    expect((await yes({}, { searches: 0, photos: 0 })).bonus).toBeNull();
    expect((await yes({}, { order_ref: "d".repeat(64) })).bonus).toBeNull();
    expect((await yes({}, { user_id: "un autre" })).bonus).toBeNull();
    const broken = await yes({}, {}, { failRead: (table) => (table === "purchase_bonuses" ? { code: "57014", message: "trop lent" } : null) });
    expect(broken).toEqual({ vaultItemId: ITEM, alreadyInVault: false, verified: false, reported: true, bonus: null });
  });

  it("refusé : l'achat d'un autre, déjà répondu entre-temps, ou une réponse inconnue", async () => {
    const db = base({ answer: [] });
    db.table("reported_purchases").push(waiting(), waiting({ id: ITEM, user_id: "un autre" }));
    const { answer } = await appWith(db);
    expect((await answer({ answer: "yes" }, ITEM)).statusCode).toBe(404);
    expect((await answer({ answer: "yes" })).statusCode).toBe(404);
    expect((await answer({ answer: "peut-être" })).statusCode).toBe(400);
    expect((await answer({ answer: "yes" }, "pas-un-numero")).statusCode).toBe(400);
  });

  it("un titre très long est coupé à 120 caractères, jamais au milieu d'un emoji", async () => {
    const db = base();
    db.table("reported_purchases").push(waiting({ product_matches: { id: MATCH, product_name: `${"a".repeat(119)}👠 suite`, image_url: "https://images.example/e.jpg", image_hd_url: "https://images.example/e-hd.jpg", merchant_name: null, merchant_url: PAGE } }));
    await (await appWith(db)).answer({ answer: "yes" });
    expect(db.called("purchase_answer")[0]!.p_title).toBe("a".repeat(119));
  });
});

// Consigne du fondateur du 30 décembre 2026 (après relecture juridique).
describe("l'accord retiré", () => {
  async function appWith(db: ReturnType<typeof base>) {
    const app = Fastify({ logger: false });
    app.decorateRequest("user", null);
    app.decorate("supabaseAdmin", db.db as never);
    app.decorate("requireAuth", (async () => {}) as never);
    app.decorate("rateLimit", (() => async () => {}) as never);
    app.addHook("onRequest", async (request) => void (request.user = { id: ALICE, email: null }));
    await app.register(accountRoutes);
    return (granted: boolean) => app.inject({ method: "POST", url: "/api/consents", payload: { consents: [{ type: "affiliate_links", version: CONSENT_VERSIONS.affiliate_links, granted }] } });
  }
  function known(options: Parameters<typeof base>[0] = {}) {
    const db = base(options);
    db.table("reward_refs").push({ ref: REF_A, user_id: ALICE, month: "2026-12" }, { ref: "c".repeat(32), user_id: ALICE, month: "2026-11" }, { ref: REF_B, user_id: "un autre", month: "2026-12" });
    for (const [id, user_id, state] of [["p-1", ALICE, "ready"], ["p-2", ALICE, "to_confirm"], ["p-3", ALICE, "added"], ["p-4", "un autre", "ready"]]) db.table("reported_purchases").push({ id, user_id, state });
    db.table("purchase_bonuses").push({ user_id: ALICE, network: "awin", order_ref: "déjà donnée", searches: 100, photos: 5 });
    return db;
  }

  it("ses références et ses achats pas encore vus s'effacent, un achat signalé ensuite est ignoré ; ce qu'il a reçu reste", async () => {
    const db = known();
    expect((await (await appWith(db))(false)).statusCode).toBe(204);
    expect(db.table("reward_refs").map((row) => row.user_id)).toEqual(["un autre"]);
    // Une pièce déjà ajoutée reste, et une commande annulée doit encore pouvoir lui retirer sa mention.
    expect(db.table("reported_purchases").map((row) => row.id)).toEqual(["p-3", "p-4"]);
    expect(db.table("purchase_bonuses")).toHaveLength(1);
    await refreshAwinSales(db.server, account, { now: () => NOW, fetch: (async () => new Response(JSON.stringify([sale()]))) as typeof fetch });
    expect(db.called("purchase_report")).toEqual([]);
    expect(db.called("grant_purchase_bonus")).toEqual([]);
  });

  it("accepter n'efface rien ; sans les migrations, le refus s'enregistre comme avant", async () => {
    const db = known();
    expect((await (await appWith(db))(true)).statusCode).toBe(204);
    expect(db.table("reward_refs")).toHaveLength(3);
    const before = base({ missing: ["reward_refs", "reported_purchases"] });
    expect((await (await appWith(before))(false)).statusCode).toBe(204);
    expect(before.table("consents")).toHaveLength(1);
  });

  it("base en panne : le retrait n'est pas dit fait, et se redemande", async () => {
    const db = known({ failWrite: (table, action) => (table === "reward_refs" && action === "delete" ? { code: "57014", message: "trop lent" } : null) });
    expect((await (await appWith(db))(false)).statusCode).toBe(500);
    expect(db.table("consents")).toHaveLength(0);
  });
});

describe("ce qui ne doit jamais arriver", () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((file) => file.endsWith(".ts")).map((file) => file.split("\\").join("/"));
  const using = (pattern: RegExp) => files.filter((file) => pattern.test(readFileSync(join(SRC, file), "utf8"))).sort();

  it("« Achat vérifié » ne vient que de la base, sur un achat signalé : aucun code du serveur ne l'écrit à vrai", () => {
    expect(using(/verified: true/)).toEqual([]);
    expect(using(/"purchase_report"/)).toEqual(["lib/affiliation/purchases.ts"]);
    expect(using(/"purchase_answer"/)).toEqual(["routes/reportedPurchases.ts"]);
  });

  it("la référence de la pièce ne va que dans la réponse au membre", () => {
    expect(using(/pieceReference\(/)).toEqual(["lib/affiliation/pieceReference.ts", "lib/affiliation/replyLinks.ts", "routes/affiliation.ts"]);
  });

  it("la table n'a ni montant, ni boutique, ni numéro de commande lisible", () => {
    const sql = readFileSync(join(SRC, "../supabase/migrations/0068_achats_signales.sql"), "utf8");
    const table = sql.slice(sql.indexOf("create table if not exists reported_purchases"), sql.indexOf("unique (network, order_ref)"));
    expect(table).not.toMatch(/amount|price|currency|merchant|shop|url/i);
    expect(table).toContain("order_ref ~ '^[a-f0-9]{64}$'");
  });
});

describe("la migration 0068", () => {
  const read = (path: string) => readFileSync(join(SRC, "../supabase", path), "utf8");
  const sql = read("migrations/0068_achats_signales.sql");
  const run = sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");
  const FUNCTIONS = ["purchase_report", "purchase_answer", "purchase_withdraw", "reported_purchases_purge", "reported_purchases_version"];

  it("rejouable, sans rien supprimer ni modifier d'existant, et seulement après 0063", () => {
    const topLevel = run.replace(/create or replace function[\s\S]*?\$\$;/g, "");
    expect(topLevel).not.toMatch(/\bdrop\b|\btruncate\b|\bdelete from\b|\bupdate\s+\w+\s+set\b|alter table (?!reported_purchases)/i);
    expect(topLevel).not.toMatch(/create (table|index) (?!if not exists)/i);
    expect(run).toMatch(/to_regclass\('public\.reward_refs'\) is null[\s\S]*?raise exception/);
    expect(run.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it("chaque fonction est au serveur seul, et le retour en arrière les retire toutes, la table en dernier", () => {
    const rollback = [...sql.matchAll(/^-- {3}drop (function|table) if exists (\w+)/gm)].map((match) => match[2]!);
    expect([...run.matchAll(/create or replace function (\w+)\(/g)].map((match) => match[1]).sort()).toEqual([...FUNCTIONS].sort());
    for (const name of FUNCTIONS) {
      expect(run, name).toMatch(new RegExp(`revoke all on function ${name}\\([^)]*\\) from public, anon, authenticated;`));
      expect(run, name).toMatch(new RegExp(`grant execute on function ${name}\\([^)]*\\) to service_role;`));
    }
    expect([...rollback].sort()).toEqual([...FUNCTIONS, "reported_purchases"].sort());
    expect(rollback.at(-1)).toBe("reported_purchases");
  });

  it("sa vérification, son essai et ses deux lignes du registre sont là", () => {
    expect(read("verifications/0068-verification.sql")).not.toMatch(/^\s*(insert|update|delete|drop|create|alter)\b/im);
    expect(read("verifications/0068-essai.sql").trimEnd().endsWith("rollback;")).toBe(true);
    expect(read("REGISTRE-MIGRATIONS.md").match(/^\| 0068 \|/gm)).toHaveLength(2);
  });
});

describe("la migration 0071", () => {
  const read = (path: string) => readFileSync(join(SRC, "../supabase", path), "utf8");
  const sql = read("migrations/0071_achats_deux_etats.sql");
  const run = sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");

  it("rejouable, après 0068 seulement ; rien de supprimé, et seules les pièces d'un achat signalé peuvent changer", () => {
    const topLevel = run.replace(/create or replace function[\s\S]*?\$\$;/g, "");
    expect(topLevel).not.toMatch(/\bdrop\b|\btruncate\b|\bdelete from\b|\bupdate\s+\w+\s+set\b/i);
    expect([...topLevel.matchAll(/alter table (\w+) add column (if not exists )?(\w+)/g)].map((match) => [match[1], match[2], match[3]])).toEqual([
      ["reported_purchases", "if not exists ", "accepted"],
      ["vault_items", "if not exists ", "reported"],
      ["vault_items", "if not exists ", "friends_see"],
    ]);
    expect(run).toMatch(/to_regclass\('public\.reported_purchases'\) is null[\s\S]*?raise exception/);
    expect(run.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it("« Achat vérifié » n'est écrit qu'à un seul endroit, et seulement pour une vente acceptée", () => {
    expect(run.match(/set verified/g)).toHaveLength(1);
    expect(run).toContain("set verified = m.accepted, reported = m.proved and not m.accepted");
    expect(run).not.toMatch(/verified\)|v_row\.proves\)/);
  });

  it("une pièce ajoutée toute seule n'est vue que du membre ; ses nouvelles fonctions sont au serveur seul", () => {
    expect(run).toMatch(/insert into vault_items as v \([^)]*friends_see\)\s+values \([^)]*false\)/);
    expect(run.match(/friends_see/g)).toHaveLength(2);
    for (const name of ["purchase_marks", "purchase_accept"]) {
      expect(run, name).toMatch(new RegExp(`revoke all on function ${name}\\([^)]*\\) from public, anon, authenticated;`));
      expect(run, name).toMatch(new RegExp(`grant execute on function ${name}\\([^)]*\\) to service_role;`));
    }
  });

  it("sa vérification, son essai et ses deux lignes du registre sont là", () => {
    expect(read("verifications/0071-verification.sql")).not.toMatch(/^\s*(insert|update|delete|drop|create|alter)\b/im);
    expect(read("verifications/0071-essai.sql").trimEnd().endsWith("rollback;")).toBe(true);
    expect(read("REGISTRE-MIGRATIONS.md").match(/^\| 0071 \|/gm)).toHaveLength(2);
  });
});
