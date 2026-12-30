import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Ce qu'écrit l'ouverture d'une boutique (points 9 et 10 de l'avocat, 30
// décembre 2026) : la VRAIE route sur une fausse base en mémoire, sans réseau.
// La statistique, avec son propre accord : tests/statistiquesUsage.test.ts.
const { switches } = vi.hoisted(() => ({ switches: { on: true } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key === "AFFILIATE_ENABLED" ? switches.on : target[key as keyof typeof target]) }) };
});

import { CONSENT_VERSIONS } from "@monapp/shared-types";
import { forgetAffiliateChoice } from "../src/lib/affiliation/consent.js";
import { resetProgrammes } from "../src/lib/affiliation/programmes.js";
import productMatchesRoutes from "../src/routes/productMatches.js";
import { fakeSupabase } from "./fakeSupabase.js";

const ALICE = "a0000000-0000-4000-8000-000000000001";
const SEARCH = "c0000000-0000-4000-8000-000000000003";
const PAGE = "https://www.maison-riviere.example/vestes/nuage-07";
const ELSEWHERE = "https://www.autre-boutique.example/robe";
const link = (page: string) => (page === PAGE ? "11111111-1111-4111-8111-111111111111" : "22222222-2222-4222-8222-222222222222");
const match = (page: string) => (page === PAGE ? "33333333-3333-4333-8333-333333333333" : "44444444-4444-4444-8444-444444444444");

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let logs: string[];

async function build(choice: boolean | null, options: Parameters<typeof fakeSupabase>[0] = {}): Promise<FastifyInstance> {
  await app?.close();
  forgetAffiliateChoice(ALICE);
  logs = [];
  fake = fakeSupabase(options);
  fake.table("product_searches").push({ id: SEARCH, user_id: ALICE });
  for (const page of [PAGE, ELSEWHERE]) {
    fake.table("product_matches").push({ id: match(page), search_id: SEARCH, product_name: "Veste nuage", merchant_url: page });
    fake.table("affiliate_links").push({ id: link(page), product_match_id: match(page), affiliate_url: page });
  }
  const at = new Date().toISOString();
  if (choice !== null) fake.table("consents").push({ user_id: ALICE, type: "affiliate_links", granted_at: choice ? at : null, revoked_at: choice ? null : at, document_version: CONSENT_VERSIONS.affiliate_links, created_at: at });
  app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void logs.push(line) } } });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: ALICE, email: null };
  });
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(productMatchesRoutes);
  await app.ready();
  return app;
}
const open = (target: FastifyInstance, page: string) =>
  target.inject({ method: "POST", url: `/api/product-matches/${match(page)}/click`, headers: { "user-agent": "Spotto/99 iPhone17,3" }, payload: { context: "wishlist" } });
const clicks = () => fake.table("affiliate_clicks");

beforeEach(() => {
  switches.on = true;
  resetProgrammes([{ boutique: "Maison Rivière", adresses: ["maison-riviere.example"], reseau: "awin", lien: "https://www.awin1.com/cread.php?awinmid=77&awinaffid=424242&clickref={ref}&clickref2={piece}&cons=1&ued={page}" }]);
});
afterEach(async () => {
  await app?.close();
  app = null;
  resetProgrammes();
});

describe("ce qui est écrit quand un membre ouvre une boutique", () => {
  it.each([
    ["jamais répondu", null],
    ["refusé", false],
  ])("accord d'affiliation %s : l'adresse à ouvrir, et rien dans la base", async (_name, choice) => {
    const target = await build(choice);
    for (const page of [PAGE, ELSEWHERE]) {
      const answer = await open(target, page);
      expect([answer.statusCode, answer.json()]).toEqual([200, { url: page }]);
    }
    expect(clicks()).toEqual([]);
  });

  it("accord donné : le lien et le membre (la date vient de la base), jamais l'écran ni l'appareil ; une boutique sans programme, rien", async () => {
    const target = await build(true);
    for (const page of [PAGE, ELSEWHERE]) expect((await open(target, page)).json()).toEqual({ url: page });
    expect(clicks().map(({ affiliate_link_id, user_id, context, user_agent }) => ({ affiliate_link_id, user_id, context, user_agent }))).toEqual([
      { affiliate_link_id: link(PAGE), user_id: ALICE, context: undefined, user_agent: undefined },
    ]);
    expect(JSON.stringify(clicks())).not.toMatch(/iPhone|wishlist/);
  });

  // Point 16 : une ligne « membre, robe de grossesse » dirait ce qu'il ne nous a pas dit, même avec son accord aux achats.
  it.each(["Robe de grossesse en maille", "Soutien-gorge d'allaitement", "Hijab en mousseline", "Maternity wrap dress", "Culotte en dentelle"])("accord donné, « %s » : la boutique s'ouvre, rien n'est écrit", async (name) => {
    const target = await build(true);
    fake.table("product_matches")[0]!.product_name = name;
    expect((await open(target, PAGE)).json()).toEqual({ url: PAGE });
    expect(clicks()).toEqual([]);
  });

  it("affiliation éteinte, ou accord illisible : rien, et la boutique s'ouvre", async () => {
    switches.on = false;
    expect((await open(await build(true), PAGE)).statusCode).toBe(200);
    expect(clicks()).toEqual([]);
    switches.on = true;
    expect((await open(await build(true, { failRead: (table) => (table === "consents" ? { code: "57014", message: "trop lent" } : null) }), PAGE)).statusCode).toBe(200);
    expect(clicks()).toEqual([]);
  });

  it("une panne se voit dans le journal, sans la pièce ni le membre", async () => {
    const target = await build(null, { failRead: (table) => (table === "affiliate_links" ? { code: "57014", message: "trop lent" } : null) });
    expect((await open(target, PAGE)).statusCode).toBe(404);
    const failures = logs.filter((line) => line.includes("affiliate_link"));
    expect(failures).toHaveLength(1);
    expect(failures[0]).not.toMatch(new RegExp(`${ALICE}|${match(PAGE)}|Veste|riviere`));
    // Le clic refusé par la base n'empêche pas d'ouvrir la boutique.
    expect((await open(await build(true, { failWrite: (table) => (table === "affiliate_clicks" ? { code: "57014", message: "trop lent" } : null) }), PAGE)).statusCode).toBe(200);
  });

  it("aucune route ne lit le type de téléphone pour l'enregistrer", () => {
    expect(readFileSync(join(__dirname, "../src/routes/productMatches.ts"), "utf8")).not.toMatch(/user-agent|user_agent/);
  });
});
