import { readFileSync } from "node:fs";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Build 11 (croquis 46 « Déjà trouvée » et 52 « Les plus spottées cette semaine », validés par le fondateur le
// 16 décembre 2026) : « Garder » une pièce déjà repérée dans une vidéo (POST /api/video-links/keep) et le classement
// de la semaine (GET /api/video-links/most-spotted, lib/mostSpotted.ts). Sans base ni réseau : logique pure, puis
// routes sur la fausse base (tables de 0038 et 0039 ; video_products imitée). Aucune migration.
vi.mock("../src/lib/safeFetch.js", () => ({ safeFetch: vi.fn() }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { ...original, env: { ...original.env, VIDEO_FOUND_PIECES_ENABLED: true, MOST_SPOTTED_ENABLED: true } };
});

import type { KeepSharedItemResponse, MostSpottedResponse } from "@monapp/shared-types";
import { CONSENT_VERSIONS, WISHLIST_ITEMS_MAX } from "@monapp/shared-types";
import { env } from "../src/env.js";
import {
  MOST_SPOTTED_CACHE_MS,
  MOST_SPOTTED_DAYS,
  MOST_SPOTTED_LIMIT,
  MOST_SPOTTED_MIN_MEMBERS,
  rankMostSpotted,
  readMostSpotted,
  resetMostSpottedCache,
  type RankConfirmation,
  type RankItem,
  type RankSpot,
} from "../src/lib/mostSpotted.js";
import { resetUsageStats, waitForUsageStats } from "../src/lib/usageStats/record.js";
import { productKeyOf, resetVideoMemoryProbe } from "../src/lib/videoMemory.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import videoLinksRoutes from "../src/routes/videoLinks.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

const KEY = (letter: string) => letter.repeat(64);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe("rankMostSpotted (logique pure)", () => {
  const T0 = Date.parse("2026-12-15T12:00:00.000Z");
  const at = (minutesAgo: number) => new Date(T0 - minutesAgo * 60_000).toISOString();
  const spot = (id: string, userId: string, videoId: string, minutesAgo = 0): RankSpot => ({ id, userId, videoId, createdAt: at(minutesAgo) });
  const item = (spotId: string, letter: string): RankItem => ({ spotId, productKey: KEY(letter), productMatchId: `match-${spotId}-${letter}` });
  const confirm = (userId: string, videoId: string, letter: string): RankConfirmation => ({ userId, videoId, productKey: KEY(letter) });
  const run = (spots: RankSpot[], items: RankItem[], confirmations: RankConfirmation[] = []) => rankMostSpotted({ spots, items, confirmations });

  it("seuil : au moins trois membres distincts (trouvée ou confirmée) ; deux ne suffisent pas", () => {
    expect(MOST_SPOTTED_MIN_MEMBERS).toBe(3);
    const two = [spot("s1", "alice", "v1"), spot("s2", "bob", "v1")];
    expect(run(two, [item("s1", "a"), item("s2", "a")])).toEqual([]);
    // Une confirmation d'un troisième membre la fait entrer.
    expect(run(two, [item("s1", "a"), item("s2", "a")], [confirm("carol", "v1", "a")])).toEqual([
      { productKey: KEY("a"), productMatchId: "match-s1-a", videoId: "v1", members: 3, confirmations: 1, lastSeenAt: at(0) },
    ]);
    // Trois membres qui l'ont trouvée.
    expect(run([...two, spot("s3", "carol", "v1")], [item("s1", "a"), item("s2", "a"), item("s3", "a")])).toHaveLength(1);
  });

  it("refusé : trouvée par trois membres, mais chacun dans une vidéo différente (aucune vidéo ne passe la règle des deux membres)", () => {
    const spots = [spot("s1", "alice", "v1"), spot("s2", "bob", "v2"), spot("s3", "carol", "v3")];
    expect(run(spots, [item("s1", "a"), item("s2", "a"), item("s3", "a")])).toEqual([]);
    // Une confirmation sur une vidéo qui ne passe pas la règle ne compte pas non plus.
    expect(run(spots, [item("s1", "a"), item("s2", "a"), item("s3", "a")], [confirm("dave", "v1", "a"), confirm("erin", "v1", "a")])).toEqual([]);
  });

  it("refusé : deux spots du même membre ne font pas deux membres ; sa propre confirmation ne compte pas", () => {
    const spots = [spot("s1", "alice", "v1"), spot("s2", "alice", "v1", 5), spot("s3", "bob", "v1")];
    const items = [item("s1", "a"), item("s2", "a"), item("s3", "a")];
    expect(run(spots, items, [confirm("alice", "v1", "a"), confirm("bob", "v1", "a")])).toEqual([]);
  });

  it("toutes vidéos comprises : les membres s'additionnent ; la vidéo montrée est celle du plus de membres, puis la plus récente", () => {
    const spots = [spot("s1", "alice", "v1", 30), spot("s2", "bob", "v1", 20), spot("s3", "carol", "v2", 10), spot("s4", "dave", "v2", 5), spot("s5", "erin", "v2", 1)];
    const shown = run(spots, ["s1", "s2", "s3", "s4", "s5"].map((id) => item(id, "a")));
    expect(shown).toEqual([{ productKey: KEY("a"), productMatchId: "match-s5-a", videoId: "v2", members: 5, confirmations: 0, lastSeenAt: at(1) }]);
  });

  it("ordre : membres, puis confirmations, puis récence", () => {
    const spots = [
      spot("a1", "u1", "v1", 50),
      spot("a2", "u2", "v1", 50),
      spot("a3", "u3", "v1", 50),
      spot("a4", "u4", "v1", 50),
      spot("b1", "u5", "v2", 1),
      spot("b2", "u6", "v2", 1),
      spot("c1", "u7", "v3", 2),
      spot("c2", "u8", "v3", 2),
    ];
    const items = [item("a1", "a"), item("a2", "a"), item("a3", "a"), item("a4", "a"), item("b1", "b"), item("b2", "b"), item("c1", "c"), item("c2", "c")];
    // a : 4 membres qui l'ont trouvée ; c : 2 + 2 confirmations (4 membres, plus de confirmations : devant a) ;
    // b : 2 + 1 confirmation (3 membres), la plus récente mais derrière.
    const shown = run(spots, items, [confirm("x1", "v2", "b"), confirm("x2", "v3", "c"), confirm("x3", "v3", "c")]);
    expect(shown.map((piece) => [piece.productKey, piece.members, piece.confirmations])).toEqual([
      [KEY("c"), 4, 2],
      [KEY("a"), 4, 0],
      [KEY("b"), 3, 1],
    ]);
    // À égalité de membres et de confirmations : la plus récente d'abord.
    const tie = run(
      [spot("p1", "u1", "v1", 30), spot("p2", "u2", "v1", 30), spot("p3", "u3", "v1", 30), spot("q1", "u4", "v2", 1), spot("q2", "u5", "v2", 1), spot("q3", "u6", "v2", 1)],
      [item("p1", "p"), item("p2", "p"), item("p3", "p"), item("q1", "q"), item("q2", "q"), item("q3", "q")]
    );
    expect(tie.map((piece) => piece.productKey)).toEqual([KEY("q"), KEY("p")]);
  });

  it("aucun identifiant de membre dans ce qui est classé", () => {
    const spots = [spot("s1", "alice", "v1"), spot("s2", "bob", "v1"), spot("s3", "carol", "v1")];
    const text = JSON.stringify(run(spots, [item("s1", "a"), item("s2", "a"), item("s3", "a")]));
    for (const name of ["alice", "bob", "carol"]) expect(text).not.toContain(name);
  });
});

// ---- Les routes, sur la fausse base ----

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CAROL = "c0000000-0000-4000-8000-000000000003";
const DAVE = "d0000000-0000-4000-8000-000000000004";
const VIEWER = "f0000000-0000-4000-8000-000000000006";
const SOURCE = "70000000-0000-4000-8000-000000000001";
const OTHER_SOURCE = "70000000-0000-4000-8000-000000000002";
const REEL = "https://www.instagram.com/reel/C8abcDEF123/";
const REEL_KEY = "C8abcDEF123";
const OTHER_REEL = "https://www.instagram.com/reel/D9xyzUVW456/";
const shopUrl = (name: string) => `https://boutique.example/${name}`;

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
let suspended = false;
let products: Row[] = [];
let memoryVersion = 2;
let counter = 0;
const uuid = (prefix: string) => `${prefix}0000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

type Page = string | { page: string; origin?: string; url?: string };

/** Un spot de `userId` sur une vidéo, il y a `minutesAgo` minutes, avec les pages de boutique trouvées. */
function spotted(userId: string, pages: Page[], minutesAgo = 0, source = SOURCE): void {
  const searchId = uuid("5");
  const spotId = uuid("8");
  fake.table("product_searches").push({ id: searchId, user_id: userId, status: "completed", created_at: ago(minutesAgo) });
  pages.forEach((entry, index) => {
    const page = typeof entry === "string" ? entry : entry.page;
    const url = (typeof entry === "string" ? undefined : entry.url) ?? shopUrl(page);
    const matchId = uuid("6");
    fake.table("product_matches").push({
      id: matchId,
      search_id: searchId,
      rank: index + 1,
      product_name: `Pièce ${page}`,
      brand: null,
      image_url: `https://images.example/${page}.jpg`,
      image_hd_url: null,
      price_min: "89.00",
      currency: "EUR",
      merchant_name: `Boutique ${page}`,
      merchant_url: url,
      origin: typeof entry === "string" ? "lens" : (entry.origin ?? "lens"),
    });
    fake.table("video_spot_items").push({ video_spot_id: spotId, product_match_id: matchId, video_source_id: source, product_key: productKeyOf(url) });
  });
  fake.table("video_spots").push({ id: spotId, video_source_id: source, user_id: userId, search_id: searchId, source: "instagram_player", created_at: ago(minutesAgo) });
}

/** Une ligne de video_products (ce que la base rend pour la vidéo). */
function productRow(page: string, url = shopUrl(page)): Row {
  return {
    product_key: productKeyOf(url),
    product_match_id: uuid("6"),
    product_name: `Pièce ${page}`,
    brand: "Maison",
    image_url: `https://images.example/${page}.jpg`,
    image_hd_url: `https://images.example/${page}-hd.jpg`,
    price_min: "120.00",
    currency: "EUR",
    merchant_name: `Boutique ${page}`,
    merchant_url: url,
    confirmations: 0,
    appearances: 2,
    last_seen_at: ago(0),
    confirmed_by_viewer: false,
  };
}

async function buildApp(): Promise<FastifyInstance> {
  fake = fakeSupabase({
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (fn === "video_memory_version") return { data: memoryVersion, error: null };
      if (fn === "video_products") return { data: products, error: null };
      return { data: null, error: { code: "PGRST202", message: "absente" } };
    },
  });
  fake.table("video_sources").push({ id: SOURCE, platform: "instagram", video_key: REEL_KEY, canonical_url: REEL, creator_handle: null, spot_count: 0 });
  fake.table("video_sources").push({ id: OTHER_SOURCE, platform: "instagram", video_key: "D9xyzUVW456", canonical_url: OTHER_REEL, creator_handle: null, spot_count: 0 });
  app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: null };
  });
  app.decorate("requireActiveAccount", async (_request: FastifyRequest, reply: FastifyReply) => {
    if (suspended) return reply.code(403).send({ error: "account_suspended", message: "Compte suspendu." });
  });
  app.decorate("requireAdmin", async (_request: FastifyRequest, reply: FastifyReply) => reply.code(403).send({ error: "forbidden", message: "Accès réservé." }));
  await app.register(rateLimitPlugin);
  await app.register(videoLinksRoutes);
  await app.ready();
  return app;
}

const as = (target: FastifyInstance, user: string | null = VIEWER) => {
  const headers: Record<string, string> = user ? { "x-test-user": user } : {};
  return {
    get: (url: string) => target.inject({ method: "GET", url, headers }),
    post: (url: string, payload?: object) => target.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) }),
  };
};
const mostSpotted = (target: FastifyInstance, user: string | null = VIEWER) => as(target, user).get("/api/video-links/most-spotted");
const keep = (target: FastifyInstance, productKey: string, user: string | null = VIEWER) => as(target, user).post("/api/video-links/keep", { url: REEL, productKey });

beforeEach(() => {
  rpcCalls = [];
  suspended = false;
  products = [];
  memoryVersion = 2;
  resetVideoMemoryProbe();
  resetMostSpottedCache();
  Object.assign(env, { VIDEO_FOUND_PIECES_ENABLED: true, MOST_SPOTTED_ENABLED: true });
});

afterEach(async () => {
  await app?.close();
  app = null;
});

describe("GET /api/video-links/most-spotted", () => {
  it("éteint par défaut (env.ts : seule la valeur exacte \"true\" l'allume) ; éteint, ou pièces trouvées éteintes : 404 « most_spotted_off », rien n'est lu", async () => {
    const source = readFileSync(new URL("../src/env.ts", import.meta.url), "utf8");
    expect(source).toMatch(/MOST_SPOTTED_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value === "true"\)/);
    const target = await buildApp();
    for (const off of [{ MOST_SPOTTED_ENABLED: false }, { MOST_SPOTTED_ENABLED: true, VIDEO_FOUND_PIECES_ENABLED: false }]) {
      Object.assign(env, off);
      const res = await mostSpotted(target);
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe("most_spotted_off");
    }
    expect(rpcCalls).toEqual([]);
  });

  it("sans compte : 401 ; compte suspendu : 403 ; mémoire absente : 404 « video_memory_unavailable »", async () => {
    const target = await buildApp();
    expect((await mostSpotted(target, null)).statusCode).toBe(401);
    suspended = true;
    expect((await mostSpotted(target)).statusCode).toBe(403);
    suspended = false;
    memoryVersion = 1;
    const res = await mostSpotted(target);
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("video_memory_unavailable");
  });

  it("la pièce de trois membres, sans aucun nom ni identifiant ; la vidéo où elle a été le plus trouvée", async () => {
    const target = await buildApp();
    spotted(ALICE, ["sac", "veste"], 30);
    spotted(BOB, ["sac", "veste"], 20);
    spotted(CAROL, ["sac"], 10);
    const res = await mostSpotted(target);
    expect(res.statusCode).toBe(200);
    const body = res.json() as MostSpottedResponse;
    expect(body.days).toBe(MOST_SPOTTED_DAYS);
    expect(body.pieces).toEqual([
      {
        productKey: productKeyOf(shopUrl("sac")),
        productName: "Pièce sac",
        brand: null,
        imageUrl: "https://images.example/sac.jpg",
        priceMin: 89,
        currency: "EUR",
        merchantName: "Boutique sac",
        merchantUrl: shopUrl("sac"),
        isAffiliate: false,
        members: 3,
        videoUrl: REEL,
      },
    ]);
    // « veste » : deux membres seulement.
    expect(res.body).not.toMatch(UUID);
    for (const id of [ALICE, BOB, CAROL]) expect(res.body).not.toContain(id);
  });

  it("refusé : les spots de plus de 7 jours, les comptes suspendus, les résultats trouvés avec des mots, une boutique masquée (DHgate)", async () => {
    const target = await buildApp();
    spotted(ALICE, ["sac", { page: "mots", origin: "words" }, { page: "copie", url: "https://www.dhgate.com/product/sac" }], 10);
    spotted(BOB, ["sac", { page: "mots", origin: "words" }, { page: "copie", url: "https://www.dhgate.com/product/sac" }], 5);
    spotted(CAROL, ["sac", { page: "mots", origin: "words" }, { page: "copie", url: "https://www.dhgate.com/product/sac" }], 2);
    // Dave l'a trouvée il y a 8 jours : il ne compte pas.
    spotted(DAVE, ["ceinture"], 8 * 24 * 60);
    spotted(ALICE, ["ceinture"], 8 * 24 * 60 + 1);
    spotted(BOB, ["ceinture"], 8 * 24 * 60 + 2);
    expect(((await mostSpotted(target)).json() as MostSpottedResponse).pieces.map((piece) => piece.productName)).toEqual(["Pièce sac"]);
    // Carol suspendue : « sac » n'a plus que deux membres.
    resetMostSpottedCache();
    fake.table("suspensions").push({ user_id: CAROL });
    expect(((await mostSpotted(target)).json() as MostSpottedResponse).pieces).toEqual([]);
  });

  it("lien affilié : celui de la pièce, avec isAffiliate ; au plus 10 pièces", async () => {
    expect(MOST_SPOTTED_LIMIT).toBe(10);
    const target = await buildApp();
    const pages = Array.from({ length: 12 }, (_, index) => `piece${index}`);
    for (const user of [ALICE, BOB, CAROL]) spotted(user, pages, 1);
    const before = ((await mostSpotted(target)).json() as MostSpottedResponse).pieces;
    expect(before).toHaveLength(10);
    expect(before.every((piece) => !piece.isAffiliate)).toBe(true);
    // Un lien affilié pour la première pièce (sur chacune de ses lignes de résultat).
    for (const row of fake.table("product_matches").filter((match) => match.merchant_url === before[0]!.merchantUrl)) {
      fake.table("affiliate_links").push({ product_match_id: row.id, affiliate_url: "https://partenaire.example/aff=1" });
    }
    resetMostSpottedCache();
    const after = ((await mostSpotted(target)).json() as MostSpottedResponse).pieces;
    expect(after[0]).toMatchObject({ productKey: before[0]!.productKey, merchantUrl: "https://partenaire.example/aff=1", isAffiliate: true });
  });

  it("le même classement pour tous, gardé 15 minutes par le serveur (une base modifiée entre-temps ne change rien), puis relu", async () => {
    expect(MOST_SPOTTED_CACHE_MS).toBe(15 * 60_000);
    const target = await buildApp();
    spotted(ALICE, ["sac"], 3);
    spotted(BOB, ["sac"], 2);
    spotted(CAROL, ["sac"], 1);
    const t0 = Date.now();
    expect(await readMostSpotted(target, () => t0)).toHaveLength(1);
    fake.table("suspensions").push({ user_id: CAROL });
    expect(await readMostSpotted(target, () => t0 + MOST_SPOTTED_CACHE_MS - 1)).toHaveLength(1);
    expect(await readMostSpotted(target, () => t0 + MOST_SPOTTED_CACHE_MS)).toEqual([]);
  });

  it("base illisible : 500, sans détail, et rien n'est gardé", async () => {
    const target = await buildApp();
    spotted(ALICE, ["sac"], 3);
    fake.table("video_spots")[0]!.user_id = "pas-un-identifiant";
    const res = await mostSpotted(target);
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toBe("internal_error");
  });
});

describe("POST /api/video-links/keep", () => {
  it("garde la pièce relue dans la mémoire de la vidéo : son nom, sa boutique, le lien de SA boutique (jamais l'affilié), sans la proposition d'un autre membre", async () => {
    const target = await buildApp();
    products = [productRow("sac")];
    fake.table("affiliate_links").push({ product_match_id: products[0]!.product_match_id, affiliate_url: "https://partenaire.example/sac?aff=1" });
    const res = await keep(target, productKeyOf(shopUrl("sac")));
    expect(res.statusCode).toBe(201);
    const body = res.json() as KeepSharedItemResponse;
    expect(body.alreadyKept).toBe(false);
    expect(body.item).toMatchObject({ title: "Pièce sac", imageUrl: "https://images.example/sac-hd.jpg", priceMin: 120, currency: "EUR", merchantName: "Boutique sac", merchantUrl: shopUrl("sac"), productMatchId: null });
    expect(fake.table("wishlist_items")).toHaveLength(1);
    expect(fake.table("wishlist_items")[0]).toMatchObject({ user_id: VIEWER, merchant_url: shopUrl("sac"), product_match_id: null });
    // La mémoire est lue pour la personne qui garde (video_products, règle des deux membres).
    expect(rpcCalls.filter((call) => call.fn === "video_products").map((call) => [call.args.p_viewer_id, call.args.p_min_members])).toEqual([[VIEWER, 2]]);
  });

  it("statistiques sur les pièces allumées (0066 et 0076), avec l'accord du membre : l'ajout est noté, sans la vidéo ; déjà gardée : rien de plus", async () => {
    Object.assign(env, { USAGE_STATS_ENABLED: true });
    try {
      const target = await buildApp();
      const known = fake.db.rpc;
      fake.db.rpc = ((fn: string, args: Record<string, unknown>) => {
        if (!fn.startsWith("usage_")) return known(fn, args);
        rpcCalls.push({ fn, args });
        return Promise.resolve({ data: 2, error: null });
      }) as typeof known;
      fake.table("consents").push({ user_id: VIEWER, type: "piece_trends", granted_at: ago(5), revoked_at: null, document_version: CONSENT_VERSIONS.piece_trends, created_at: ago(5) });
      products = [productRow("sac")];
      expect((await keep(target, productKeyOf(shopUrl("sac")))).statusCode).toBe(201);
      expect((await keep(target, productKeyOf(shopUrl("sac")))).statusCode).toBe(200);
      await waitForUsageStats();
      const noted = rpcCalls.filter((call) => call.fn === "usage_event_record").map((call) => call.args);
      expect(noted).toHaveLength(1);
      expect(noted[0]).toMatchObject({ p_user_id: VIEWER, p_kind: "envie_ajoutee", p_piece_key: productKeyOf(shopUrl("sac")), p_piece_name: "Pièce sac", p_price: 120, p_currency: "EUR", p_source: null });
      expect(JSON.stringify(noted)).not.toContain(REEL_KEY);
    } finally {
      Object.assign(env, { USAGE_STATS_ENABLED: false });
      resetUsageStats();
    }
  });

  it("déjà gardée (même lien de boutique) : rien n'est ajouté, « alreadyKept »", async () => {
    const target = await buildApp();
    products = [productRow("sac")];
    expect((await keep(target, productKeyOf(shopUrl("sac")))).statusCode).toBe(201);
    const again = await keep(target, productKeyOf(shopUrl("sac")));
    expect(again.statusCode).toBe(200);
    expect((again.json() as KeepSharedItemResponse).alreadyKept).toBe(true);
    expect(fake.table("wishlist_items")).toHaveLength(1);
  });

  it("refusé : une pièce qui n'est pas montrée sous cette vidéo (ou d'une boutique masquée) → 404, rien n'est gardé", async () => {
    const target = await buildApp();
    products = [productRow("sac"), productRow("copie", "https://www.dhgate.com/product/sac")];
    for (const key of [KEY("a"), productKeyOf("https://www.dhgate.com/product/sac")]) {
      const res = await keep(target, key);
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe("video_product_not_found");
    }
    expect(fake.table("wishlist_items")).toEqual([]);
  });

  it("plafond d'envies : 409 « wishlist_full »", async () => {
    const target = await buildApp();
    products = [productRow("sac")];
    for (let i = 0; i < WISHLIST_ITEMS_MAX; i++) fake.table("wishlist_items").push({ id: uuid("9"), user_id: VIEWER, title: `Envie ${i}`, image_url: "https://images.example/x.jpg", merchant_url: `https://autre.example/${i}`, product_match_id: null });
    const res = await keep(target, productKeyOf(shopUrl("sac")));
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("wishlist_full");
  });

  it("requêtes refusées : sans compte, compte suspendu, mémoire absente, corps invalide", async () => {
    const target = await buildApp();
    products = [productRow("sac")];
    expect((await keep(target, productKeyOf(shopUrl("sac")), null)).statusCode).toBe(401);
    suspended = true;
    expect((await keep(target, productKeyOf(shopUrl("sac")))).statusCode).toBe(403);
    suspended = false;
    expect((await as(target).post("/api/video-links/keep", { url: REEL, productKey: "pas-une-cle" })).statusCode).toBe(400);
    expect((await as(target).post("/api/video-links/keep", { url: REEL, productKey: KEY("a"), title: "Zara" })).statusCode).toBe(400);
    memoryVersion = 1;
    resetVideoMemoryProbe();
    expect((await keep(target, productKeyOf(shopUrl("sac")))).json().error).toBe("video_memory_unavailable");
    expect(fake.table("wishlist_items")).toEqual([]);
  });
});

describe("GET /api/video-links/lookup : une boutique masquée n'est plus montrée sous la vidéo (build 11)", () => {
  it("la pièce de DHgate disparaît de « Pièces déjà repérées », les autres restent", async () => {
    const target = await buildApp();
    products = [productRow("sac"), productRow("copie", "https://www.dhgate.com/product/sac")];
    const res = await as(target).get(`/api/video-links/lookup?url=${encodeURIComponent(REEL)}`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as { products: { productName: string }[] }).products.map((product) => product.productName)).toEqual(["Pièce sac"]);
  });
});
