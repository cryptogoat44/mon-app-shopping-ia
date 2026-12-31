import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { KeptMatchAlert } from "@monapp/shared-types";
import searchesRoutes from "../src/routes/searches.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

// Essai dans le simulateur du 28 décembre 2026 : une alerte allumée depuis un résultat, l'app fermée puis rouverte, le même
// résultat reproposait « Fixez votre prix », comme si l'alerte avait disparu. GET /api/searches/:id rend donc l'alerte des
// propositions gardées (`wishlistAlerts`). Fausse base en mémoire, pièces et boutiques fictives.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const SEARCH = "c0000000-0000-4000-8000-000000000001";
const NOW = "2026-12-28T10:00:00.000Z";
const match = (rank: number) => `d0000000-0000-4000-8000-00000000000${rank}`;
const wishOf = (rank: number, owner = ALICE) => `${owner === ALICE ? "e" : "f"}0000000-0000-4000-8000-00000000000${rank}`;

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
  resetWishAlertsProbe();
});

function seeded(version: number | null = 3) {
  resetWishAlertsProbe();
  const fake = fakeSupabase({
    rpc: async (fn) => (fn === "wish_alerts_version" && version !== null ? { data: version, error: null } : { data: null, error: { code: "PGRST202", message: "absente" } }),
  });
  fake.table("product_searches").push({
    id: SEARCH, user_id: ALICE, source_url: null, source_platform: "photo", method: "manual_screenshot", screenshot_url: null, status: "completed",
    error_message: null, query: null, created_at: NOW, refused_before_call: 0, failure_kind: null, provider: "serpapi", run_started_at: NOW,
  });
  for (const rank of [1, 2, 3]) {
    fake.table("product_matches").push({
      id: match(rank), search_id: SEARCH, rank, product_name: `Veste ${rank}`, brand: null, image_url: `https://images.example.test/${rank}.jpg`, image_hd_url: null,
      price_min: 200, price_max: 200, currency: "EUR", merchant_name: "Boutique Exemple", merchant_url: `https://boutique-exemple.test/${rank}`, origin: "lens", created_at: NOW,
    });
  }
  const keep = (rank: number, { owner = ALICE, tracking, watch }: { owner?: string; tracking?: Row; watch?: Row } = {}) => {
    const id = wishOf(rank, owner);
    fake.table("wishlist_items").push({ id, user_id: owner, title: `Veste ${rank}`, product_match_id: match(rank), created_at: NOW });
    if (tracking)
      fake.table("wish_tracking").push({
        wishlist_item_id: id, user_id: owner, match_key_hash: "a".repeat(64), merchant_key: null, stock_state: "in_stock", bought_on: null,
        member_country: "FR", last_price: "200.00", last_currency: "EUR", last_country: "FR", ...tracking,
      });
    if (watch)
      fake.table("wish_watches").push({
        wishlist_item_id: id, user_id: owner, notify_price_drop: true, notify_restock: false, notify_sold_out: false,
        target_price: "170.00", target_currency: "EUR", target_country: "FR", below_target: false, ...watch,
      });
  };
  return { fake, keep };
}

async function reopen(db: unknown, logLines: string[] = []) {
  app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void logLines.push(line) } } });
  app.decorate("supabaseAdmin", db as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: ALICE, email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(searchesRoutes);
  const res = await app.inject({ method: "GET", url: `/api/searches/${SEARCH}` });
  return { status: res.statusCode, body: res.json() as { matches: unknown[]; wishlistMatchIds: string[]; wishlistAlerts?: KeptMatchAlert[] } };
}

describe("résultat rouvert : l'alerte des pièces gardées", () => {
  it("l'alerte réglée est rendue avec sa proposition : son Envie, son seuil et sa devise", async () => {
    const { fake, keep } = seeded();
    keep(1, { tracking: {}, watch: {} });
    const { status, body } = await reopen(fake.db);
    expect(status).toBe(200);
    expect(body.wishlistMatchIds).toEqual([match(1)]);
    expect(body.wishlistAlerts).toEqual([
      expect.objectContaining({ productMatchId: match(1), wishlistItemId: wishOf(1), priceDrop: true, restock: false, targetPrice: 170, targetCurrency: "EUR", trackable: true, bought: false }),
    ]);
  });

  it("gardée sans alerte, ou sans suivi : aucune alerte allumée, et rien n'est créé par cette lecture", async () => {
    const { fake, keep } = seeded();
    keep(1, { tracking: {} });
    keep(2);
    const { body } = await reopen(fake.db);
    expect(body.wishlistAlerts?.map((state) => [state.productMatchId, state.priceDrop, state.restock, state.targetPrice])).toEqual([
      [match(1), false, false, null],
      [match(2), false, false, null],
    ]);
    expect(fake.table("wish_tracking")).toHaveLength(1);
    expect(fake.table("wish_watches")).toHaveLength(0);
  });

  it("achetée depuis : l'alerte le dit", async () => {
    const { fake, keep } = seeded();
    keep(1, { tracking: {}, watch: {} });
    fake.table("vault_items").push({ id: "90000000-0000-4000-8000-000000000001", user_id: ALICE, product_match_id: match(1) });
    expect((await reopen(fake.db)).body.wishlistAlerts?.[0]?.bought).toBe(true);
  });

  it("jamais l'alerte d'une autre personne sur la même proposition", async () => {
    const { fake, keep } = seeded();
    keep(1, { owner: BOB, tracking: {}, watch: {} });
    const { body } = await reopen(fake.db);
    expect(body.wishlistMatchIds).toEqual([]);
    expect(body).not.toHaveProperty("wishlistAlerts");
  });

  it("rien de gardé, ou une base sans les alertes : le champ est absent, le résultat inchangé", async () => {
    const { fake } = seeded();
    expect((await reopen(fake.db)).body).not.toHaveProperty("wishlistAlerts");
    await app?.close();
    const without = seeded(null);
    without.keep(1);
    const { status, body } = await reopen(without.fake.db);
    expect(status).toBe(200);
    expect(body.wishlistMatchIds).toEqual([match(1)]);
    expect(body).not.toHaveProperty("wishlistAlerts");
  });

  it("alertes illisibles : le résultat s'affiche quand même, et le journal ne dit ni compte ni pièce", async () => {
    const { fake, keep } = seeded();
    keep(1, { tracking: { stock_state: "inconnu-de-l-app" }, watch: {} });
    const lines: string[] = [];
    const { status, body } = await reopen(fake.db, lines);
    expect(status).toBe(200);
    expect(body.matches).toHaveLength(3);
    expect(body).not.toHaveProperty("wishlistAlerts");
    const alertLines = lines.filter((line) => line.includes("cloches d'une recherche relue illisibles"));
    expect(alertLines).toHaveLength(1);
    expect(alertLines[0]).not.toMatch(new RegExp(`${ALICE}|Veste|boutique-exemple`));
  });
});
