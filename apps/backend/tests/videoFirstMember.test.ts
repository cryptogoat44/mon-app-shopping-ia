import { readFileSync } from "node:fs";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// « L'affichage dès le premier membre » (décision du fondateur du 26 décembre 2026) : GET /api/video-links/lookup et
// « Garder » (POST /api/video-links/keep), derrière VIDEO_FIRST_MEMBER_SINCE, éteint par défaut. Sans base ni réseau :
// routes sur la fausse base (tables de 0038 et 0039 ; video_products refaite ici d'après la migration 0039). Les mêmes
// règles sur de vraies tables : tests/memoireVideos.test.ts (base d'essai). Prénoms et boutiques inventés.
vi.mock("../src/lib/safeFetch.js", () => ({ safeFetch: vi.fn() }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { ...original, env: { ...original.env } };
});

import type { VideoLookupResponse, VideoProduct } from "@monapp/shared-types";
import { VIDEO_PRODUCTS_LIMIT } from "@monapp/shared-types";
import { env } from "../src/env.js";
import { parseStartDay } from "../src/lib/startDay.js";
import { CERTAIN_RULE, certainSince } from "../src/lib/videoFoundPieces.js";
import { FIRST_MEMBER_SPOTS_MAX } from "../src/lib/videoFirstMember.js";
import { VIDEO_MEMORY_MIN_MEMBERS, productKeyOf, resetVideoMemoryProbe } from "../src/lib/videoMemory.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import videoLinksRoutes from "../src/routes/videoLinks.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const RULE = "2026-12-27T00:00:00.000Z";
/** Le réglage allumé : un jour écrit par le fondateur, et les builds 6 à 8 refusés par le serveur. */
const ON = { VIDEO_FIRST_MEMBER_SINCE: RULE, APP_MIN_IOS_BUILD: 9 };
const OFF = { VIDEO_FIRST_MEMBER_SINCE: null };
const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CAROL = "c0000000-0000-4000-8000-000000000003";
const DAVE = "d0000000-0000-4000-8000-000000000004";
const SOURCE = "70000000-0000-4000-8000-000000000001";
const REEL = "https://www.instagram.com/reel/C8abcDEF123/";
const LOOKUP = `/api/video-links/lookup?url=${encodeURIComponent(REEL)}`;
const shopUrl = (name: string) => `https://boutique.example/${name}`;
const keyOf = (page: string) => productKeyOf(shopUrl(page));

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
/** Tables lues, dans l'ordre (hors fonctions). */
let reads: string[] = [];
let logged: unknown[][] = [];
/** Table en panne. */
let broken: string | null = null;
let rpcBroken = false;

let counter = 0;
const uuid = (prefix: string) => `${prefix}0000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

type Page = string | { page: string; origin?: string; url?: string };

/** La recherche de `userId`, ses résultats dans l'ordre, et son spot pour la vidéo (comme recordVideoSpot : 10 résultats au plus). */
function spotted(userId: string, pages: Page[], minutesAgo = 0, source = "instagram_player"): { spotId: string } {
  const searchId = uuid("5");
  const spotId = uuid("8");
  pages.forEach((entry, index) => {
    const { page, origin = "lens", url = shopUrl(page) } = typeof entry === "string" ? { page: entry } : entry;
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
      origin,
    });
    if (index < 10) fake.table("video_spot_items").push({ video_spot_id: spotId, product_match_id: matchId, video_source_id: SOURCE, product_key: productKeyOf(url) });
  });
  fake.table("video_spots").push({ id: spotId, video_source_id: SOURCE, user_id: userId, search_id: searchId, source, created_at: at(minutesAgo) });
  return { spotId };
}

const suspend = (userId: string) => fake.table("suspensions").push({ user_id: userId });
/** Comme la modération (video_memory_remove) : la pièce est détachée de tous les spots de la vidéo. */
const moderate = (page: string) => {
  const items = fake.table("video_spot_items");
  for (let i = items.length - 1; i >= 0; i--) if (items[i]!.product_key === keyOf(page)) items.splice(i, 1);
};

/** La fonction video_products de la migration 0039, refaite sur la fausse base. */
function videoProducts(args: Record<string, unknown>): Row[] {
  const out = new Set(fake.table("suspensions").map((row) => row.user_id));
  const spots = new Map(fake.table("video_spots").filter((spot) => !out.has(spot.user_id)).map((spot) => [spot.id, spot]));
  const seen = fake.table("video_spot_items").flatMap((item) => (spots.has(item.video_spot_id) ? [{ item, spot: spots.get(item.video_spot_id)! }] : []));
  const rows = [...new Set(seen.map(({ item }) => String(item.product_key)))].flatMap((key) => {
    const mine = seen.filter(({ item }) => item.product_key === key).sort((a, b) => (String(a.spot.created_at) < String(b.spot.created_at) ? 1 : -1));
    const members = new Set(mine.map(({ spot }) => spot.user_id));
    if (members.size < Number(args.p_min_members)) return [];
    const match = fake.table("product_matches").find((row) => row.id === mine[0]!.item.product_match_id)!;
    const confirmed = fake.table("video_item_confirmations").filter((row) => row.product_key === key);
    return [
      {
        ...match,
        product_key: key,
        product_match_id: match.id,
        confirmations: confirmed.filter((row) => !out.has(row.user_id) && !members.has(row.user_id)).length,
        appearances: members.size,
        last_seen_at: mine[0]!.spot.created_at,
        confirmed_by_viewer: confirmed.some((row) => row.user_id === args.p_viewer_id),
      },
    ];
  });
  const text = (value: unknown) => String(value);
  rows.sort((a, b) => b.confirmations - a.confirmations || b.appearances - a.appearances || (text(a.last_seen_at) < text(b.last_seen_at) ? 1 : text(a.last_seen_at) > text(b.last_seen_at) ? -1 : 0) || (a.product_key < b.product_key ? -1 : 1));
  return rows.slice(0, Number(args.p_limit));
}

async function buildApp(): Promise<FastifyInstance> {
  fake = fakeSupabase({
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (fn === "video_memory_version") return { data: 2, error: null };
      if (fn === "video_products") return rpcBroken ? { data: null, error: { message: "panne" } } : { data: videoProducts(args), error: null };
      if (fn === "video_confirm") {
        const known = fake.table("video_spot_items").some((item) => item.product_key === args.p_product_key);
        if (known) fake.table("video_item_confirmations").push({ user_id: args.p_user_id, video_source_id: SOURCE, product_key: args.p_product_key });
        return { data: [{ outcome: known ? "ok" : "unknown_product" }], error: null };
      }
      return { data: null, error: { code: "PGRST202", message: "absente" } };
    },
  });
  fake.table("video_sources").push({ id: SOURCE, platform: "instagram", video_key: "C8abcDEF123", canonical_url: REEL, creator_handle: null, spot_count: 0 });
  const db = fake.db as unknown as { from: (name: string) => unknown };
  const watched = {
    ...db,
    from: (name: string) => {
      reads.push(name);
      if (name !== broken) return db.from(name);
      const failing: Record<string, unknown> = { then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "panne" } }).then(resolve) };
      for (const method of ["select", "eq", "in", "gte", "order", "limit"]) failing[method] = () => failing;
      return failing;
    },
  };
  app = Fastify({ logger: false });
  app.addHook("onRequest", async (request) => {
    request.log.error = (...args: unknown[]) => void logged.push(args);
  });
  app.log.error = (...args: unknown[]) => void logged.push(args);
  app.decorate("supabaseAdmin", watched as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: String(request.headers["x-test-user"]), email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("requireAdmin", async (_request: FastifyRequest, reply: FastifyReply) => reply.code(403).send({ error: "forbidden", message: "Accès réservé." }));
  await app.register(rateLimitPlugin);
  await app.register(videoLinksRoutes);
  await app.ready();
  return app;
}

const lookup = (user: string) => app!.inject({ method: "GET", url: LOOKUP, headers: { "x-test-user": user } });
const seenBy = async (user: string): Promise<VideoProduct[]> => {
  const res = await lookup(user);
  expect(res.statusCode).toBe(200);
  const body = res.json() as VideoLookupResponse;
  expect(body.memoryAvailable).toBe(true);
  return body.products;
};
/** Les pièces vues, dans l'ordre : « sac », ou « sac ×2 » pour deux membres. */
const names = async (user: string) => (await seenBy(user)).map((product) => product.productName.replace("Pièce ", "") + (product.appearances > 1 ? ` ×${product.appearances}` : ""));
const post = (user: string, route: "keep" | "confirm", page: string) =>
  app!.inject({ method: "POST", url: `/api/video-links/${route}`, headers: { "x-test-user": user }, payload: { url: REEL, productKey: keyOf(page) } });

beforeEach(async () => {
  rpcCalls = [];
  reads = [];
  logged = [];
  broken = null;
  rpcBroken = false;
  resetVideoMemoryProbe();
  Object.assign(env, { ...ON, VIDEO_FOUND_PIECES_ENABLED: false });
  CERTAIN_RULE.since = RULE;
  await buildApp();
});

afterEach(async () => {
  CERTAIN_RULE.since = RULE;
  await app?.close();
  app = null;
});

describe("le réglage VIDEO_FIRST_MEMBER_SINCE et la date", () => {
  it("refusé : éteint par défaut ; seul un jour écrit AAAA-MM-JJ l'allume ; la règle des deux membres reste à 2", () => {
    expect(readFileSync(new URL("../src/env.ts", import.meta.url), "utf8")).toContain("VIDEO_FIRST_MEMBER_SINCE: z.string().optional().transform(parseStartDay),");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toMatch(/^# VIDEO_FIRST_MEMBER_SINCE=\d{4}-\d{2}-\d{2}$/m);
    expect(parseStartDay(" 2027-01-15 ")).toBe("2027-01-15T00:00:00.000Z");
    for (const value of [undefined, "", "true", "15/01/2027", "2027-1-15", "2027-02-30", "2027-13-01", "2027-01-15T10:00:00Z"]) expect(parseStartDay(value), String(value)).toBeNull();
    expect(certainSince()).toBe(RULE);
    Object.assign(env, OFF);
    expect(certainSince()).toBeNull();
    expect(VIDEO_MEMORY_MIN_MEMBERS).toBe(2);
  });

  it("refusé : aucun effet tant que le serveur accepte les builds 6 à 8 ; jamais avant la date du code ; permis : un jour plus tardif", async () => {
    spotted(ALICE, ["sac"], 0);
    for (const build of [null, 6, 8]) {
      Object.assign(env, { APP_MIN_IOS_BUILD: build });
      expect(certainSince(), String(build)).toBeNull();
      expect(await names(BOB), String(build)).toEqual([]);
    }
    Object.assign(env, { APP_MIN_IOS_BUILD: 14, VIDEO_FIRST_MEMBER_SINCE: "2026-01-01T00:00:00.000Z" });
    expect(certainSince()).toBe(RULE);
    expect(await names(BOB)).toEqual(["sac"]);
    Object.assign(env, { VIDEO_FIRST_MEMBER_SINCE: "2026-12-31T00:00:00.000Z" });
    expect(await names(BOB)).toEqual([]);
  });

  it("refusé : éteint, la même réponse et les mêmes lectures qu'avant (video_products seule, 12 pièces, deux membres)", async () => {
    spotted(ALICE, ["sac", "sac-voisin"], 2);
    spotted(BOB, ["chaussures", "sac-voisin"], 1);
    Object.assign(env, OFF);
    expect(await names(CAROL)).toEqual(["sac-voisin ×2"]);
    expect(rpcCalls.filter((call) => call.fn === "video_products").map((call) => call.args)).toEqual([{ p_platform: "instagram", p_video_key: "C8abcDEF123", p_viewer_id: CAROL, p_limit: 12, p_min_members: 2 }]);
    expect(reads).toEqual(["affiliate_links"]);
    expect((await post(CAROL, "keep", "sac")).statusCode).toBe(404);
    expect(reads).toEqual(["affiliate_links"]);
  });

  it("refusé : allumé avant la date (ou date absente, ou illisible), rien de plus qu'avant", async () => {
    spotted(ALICE, ["sac"], 0);
    for (const since of ["2027-01-15T00:00:00+01:00", null, "bientôt"]) {
      CERTAIN_RULE.since = since;
      expect(await names(BOB), String(since)).toEqual([]);
    }
  });
});

describe("ce que voit le membre suivant", () => {
  it("permis : Alice trouve un sac, Bob le voit ; seulement la première pièce, jamais ses ressemblances ; refusé : Alice ne se voit pas elle-même dans la communauté", async () => {
    spotted(ALICE, ["sac", "sac-voisin", "sac-autre"]);
    expect(await seenBy(BOB)).toEqual([
      {
        productKey: keyOf("sac"),
        productName: "Pièce sac",
        brand: null,
        imageUrl: "https://images.example/sac.jpg",
        priceMin: 89,
        currency: "EUR",
        merchantName: "Boutique sac",
        merchantUrl: shopUrl("sac"),
        isAffiliate: false,
        confirmations: 0,
        appearances: 1,
        confirmedByMe: false,
      },
    ]);
    expect(await seenBy(ALICE)).toEqual([]);
    // Le lecteur TikTok compte pareil.
    fake.table("video_spots")[0]!.source = "tiktok_player";
    expect(await names(BOB)).toEqual(["sac"]);
  });

  it("permis : Alice un sac, Bob des chaussures → Carol voit les deux (la plus récente d'abord), chacun voit celle de l'autre", async () => {
    spotted(ALICE, ["sac", "sac-voisin"], 5);
    spotted(BOB, ["chaussures", "chaussures-voisines"], 1);
    expect(await names(CAROL)).toEqual(["chaussures", "sac"]);
    expect(await names(ALICE)).toEqual(["chaussures"]);
    expect(await names(BOB)).toEqual(["sac"]);
  });

  it("le même sac chez deux boutiques : les deux cartes, la vraie pièce avant la ressemblance que les deux recherches partagent", async () => {
    spotted(ALICE, ["sac-ici", "sac-ressemblant"], 5);
    spotted(BOB, ["sac-ailleurs", "sac-ressemblant"], 1);
    // Avant : la ressemblance seule, comme si elle était la pièce.
    Object.assign(env, OFF);
    expect(await names(CAROL)).toEqual(["sac-ressemblant ×2"]);
    Object.assign(env, ON);
    expect(await names(CAROL)).toEqual(["sac-ailleurs", "sac-ici", "sac-ressemblant ×2"]);
  });

  it("la même page trouvée par deux membres : une seule carte, celle de deux membres, avant celles d'un seul ; sa propre recherche compte pour l'ordre", async () => {
    spotted(ALICE, ["sac", "commun"], 5);
    spotted(BOB, ["sac", "commun"], 4);
    spotted(CAROL, ["jupe", "commun"], 3);
    expect(await names(DAVE)).toEqual(["sac ×2", "jupe", "commun ×3"]);
    // Bob a trouvé le sac en premier lui aussi : il reste en tête pour lui ; Carol ne voit pas sa jupe.
    expect(await names(BOB)).toEqual(["sac ×2", "jupe", "commun ×3"]);
    expect(await names(CAROL)).toEqual(["sac ×2", "commun ×3"]);
  });

  it("les pièces d'au moins deux membres sont toutes gardées, même quand aucune recherche partie du lecteur ne les place en premier", async () => {
    spotted(ALICE, ["veste", "ceinture"], 9, "share");
    spotted(BOB, ["veste", "ceinture"], 8, "app");
    spotted(CAROL, ["sac"], 1);
    expect(await names(DAVE)).toEqual(["sac", ...(await names(CAROL))]);
    expect((await names(CAROL)).sort()).toEqual(["ceinture ×2", "veste ×2"]);
  });

  it("12 pièces au plus : les pièces d'un seul membre d'abord, mais jamais plus de 6 à la place de celles d'au moins deux membres", async () => {
    for (let i = 0; i < 10; i++) spotted(uuid("e"), [`seul-${i}`], 30 + i);
    // Sans autre pièce, toutes sont montrées.
    expect(await names(DAVE)).toEqual(Array.from({ length: 10 }, (_, i) => `seul-${i}`));
    const communes = Array.from({ length: 9 }, (_, i) => `commune-${i}`);
    spotted(ALICE, communes, 90, "share");
    spotted(BOB, communes, 91, "app");
    const seen = await names(DAVE);
    expect(seen).toHaveLength(VIDEO_PRODUCTS_LIMIT);
    expect(seen.slice(0, 6)).toEqual(Array.from({ length: 6 }, (_, i) => `seul-${i}`));
    expect(seen.slice(6).every((name) => /^commune-\d ×2$/.test(name))).toBe(true);
    // Confirmée par un autre membre : la pièce de deux membres passe devant toutes les pièces d'un seul.
    await post(CAROL, "confirm", "commune-8");
    expect((await names(DAVE)).slice(0, 2)).toEqual(["commune-8 ×2", "seul-0"]);
  });

  it("une pièce de deux membres rangée par la base au-delà des 12 premières n'est jamais montrée comme celle d'un seul", async () => {
    // 14 pièces de trois membres passent avant elle dans video_products.
    const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `commune-${from + i}`);
    for (let i = 0; i < 3; i++) {
      spotted(uuid("e"), range(0, 10), 50 + i, "share");
      spotted(uuid("e"), range(10, 14), 60 + i, "share");
    }
    spotted(ALICE, ["sac"], 5);
    spotted(BOB, ["sac"], 4, "share");
    expect((await names(CAROL))[0]).toBe("sac ×2");
  });

  it("tenue en charge : seuls les liens certains les plus récents sont lus", async () => {
    spotted(ALICE, ["ancienne"], 5_000);
    // La même pièce pour toutes les recherches récentes : une seule carte.
    for (let i = 0; i < FIRST_MEMBER_SPOTS_MAX; i++) spotted(uuid("e"), ["sac"], i);
    expect(await names(BOB)).toEqual([`sac ×${FIRST_MEMBER_SPOTS_MAX}`]);
  });
});

describe("ce qui ne donne rien", () => {
  it("refusé : une recherche d'avant la date ; une capture d'écran associée ; un compte suspendu", async () => {
    const before = spotted(ALICE, ["sac"], 0);
    const spot = fake.table("video_spots").find((row) => row.id === before.spotId)!;
    // Minuit à Paris, puis une heure de marge : une recherche lancée le 26 au soir peut n'être notée que 30 minutes après.
    for (const at of ["2026-12-26T23:00:00.000Z", "2026-12-26T23:59:59.000Z"]) {
      spot.created_at = at;
      expect(await names(BOB), at).toEqual([]);
    }
    spot.created_at = "2026-12-27T00:00:00.000Z";
    expect(await names(BOB)).toEqual(["sac"]);
    for (const source of ["share", "visual_intelligence", "app", "web"]) {
      spot.source = source;
      expect(await names(BOB), source).toEqual([]);
    }
    spot.source = "tiktok_player";
    suspend(ALICE);
    expect(await names(BOB)).toEqual([]);
  });

  it("refusé : un résultat trouvé avec les mots tapés, une boutique masquée ou une adresse illisible ne sont jamais montrés : la première pièce montrable prend la place", async () => {
    spotted(ALICE, [{ page: "mots", origin: "words" }]);
    expect(await names(BOB)).toEqual([]);
    spotted(CAROL, [{ page: "mots-aussi", origin: "words" }, { page: "copie", url: "https://www.dhgate.com/product/sac" }, { page: "cassee", url: "ftp://boutique.example/x" }, "sac", "sac-voisin"]);
    const res = await lookup(BOB);
    expect((res.json() as VideoLookupResponse).products.map((product) => product.productName)).toEqual(["Pièce sac"]);
    expect(res.body).not.toMatch(/mots|copie|cassee/);
  });

  it("refusé : une adresse qui imite une marque n'est jamais montrée sur la foi d'un seul membre, même sans prix pour la juger : la suivante prend la place", async () => {
    const fake = "https://moncler-outlet.shop/veste";
    spotted(ALICE, [{ page: "imitation", url: fake }, "veste", "veste-voisine"]);
    expect(await names(BOB)).toEqual(["veste"]);
    const kept = await app!.inject({ method: "POST", url: "/api/video-links/keep", headers: { "x-test-user": BOB }, payload: { url: REEL, productKey: productKeyOf(fake) } });
    expect(kept.statusCode).toBe(404);
  });

  it("refusé : la première pièce retirée par la modération ne laisse pas sa place au résultat suivant", async () => {
    spotted(ALICE, ["sac", "sac-voisin"]);
    moderate("sac");
    expect(await names(BOB)).toEqual([]);
  });
});

describe("« C'est bien cette pièce » et « Garder » sur la pièce d'un seul membre", () => {
  it("permis : la confirmation de Bob compte et fait passer la pièce devant ; refusé : celle d'Alice (sa propre pièce) et celle d'un compte suspendu ne comptent pas", async () => {
    spotted(ALICE, ["sac"], 5);
    spotted(CAROL, ["jupe"], 1);
    expect(await names(BOB)).toEqual(["jupe", "sac"]);
    for (const user of [ALICE, BOB, DAVE]) expect((await post(user, "confirm", "sac")).statusCode).toBe(200);
    suspend(DAVE);
    const seen = await seenBy(BOB);
    expect(seen.map((product) => [product.productName, product.confirmations, product.confirmedByMe])).toEqual([
      ["Pièce sac", 1, true],
      ["Pièce jupe", 0, false],
    ]);
    expect((await seenBy(CAROL)).map((product) => [product.confirmations, product.confirmedByMe])).toEqual([[1, false]]);
  });

  it("permis : « Garder » la pièce d'un seul membre, sans la rattacher à sa recherche ; refusé : une ressemblance non montrée, ou sa propre pièce", async () => {
    spotted(ALICE, ["sac", "sac-voisin"]);
    const kept = await post(BOB, "keep", "sac");
    expect(kept.statusCode).toBe(201);
    expect(fake.table("wishlist_items")).toHaveLength(1);
    expect(fake.table("wishlist_items")[0]).toMatchObject({ user_id: BOB, title: "Pièce sac", merchant_url: shopUrl("sac"), product_match_id: null });
    for (const [user, page] of [
      [BOB, "sac-voisin"],
      [BOB, "inconnue"],
      [ALICE, "sac"],
    ] as const) {
      const res = await post(user, "keep", page);
      expect(res.statusCode, page).toBe(404);
      expect(res.json().error).toBe("video_product_not_found");
    }
    expect(fake.table("wishlist_items")).toHaveLength(1);
  });

  it("« Garder » cherche dans toute la liste, au-delà des 12 pièces montrées", async () => {
    for (let i = 0; i < 14; i++) spotted(uuid("e"), [`piece-${i}`], i);
    expect(await names(BOB)).toHaveLength(12);
    expect(await names(BOB)).not.toContain("piece-13");
    expect((await post(BOB, "keep", "piece-13")).statusCode).toBe(201);
  });
});

describe("vie privée et pannes", () => {
  it("aucun identifiant ni nom de membre dans la réponse ; lien affilié avec sa mention", async () => {
    spotted(ALICE, ["sac"]);
    await post(BOB, "confirm", "sac");
    fake.table("affiliate_links").push({ product_match_id: fake.table("product_matches")[0]!.id, affiliate_url: "https://partenaire.example/sac?aff=1" });
    const res = await lookup(BOB);
    expect((res.json() as VideoLookupResponse).products[0]).toMatchObject({ merchantUrl: "https://partenaire.example/sac?aff=1", isAffiliate: true });
    expect(res.body).not.toMatch(UUID);
    expect(res.body).not.toMatch(/user|search|spot_/i);
  });

  it("une des tables illisible : les pièces de deux membres restent, l'échec est noté sans identifiant", async () => {
    spotted(ALICE, ["sac", "commun"], 2);
    spotted(BOB, ["chaussures", "commun"], 1);
    await post(DAVE, "confirm", "sac");
    expect(await names(CAROL)).toEqual(["sac", "chaussures", "commun ×2"]);
    for (const table of ["video_sources", "video_spots", "video_spot_items", "product_matches", "suspensions", "video_item_confirmations"]) {
      broken = table;
      logged = [];
      expect(await names(CAROL), table).toEqual(["commun ×2"]);
      expect(logged, table).toHaveLength(1);
      expect(logged[0]![1]).toBe("Liens vidéo : pièces d'un seul membre illisibles");
      expect(JSON.stringify(logged) + String((logged[0]![0] as { error: Error }).error)).not.toMatch(UUID);
    }
  });

  it("« Garder » : une panne n'est jamais dite « pas repérée dans cette vidéo » (500, à réessayer) ; une pièce de deux membres se garde quand même", async () => {
    spotted(ALICE, ["sac", "commun"], 2);
    spotted(BOB, ["chaussures", "commun"], 1);
    for (const table of ["video_spots", "product_matches", "video_item_confirmations"]) {
      broken = table;
      expect((await post(CAROL, "keep", "sac")).statusCode, table).toBe(500);
    }
    expect(fake.table("wishlist_items")).toHaveLength(0);
    broken = "video_spots";
    expect((await post(CAROL, "keep", "commun")).statusCode).toBe(201);
  });

  it("tenue en charge : des centaines de confirmations, les suspensions lues par paquets de 50 membres au plus", async () => {
    spotted(ALICE, ["sac"]);
    for (let i = 0; i < 120; i++) fake.table("video_item_confirmations").push({ user_id: uuid("e"), video_source_id: SOURCE, product_key: keyOf("sac") });
    reads = [];
    expect((await seenBy(BOB)).map((product) => product.confirmations)).toEqual([120]);
    // Le membre qui a trouvé la pièce, puis les 120 qui l'ont confirmée.
    expect(reads.filter((table) => table === "suspensions")).toHaveLength(1 + 3);
  });

  it("la fonction video_products en panne : comme avant, mémoire indisponible, la vidéo se spotte toujours", async () => {
    spotted(ALICE, ["sac"]);
    rpcBroken = true;
    const res = await lookup(BOB);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ memoryAvailable: false, products: [] });
  });

  it("peu d'allers-retours : la vidéo, ses liens, puis quatre lectures ensemble ; rien de plus pour une vidéo jamais spottée", async () => {
    expect(await names(BOB)).toEqual([]);
    expect(reads).toEqual(["video_sources", "video_spots"]);
    reads = [];
    spotted(ALICE, ["sac"]);
    expect(await names(BOB)).toEqual(["sac"]);
    expect(reads).toEqual(["video_sources", "video_spots", "video_spot_items", "product_matches", "suspensions", "video_item_confirmations", "affiliate_links"]);
  });
});
