import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import moderationPlugin from "../src/plugins/moderation.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import tryonRoutes from "../src/routes/tryon.js";
import { resetMessageActionsProbe } from "../src/lib/messaging.js";
import { resetPhotoAddresses } from "../src/lib/photoAddresses.js";
import { resetPostExtrasProbe } from "../src/lib/postExtras.js";
import { TRYON_CONSENT_VERSION } from "../src/lib/tryon/config.js";
import { resetPublishing } from "../src/lib/tryon/posts.js";
import { RESULT_BUCKET, SENT_RESULTS_FOLDER } from "../src/lib/tryon/resultFiles.js";
import { resetSharing } from "../src/lib/tryon/shares.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";
import { tryonPostsRpc } from "./fakeTryonPosts.js";

// Retrait de l'accord d'essayage (relecture de l'avocat, 30 décembre 2026) :
// « Effacer aussi vos images publiées ou envoyées ? ». La vraie route, sur une
// fausse base et un faux stockage. Aucune photo : des fichiers de quelques octets.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const TALK = "7a000000-0000-4000-8000-000000000001";
const PUBLISHED = "10000000-0000-4000-8000-000000000001";
const ORDINARY = "10000000-0000-4000-8000-000000000002";
const BOBS = "10000000-0000-4000-8000-000000000003";
const SENT = "20000000-0000-4000-8000-000000000001";
const REPORTED = "20000000-0000-4000-8000-000000000002";
const WORDS = "20000000-0000-4000-8000-000000000003";
const FROM_BOB = "20000000-0000-4000-8000-000000000004";
const SINCE = "2026-12-01T10:00:00+00:00";
const publicUrl = (key: string) => `${STORAGE_ORIGIN}/storage/v1/object/public/${key}`;

const essai = (owner: string) => `post-media/${owner}/essai-${owner.slice(0, 8)}-0000-4000-8000-00000000000a`;
const piece = (owner: string, n: number) => `post-media/${owner}/0c0c0c0${n}-0000-4000-8000-00000000000b`;
const sentFile = (message: string) => `${SENT_RESULTS_FOLDER}/${message}.jpg`;

function seeded(options: FakeDbOptions = {}) {
  let fake!: ReturnType<typeof fakeSupabase>;
  const functions = tryonPostsRpc(() => fake, {});
  fake = fakeSupabase({ rpc: functions.rpc, ...options });
  const file = (key: string) => (fake.files.set(key, Buffer.from(key)), publicUrl(key));
  const card = (owner: string, n: number): Row => ({
    title: "Robe écossaise", imageUrl: file(`${piece(owner, n)}.jpg`), imageThumbUrl: file(`${piece(owner, n)}-mini.jpg`),
    merchantName: "Maison Rivière", merchantUrl: "https://maison-riviere.example/robe", productMatchId: null, priceMin: 320, currency: "EUR",
  });
  for (const user_id of [ALICE, BOB]) {
    fake.table("profiles").push({ id: user_id, username: user_id.slice(0, 4), display_name: "Membre", avatar_url: null });
    fake.table("tryon_profiles").push({ user_id, age_status: "adult", age_checked_at: SINCE, consent_version: TRYON_CONSENT_VERSION, consent_accepted_at: SINCE, consent_withdrawn_at: null });
  }
  const post = (id: string, user_id: string, key: string): Row => ({
    id, user_id, type: "lifestyle", caption: null, privacy: "followers", vault_item_id: null, wishlist_item_id: null, media_url: file(`${key}.jpg`), media_thumb_url: file(`${key}-mini.jpg`), created_at: SINCE,
  });
  fake.table("posts").push(post(PUBLISHED, ALICE, essai(ALICE)), post(ORDINARY, ALICE, `post-media/${ALICE}/0d0d0d0d-0000-4000-8000-00000000000c`), post(BOBS, BOB, essai(BOB)));
  fake.table("post_tryons").push({ post_id: PUBLISHED, pieces: [card(ALICE, 1)], vote: "yes_no" }, { post_id: BOBS, pieces: [card(BOB, 1)], vote: null });
  fake.table("conversations").push({ id: TALK, user_low: ALICE, user_high: BOB, created_at: SINCE });
  const message = (id: string, sender_id: string, body: string | null): Row => ({
    id, conversation_id: TALK, sender_id, body, wish_title: null, wish_image_url: null, wish_image_thumb_url: null, wish_merchant_name: null, wish_merchant_url: null, wish_product_match_id: null, wish_price_min: null, wish_currency: null,
    created_at: SINCE, post_id: null, shared_post: false, reply_to_id: null, deleted_at: null, updated_at: SINCE,
  });
  fake.table("messages").push(message(SENT, ALICE, "Vous en pensez quoi ?"), message(REPORTED, ALICE, "Et celle-ci ?"), message(WORDS, ALICE, "À demain"), message(FROM_BOB, BOB, "Et moi ?"));
  const share = (message_id: string, sender_id: string, recipient_id: string, n: number): Row => {
    fake.files.set(`${RESULT_BUCKET}/${sentFile(message_id)}`, Buffer.from(message_id));
    return { message_id, sender_id, recipient_id, image_path: sentFile(message_id), image_width: 600, image_height: 900, pieces: [card(sender_id, n)], expires_at: "2099-01-01T00:00:00+00:00" };
  };
  fake.table("tryon_shares").push(share(SENT, ALICE, BOB, 2), share(REPORTED, ALICE, BOB, 3), share(FROM_BOB, BOB, ALICE, 2));
  fake.table("reports").push({ id: "30000000-0000-4000-8000-000000000001", reporter_id: BOB, target_type: "message", target_id: REPORTED, reason: "inappropriate", created_at: SINCE });
  return fake;
}
type Fake = ReturnType<typeof seeded>;

let app: FastifyInstance | null = null;

/** Essayage éteint : le retrait et l'effacement restent toujours possibles. */
async function testApp(fake: Fake): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: null };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  await app.register(tryonRoutes, { configState: { state: "off" } });
  await app.ready();
  return app;
}

const call = (server: FastifyInstance, url: string, user: string | null = ALICE) => server.inject({ method: "DELETE", url, headers: user ? { "x-test-user": user } : {} });
const ids = (fake: Fake, table: string, column = "id") => fake.table(table).map((row) => row[column]);
const row = (fake: Fake, id: string) => fake.table("messages").find((message) => message.id === id)!;
const filesOf = (fake: Fake, owner: string) => [...fake.files.keys()].filter((key) => key.startsWith(`post-media/${owner}/`)).sort();

beforeEach(() => {
  resetMessageActionsProbe();
  resetPhotoAddresses();
  resetPostExtrasProbe();
  resetPublishing();
  resetSharing();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("retirer son accord n'efface rien, et dit s'il reste des images", () => {
  it("accord photo retiré : `imagesLeft`, et tout est encore là", async () => {
    const fake = seeded();
    const before = [...fake.files.keys()];
    const reply = await call(await testApp(fake), "/api/tryon/consent");
    expect(reply.json()).toEqual({ consent: { required: true, version: TRYON_CONSENT_VERSION }, imagesLeft: true });
    expect(ids(fake, "posts")).toEqual([PUBLISHED, ORDINARY, BOBS]);
    expect(ids(fake, "tryon_shares", "message_id")).toEqual([SENT, REPORTED, FROM_BOB]);
    expect([...fake.files.keys()]).toEqual(before);
  });

  it("rien de publié ni d'envoyé : `imagesLeft` à faux, l'app ne demande rien", async () => {
    const fake = seeded();
    fake.tables.set("posts", fake.table("posts").filter((post) => post.id !== PUBLISHED));
    fake.tables.set("tryon_shares", fake.table("tryon_shares").filter((share) => share.sender_id !== ALICE));
    expect((await call(await testApp(fake), "/api/tryon/consent")).json().imagesLeft).toBe(false);
  });

  it("l'accord vidéo et miroir : rien à demander, leurs images ne se publient pas", async () => {
    const reply = await call(await testApp(seeded()), "/api/tryon/consent?mode=live");
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).not.toHaveProperty("imagesLeft");
  });

  it("images illisibles : l'accord est retiré quand même, et la question se pose", async () => {
    const fake = seeded({ failRead: (table) => (table === "posts" ? { code: "57014", message: "trop lent" } : null) });
    const reply = await call(await testApp(fake), "/api/tryon/consent");
    expect(reply.statusCode).toBe(200);
    expect(reply.json().imagesLeft).toBe(true);
    expect(fake.table("tryon_profiles")[0]!.consent_withdrawn_at).not.toBeNull();
  });
});

describe("DELETE /api/tryon/images : seulement les siennes, seulement ses essais", () => {
  it("les publications et les messages qui portent un essai partent avec leurs fichiers ; le reste ne bouge pas", async () => {
    const fake = seeded();
    const bobs = filesOf(fake, BOB);
    const server = await testApp(fake);
    expect((await call(server, "/api/tryon/images")).statusCode).toBe(204);

    expect(ids(fake, "posts")).toEqual([ORDINARY, BOBS]);
    expect(row(fake, SENT)).toMatchObject({ body: null });
    expect(row(fake, SENT).deleted_at).not.toBeNull();
    expect(row(fake, WORDS)).toMatchObject({ body: "À demain", deleted_at: null });
    expect(row(fake, FROM_BOB)).toMatchObject({ body: "Et moi ?", deleted_at: null });
    // Fichiers : l'image publiée et ses pièces, l'image envoyée et ses pièces. Ceux de Bob, intacts.
    expect(filesOf(fake, ALICE)).toEqual([`post-media/${ALICE}/0d0d0d0d-0000-4000-8000-00000000000c-mini.jpg`, `post-media/${ALICE}/0d0d0d0d-0000-4000-8000-00000000000c.jpg`, `${piece(ALICE, 3)}-mini.jpg`, `${piece(ALICE, 3)}.jpg`].sort());
    expect(filesOf(fake, BOB)).toEqual(bobs);
    expect(fake.files.has(`${RESULT_BUCKET}/${sentFile(SENT)}`)).toBe(false);
    expect(fake.files.has(`${RESULT_BUCKET}/${sentFile(FROM_BOB)}`)).toBe(true);
  });

  it("un message signalé : plus jamais montré, son image reste à la modération jusqu'à sa date de fin", async () => {
    const fake = seeded();
    expect((await call(await testApp(fake), "/api/tryon/images")).statusCode).toBe(204);
    expect(row(fake, REPORTED).deleted_at).not.toBeNull();
    expect(row(fake, REPORTED).body).toBe("Et celle-ci ?");
    expect(ids(fake, "tryon_shares", "message_id")).toEqual([REPORTED, FROM_BOB]);
    expect(fake.files.has(`${RESULT_BUCKET}/${sentFile(REPORTED)}`)).toBe(true);
  });

  it("une seconde demande ne fait rien de plus, et le retrait ne repose plus la question", async () => {
    const fake = seeded();
    const server = await testApp(fake);
    expect((await call(server, "/api/tryon/images")).statusCode).toBe(204);
    expect((await call(server, "/api/tryon/images")).statusCode).toBe(204);
    expect((await call(server, "/api/tryon/consent")).json().imagesLeft).toBe(false);
  });

  it("la base refuse une suppression : le reste part, et la réponse dit de réessayer", async () => {
    let refuse = true;
    const fake = seeded({ failWrite: (table, action) => (refuse && table === "posts" && action === "delete" ? { code: "57014", message: "trop lent" } : null) });
    const server = await testApp(fake);
    expect((await call(server, "/api/tryon/images")).statusCode).toBe(500);
    expect(ids(fake, "posts")).toContain(PUBLISHED);
    expect(fake.files.has(`${essai(ALICE)}.jpg`)).toBe(true);
    expect(row(fake, SENT).deleted_at).not.toBeNull();
    refuse = false;
    expect((await call(server, "/api/tryon/images")).statusCode).toBe(204);
    expect(ids(fake, "posts")).not.toContain(PUBLISHED);
  });

  it("sans compte : refusé ; sans la migration des essais envoyés : les publications partent quand même", async () => {
    const fake = seeded({ missing: ["tryon_shares"] });
    const server = await testApp(fake);
    expect((await call(server, "/api/tryon/images", null)).statusCode).toBe(401);
    expect((await call(server, "/api/tryon/images")).statusCode).toBe(204);
    expect(ids(fake, "posts")).toEqual([ORDINARY, BOBS]);
    expect(row(fake, SENT).deleted_at).toBeNull();
  });
});
