import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { Post, PrivacyLevel } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import postsRoutes from "../src/routes/posts.js";
import { ID_BATCH_SIZE, SHARED_READS_AT_ONCE, readByIds, sharingReads } from "../src/lib/pagedReads.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";
import { atOnce } from "./vagues.js";

// Beaucoup de publications, beaucoup de comptes suivis (lot « vitesse du
// serveur », 31 décembre 2026), SANS base : les vraies routes sur la fausse
// base (tests/fakeSupabase.ts), qui imite les DEUX limites de la vraie :
//   - une adresse de plus de 15 500 caractères est refusée (mesuré : 410
//     identifiants environ dans une même requête) ;
//   - une lecture rend au plus 1 000 lignes, sans le dire.
// Avant : « Mes publications » perdait ses pièces et ses photos 2 à 5 sans
// aucune erreur, et le fil d'un membre qui suit plus de 410 comptes répondait 500.

const ME = "a0000000-0000-4000-8000-000000000001";
const LIMITS: FakeDbOptions = { maxRows: 1000, maxAddress: 15_500, exactDates: true };
const uuid = (kind: string, n: number) => `${kind}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Fake = ReturnType<typeof fakeSupabase>;
let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function postsApp(fake: Fake, logs?: string[]): Promise<FastifyInstance> {
  await app?.close();
  app = Fastify({ logger: logs ? { level: "error", stream: { write: (line: string) => void logs.push(line) } } : false });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: `${id.slice(0, 4)}@example.com` };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  await app.register(postsRoutes);
  await app.ready();
  return app;
}
const get = (target: FastifyInstance, url: string) => target.inject({ method: "GET", url, headers: { "x-test-user": ME } });

const profile = (id: string, username: string): Row => ({ id, username, display_name: username, avatar_url: null, bio: null, is_private: false, discoverable: true });
function post(id: string, author: string, createdAt: string, privacy: PrivacyLevel = "public", extra: Row = {}): Row {
  return {
    id,
    user_id: author,
    type: "lifestyle",
    vault_item_id: null,
    wishlist_item_id: null,
    caption: null,
    media_kind: "photo",
    media_url: `https://stockage.example/post-media/${id}.jpg`,
    media_thumb_url: null,
    media_removed_at: null,
    privacy,
    hidden_at: null,
    created_at: createdAt,
    ...extra,
  };
}

/** Une date comme la base les écrit : jusqu'à six chiffres, sans les zéros de la fin. */
function stamp(ms: number, micros = 0): string {
  const fraction = `${String(ms % 1000).padStart(3, "0")}${String(micros).padStart(3, "0")}`.replace(/0+$/, "");
  return `${new Date(ms).toISOString().slice(0, 19)}${fraction ? `.${fraction}` : ""}+00:00`;
}

describe("Mes publications, au-delà de 400 publications", () => {
  const COUNT = 900;
  const START = Date.UTC(2026, 5, 1);

  /** 900 publications : 3 photos, 2 pièces (une d'une recherche, une de Mes achats) et une personne identifiée chacune ; une sur trois porte une envie. */
  function manyPosts(options: FakeDbOptions): Fake {
    const fake = fakeSupabase(options);
    fake.table("profiles").push(profile(ME, "autrice"));
    for (let i = 0; i < COUNT; i++) {
      const id = uuid("e", i);
      const wish = i % 3 === 0 ? uuid("7", i) : null;
      fake.table("profiles").push(profile(uuid("c", i), `membre_${i}`));
      fake.table("posts").push(post(id, ME, stamp(START + i * 60_000), "public", { wishlist_item_id: wish }));
      if (wish) fake.table("wishlist_items").push({ id: wish, title: `Envie ${i}`, merchant_name: "Boutique", merchant_url: "https://boutique.example/envie", product_match_id: uuid("d", i), price_min: 10, currency: "EUR" });
      for (const position of [2, 1]) fake.table("post_media").push({ post_id: id, position, media_url: `https://stockage.example/${i}-${position}.jpg`, media_thumb_url: `https://stockage.example/${i}-${position}-t.jpg` });
      fake.table("post_people_tags").push({ post_id: id, user_id: uuid("c", i), created_at: stamp(START) });
      fake.table("post_tagged_pieces").push(
        { id: uuid("1", i * 2 + 1), post_id: id, vault_item_id: uuid("f", i), product_match_id: null, position: 1 },
        { id: uuid("1", i * 2), post_id: id, vault_item_id: null, product_match_id: uuid("d", i), position: 0 }
      );
      fake.table("vault_items").push({ id: uuid("f", i), title: `Achat ${i}`, verified: false, image_url: "https://boutique.example/achat.jpg", product_match_id: null });
      fake.table("product_matches").push({ id: uuid("d", i), product_name: `Veste ${i}`, image_url: "https://boutique.example/v.jpg", image_hd_url: null, merchant_name: "Boutique", merchant_url: `https://boutique.example/${i}` });
      fake.table("affiliate_links").push({ product_match_id: uuid("d", i), affiliate_url: `https://partenaire.example/${i}` });
    }
    return fake;
  }

  it("900 publications : chacune garde ses pièces, ses photos et ses personnes, dans le même ordre, exactement comme sans limite", async () => {
    const res = await get(await postsApp(manyPosts(LIMITS)), "/api/posts/mine");
    expect(res.statusCode, res.body).toBe(200);
    const posts = res.json() as Post[];
    expect(posts.map((p) => p.id)).toEqual(Array.from({ length: COUNT }, (_, i) => uuid("e", COUNT - 1 - i)));
    expect(posts.filter((p) => p.taggedPieces.length === 2)).toHaveLength(COUNT);
    expect(posts.filter((p) => p.media?.length === 3)).toHaveLength(COUNT);
    expect(posts.filter((p) => p.people?.length === 1)).toHaveLength(COUNT);
    const first = posts[0]!;
    expect(first.taggedPieces.map((piece) => piece.productName)).toEqual([`Veste ${COUNT - 1}`, `Achat ${COUNT - 1}`]);
    expect(first.media?.map((photo) => photo.url)).toEqual([`https://stockage.example/post-media/${first.id}.jpg`, `https://stockage.example/${COUNT - 1}-1.jpg`, `https://stockage.example/${COUNT - 1}-2.jpg`]);
    // La même base sans aucune limite : la réponse est la même, au caractère près.
    const unlimited = await get(await postsApp(manyPosts({ exactDates: true })), "/api/posts/mine");
    expect(res.body).toBe(unlimited.body);
  });

  it("460 publications de dix pièces, cinq photos et cinq personnes, le maximum : aucune incomplète (une lecture s'arrête à 1 000 lignes sans le dire)", async () => {
    const fake = fakeSupabase(LIMITS);
    const FULL = 460;
    fake.table("profiles").push(profile(ME, "autrice"));
    for (let i = 0; i < FULL; i++) {
      const id = uuid("e", i);
      fake.table("profiles").push(profile(uuid("c", i), `membre_${i}`));
      fake.table("posts").push(post(id, ME, stamp(START + i * 60_000)));
      for (let k = 0; k < 10; k++) {
        const match = uuid("d", i * 10 + k);
        fake.table("post_tagged_pieces").push({ id: uuid("1", i * 10 + k), post_id: id, vault_item_id: null, product_match_id: match, position: k });
        fake.table("product_matches").push({ id: match, product_name: `Veste ${k}`, image_url: "https://boutique.example/v.jpg", image_hd_url: null, merchant_name: "Boutique", merchant_url: "https://boutique.example/v" });
        fake.table("affiliate_links").push({ product_match_id: match, affiliate_url: "https://partenaire.example/v" });
      }
      for (let k = 1; k < 5; k++) fake.table("post_media").push({ post_id: id, position: k, media_url: `https://stockage.example/${i}-${k}.jpg`, media_thumb_url: `https://stockage.example/${i}-${k}-t.jpg` });
      for (let k = 0; k < 5; k++) fake.table("post_people_tags").push({ post_id: id, user_id: uuid("c", (i + k * 90) % FULL), created_at: stamp(START) });
    }
    const res = await get(await postsApp(fake), "/api/posts/mine");
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    const posts = res.json() as Post[];
    expect(posts).toHaveLength(FULL);
    const names = Array.from({ length: 10 }, (_, k) => `Veste ${k}`).join();
    expect(posts.filter((p) => p.taggedPieces.map((piece) => piece.productName).join() !== names || !p.taggedPieces.every((piece) => piece.isAffiliate))).toEqual([]);
    expect(posts.filter((p) => p.media?.length !== 5)).toEqual([]);
    expect(posts.filter((p) => p.people?.length !== 5)).toEqual([]);
  });

  it("900 publications : la base n'a jamais plus d'une vingtaine de lectures à la fois pour cette demande (45 sans places partagées), et la réponse est la même", async () => {
    const fake = manyPosts(LIMITS);
    const counted = atOnce(fake.db);
    const target = await postsApp({ ...fake, db: counted.db });
    // Les sondes de la base sont connues après une première demande.
    const first = await get(target, "/api/posts/mine");
    counted.reset();
    const res = await get(target, "/api/posts/mine");
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(first.body);
    expect(counted.reads.total).toBeGreaterThan(100);
    // Les douze places partagées, et les lectures d'un seul lot ou qui comptent (« j'aime », commentaires, blocages), qui n'attendent pas.
    expect(counted.reads.most).toBeLessThanOrEqual(SHARED_READS_AT_ONCE + 8);
  });

  it.each([
    ["post_tagged_pieces", "leurs pièces"],
    ["vault_items", "leurs pièces venues de Mes achats"],
    ["product_matches", "leurs pièces venues d'une recherche"],
  ])("%s illisible : la page s'affiche, et le journal le dit (sans aucun identifiant)", async (table, what) => {
    const fake = manyPosts({ ...LIMITS, failRead: (name) => (name === table ? { code: "57014", message: "délai dépassé" } : null) });
    fake.tables.set("posts", fake.table("posts").slice(0, 3).map((row) => ({ ...row, wishlist_item_id: null })));
    const logs: string[] = [];
    const res = await get(await postsApp(fake, logs), "/api/posts/mine");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(3);
    const line = logs.find((entry) => entry.includes(`Publications sans ${what} : lecture impossible`));
    expect(line).toBeDefined();
    expect(JSON.parse(line!)).toMatchObject({ code: "57014", posts: 3 });
    expect(line).not.toContain(uuid("e", 0));
  });
});

describe("le fil d'un membre qui suit beaucoup de comptes", () => {
  /** Suite de nombres toujours la même (aucun hasard dans un test). */
  function numbers(seed: number) {
    let state = seed;
    return (max: number) => ((state = (state * 1_103_515_245 + 12_345) % 2_147_483_648), Math.floor((state / 2_147_483_648) * max));
  }

  /** `follows` comptes suivis et 400 publications ; rend aussi le fil attendu, calculé sans la route. */
  function feed(follows: number, options: FakeDbOptions = LIMITS) {
    const random = numbers(follows + 7);
    const fake = fakeSupabase(options);
    fake.table("profiles").push(profile(ME, "lectrice"));
    for (let i = 0; i < follows + 20; i++) fake.table("profiles").push(profile(uuid("c", i), `membre_${i}`));
    // Les 20 derniers comptes ne sont pas suivis.
    for (let i = 0; i < follows; i++) fake.table("follows").push({ follower_id: ME, followee_id: uuid("c", i), created_at: stamp(0) });
    const expected: { id: string; at: number }[] = [];
    const start = Date.UTC(2026, 10, 1);
    for (let i = 0; i < 400; i++) {
      const own = random(10) === 0;
      const author = own ? -1 : random(follows + 20);
      const privacy = (["public", "followers", "private"] as const)[random(3)]!;
      const [ms, micros] = [start + i * (1 + random(2_000)) + i * 2_000, random(1_000)];
      const hidden = random(12) === 0;
      const reported = !own && random(15) === 0;
      const id = uuid("e", (i * 37) % 400);
      fake.table("posts").push(post(id, own ? ME : uuid("c", author), stamp(ms, micros), privacy, { hidden_at: hidden ? stamp(0) : null }));
      if (reported) fake.table("reports").push({ reporter_id: ME, target_type: "post", target_id: id, reason: "spam", created_at: stamp(ms) });
      if (!hidden && !reported && (own || (author < follows && privacy !== "private"))) expected.push({ id, at: ms * 1000 + micros });
    }
    return { fake, expected: expected.sort((a, b) => b.at - a.at).map((entry) => entry.id) };
  }

  /** Le fil entier, page après page, comme l'app le fait défiler. */
  async function wholeFeed(fake: Fake) {
    const target = await postsApp(fake);
    const pages: string[][] = [];
    let cursor: string | null = null;
    do {
      const res = await get(target, `/api/feed${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      expect(res.statusCode, res.body).toBe(200);
      const page = res.json() as { posts: Post[]; nextCursor: string | null };
      pages.push(page.posts.map((p) => p.id));
      cursor = page.nextCursor;
    } while (cursor && pages.length < 60);
    return pages;
  }

  it.each([[149], [150], [151], [430], [1200]])("%i comptes suivis : le fil entier, sans doublon, sans trou, dans l'ordre", async (follows) => {
    const { fake, expected } = feed(follows);
    const pages = await wholeFeed(fake);
    expect(expected.length).toBeGreaterThan(60);
    expect(pages.flat()).toEqual(expected);
    // Toutes les pages sont pleines, sauf la dernière.
    expect(pages.slice(0, -1).every((page) => page.length === 15)).toBe(true);
  });

  it("des publications dans la même milliseconde, venues de lots différents : rangées à la microseconde, sans doublon ni trou", async () => {
    const FOLLOWS = 300;
    const fake = fakeSupabase(LIMITS);
    fake.table("profiles").push(profile(ME, "lectrice"));
    for (let i = 0; i < FOLLOWS; i++) {
      fake.table("profiles").push(profile(uuid("c", i), `membre_${i}`));
      fake.table("follows").push({ follower_id: ME, followee_id: uuid("c", i), created_at: stamp(0) });
    }
    // Cinq publications par milliseconde (trois « cinq » par page de quinze), un lot sur deux, écrites avec ou sans zéros à la fin.
    const start = Date.UTC(2026, 10, 1, 12);
    const expected: { id: string; at: number }[] = [];
    for (let i = 0; i < 90; i++) {
      const [ms, micros] = [start + Math.floor(i / 5), [250, 0, 999, 40, 5][i % 5]!];
      fake.table("posts").push(post(uuid("e", i), uuid("c", i % 2 === 0 ? i : FOLLOWS - 1 - i), stamp(ms, micros)));
      expected.push({ id: uuid("e", i), at: ms * 1000 + micros });
    }
    const pages = await wholeFeed(fake);
    expect(pages.map((page) => page.length)).toEqual([15, 15, 15, 15, 15, 15]);
    expect(pages.flat()).toEqual(expected.sort((a, b) => b.at - a.at).map((entry) => entry.id));
  });

  it("un seul lot illisible : une erreur à réessayer, jamais un fil auquel il manque des comptes", async () => {
    let reads = 0;
    const { fake } = feed(430, { ...LIMITS, failRead: (table) => (table === "posts" && ++reads === 2 ? { code: "57014", message: "délai dépassé" } : null) });
    const res = await get(await postsApp(fake), "/api/feed");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: "internal_error" });
  });

  it("jusqu'à 150 comptes suivis : toujours une seule lecture des publications", async () => {
    let reads = 0;
    const { fake } = feed(150, { ...LIMITS, failRead: (table) => (table === "posts" && (reads += 1), null) });
    expect((await get(await postsApp(fake), "/api/feed")).statusCode).toBe(200);
    expect(reads).toBe(1);
  });
});

describe("readByIds : une lecture par lots", () => {
  const ids = Array.from({ length: 1_000 }, () => randomUUID());

  it("rend les lignes dans l'ordre des lots, même si le premier répond en dernier, avec quatre lectures à la fois au plus", async () => {
    let running = 0;
    let most = 0;
    const sizes: number[] = [];
    const { data, error } = await readByIds(ids, async (part) => {
      sizes.push(part.length);
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, part[0] === ids[0] ? 20 : 1));
      running -= 1;
      return { data: part.map((id) => ({ id })), error: null };
    });
    expect(error).toBeNull();
    expect(data!.map((row) => row.id)).toEqual(ids);
    expect(sizes).toEqual([...Array.from({ length: 6 }, () => ID_BATCH_SIZE), 100]);
    expect(most).toBe(4);
  });

  it("un lot en échec : son erreur, et aucune ligne (jamais une liste à trous)", async () => {
    const answer = await readByIds(ids, async (part) => (part.includes(ids[200]!) ? { data: null, error: { code: "57014" } } : { data: part, error: null }));
    expect(answer).toEqual({ data: null, error: { code: "57014" } });
  });

  it("aucun identifiant : aucune lecture", async () => {
    let reads = 0;
    expect(await readByIds([], async () => ((reads += 1), { data: [], error: null }))).toEqual({ data: [], error: null });
    expect(reads).toBe(0);
  });
});

describe("sharingReads : les longues listes d'une même demande se partagent les mêmes places", () => {
  const ids = Array.from({ length: 1_000 }, (_, i) => uuid("a", i));
  const rows = (part: string[]) => ({ data: part.map((id) => ({ id })), error: null });

  /** Une base inventée qui note combien de lectures elle fait à la fois. */
  function base() {
    const seen = { now: 0, most: 0 };
    const read = (cost: number) => async (part: string[]) => {
      seen.most = Math.max(seen.most, (seen.now += cost));
      await new Promise((resolve) => setTimeout(resolve, 2));
      seen.now -= cost;
      return rows(part);
    };
    return { seen, read };
  }

  it("cinq listes de sept lots, dont une qui fait sept lectures par lot : douze lectures à la fois au plus, chaque liste entière et dans l'ordre", async () => {
    const { seen, read } = base();
    const lists = await sharingReads(() => Promise.all([...[1, 1, 1, 1].map((cost) => readByIds(ids, read(cost))), readByIds(ids, read(7), ID_BATCH_SIZE, 7)]));
    expect(SHARED_READS_AT_ONCE).toBe(12);
    expect(seen).toEqual({ now: 0, most: 12 });
    for (const list of lists) expect(list).toEqual(rows(ids));
  });

  it("deux demandes ne s'attendent pas ; une liste d'un seul lot n'attend jamais", async () => {
    const { seen, read } = base();
    const demand = () => sharingReads(() => Promise.all([1, 1, 1].map((cost) => readByIds(ids, read(cost)))));
    await Promise.all([demand(), demand()]);
    expect(seen.most).toBe(24);

    // Toutes les places prises par des lectures qui ne répondent pas encore.
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await sharingReads(async () => {
      const long = Promise.all([1, 2, 3].map(() => readByIds(ids, async (part) => (await held, rows(part)))));
      expect(await readByIds(ids.slice(0, ID_BATCH_SIZE), async (part) => rows(part))).toEqual(rows(ids.slice(0, ID_BATCH_SIZE)));
      answer();
      await long;
    });
  });

  it("une lecture qui échoue ou qui lève rend sa place ; une liste lue pendant une autre, ou plus gourmande que la limite, ne bloque rien", async () => {
    await sharingReads(async () => {
      for (let i = 0; i < SHARED_READS_AT_ONCE; i++) {
        await expect(readByIds(ids, async () => Promise.reject(new Error("panne inventée")))).rejects.toThrow("panne inventée");
        expect((await readByIds(ids, async () => ({ data: null, error: { code: "57014" } }))).error).toEqual({ code: "57014" });
      }
      const nested = await Promise.all([1, 2, 3, 4].map(() => readByIds(ids, (part) => readByIds(part, async (few) => rows(few), 10))));
      for (const list of nested) expect(list).toEqual(rows(ids));
      expect(await readByIds(ids, async (part) => rows(part), ID_BATCH_SIZE, SHARED_READS_AT_ONCE + 5)).toEqual(rows(ids));
    });
  });
});
