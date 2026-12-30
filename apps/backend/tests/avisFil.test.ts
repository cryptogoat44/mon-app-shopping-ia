import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post, PostTryonVote } from "@monapp/shared-types";
import moderationPlugin from "../src/plugins/moderation.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import accountRoutes from "../src/routes/account.js";
import moderationRoutes from "../src/routes/moderation.js";
import postsRoutes from "../src/routes/posts.js";
import reportsRoutes from "../src/routes/reports.js";
import savedPostsRoutes from "../src/routes/savedPosts.js";
import tryonPostsRoutes from "../src/routes/tryonPosts.js";
import usersRoutes from "../src/routes/users.js";
import { withAffiliateLinks } from "../src/lib/affiliation/replyLinks.js";
import { resetCommentThreadsProbe } from "../src/lib/comments.js";
import { collectExport } from "../src/lib/exportData.js";
import { requestLogFields, scrubLogLine, withoutErrorDetails } from "../src/lib/logPrivacy.js";
import { readPostCards } from "../src/lib/messageActions.js";
import { EN_MESSAGES } from "../src/lib/messages.js";
import { buildModerationItems, type QueueRow } from "../src/lib/moderationQueue.js";
import { MULTIPART_LIMITS } from "../src/lib/multipartErrors.js";
import { PHOTO_SIZES } from "../src/lib/photos.js";
import { resetPostExtrasProbe } from "../src/lib/postExtras.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { resetSavedPostsProbe } from "../src/lib/savedPosts.js";
import { AI_DIGITAL_SOURCE_TYPE, addAiBand } from "../src/lib/tryon/band.js";
import { TRYON_CONSENT_VERSION, type TryonConfigState } from "../src/lib/tryon/config.js";
import { OWN_RESULT_MAX_AGE_MS, resultFingerprint } from "../src/lib/tryon/ownResult.js";
import { publishTryon, resetPublishing } from "../src/lib/tryon/posts.js";
import { TRYON_FILE_PREFIX, hideTryonPicturesFromOlderApps, withoutTryonPictures } from "../src/lib/tryon/publishedImage.js";
import { SENT_RESULTS_FOLDER } from "../src/lib/tryon/resultFiles.js";
import { SHARED_PIECES_MAX, resetSharing } from "../src/lib/tryon/shares.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";
import { tryonPostsRpc, type FakeTryonPostsOptions } from "./fakeTryonPosts.js";

// « Avis dans le Fil » (migration 0067, demande du fondateur du 30 décembre
// 2026) : publier l'image d'un essai avec les pièces essayées, et demander un
// avis. SANS base ni réseau : les vraies routes sur une fausse base en
// mémoire. Les images sont des aplats de couleur, jamais une personne. La
// migration elle-même a été essayée sur une base Postgres jetable.

const downloads = vi.hoisted(() => ({ images: new Map<string, Buffer>() }));
vi.mock("../src/lib/publicImage.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/publicImage.js")>();
  return {
    ...original,
    downloadPublicImage: async (url: string) => {
      const image = downloads.images.get(url);
      if (!image) throw new original.PublicImageError("Image refusée", 403);
      return image;
    },
  };
});

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CHLOE = "c0000000-0000-4000-8000-000000000003";
const ADMIN = "d0000000-0000-4000-8000-000000000004";
const SEARCH = "5e000000-0000-4000-8000-000000000001";
const SINCE = "2026-10-01T00:00:00+00:00";
/** La photo d'une publication ordinaire : un nom au hasard, sans rien qui dise un essai. */
const ORDINARY = `${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${ALICE}/c0c0c0c0-0000-4000-8000-000000000001.jpg`;
/** Une image d'essai, telle que le serveur la rend : son bandeau compris. */
const tried = async (background: string, width = 600, height = 900): Promise<Buffer> =>
  addAiBand(await sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer(), "fr");
/** Trois essais d'Alice : la pièce, et l'image rendue. */
const TRIES = [
  { item: "11000000-0000-4000-8000-000000000001", event: "7e000000-0000-4000-8000-000000000001", title: "Robe écossaise", shop: "https://maison-riviere.example/robe", image: await tried("#c08040") },
  { item: "11000000-0000-4000-8000-000000000002", event: "7e000000-0000-4000-8000-000000000002", title: "Veste en daim", shop: "https://maison-riviere.example/veste", image: await tried("#40a060") },
  { item: "11000000-0000-4000-8000-000000000003", event: "7e000000-0000-4000-8000-000000000003", title: "Manteau long", shop: "https://maison-riviere.example/manteau", image: await tried("#6080d0") },
] as const;
const [DRESS, JACKET, COAT] = TRIES;
const FREE_PHOTO = await sharp({ create: { width: 600, height: 900, channels: 3, background: "#777777" } }).jpeg().toBuffer();
const GARMENT = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#203040" } }).jpeg().toBuffer();

const ON: TryonConfigState = {
  state: "ready",
  config: {
    provider: "fake",
    apiKey: null,
    apiBaseUrl: "https://api.fashn.ai",
    freePerMonth: 5,
    bonusPerPurchase: 5,
    bonusValidityDays: 365,
    requireBuyLink: true,
    monthlyBudgetUsd: 100,
    alertThreshold: 0.8,
    pricePerCreditUsd: 0.075,
    minProviderCredits: 20,
    timeZone: "Europe/Paris",
  },
};

/** Alice a fait trois essais ; Bob et Chloé la suivent. */
function seeded({ options = {}, posts = {}, finishedAt = new Date().toISOString(), without0067 = false }: { options?: FakeDbOptions; posts?: FakeTryonPostsOptions; finishedAt?: string; without0067?: boolean } = {}) {
  let fake!: ReturnType<typeof fakeSupabase>;
  const functions = tryonPostsRpc(() => fake, posts);
  fake = fakeSupabase({ ...options, ...(without0067 ? { missing: ["post_tryons", "post_tryon_votes", ...(options.missing ?? [])] } : { rpc: functions.rpc }) });
  const profile = (id: string, username: string): Row => ({ id, username, display_name: username, avatar_url: null, default_privacy: "followers", is_private: false, messages_from: "everyone", piece_sends_from: "following" });
  fake.table("profiles").push(profile(ALICE, "alice"), profile(BOB, "bob"), profile(CHLOE, "chloe"), profile(ADMIN, "moderation"));
  fake.table("admins").push({ user_id: ADMIN });
  for (const user_id of [ALICE, BOB]) fake.table("tryon_profiles").push({ user_id, age_status: "adult", age_checked_at: SINCE, consent_version: TRYON_CONSENT_VERSION, consent_accepted_at: SINCE, consent_withdrawn_at: null });
  for (const follower of [BOB, CHLOE]) fake.table("follows").push({ follower_id: follower, followee_id: ALICE, created_at: SINCE });
  fake.table("feature_flags").push({ key: "tryon", enabled: true });
  fake.table("product_searches").push({ id: SEARCH, user_id: ALICE });
  for (const { item, event, title, shop, image } of TRIES) {
    fake.table("product_matches").push({ id: item, search_id: SEARCH, product_name: title, brand: null, merchant_name: "Maison Rivière", merchant_url: shop, image_url: `${shop}.jpg`, image_hd_url: null, price_min: 320, price_max: 320, currency: "EUR" });
    fake.table("tryon_events").push({ id: event, user_id: ALICE, item_id: item, status: "succeeded", result_sha256: resultFingerprint(image), finished_at: finishedAt, created_at: finishedAt });
  }
  return { ...fake, table: fake.table, tables: fake.tables, functions };
}
type Fake = ReturnType<typeof seeded>;

let app: FastifyInstance | null = null;
let lines: string[] = [];

async function testApp(fake: Fake): Promise<FastifyInstance> {
  app = Fastify({
    logger: { level: "info", stream: { write: (line: string) => void lines.push(line) }, serializers: { req: requestLogFields }, formatters: { log: withoutErrorDetails }, hooks: { streamWrite: scrubLogLine } },
  });
  await app.register(multipart, { limits: MULTIPART_LIMITS });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: `${id.slice(0, 4)}@example.com` };
  });
  hideTryonPicturesFromOlderApps(app);
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  for (const routes of [postsRoutes, tryonPostsRoutes, usersRoutes, savedPostsRoutes, moderationRoutes, reportsRoutes, accountRoutes]) await app.register(routes);
  await app.ready();
  return app;
}

beforeEach(() => {
  lines = [];
  resetPostExtrasProbe();
  resetCommentThreadsProbe();
  resetSavedPostsProbe();
  resetPublishing();
  resetSharing(ON);
  downloads.images.clear();
  for (const { shop } of TRIES) downloads.images.set(`${shop}.jpg`, GARMENT);
});

afterEach(async () => {
  resetPublishing();
  resetSharing();
  await app?.close();
  app = null;
});

interface Publication {
  from?: string;
  images?: readonly Buffer[];
  fields?: Record<string, string>;
  fileField?: string;
}

function publish(target: FastifyInstance, { from = ALICE, images = [DRESS.image], fields = {}, fileField = "images" }: Publication = {}) {
  const boundary = "limiteFil";
  const parts: Buffer[] = Object.entries({ privacy: "followers", ask: "1", ...fields }).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  for (const image of images) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="essai.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), image, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return target.inject({ method: "POST", url: "/api/tryon/posts?v=3", headers: { "x-test-user": from, "content-type": `multipart/form-data; boundary=${boundary}` }, payload: Buffer.concat(parts) });
}
/** Une app à jour ; `v` null : une app d'avant « Avis dans le Fil ». */
const get = (target: FastifyInstance, user: string, url: string, v: string | null = "3") => target.inject({ method: "GET", url, query: v === null ? {} : { v }, headers: { "x-test-user": user } });
const remove = (target: FastifyInstance, user: string, url: string, payload?: object) => target.inject({ method: "DELETE", url, headers: { "x-test-user": user }, ...(payload ? { payload } : {}) });
const answer = (target: FastifyInstance, user: string, postId: string, choice: unknown) => target.inject({ method: "POST", url: `/api/posts/${postId}/tryon-vote`, headers: { "x-test-user": user }, payload: { choice } as object });
const postFor = async (target: FastifyInstance, user: string, postId: string) => (await get(target, user, `/api/posts/${postId}`)).json() as Post;
const filesOf = (fake: Fake) => [...fake.files.keys()];

/** Une publication réussie. */
async function published(target: FastifyInstance, options: Publication = {}): Promise<Post> {
  const res = await publish(target, options);
  expect(res.statusCode).toBe(201);
  return res.json() as Post;
}
/** Rien n'est resté : ni publication, ni essai, ni fichier. */
function expectNothing(fake: Fake) {
  for (const name of ["posts", "post_media", "post_tryons", "post_tagged_pieces"]) expect([name, fake.table(name)]).toEqual([name, []]);
  expect(filesOf(fake)).toEqual([]);
}

describe("publier un essai", () => {
  it("une image : une photo ordinaire, avec sa pièce et « Oui » ou « Non »", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const post = await published(target, { fields: { caption: "  Je la prends ?  " } });
    expect(post).toMatchObject({ type: "lifestyle", caption: "Je la prends ?", privacy: "followers", mediaRemoved: false, reactionCount: 0, author: { id: ALICE, username: "alice" } });
    expect(post).not.toHaveProperty("media");
    const piece = { title: "Robe écossaise", merchantName: "Maison Rivière", merchantUrl: DRESS.shop, isAffiliate: false, productMatchId: DRESS.item, priceMin: 320, currency: "EUR" };
    expect(post.tryon).toEqual({ pieces: [expect.objectContaining(piece)], vote: { kind: "yes_no", counts: [0, 0], choice: null } });
    // La pièce est montrée par la copie de Spotto, dans le dossier du membre, jamais par l'adresse de la boutique.
    for (const url of [post.mediaUrl, post.mediaThumbUrl, post.tryon!.pieces[0]!.imageUrl, post.tryon!.pieces[0]!.imageThumbUrl]) {
      expect(url).toMatch(new RegExp(`^${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${ALICE}/`));
    }
    // Une app plus ancienne reçoit la même pièce, taguée.
    expect(post.taggedPieces).toEqual([expect.objectContaining({ productName: "Robe écossaise", productMatchId: DRESS.item })]);
    expect(filesOf(fake)).toHaveLength(4);
    // Jamais dans le dossier des messages, purgé à 30 jours.
    expect(filesOf(fake).some((key) => key.includes(SENT_RESULTS_FOLDER))).toBe(false);
  });

  it("l'image publiée garde son bandeau et sa mention « produite par une IA », même réduite", async () => {
    const fake = seeded();
    const large = await tried("#c08040", 1800, 2700);
    fake.table("tryon_events")[0]!.result_sha256 = resultFingerprint(large);
    const post = await published(await testApp(fake), { images: [large] });
    for (const [url, side] of [
      [post.mediaUrl, PHOTO_SIZES.display],
      [post.mediaThumbUrl, PHOTO_SIZES.thumb],
    ] as const) {
      const file = fake.files.get(decodeURIComponent(url!.split("/public/")[1]!))!;
      const { width, height, xmpAsString } = await sharp(file).metadata();
      expect(height).toBe(side);
      expect(xmpAsString).toContain(AI_DIGITAL_SOURCE_TYPE);
      const { data } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
      const at = (x: number, y: number) => data[(y * width + x) * 3]!;
      // L'image (rouge 192), puis le bandeau sombre, jusqu'au bas.
      expect(at(4, Math.round(height / 2))).toBeGreaterThan(170);
      expect(at(4, height - 3)).toBeLessThan(90);
    }
  });

  it("plusieurs images : une pièce par image, dans l'ordre, et « Laquelle ? »", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const post = await published(target, { images: [COAT.image, DRESS.image, JACKET.image] });
    expect(post.tryon!.pieces.map((piece) => piece.title)).toEqual(["Manteau long", "Robe écossaise", "Veste en daim"]);
    expect(post.tryon!.vote).toEqual({ kind: "which", counts: [0, 0, 0], choice: null });
    expect(post.media).toHaveLength(3);
    expect(post.media![0]).toEqual({ url: post.mediaUrl, thumbUrl: post.mediaThumbUrl });
    // L'image n montre la couleur de l'essai n.
    const reds = await Promise.all(post.media!.map(async ({ url }) => (await sharp(fake.files.get(url.split("/public/")[1]!)!).extract({ left: 0, top: 0, width: 20, height: 20 }).stats()).channels[0]!.mean));
    for (const [index, red] of [0x60, 0xc0, 0x40].entries()) expect(Math.abs(reds[index]! - red)).toBeLessThan(12);
    expect(filesOf(fake)).toHaveLength(12);
  });

  it("sans question, ou sans visibilité envoyée : aucun avis demandé, la visibilité du réglage du membre", async () => {
    const fake = seeded();
    fake.table("profiles")[0]!.default_privacy = "private";
    const target = await testApp(fake);
    const boundary = "limiteFil";
    const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), DRESS.image, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    const res = await target.inject({ method: "POST", url: "/api/tryon/posts", headers: { "x-test-user": ALICE, "content-type": `multipart/form-data; boundary=${boundary}` }, payload });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ privacy: "private", caption: null, tryon: { vote: null } });
    expect((await published(target, { fields: { ask: "0" } })).tryon!.vote).toBeNull();
  });

  it("une image avec plusieurs pièces (le miroir) : toutes, dans l'ordre, sans doublon", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    // Une autre preuve que l'essayage photo : la publication ne change pas.
    const images = [{ image: DRESS.image, itemIds: [JACKET.item, DRESS.item, JACKET.item] }];
    const done = await publishTryon(target, target.log, ALICE, { images, caption: null, privacy: "public", ask: true });
    expect(done).toHaveProperty("post");
    const row = fake.table("post_tryons")[0]!;
    expect((row.pieces as Row[]).map((piece) => piece.title)).toEqual(["Veste en daim", "Robe écossaise"]);
    expect(row.vote).toBe("yes_no");
  });
});

describe("seules les images exactes de ses essais, dans les 24 heures, entrent", () => {
  it("une photo libre, un octet changé, l'essai d'un autre, un essai trop ancien, une seule fausse sur deux : refusés, rien n'est écrit", async () => {
    const old = new Date(Date.now() - OWN_RESULT_MAX_AGE_MS - 60_000).toISOString();
    const cases: [string, Fake, Publication][] = [
      ["photo libre", seeded(), { images: [FREE_PHOTO] }],
      ["un octet changé", seeded(), { images: [Buffer.concat([DRESS.image, Buffer.from([0])])] }],
      ["l'essai d'Alice publié par Bob", seeded(), { from: BOB }],
      ["essai trop ancien", seeded({ finishedAt: old }), {}],
      ["une photo libre à côté d'un essai", seeded(), { images: [DRESS.image, FREE_PHOTO] }],
    ];
    for (const [name, fake, options] of cases) {
      const target = await testApp(fake);
      const res = await publish(target, options);
      expect([name, res.statusCode, res.json().error]).toEqual([name, 403, "tryon_image_unknown"]);
      expect(fake.uploads).toEqual([]);
      expectNothing(fake);
      await target.close();
    }
  });

  it("un envoi mal formé est refusé", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const refused = async (options: Publication) => {
      const res = await publish(target, options);
      return [res.statusCode, res.json().error];
    };
    const invalid = [400, "invalid_body"];
    expect(await refused({ images: [] })).toEqual(invalid);
    expect(await refused({ images: [Buffer.alloc(0)] })).toEqual(invalid);
    expect(await refused({ fileField: "image" })).toEqual(invalid);
    expect(await refused({ images: [DRESS.image, DRESS.image] })).toEqual(invalid);
    expect(await refused({ images: Array.from({ length: SHARED_PIECES_MAX + 1 }, () => DRESS.image) })).toEqual(invalid);
    expect(await refused({ fields: { privacy: "amis" } })).toEqual(invalid);
    expect(await refused({ fields: { ask: "oui" } })).toEqual(invalid);
    expect(await refused({ fields: { itemId: DRESS.item } })).toEqual(invalid);
    expect(await refused({ fields: { caption: "a".repeat(281) } })).toEqual(invalid);
    expect(await refused({ fields: { caption: "connard" } })).toEqual([400, "content_not_allowed"]);
    expect((await target.inject({ method: "POST", url: "/api/tryon/posts", headers: { "x-test-user": ALICE }, payload: { ask: "1" } })).statusCode).toBe(400);
    expect((await target.inject({ method: "POST", url: "/api/tryon/posts" })).statusCode).toBe(401);
    expect(fake.uploads).toEqual([]);
  });

  it("un compte suspendu ne publie pas ; la limite est celle des publications", async () => {
    const fake = seeded();
    fake.table("suspensions").push({ user_id: ALICE, moderation_action_id: DRESS.event });
    const target = await testApp(fake);
    expect((await publish(target)).json().error).toBe("account_suspended");
    const source = readFileSync(new URL("../src/routes/tryonPosts.ts", import.meta.url), "utf8");
    expect(source).toContain('config: { rateLimitName: "pieceTag" }');
    expect(source).toContain('config: { rateLimitName: "postVote" }');
  });
});

describe("tout ou rien", () => {
  it("l'image d'une pièce est introuvable, ou la pièce n'est plus là : refusé, rien ne reste", async () => {
    const fake = seeded();
    downloads.images.delete(`${JACKET.shop}.jpg`);
    const target = await testApp(fake);
    const both = { images: [DRESS.image, JACKET.image] };
    let res = await publish(target, both);
    expect([res.statusCode, res.json().error]).toEqual([422, "wish_image_unavailable"]);
    expectNothing(fake);
    fake.tables.set("product_matches", fake.table("product_matches").filter((row) => row.id !== JACKET.item));
    res = await publish(target, both);
    expect([res.statusCode, res.json().error]).toEqual([404, "product_match_not_found"]);
    expectNothing(fake);
  });

  it("la base refuse, ou sa réponse se perd après l'écriture : ni publication, ni fichier", async () => {
    for (const posts of [{ failing: ["tryon_post_publish"] }, { lost: true }]) {
      const fake = seeded({ posts });
      const target = await testApp(fake);
      const res = await publish(target, { images: [DRESS.image, COAT.image] });
      expect(res.statusCode).toBe(500);
      expect(fake.uploads).toHaveLength(8);
      expectNothing(fake);
      await target.close();
    }
  });
});

describe("répondre", () => {
  it("les nombres n'apparaissent qu'après avoir répondu ; l'auteur les voit toujours ; on peut changer d'avis", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target);
    expect((await postFor(target, BOB, id)).tryon!.vote).toEqual({ kind: "yes_no", counts: null, choice: null });
    const first = await answer(target, BOB, id, 0);
    expect([first.statusCode, first.json()]).toEqual([200, { kind: "yes_no", counts: [1, 0], choice: 0 } satisfies PostTryonVote]);
    expect((await answer(target, CHLOE, id, 1)).json()).toEqual({ kind: "yes_no", counts: [1, 1], choice: 1 });
    expect((await answer(target, BOB, id, 1)).json()).toEqual({ kind: "yes_no", counts: [0, 2], choice: 1 });
    expect((await postFor(target, BOB, id)).tryon!.vote).toEqual({ kind: "yes_no", counts: [0, 2], choice: 1 });
    expect((await postFor(target, ALICE, id)).tryon!.vote).toEqual({ kind: "yes_no", counts: [0, 2], choice: null });
    // Une réponse par membre ; personne n'est prévenu, et rien ne dit qui a répondu quoi.
    expect(fake.table("post_tryon_votes")).toHaveLength(2);
    expect(fake.table("notifications")).toEqual([]);
    expect(JSON.stringify(await postFor(target, ALICE, id))).not.toContain(BOB);
  });

  it("« Laquelle ? » : une réponse par pièce, jamais une pièce qui n'existe pas", async () => {
    const target = await testApp(seeded());
    const { id } = await published(target, { images: [DRESS.image, JACKET.image, COAT.image] });
    expect((await answer(target, BOB, id, 2)).json()).toEqual({ kind: "which", counts: [0, 0, 1], choice: 2 });
    for (const choice of [3, -1, 1.5, "1", null, 5]) expect([choice, (await answer(target, BOB, id, choice)).json().error]).toEqual([choice, "invalid_body"]);
    const single = await published(target);
    expect((await answer(target, BOB, single.id, 2)).statusCode).toBe(400);
  });

  it("jamais sur la sienne, ni sans question, ni sur une publication qu'on ne voit pas", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target);
    const own = await answer(target, ALICE, id, 0);
    expect([own.statusCode, own.json().message]).toEqual([400, "Vous ne pouvez pas répondre à votre propre publication."]);
    const silent = await published(target, { fields: { ask: "0" } });
    const gone = async (user: string, postId: string) => (await answer(target, user, postId, 0)).json().error;
    expect(await gone(BOB, silent.id)).toBe("post_not_found");
    // Pas abonné ; privée ; masquée par la modération ; blocage ; inconnue.
    expect(await gone(ADMIN, id)).toBe("post_not_found");
    const row = fake.table("posts").find((post) => post.id === id)!;
    row.privacy = "private";
    expect(await gone(BOB, id)).toBe("post_not_found");
    Object.assign(row, { privacy: "public", hidden_at: SINCE });
    expect(await gone(BOB, id)).toBe("post_not_found");
    row.hidden_at = null;
    fake.table("blocks").push({ blocker_id: ALICE, blocked_id: BOB, created_at: SINCE });
    expect(await gone(BOB, id)).toBe("post_not_found");
    expect(await gone(CHLOE, DRESS.event)).toBe("post_not_found");
    fake.table("suspensions").push({ user_id: CHLOE, moderation_action_id: DRESS.event });
    expect(await gone(CHLOE, id)).toBe("account_suspended");
    expect(fake.table("post_tryon_votes")).toEqual([]);
  });

  it("bloquer, puis débloquer quelqu'un ne dit jamais ce qu'il a répondu : les nombres ne bougent pas", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target);
    await answer(target, BOB, id, 0);
    await answer(target, CHLOE, id, 1);
    const counts = async (user: string) => (await postFor(target, user, id)).tryon!.vote!.counts;
    const before = [await counts(ALICE), await counts(CHLOE)];
    // L'autrice bloque Bob ; Chloé aussi.
    for (const blocker_id of [ALICE, CHLOE]) fake.table("blocks").push({ blocker_id, blocked_id: BOB, created_at: SINCE });
    expect([await counts(ALICE), await counts(CHLOE)]).toEqual(before);
    fake.tables.set("blocks", []);
    expect([await counts(ALICE), await counts(CHLOE)]).toEqual(before);
    // Le SQL suit la même règle.
    const sql = readFileSync(new URL("../supabase/migrations/0067_avis_fil.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
    expect(sql).not.toContain("blocks");
  });
});

describe("lire : partout où une publication s'affiche, une seule lecture par page", () => {
  it("fil, profil, ses publications, enregistrées et publication seule", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const first = await published(target);
    await published(target, { images: [DRESS.image, COAT.image] });
    fake.table("posts").push({ ...fake.table("posts")[0]!, id: ADMIN, caption: "Une photo ordinaire", media_url: ORDINARY, media_thumb_url: null });
    fake.table("saved_posts").push({ user_id: BOB, post_id: first.id, collection_id: null, created_at: SINCE });
    const pages: [string, string, number, number][] = [
      ["/api/feed", BOB, 3, 2],
      [`/api/users/${ALICE}/posts`, BOB, 3, 2],
      ["/api/posts/mine", ALICE, 3, 2],
      ["/api/saved-posts", BOB, 1, 1],
    ];
    for (const [url, user, total, tryons] of pages) {
      fake.functions.calls.length = 0;
      const body = (await get(target, user, url)).json();
      const posts = (Array.isArray(body) ? body : body.posts) as Post[];
      expect([url, posts.length, posts.filter((post) => post.tryon).length]).toEqual([url, total, tryons]);
      expect([url, fake.functions.calls]).toEqual([url, ["tryon_posts_read"]]);
    }
    // Une photo ordinaire ne lit rien de l'essayage.
    fake.functions.calls.length = 0;
    expect((await postFor(target, BOB, ADMIN)).tryon).toBeUndefined();
    expect(fake.functions.calls).toEqual([]);
  });

  it("lecture impossible : la page reste, et l'essai se dit toujours un essai", async () => {
    let broken = false;
    const fake = seeded({ options: { failRead: (table, columns) => (broken && table === "post_tryons" && !columns.includes("vote") ? { code: "57014", message: "panne" } : null) } });
    const target = await testApp(fake);
    const { id } = await published(target);
    // L'avis illisible : l'image et ses pièces, sans question.
    fake.functions.options.failing = ["tryon_posts_read"];
    let feed = await get(target, BOB, "/api/feed");
    expect(feed.statusCode).toBe(200);
    expect(feed.json().posts[0]).toMatchObject({ id, tryon: { pieces: [{ title: "Robe écossaise" }], vote: null } });
    // Les pièces aussi : l'app écrit encore « Image générée par IA ».
    broken = true;
    feed = await get(target, BOB, "/api/feed");
    expect(feed.statusCode).toBe(200);
    expect(feed.json().posts[0]).toMatchObject({ id, tryon: { pieces: [], vote: null }, taggedPieces: [{ productName: "Robe écossaise" }] });
  });

  it("une app qui n'écrirait pas « Image générée par IA » reçoit la publication sans son image, partout ; une photo ordinaire ne change pas", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target, { images: [DRESS.image, COAT.image] });
    fake.table("posts").push({ ...fake.table("posts")[0]!, id: ADMIN, media_url: ORDINARY, media_thumb_url: null, created_at: SINCE });
    fake.table("saved_posts").push({ user_id: BOB, post_id: id, collection_id: null, created_at: SINCE });
    for (const [url, user] of [["/api/feed", BOB], [`/api/users/${ALICE}/posts`, BOB], ["/api/posts/mine", ALICE], ["/api/saved-posts", BOB], [`/api/posts/${id}`, BOB]] as const) {
      for (const v of [null, "2"]) {
        const body = (await get(target, user, url, v)).json();
        const post = [body.posts ?? body].flat().find((one: Post) => one.id === id) as Post;
        expect([url, post.mediaUrl, post.mediaThumbUrl, "media" in post, post.taggedPieces.length]).toEqual([url, null, null, false, 2]);
        expect(JSON.stringify(body)).not.toContain(TRYON_FILE_PREFIX);
      }
    }
    expect((await get(target, BOB, `/api/posts/${ADMIN}`, null)).json()).toMatchObject({ mediaUrl: ORDINARY });
    // Toutes les réponses du serveur, pas seulement celles de ce test.
    expect(readFileSync(new URL("../src/app.ts", import.meta.url), "utf8")).toContain("  hideTryonPicturesFromOlderApps(fastify);");
  });

  it("envoyée dans une conversation : sa carte dit que l'image est un essai", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id, mediaThumbUrl } = await published(target);
    fake.table("posts").push({ ...fake.table("posts")[0]!, id: ADMIN, media_url: ORDINARY, media_thumb_url: null });
    const cards = await readPostCards(target, target.log, [id, ADMIN], BOB);
    expect(cards.get(id)).toMatchObject({ available: true, thumbUrl: mediaThumbUrl, tryon: true });
    expect(cards.get(ADMIN)).toMatchObject({ available: true, thumbUrl: ORDINARY });
    expect(cards.get(ADMIN)).not.toHaveProperty("tryon");
    // Un message reçu par une app plus ancienne ; l'image d'un essai envoyé à un ami, elle, ne change pas (lib/tryon/shares.ts).
    const message = { text: "Regarde", tryon: { image: null, pieces: [] }, post: cards.get(id) };
    expect(withoutTryonPictures({ messages: [message] })).toEqual({ messages: [{ ...message, post: { ...cards.get(id), thumbUrl: null } }] });
    const plain = { messages: [{ text: "Bonjour", post: cards.get(ADMIN) }], at: new Date() };
    expect(withoutTryonPictures(plain)).toBe(plain);
  });

  it("le lien affilié se pose à l'envoi sur les pièces de l'essai ; la base garde le lien de la boutique", async () => {
    const fake = seeded();
    const post = await published(await testApp(fake));
    const linked = withAffiliateLinks(post, (shop) => `https://reseau.example/clic?vers=${encodeURIComponent(shop)}`);
    expect(linked.tryon!.pieces[0]).toMatchObject({ isAffiliate: true, directUrl: DRESS.shop, merchantUrl: expect.stringContaining("reseau.example") });
    expect(post.tryon!.pieces[0]).toMatchObject({ isAffiliate: false, merchantUrl: DRESS.shop });
    expect((fake.table("post_tryons")[0]!.pieces as Row[])[0]).toMatchObject({ merchantUrl: DRESS.shop });
    expect(JSON.stringify(fake.table("post_tryons"))).not.toMatch(/affiliate/i);
  });
});

describe("éteint, base sans 0067, ou accord retiré", () => {
  it("éteint : ni publication, ni réponse ; un essai déjà publié garde ses pièces et sa mention, sans question, et se supprime", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target);
    resetSharing({ state: "off" });
    fake.functions.calls.length = 0;
    for (const res of [await publish(target), await answer(target, BOB, id, 0)]) expect([res.statusCode, res.json().error]).toEqual([404, "tryon_share_unavailable"]);
    const post = await postFor(target, BOB, id);
    expect(post.tryon).toEqual({ pieces: [expect.objectContaining({ title: "Robe écossaise" })], vote: null });
    expect(post.taggedPieces).toHaveLength(1);
    expect(fake.functions.calls).toEqual([]);
    expect((await remove(target, ALICE, `/api/posts/${id}`)).statusCode).toBe(204);
    expectNothing(fake);
    // Le drapeau de la base éteint suffit aussi.
    fake.table("feature_flags")[0]!.enabled = false;
    resetSharing(ON);
    expect((await publish(target)).statusCode).toBe(404);
  });

  const UNREADABLE: Parameters<typeof seeded>[0] = {
    options: { failRead: (table) => (table.startsWith("post_tryon") ? { code: "57014", message: "panne" } : null) },
    posts: { failing: ["tryon_posts_read"] },
  };
  it.each([
    ["sans 0067", true, { without0067: true }],
    ["0067 illisible, essayage éteint", false, UNREADABLE],
  ])("%s : le fil, une photo de plus et la suppression d'une photo ordinaire marchent comme avant", async (_name, on, broken) => {
    const fake = seeded(broken);
    const target = await testApp(fake);
    if (!on) resetSharing({ state: "off" });
    expect((await publish(target)).json().error).toBe("tryon_share_unavailable");
    expect(filesOf(fake)).toEqual([]);
    const boundary = "limitePhoto";
    const photo = (url: string, fields = "") =>
      target.inject({
        method: "POST",
        url,
        headers: { "x-test-user": ALICE, "content-type": `multipart/form-data; boundary=${boundary}` },
        payload: Buffer.concat([Buffer.from(`${fields}--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), FREE_PHOTO, Buffer.from(`\r\n--${boundary}--\r\n`)]),
      });
    const post = (await photo("/api/posts", `--${boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\nlifestyle\r\n`)).json() as Post;
    expect(post.type).toBe("lifestyle");
    expect((await photo(`/api/posts/${post.id}/media`)).statusCode).toBe(201);
    expect((await get(target, BOB, "/api/feed")).json().posts).toEqual([expect.not.objectContaining({ tryon: expect.anything() })]);
    expect((await remove(target, ALICE, `/api/posts/${post.id}`)).statusCode).toBe(204);
    expect(filesOf(fake)).toEqual([]);
  });

  it("accord retiré depuis l'essai, texte qui a changé, ou compte noté mineur : l'image n'est pas publiée, et l'app sait quoi redemander", async () => {
    const cases = [
      [{ consent_withdrawn_at: new Date().toISOString() }, "tryon_consent_required"],
      [{ consent_version: "2025-01-v0" }, "tryon_consent_outdated"],
      [{ age_status: "minor" }, "tryon_minor"],
    ] as const;
    for (const [changed, error] of cases) {
      const fake = seeded();
      const target = await testApp(fake);
      const { id } = await published(target);
      const files = filesOf(fake).length;
      Object.assign(fake.table("tryon_profiles")[0]!, changed);
      const res = await publish(target);
      expect([res.statusCode, res.json().error]).toEqual([403, error]);
      expect([fake.table("posts").length, filesOf(fake).length]).toEqual([1, files]);
      // Ce qui est déjà publié reste à lui, et se supprime.
      expect((await remove(target, ALICE, `/api/posts/${id}`)).statusCode).toBe(204);
      expectNothing(fake);
      await target.close();
    }
  });
});

describe("modérer, supprimer, exporter", () => {
  it("jamais une photo libre à côté d'un essai", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target);
    const before = filesOf(fake).length;
    const res = await target.inject({ method: "POST", url: `/api/posts/${id}/media`, headers: { "x-test-user": ALICE } });
    expect([res.statusCode, res.json().error]).toEqual([409, "post_media_closed"]);
    expect(filesOf(fake)).toHaveLength(before);
  });

  it("supprimer la publication efface ses images, les copies des pièces, les réponses ; illisible, rien n'est supprimé", async () => {
    let broken = false;
    const fake = seeded({ options: { failRead: (table) => (broken && table === "post_tryons" ? { code: "57014", message: "panne" } : null) } });
    const target = await testApp(fake);
    const { id } = await published(target, { images: [DRESS.image, JACKET.image] });
    await answer(target, BOB, id, 1);
    expect((await remove(target, BOB, `/api/posts/${id}`)).statusCode).toBe(404);
    broken = true;
    expect((await remove(target, ALICE, `/api/posts/${id}`)).statusCode).toBe(500);
    expect(fake.table("posts")).toHaveLength(1);
    expect(filesOf(fake)).toHaveLength(8);
    broken = false;
    expect((await remove(target, ALICE, `/api/posts/${id}`)).statusCode).toBe(204);
    expectNothing(fake);
    expect(fake.table("post_tryon_votes")).toEqual([]);
  });

  it("le stockage refuse d'effacer un instant : jamais une image laissée en ligne ; plus longtemps : dit au journal, sans adresse", async () => {
    let refusals = 0;
    const posts: FakeTryonPostsOptions = {};
    const fake = seeded({ options: { failStorageRemove: () => refusals-- > 0 }, posts });
    const target = await testApp(fake);
    const { id } = await published(target);
    refusals = 2;
    expect((await remove(target, ALICE, `/api/posts/${id}`)).statusCode).toBe(204);
    expectNothing(fake);
    // Une publication manquée, de même.
    posts.failing = ["tryon_post_publish"];
    refusals = 2;
    expect((await publish(target)).statusCode).toBe(500);
    expectNothing(fake);
    expect(lines.join("")).not.toContain("restés dans le stockage");
    delete posts.failing;
    const kept = await published(target);
    refusals = 99;
    expect((await remove(target, ALICE, `/api/posts/${kept.id}`)).statusCode).toBe(204);
    refusals = 0;
    expect(lines.join("")).toContain('"leftovers":[{"bucket":"post-media","failed":4,"unreadable":false}]');
    expect(lines.join("")).not.toContain(TRYON_FILE_PREFIX);
  });

  it("signalée : la modération voit les images ; masquée ou sans image : ni pièces, ni question", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const post = await published(target, { images: [DRESS.image, JACKET.image] });
    const report = await target.inject({ method: "POST", url: "/api/reports", headers: { "x-test-user": BOB }, payload: { targetType: "post", targetId: post.id, reason: "inappropriate" } });
    expect(report.statusCode).toBeLessThan(300);
    const row = { target_type: "post", target_id: post.id, last_at: SINCE, first_at: SINCE, report_count: 1, reasons: ["inappropriate"], handled: false } as unknown as QueueRow;
    const [item] = await buildModerationItems(target, [row], { postExtras: true } as never);
    expect(item!.preview).toMatchObject({ kind: "post", images: post.media!.map((photo) => photo.thumbUrl) });
    // Image retirée : jamais un avis demandé sous une image absente.
    const stored = fake.table("posts")[0]!;
    stored.media_removed_at = SINCE;
    expect(await postFor(target, CHLOE, post.id)).not.toHaveProperty("tryon");
    expect((await answer(target, CHLOE, post.id, 0)).statusCode).toBe(404);
    Object.assign(stored, { media_removed_at: null, hidden_at: SINCE });
    expect((await get(target, CHLOE, `/api/posts/${post.id}`)).statusCode).toBe(404);
  });

  it("supprimer le compte efface les images et les copies des pièces", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    await published(target, { images: [DRESS.image, JACKET.image] });
    expect((await remove(target, ALICE, "/api/me", { confirmation: "SUPPRIMER" })).statusCode).toBe(204);
    expect(filesOf(fake)).toEqual([]);
    expect(fake.deletedUsers).toEqual([ALICE]);
  });

  it("l'export dit ce qu'on a publié et ce qu'on a répondu, jamais les réponses des autres", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target);
    await answer(target, BOB, id, 1);
    const alice = (await collectExport(target, ALICE, "alice@example.com")).data;
    expect(alice.tryonPosts).toEqual([{ post_id: id, pieces: [expect.objectContaining({ title: "Robe écossaise" })], vote: "yes_no", created_at: expect.any(String) }]);
    expect(alice.tryonVotes).toEqual([]);
    expect(JSON.stringify([alice.tryonPosts, alice.posts])).not.toContain(BOB);
    const bob = (await collectExport(target, BOB, "bob@example.com")).data;
    expect(bob.tryonPosts).toEqual([]);
    expect(bob.tryonVotes).toEqual([{ post_id: id, vote: "yes_no", choice: 1, created_at: expect.any(String), updated_at: expect.any(String) }]);
  });

  it("base sans 0067 : sections vides ; base qui ne répond pas : l'export le dit", async () => {
    const without = await testApp(seeded({ without0067: true }));
    const { data, failures } = await collectExport(without, ALICE, null);
    expect([data.tryonPosts, data.tryonVotes, failures.includes("tryonPosts")]).toEqual([[], [], false]);
    await without.close();
    resetPublishing();
    const down = await testApp(seeded({ posts: { failing: ["tryon_posts_read"] } }));
    expect((await collectExport(down, ALICE, null)).failures).toContain("tryonPosts");
  });
});

describe("journal, textes et migration", () => {
  it("le journal ne garde ni texte, ni pièce, ni membre, ni nom de fichier", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const { id } = await published(target, { fields: { caption: "Je la prends ?" } });
    await answer(target, BOB, id, 0);
    const journal = lines.join("\n");
    expect(journal).toContain("Essai publié");
    for (const secret of ["Je la prends", "Robe", ALICE, BOB, DRESS.item, "post-media/", "-mini.jpg"]) expect(journal).not.toContain(secret);
  });

  it("chaque refus a sa traduction", () => {
    const source = readFileSync(new URL("../src/routes/tryonPosts.ts", import.meta.url), "utf8");
    const messages = [...source.matchAll(/message: "([^"]+)"/g)].map((match) => match[1]!);
    expect(messages.length).toBeGreaterThan(4);
    for (const message of [...messages, RATE_LIMITS.postVote.message]) expect(EN_MESSAGES[message]).toBeTruthy();
  });

  it("la migration : cinq pièces et cinq choix, comme le serveur ; rien d'ouvert au public, aucun déclencheur ; indépendante de 0063 et 0066", () => {
    const sql = readFileSync(new URL("../supabase/migrations/0067_avis_fil.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
    expect(sql).toContain(`jsonb_array_length(pieces) between 1 and ${SHARED_PIECES_MAX}`);
    expect(sql).toContain(`choice between 0 and ${SHARED_PIECES_MAX - 1}`);
    for (const table of ["post_tryons", "post_tryon_votes"]) {
      expect(sql).toContain(`alter table ${table} enable row level security`);
      expect(sql).toContain(`revoke all on table ${table} from public, anon, authenticated`);
    }
    const functions = [...sql.matchAll(/create or replace function (\w+)\(/g)].map((match) => match[1]!);
    expect(functions).toEqual(["tryon_post_publish", "tryon_posts_read", "tryon_vote"]);
    for (const name of functions) {
      expect(sql).toMatch(new RegExp(`revoke all on function ${name}\\([^)]*\\) from public, anon, authenticated`));
      expect(sql).toMatch(new RegExp(`grant execute on function ${name}\\([^)]*\\) to service_role`));
    }
    expect(sql).not.toMatch(/create (or replace )?(trigger|policy)|security definer|alter table (posts|profiles|post_media)/i);
    expect(sql).not.toMatch(/member_usage|apple_|purchase_bonuses|reward_refs/);
  });
});
