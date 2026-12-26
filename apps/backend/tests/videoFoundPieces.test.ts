import { readFileSync } from "node:fs";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Build 9, lot « Instagram prévisible » : les pièces déjà trouvées depuis une
// vidéo (carte « À voir dans Instagram »), la page d'une pièce et
// l'attestation, selon les règles de certitude (lien certain : tout de suite ;
// lien probable : deux membres, ou attestation de la personne). Sans base ni
// réseau : logique pure, puis routes sur la fausse base (tables de 0038 et
// 0039, video_confirm imitée). Les mêmes règles sur de vraies tables :
// tests/memoireVideos.test.ts (base d'essai, sur le Mac).
vi.mock("../src/lib/safeFetch.js", () => ({ safeFetch: vi.fn() }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { ...original, env: { ...original.env, VIDEO_FOUND_PIECES_ENABLED: true, VIDEO_FIRST_MEMBER_SINCE: "2026-01-01T00:00:00.000Z", APP_MIN_IOS_BUILD: 9 } };
});

import type { VideoFoundPieceDetail, VideoFoundPiecesResponse } from "@monapp/shared-types";
import { VIDEO_PRODUCTS_LIMIT } from "@monapp/shared-types";
import { env } from "../src/env.js";
import { CERTAIN_RULE, FOUND_PIECES_SPOTS_MAX, certainSince, foundPieces, type FoundConfirmation, type FoundItem, type FoundSpot } from "../src/lib/videoFoundPieces.js";
import { productKeyOf, resetVideoMemoryProbe } from "../src/lib/videoMemory.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import videoLinksRoutes from "../src/routes/videoLinks.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

const KEY = (letter: string) => letter.repeat(64);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
/** Publication (fictive) de la politique qui annonce le lien certain : bien avant les spots des essais. */
const RULE_SINCE = "2026-11-01T00:00:00.000+01:00";
/** La date écrite dans le code, remise après chaque essai. */
const WRITTEN_SINCE = CERTAIN_RULE.since;

describe("foundPieces (logique pure) : les règles de certitude", () => {
  const spot = (id: string, userId: string, source: string, minutesAgo = 0): Omit<FoundSpot, "firstKey"> => ({ id, userId, source, searchId: `search-${id}`, createdAt: at(minutesAgo) });
  const item = (spotId: string, letter: string, rank = 1): FoundItem => ({ spotId, productKey: KEY(letter), productMatchId: `match-${spotId}-${letter}`, rank });
  /** Le premier résultat montrable de chaque recherche : ici, toujours son élément de meilleur rang. */
  const firstKeyOf = (id: string, items: FoundItem[]) => items.filter((entry) => entry.spotId === id).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0]?.productKey ?? null;
  const run = (spots: Omit<FoundSpot, "firstKey">[], items: FoundItem[], confirmations: FoundConfirmation[] = [], certainSince: string | null = RULE_SINCE) =>
    foundPieces({ spots: spots.map((entry) => ({ ...entry, firstKey: firstKeyOf(entry.id, items) })), items, confirmations, certainSince, viewerId: null });

  it("lien certain (notre lecteur) : montré dès le premier membre ; lien probable d'un seul membre : caché", () => {
    expect(run([spot("s1", "alice", "instagram_player")], [item("s1", "a")])).toEqual([
      { productKey: KEY("a"), productMatchId: "match-s1-a", keys: [KEY("a")], finders: 1, confirmations: 0, lastSeenAt: at(0), searchId: "search-s1" },
    ]);
    expect(run([spot("s1", "alice", "tiktok_player")], [item("s1", "a")])).toHaveLength(1);
    for (const source of ["share", "visual_intelligence", "app", "web"]) expect(run([spot("s1", "alice", source)], [item("s1", "a")]), source).toEqual([]);
  });

  it("refusé : un spot de notre lecteur ANTÉRIEUR à la nouvelle règle (builds 6 à 8, promesse « au moins deux membres ») reste caché seul ; postérieur, il est montré", () => {
    // La règle publiée il y a 60 minutes : le spot d'il y a 90 minutes est ancien, celui d'il y a 30 minutes est nouveau.
    const since = at(60);
    expect(run([spot("s1", "alice", "instagram_player", 90)], [item("s1", "a")], [], since)).toEqual([]);
    expect(run([spot("s1", "alice", "tiktok_player", 90)], [item("s1", "a")], [], since)).toEqual([]);
    expect(run([spot("s1", "alice", "instagram_player", 30)], [item("s1", "a")], [], since)).toHaveLength(1);
    // Règle pas encore en vigueur (null) ou date illisible : aucun spot n'est certain.
    expect(run([spot("s1", "alice", "instagram_player")], [item("s1", "a")], [], null)).toEqual([]);
    expect(run([spot("s1", "alice", "instagram_player")], [item("s1", "a")], [], "bientôt")).toEqual([]);
    // L'ancien spot garde la règle des deux membres : montré dès qu'un deuxième membre trouve la même page.
    const two = run([spot("s1", "alice", "instagram_player", 90), spot("s2", "bob", "share", 80)], [item("s1", "a"), item("s2", "a")], [], since);
    expect(two.map((group) => [group.productKey, group.finders, group.searchId])).toEqual([[KEY("a"), 2, "search-s2"]]);
    // La date écrite (décision du fondateur du 26 décembre 2026) : après la mise en ligne de la politique qui l'annonce et
    // après la décision, jamais plus tôt. Elle remplace `null` ; c'est l'interrupteur qui met la règle en vigueur.
    expect(readFileSync(new URL("../src/lib/videoFoundPieces.ts", import.meta.url), "utf8")).toContain('export const CERTAIN_RULE: { since: string | null } = { since: "2026-12-27T00:00:00.000Z" };');
  });

  it("lien probable : deux membres distincts sur la même page → montré (2 personnes) ; deux spots du même membre ne suffisent pas", () => {
    const shown = run([spot("s1", "alice", "share", 5), spot("s2", "bob", "app")], [item("s1", "a"), item("s2", "a")]);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ productKey: KEY("a"), finders: 2, searchId: "search-s2" });
    expect(run([spot("s1", "alice", "share"), spot("s2", "alice", "app")], [item("s1", "a"), item("s2", "a")])).toEqual([]);
  });

  it("deux spots qui partagent une page de boutique sont une seule pièce (toutes ses boutiques)", () => {
    const shown = run([spot("s1", "alice", "share", 3), spot("s2", "bob", "web")], [item("s1", "a", 1), item("s1", "b", 2), item("s2", "b", 1), item("s2", "c", 2)]);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.keys).toEqual([KEY("a"), KEY("b"), KEY("c")]);
    // Représentante : la page trouvée par le plus de membres.
    expect(shown[0]!.productKey).toBe(KEY("b"));
  });

  it("attestation : la personne qui a apporté la pièce par une capture l'a confirmée sur SES résultats → montrée ; l'attestation ne compte pas parmi les confirmations", () => {
    const shown = run([spot("s1", "alice", "visual_intelligence")], [item("s1", "a")], [{ userId: "alice", productKey: KEY("a") }]);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ finders: 1, confirmations: 0 });
  });

  it("refusé : une confirmation sur une clé qui n'est pas dans son propre spot n'atteste rien", () => {
    const spots = [spot("s1", "alice", "share"), spot("s2", "bob", "share")];
    const items = [item("s1", "a"), item("s2", "z")];
    expect(run(spots, items, [{ userId: "alice", productKey: KEY("z") }])).toEqual([]);
    // Bob confirme une clé qu'Alice n'a pas : rien non plus.
    expect(run(spots, items, [{ userId: "bob", productKey: KEY("a") }])).toEqual([]);
  });

  it("confirmations : seulement celles de membres qui n'ont pas apporté la pièce, une par membre", () => {
    const spots = [spot("s1", "alice", "instagram_player")];
    const shown = run(spots, [item("s1", "a"), item("s1", "b", 2)], [
      { userId: "alice", productKey: KEY("a") },
      { userId: "carol", productKey: KEY("a") },
      { userId: "carol", productKey: KEY("b") },
      { userId: "dave", productKey: KEY("b") },
    ]);
    expect(shown[0]).toMatchObject({ confirmations: 2, finders: 1 });
  });

  it("ordre : confirmations, puis membres, puis récence ; 12 pièces au plus", () => {
    const spots = [spot("s1", "alice", "instagram_player", 1), spot("s2", "bob", "instagram_player", 2), spot("s3", "carol", "instagram_player", 3), spot("s4", "dave", "instagram_player", 4)];
    const items = [item("s1", "a"), item("s2", "b"), item("s3", "b"), item("s3", "c"), item("s4", "d")];
    // s2 et s3 partagent « b » : une pièce de deux membres. « d » a une confirmation.
    const shown = run(spots, items, [{ userId: "erin", productKey: KEY("d") }]);
    expect(shown.map((group) => group.productKey)).toEqual([KEY("d"), KEY("b"), KEY("a")]);
    const many = Array.from({ length: 20 }, (_, index) => spot(`m${index}`, `user${index}`, "tiktok_player", index));
    expect(
      run(
        many,
        many.map((one, index) => item(one.id, String.fromCharCode(97 + index)))
      )
    ).toHaveLength(VIDEO_PRODUCTS_LIMIT);
  });

  it("représentante : la page du plus de membres, puis du meilleur rang, puis la plus récente ; sa ligne de résultat la plus récente", () => {
    const shown = run([spot("s1", "alice", "instagram_player", 10), spot("s2", "bob", "share", 1)], [item("s1", "a", 3), item("s1", "b", 1), item("s2", "a", 2), item("s2", "b", 4)]);
    // a et b : deux membres chacun ; meilleur rang : b (1).
    expect(shown[0]).toMatchObject({ productKey: KEY("b"), productMatchId: "match-s2-b" });
  });

  it("la recherche montrée : le spot certain le plus récent, sinon le spot attesté, sinon le plus récent", () => {
    const certain = run([spot("s1", "alice", "instagram_player", 30), spot("s2", "bob", "share", 1)], [item("s1", "a"), item("s2", "a")]);
    expect(certain[0]!.searchId).toBe("search-s1");
    const attested = run([spot("s1", "alice", "share", 30), spot("s2", "bob", "share", 1)], [item("s1", "a"), item("s2", "a")], [{ userId: "alice", productKey: KEY("a") }]);
    expect(attested[0]!.searchId).toBe("search-s1");
    const recent = run([spot("s1", "alice", "share", 30), spot("s2", "bob", "share", 1)], [item("s1", "a"), item("s2", "a")]);
    expect(recent[0]!.searchId).toBe("search-s2");
  });

  it("seuls les 200 spots les plus récents comptent", () => {
    const recent = Array.from({ length: FOUND_PIECES_SPOTS_MAX }, (_, index) => spot(`r${index}`, `user${index}`, "share", index));
    const old = spot("old", "ancien", "instagram_player", 10_000);
    expect(run([...recent, old], [item("old", "a")])).toEqual([]);
    expect(run([...recent.slice(1), old], [item("old", "a")])).toHaveLength(1);
  });
});

// ---- Les routes, sur la fausse base ----

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CAROL = "c0000000-0000-4000-8000-000000000003";
const SOURCE = "70000000-0000-4000-8000-000000000001";
const REEL = "https://www.instagram.com/reel/C8abcDEF123/";
const REEL_KEY = "C8abcDEF123";
const shopUrl = (name: string) => `https://boutique.example/${name}`;

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
let suspended = false;
let products: Row[] = [];
/** Réponse de video_memory_version : 2 = avec 0039 (mémoire servie). */
let memoryVersion = 2;

let counter = 0;
const uuid = (prefix: string) => `${prefix}0000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

type Page = string | { page: string; origin: string; url?: string; price?: string };

/** Une recherche terminée de `userId` (le 3 décembre, sauf `searchedAt`), ses résultats dans l'ordre, et son spot pour la vidéo. */
function spotted(userId: string, source: string, pages: Page[], minutesAgo = 0, searchedAt = "2026-12-03T21:30:00.000Z"): { searchId: string; spotId: string } {
  const searchId = uuid("5");
  const spotId = uuid("8");
  fake.table("product_searches").push({ id: searchId, user_id: userId, status: "completed", created_at: searchedAt });
  pages.forEach((entry, index) => {
    const page = typeof entry === "string" ? entry : entry.page;
    const origin = typeof entry === "string" ? "lens" : entry.origin;
    const url = (typeof entry === "string" ? undefined : entry.url) ?? shopUrl(page);
    const price = (typeof entry === "string" ? undefined : entry.price) ?? "89.00";
    const matchId = uuid("6");
    fake.table("product_matches").push({
      id: matchId,
      search_id: searchId,
      rank: index + 1,
      product_name: `Pièce ${page}`,
      brand: null,
      image_url: `https://images.example/${page}.jpg`,
      image_hd_url: null,
      price_min: price,
      currency: "EUR",
      merchant_name: `Boutique ${page}`,
      merchant_url: url,
      origin,
    });
    // Comme recordVideoSpot : les pièces rattachées sont celles de la recherche (hors mots tapés, ici toutes).
    fake.table("video_spot_items").push({ video_spot_id: spotId, product_match_id: matchId, video_source_id: SOURCE, product_key: productKeyOf(url) });
  });
  fake.table("video_spots").push({ id: spotId, video_source_id: SOURCE, user_id: userId, search_id: searchId, source, created_at: at(minutesAgo) });
  return { searchId, spotId };
}

async function buildApp(): Promise<FastifyInstance> {
  fake = fakeSupabase({
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (fn === "video_memory_version") return { data: memoryVersion, error: null };
      if (fn === "video_products") return { data: products, error: null };
      if (fn === "video_confirm") {
        fake.table("video_item_confirmations").push({ user_id: args.p_user_id, video_source_id: SOURCE, product_key: args.p_product_key });
        return { data: [{ outcome: "ok" }], error: null };
      }
      return { data: null, error: { code: "PGRST202", message: "absente" } };
    },
  });
  fake.table("video_sources").push({ id: SOURCE, platform: "instagram", video_key: REEL_KEY, canonical_url: REEL, creator_handle: null, spot_count: 0 });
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

const as = (target: FastifyInstance, user: string | null = BOB) => {
  const headers: Record<string, string> = user ? { "x-test-user": user } : {};
  return {
    get: (url: string) => target.inject({ method: "GET", url, headers }),
    post: (url: string, payload?: object) => target.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) }),
  };
};
const piecesOf = (target: FastifyInstance, user: string | null = BOB, url = REEL) => as(target, user).get(`/api/video-links/pieces?url=${encodeURIComponent(url)}`);
const pieceOf = (target: FastifyInstance, key: string, user: string | null = BOB) => as(target, user).get(`/api/video-links/piece?url=${encodeURIComponent(REEL)}&key=${key}`);
const attest = (target: FastifyInstance, searchId: string, user: string | null = ALICE) => as(target, user).post("/api/video-links/attest", { url: REEL, searchId });

beforeEach(() => {
  rpcCalls = [];
  suspended = false;
  products = [];
  memoryVersion = 2;
  resetVideoMemoryProbe();
  Object.assign(env, { VIDEO_FOUND_PIECES_ENABLED: true, VIDEO_FIRST_MEMBER_SINCE: "2026-01-01T00:00:00.000Z", APP_MIN_IOS_BUILD: 9 });
  CERTAIN_RULE.since = RULE_SINCE;
});

afterEach(async () => {
  CERTAIN_RULE.since = WRITTEN_SINCE;
  vi.unstubAllEnvs();
  await app?.close();
  app = null;
});

describe("routes des pièces trouvées : interrupteur, compte, limite", () => {
  it("interrupteur éteint : 404 « found_pieces_off » pour les trois routes, rien n'est lu", async () => {
    const target = await buildApp();
    const { searchId } = spotted(ALICE, "instagram_player", ["sac"]);
    Object.assign(env, { VIDEO_FOUND_PIECES_ENABLED: false });
    for (const res of [await piecesOf(target), await pieceOf(target, productKeyOf(shopUrl("sac"))), await attest(target, searchId)]) {
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe("found_pieces_off");
    }
    expect(rpcCalls).toEqual([]);
  });

  it("sans compte : 401 ; compte suspendu : refusé", async () => {
    const target = await buildApp();
    expect((await piecesOf(target, null)).statusCode).toBe(401);
    expect((await pieceOf(target, KEY("a"), null)).statusCode).toBe(401);
    expect((await attest(target, uuid("5"), null)).statusCode).toBe(401);
    suspended = true;
    for (const res of [await piecesOf(target), await pieceOf(target, KEY("a")), await attest(target, uuid("5"))]) expect(res.statusCode).toBe(403);
  });

  it("limites de débit : les deux lectures comptent ensemble (240 par heure) ; l'attestation reprend videoConfirm", async () => {
    expect(RATE_LIMITS.videoPieces).toEqual({ max: 240, windowMs: 3_600_000 });
    // Limites actives pour ce test (coupées par défaut sous Vitest) ; des membres à part.
    vi.stubEnv("NODE_ENV", "production");
    const READER = "d0000000-0000-4000-8000-000000000004";
    const WRITER = "e0000000-0000-4000-8000-000000000005";
    const target = await buildApp();
    Object.assign(env, { VIDEO_FOUND_PIECES_ENABLED: false });
    for (let i = 0; i < 120; i++) expect((await piecesOf(target, READER)).statusCode).toBe(404);
    for (let i = 0; i < 120; i++) expect((await pieceOf(target, KEY("a"), READER)).statusCode).toBe(404);
    expect((await piecesOf(target, READER)).statusCode).toBe(429);
    expect((await pieceOf(target, KEY("a"), READER)).statusCode).toBe(429);
    // Un autre membre n'est pas touché.
    expect((await piecesOf(target, BOB)).statusCode).toBe(404);
    // L'attestation compte avec « C'est bien cette pièce » (videoConfirm, 120 par heure).
    for (let i = 0; i < RATE_LIMITS.videoConfirm.max; i++) expect((await attest(target, uuid("5"), WRITER)).statusCode).toBe(404);
    expect((await attest(target, uuid("5"), WRITER)).statusCode).toBe(429);
    expect((await as(target, WRITER).post("/api/video-links/confirm", { url: REEL, productKey: KEY("a") })).statusCode).toBe(429);
  });

  it("requêtes invalides : clé qui n'est pas une empreinte, recherche qui n'est pas un identifiant", async () => {
    const target = await buildApp();
    expect((await pieceOf(target, "pas-une-cle")).statusCode).toBe(400);
    expect((await as(target, ALICE).post("/api/video-links/attest", { url: REEL, searchId: "x" })).statusCode).toBe(400);
    expect((await as(target, ALICE).post("/api/video-links/attest", { url: REEL, searchId: uuid("5"), extra: 1 })).statusCode).toBe(400);
  });
});

describe("GET /api/video-links/pieces", () => {
  it("lien certain : la pièce d'Alice est montrée à Bob dès le premier membre, sans aucun identifiant ni nom", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac", "veste"]);
    const res = await piecesOf(target);
    expect(res.statusCode).toBe(200);
    const body = res.json() as VideoFoundPiecesResponse;
    expect(body.link).toEqual({ platform: "instagram", videoKey: REEL_KEY, canonicalUrl: REEL, creatorHandle: null });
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
        finders: 1,
        confirmations: 0,
      },
    ]);
    const text = res.body;
    expect(text).not.toMatch(UUID);
    expect(text).not.toContain(ALICE);
  });

  it("refusé : la recherche d'Alice depuis notre lecteur, faite AVANT la nouvelle règle, reste cachée tant qu'elle est seule", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac"], 90);
    CERTAIN_RULE.since = at(60);
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    expect((await pieceOf(target, productKeyOf(shopUrl("sac")))).statusCode).toBe(404);
    CERTAIN_RULE.since = null;
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    CERTAIN_RULE.since = at(120);
    expect((await piecesOf(target)).json().pieces).toHaveLength(1);
  });

  it("refusé : VIDEO_FIRST_MEMBER_SINCE absent (par défaut), la date écrite ne montre aucune pièce d'un seul membre", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac"]);
    expect((await piecesOf(target)).json().pieces).toHaveLength(1);
    Object.assign(env, { VIDEO_FIRST_MEMBER_SINCE: null });
    expect(certainSince()).toBeNull();
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    expect((await pieceOf(target, productKeyOf(shopUrl("sac")))).statusCode).toBe(404);
    spotted(CAROL, "instagram_player", ["sac"]);
    expect((await piecesOf(target)).json().pieces).toHaveLength(1);
  });

  it("refusé : la première pièce retirée par la modération ne laisse pas sa place à une ressemblance, ni dans la liste ni sur sa page", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac", "sac-voisin"]);
    const items = fake.table("video_spot_items");
    items.splice(items.findIndex((item) => item.product_key === productKeyOf(shopUrl("sac"))), 1);
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    expect((await pieceOf(target, productKeyOf(shopUrl("sac-voisin")))).statusCode).toBe(404);
    // Un deuxième membre trouve la même ressemblance : la règle des deux membres vaut, comme avant.
    spotted(CAROL, "share", ["sac-voisin"]);
    expect((await piecesOf(target)).json().pieces.map((piece: { productName: string; finders: number }) => [piece.productName, piece.finders])).toEqual([["Pièce sac-voisin", 2]]);
  });

  it("refusé : sa propre pièce, qu'on est seul à avoir trouvée, n'est pas présentée comme celle d'un autre membre ; ni une adresse qui imite une marque", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", [{ page: "imitation", origin: "lens", url: "https://moncler-outlet.shop/veste" }, "veste"]);
    expect((await piecesOf(target)).json().pieces.map((piece: { productName: string }) => piece.productName)).toEqual(["Pièce veste"]);
    expect((await piecesOf(target, ALICE)).json().pieces).toEqual([]);
    expect((await pieceOf(target, productKeyOf(shopUrl("veste")), ALICE)).statusCode).toBe(404);
  });

  it("lien probable : caché tant qu'un seul membre l'a trouvée ; montré quand un deuxième trouve la même page", async () => {
    const target = await buildApp();
    spotted(ALICE, "share", ["sac"], 10);
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    spotted(CAROL, "visual_intelligence", ["sac", "ceinture"]);
    const pieces = (await piecesOf(target)).json().pieces as VideoFoundPiecesResponse["pieces"];
    expect(pieces.map((piece) => [piece.productName, piece.finders])).toEqual([["Pièce sac", 2]]);
  });

  it("refusé : un résultat trouvé avec les mots tapés d'une personne n'est jamais montré aux autres", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", [{ page: "mots", origin: "words" }]);
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    // Même trouvé aussi par un autre membre, depuis notre lecteur : seule la page trouvée par l'image apparaît.
    spotted(CAROL, "instagram_player", ["sac", { page: "mots", origin: "words" }]);
    const pieces = (await piecesOf(target)).json().pieces as VideoFoundPiecesResponse["pieces"];
    expect(pieces.map((piece) => piece.productName)).toEqual(["Pièce sac"]);
  });

  it("compte suspendu : ses spots et ses confirmations ne comptent plus", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac"]);
    fake.table("suspensions").push({ user_id: ALICE });
    expect((await piecesOf(target)).json().pieces).toEqual([]);
  });

  it("lien affilié : celui de la pièce, avec isAffiliate", async () => {
    const target = await buildApp();
    spotted(ALICE, "tiktok_player", ["sac"]);
    const match = fake.table("product_matches")[0]!;
    fake.table("affiliate_links").push({ product_match_id: match.id, affiliate_url: "https://partenaire.example/sac?aff=1" });
    expect((await piecesOf(target)).json().pieces[0]).toMatchObject({ merchantUrl: "https://partenaire.example/sac?aff=1", isAffiliate: true });
  });

  it("lien non reconnu : link null, liste vide ; vidéo jamais spottée : liste vide", async () => {
    const target = await buildApp();
    expect((await piecesOf(target, BOB, "https://exemple.example/video")).json()).toEqual({ link: null, pieces: [] });
    expect((await piecesOf(target, BOB, "https://www.instagram.com/reel/AutreCode99/")).json()).toMatchObject({ pieces: [] });
  });

  it("mémoire absente (0039 manquante) : 404 « video_memory_unavailable »", async () => {
    const target = await buildApp();
    memoryVersion = 1;
    const res = await piecesOf(target);
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("video_memory_unavailable");
  });

  it("base illisible : 500, sans détail", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac"]);
    fake.table("video_spots")[0]!.created_at = 12;
    const res = await piecesOf(target);
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toBe("internal_error");
  });

  it("GET /api/video-links/lookup rend exactement la même chose, VIDEO_FOUND_PIECES_ENABLED allumé ou éteint (règle des deux membres inchangée sans VIDEO_FIRST_MEMBER_SINCE)", async () => {
    const target = await buildApp();
    Object.assign(env, { VIDEO_FIRST_MEMBER_SINCE: null });
    spotted(ALICE, "instagram_player", ["sac"]);
    products = [];
    const on = await as(target).get(`/api/video-links/lookup?url=${encodeURIComponent(REEL)}`);
    Object.assign(env, { VIDEO_FOUND_PIECES_ENABLED: false });
    const off = await as(target).get(`/api/video-links/lookup?url=${encodeURIComponent(REEL)}`);
    expect(on.statusCode).toBe(200);
    expect(on.json()).toEqual(off.json());
    expect((on.json() as { products: unknown[] }).products).toEqual([]);
    expect(rpcCalls.filter((call) => call.fn === "video_products").map((call) => call.args.p_min_members)).toEqual([2, 2]);
  });
});

describe("GET /api/video-links/piece", () => {
  it("la pièce et « Cette pièce dans d'autres boutiques » de la recherche choisie, dans l'ordre, sans les résultats trouvés avec des mots, sans identifiant ; « prix relevés le » = jour de la recherche", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac", { page: "mots", origin: "words" }, { page: "sac-bis", origin: "shopping" }, { page: "sac-ter", origin: "shopping" }]);
    const res = await pieceOf(target, productKeyOf(shopUrl("sac")));
    expect(res.statusCode).toBe(200);
    const detail = res.json() as VideoFoundPieceDetail;
    expect(detail.piece).toMatchObject({ productName: "Pièce sac", finders: 1 });
    expect(detail.notedOn).toBe("2026-12-03");
    expect(detail.offers.map((offer) => offer.merchantName)).toEqual(["Boutique sac-bis", "Boutique sac-ter"]);
    expect(detail.offers[0]).toEqual({
      productName: "Pièce sac-bis",
      brand: null,
      imageUrl: "https://images.example/sac-bis.jpg",
      priceValue: 89,
      currency: "EUR",
      merchantName: "Boutique sac-bis",
      merchantUrl: shopUrl("sac-bis"),
      isAffiliate: false,
      mark: null,
    });
    expect(res.body).not.toMatch(UUID);
    expect(res.body).not.toContain("mots");
  });

  it("refusé : les propositions visuelles (des pièces qui se ressemblent seulement) ne sont jamais présentées comme « Cette pièce dans d'autres boutiques »", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac", "sac-voisin", "sac-autre", { page: "sac-bis", origin: "shopping" }]);
    for (const page of ["sac", "sac-voisin"]) {
      const detail = (await pieceOf(target, productKeyOf(shopUrl(page)))).json() as VideoFoundPieceDetail;
      expect(detail.piece.productKey).toBe(productKeyOf(shopUrl("sac")));
      expect(detail.offers.map((offer) => offer.merchantName)).toEqual(["Boutique sac-bis"]);
    }
  });

  it("refusé : une pièce que la recherche n'a pas identifiée (ni la première proposition visuelle, ni une de ses boutiques) est montrée seule, sans boutiques", async () => {
    const target = await buildApp();
    spotted(CAROL, "share", ["autre", "jupe"], 30);
    spotted(BOB, "tiktok_player", ["jupe-premiere", "jupe", { page: "jupe-bis", origin: "shopping" }]);
    // « jupe » : trouvée par deux membres, elle représente la pièce ; la recherche montrée est celle de Bob (lecteur).
    const detail = (await pieceOf(target, productKeyOf(shopUrl("jupe")))).json() as VideoFoundPieceDetail;
    expect(detail.piece).toMatchObject({ productName: "Pièce jupe", finders: 2 });
    expect(detail.offers).toEqual([]);
  });

  it("boutiques douteuses relues comme sur l'écran Résultat : boutique masquée retirée (la pièce de tête aussi), mention « Prix inhabituellement bas » gardée", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", [
      "sac",
      { page: "masquee", origin: "shopping", url: "https://replica-sacs.example/sac" },
      { page: "a", origin: "shopping", price: "300.00" },
      { page: "b", origin: "shopping", price: "310.00" },
      { page: "c", origin: "shopping", price: "320.00" },
      { page: "bas", origin: "shopping", price: "20.00" },
    ]);
    const detail = (await pieceOf(target, productKeyOf(shopUrl("sac")))).json() as VideoFoundPieceDetail;
    expect(detail.offers.map((offer) => [offer.merchantName, offer.mark])).toEqual([
      ["Boutique a", null],
      ["Boutique b", null],
      ["Boutique c", null],
      ["Boutique bas", "unusual_price"],
    ]);
    // Une pièce dont la boutique a été masquée depuis n'est plus montrée du tout.
    const target2 = await buildApp();
    spotted(ALICE, "instagram_player", [{ page: "seule", origin: "lens", url: "https://replica-sacs.example/seule" }]);
    expect((await piecesOf(target2)).json().pieces).toEqual([]);
  });

  it("les prix comparés sur toute la recherche, comme l'écran Résultat : les résultats trouvés avec des mots comptent pour la mention, jamais montrés", async () => {
    const target = await buildApp();
    // Sans les deux résultats « mots », deux prix seulement : aucune médiane. Avec eux (comme sur l'écran Résultat de la
    // personne), 90 € est sous le tiers de la médiane (305 €) : « Prix inhabituellement bas ».
    spotted(ALICE, "instagram_player", [
      { page: "sac", origin: "lens", price: "300.00" },
      { page: "bas", origin: "shopping", price: "90.00" },
      { page: "mots-un", origin: "words", price: "310.00" },
      { page: "mots-deux", origin: "words", price: "320.00" },
    ]);
    const res = await pieceOf(target, productKeyOf(shopUrl("sac")));
    expect((res.json() as VideoFoundPieceDetail).offers.map((offer) => [offer.merchantName, offer.mark])).toEqual([["Boutique bas", "unusual_price"]]);
    expect(res.body).not.toContain("mots-");
  });

  it("toute la recherche est lue : les 20 boutiques, rangées après 40 propositions visuelles (le plus grand cas), sont toutes là", async () => {
    const target = await buildApp();
    const shops = Array.from({ length: 20 }, (_, index) => `boutique-${index}`);
    spotted(ALICE, "instagram_player", ["sac", ...Array.from({ length: 39 }, (_, index) => `visuelle-${index}`), ...shops.map((page) => ({ page, origin: "shopping" }))]);
    const detail = (await pieceOf(target, productKeyOf(shopUrl("sac")))).json() as VideoFoundPieceDetail;
    expect(detail.offers.map((offer) => offer.merchantName)).toEqual(shops.map((page) => `Boutique ${page}`));
  });

  it("« prix relevés le » : le jour de Paris (recherche à 0 h 30 le 4 décembre, 23 h 30 le 3 en temps universel)", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac"], 0, "2026-12-03T23:30:00.000Z");
    expect(((await pieceOf(target, productKeyOf(shopUrl("sac")))).json() as VideoFoundPieceDetail).notedOn).toBe("2026-12-04");
  });

  it("n'importe quelle page de la pièce l'ouvre (le groupe entier) ; une pièce cachée ou inconnue : 404", async () => {
    const target = await buildApp();
    spotted(ALICE, "instagram_player", ["sac", "sac-bis"]);
    spotted(CAROL, "share", ["jupe"]);
    expect((await pieceOf(target, productKeyOf(shopUrl("sac-bis")))).json().piece.productKey).toBe(productKeyOf(shopUrl("sac")));
    for (const key of [productKeyOf(shopUrl("jupe")), KEY("e")]) {
      const res = await pieceOf(target, key);
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe("video_product_not_found");
    }
  });
});

describe("POST /api/video-links/attest", () => {
  it("permis : capture associée (lien probable) → la clé de son meilleur résultat est confirmée, et la pièce devient visible", async () => {
    const target = await buildApp();
    const { searchId } = spotted(ALICE, "visual_intelligence", ["sac", "ceinture"]);
    expect((await piecesOf(target)).json().pieces).toEqual([]);
    const res = await attest(target, searchId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ attested: true });
    expect(rpcCalls.filter((call) => call.fn === "video_confirm").map((call) => call.args)).toEqual([{ p_user_id: ALICE, p_platform: "instagram", p_video_key: REEL_KEY, p_product_key: productKeyOf(shopUrl("sac")) }]);
    const pieces = (await piecesOf(target)).json().pieces as VideoFoundPiecesResponse["pieces"];
    expect(pieces.map((piece) => [piece.productName, piece.finders, piece.confirmations])).toEqual([["Pièce sac", 1, 0]]);
  });

  it("l'attestation porte sur le meilleur résultat trouvé par l'image, jamais sur un résultat trouvé avec des mots", async () => {
    const target = await buildApp();
    const { searchId } = spotted(ALICE, "share", [{ page: "mots", origin: "words" }, "sac"]);
    expect((await attest(target, searchId)).json()).toEqual({ attested: true });
    expect(rpcCalls.filter((call) => call.fn === "video_confirm").map((call) => call.args.p_product_key)).toEqual([productKeyOf(shopUrl("sac"))]);
  });

  it("recherche lancée depuis notre lecteur : « not_needed », rien n'est écrit", async () => {
    const target = await buildApp();
    const { searchId } = spotted(ALICE, "instagram_player", ["sac"]);
    const res = await attest(target, searchId);
    expect(res.json()).toEqual({ attested: false, reason: "not_needed" });
    expect(rpcCalls.filter((call) => call.fn === "video_confirm")).toEqual([]);
    expect(fake.table("video_item_confirmations")).toEqual([]);
  });

  it("refusé : la recherche d'un autre membre, ou une recherche jamais associée à la vidéo → 404 « spot_not_found »", async () => {
    const target = await buildApp();
    const { searchId } = spotted(ALICE, "share", ["sac"]);
    for (const res of [await attest(target, searchId, BOB), await attest(target, uuid("5"), ALICE)]) {
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe("spot_not_found");
    }
    expect(rpcCalls.filter((call) => call.fn === "video_confirm")).toEqual([]);
  });
});
