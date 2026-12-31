import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CommentsPage, ConversationThread, Post } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import commentsRoutes from "../src/routes/comments.js";
import conversationsRoutes from "../src/routes/conversations.js";
import postsRoutes from "../src/routes/posts.js";
import { resetPrivateAccountsProbe } from "../src/lib/audience.js";
import { resetCommentThreadsProbe } from "../src/lib/comments.js";
import { resetMessagesProbe } from "../src/lib/messaging.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";
import { inWaves } from "./vagues.js";

// Des lectures indépendantes partent ENSEMBLE (lot « vitesse du serveur », 31
// décembre 2026), SANS base : les vraies routes sur la fausse base, qui compte
// combien de fois la route attend une réponse avant de demander la suite
// (tests/vagues.ts). Le contenu des réponses et chaque droit ont leurs propres
// tests (commentaires, messagerie, compteursPublications…) ; ici : la même
// réponse en moins d'attentes, et rien de montré à qui n'a pas le droit de voir,
// même quand la lecture est partie avant la vérification.

const ANNA = "a0000000-0000-4000-8000-000000000001";
const BRUNO = "b0000000-0000-4000-8000-000000000002";
const CARL = "c0000000-0000-4000-8000-000000000003";
const DORA = "d0000000-0000-4000-8000-000000000004";
const uuid = (kind: string, n: number) => `${kind}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POST = uuid("e", 1);
const CONVERSATION = uuid("f", 1);
const date = (minute: number) => new Date(Date.UTC(2026, 10, 2, 0, minute)).toISOString();

function seeded(options: FakeDbOptions = {}) {
  const fake = fakeSupabase(options);
  for (const [id, username] of [[ANNA, "anna"], [BRUNO, "bruno"], [CARL, "carl"], [DORA, "dora"]] as const) {
    fake.table("profiles").push({ id, username, display_name: username, avatar_url: null, bio: null, is_private: false, discoverable: true, messages_from: "everyone", mentions_from: "everyone", piece_sends_from: "following" });
  }
  fake.table("follows").push({ follower_id: ANNA, followee_id: BRUNO, created_at: date(0) });
  // Quatre publications de Bruno : photos, achat, envie, pièces taguées, « j'aime ».
  for (let i = 1; i <= 4; i++) {
    const id = uuid("e", i);
    const type = i === 2 ? "purchase" : i === 3 ? "wish" : "lifestyle";
    fake.table("posts").push({
      id,
      user_id: BRUNO,
      type,
      vault_item_id: i === 2 ? uuid("8", 1) : null,
      wishlist_item_id: i === 3 ? uuid("7", 1) : null,
      caption: `Publication ${i}`,
      media_kind: "photo",
      media_url: `https://stockage.example/${i}.jpg`,
      media_thumb_url: null,
      media_removed_at: null,
      privacy: "public",
      hidden_at: null,
      created_at: date(i),
    });
    fake.table("post_tagged_pieces").push({ id: uuid("1", i), post_id: id, vault_item_id: null, product_match_id: uuid("d", i), position: 0 });
    fake.table("product_matches").push({ id: uuid("d", i), product_name: `Veste ${i}`, image_url: "https://boutique.example/v.jpg", image_hd_url: `https://boutique.example/hd-${i}.jpg`, merchant_name: "Boutique", merchant_url: `https://boutique.example/${i}` });
    fake.table("post_reactions").push({ post_id: id, user_id: DORA, created_at: date(5) });
  }
  fake.table("post_media").push({ post_id: POST, position: 1, media_url: "https://stockage.example/1b.jpg", media_thumb_url: "https://stockage.example/1b-t.jpg" });
  fake.table("post_people_tags").push({ post_id: POST, user_id: CARL, created_at: date(0) });
  fake.table("vault_items").push({ id: uuid("8", 1), title: "Mon sac", verified: false, image_url: "https://boutique.example/v.jpg", product_match_id: uuid("d", 1) });
  fake.table("wishlist_items").push({ id: uuid("7", 1), title: "Une envie", merchant_name: "Boutique", merchant_url: "https://boutique.example/envie", product_match_id: uuid("d", 2), price_min: 10, currency: "EUR" });
  // Un commentaire de Carl, une réponse de Dora, une mention d'Anna, un « j'aime ».
  fake.table("comments").push(
    { id: uuid("9", 1), post_id: POST, user_id: CARL, body: "Très beau, @anna", parent_id: null, hidden_at: null, created_at: date(10) },
    { id: uuid("9", 2), post_id: POST, user_id: DORA, body: "Je confirme", parent_id: uuid("9", 1), hidden_at: null, created_at: date(11) }
  );
  fake.table("comment_mentions").push({ comment_id: uuid("9", 1), author_id: CARL, user_id: ANNA, handle: "anna", created_at: date(10) });
  fake.table("comment_reactions").push({ comment_id: uuid("9", 1), user_id: DORA, created_at: date(12) });
  // Une conversation ouverte entre Anna et Bruno.
  fake.table("conversations").push({ id: CONVERSATION, user_low: ANNA, user_high: BRUNO, last_message_id: null, last_sender_id: null, last_message_at: date(20), created_at: date(0) });
  for (const [user, other] of [[ANNA, BRUNO], [BRUNO, ANNA]] as const) {
    fake.table("conversation_participants").push({ conversation_id: CONVERSATION, user_id: user, other_user_id: other, invitation: "none", invitation_at: null, unread: false, last_read_at: date(21), cleared_at: null, last_message_at: date(20), created_at: date(0) });
  }
  for (let i = 1; i <= 3; i++) fake.table("messages").push(message(i));
  return fake;
}
const message = (i: number): Row => ({
  id: uuid("5", i),
  conversation_id: CONVERSATION,
  sender_id: i % 2 ? BRUNO : ANNA,
  body: `Message inventé ${i}`,
  wish_title: null,
  wish_image_url: null,
  wish_image_thumb_url: null,
  wish_merchant_name: null,
  wish_merchant_url: null,
  wish_product_match_id: null,
  wish_price_min: null,
  wish_currency: null,
  hidden_at: null,
  created_at: date(17 + i),
  reply_to_id: null,
  post_id: null,
  shared_post: false,
  deleted_at: null,
  updated_at: null,
});

type Fake = ReturnType<typeof fakeSupabase>;
let app: FastifyInstance | null = null;
const crashes: unknown[] = [];
const onCrash = (reason: unknown) => void crashes.push(reason);
beforeEach(() => {
  resetPrivateAccountsProbe();
  resetCommentThreadsProbe();
  resetMessagesProbe();
  crashes.length = 0;
  process.on("unhandledRejection", onCrash);
});
afterEach(async () => {
  await app?.close();
  app = null;
  await new Promise((resolve) => setTimeout(resolve, 5));
  process.off("unhandledRejection", onCrash);
  // Une lecture lancée d'avance puis abandonnée ne fait jamais tomber le serveur.
  expect(crashes).toEqual([]);
});

async function routes(db: unknown): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", db as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: `${id.slice(0, 4)}@example.com` };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  await app.register(postsRoutes);
  await app.register(commentsRoutes);
  await app.register(conversationsRoutes);
  await app.ready();
  return app;
}
const get = (target: FastifyInstance, url: string, user = ANNA) => target.inject({ method: "GET", url, headers: { "x-test-user": user } });

/** La réponse de cette route, et ses vagues une fois les sondes de la base connues (comme au bout d'une requête en production). */
async function wavesOf(fake: Fake, url: string) {
  const counted = inWaves(fake.db as unknown as Parameters<typeof inWaves>[0]);
  const target = await routes(counted.db);
  expect((await get(target, url)).statusCode).toBe(200);
  counted.reset();
  const res = await get(target, url);
  expect(res.statusCode, res.body).toBe(200);
  return { res, waves: counted.waves.map((wave) => [...wave].sort()) };
}

describe("les publications d'une page (hydratePosts)", () => {
  it("leurs lectures indépendantes partent ensemble : la même publication, en quatre attentes (huit avant)", async () => {
    const { res, waves } = await wavesOf(seeded(), `/api/posts/${POST}`);
    const post = res.json() as Post;
    expect(post).toMatchObject({ author: { username: "bruno" }, reactionCount: 1, commentCount: 2 });
    expect(post.taggedPieces.map((piece) => piece.productName)).toEqual(["Veste 1"]);
    expect(post.media).toHaveLength(2);
    expect(post.people?.map((person) => person.username)).toEqual(["carl"]);
    expect(waves).toHaveLength(4);
    // La vague des auteurs porte aussi les pièces, les photos, les personnes et les blocages.
    expect(waves.find((wave) => wave.includes("post_tagged_pieces"))).toEqual(expect.arrayContaining(["blocks", "post_media", "post_people_tags", "post_tagged_pieces", "profiles", "saved_posts"]));
  });

  it("le fil : le même, en quatre attentes (neuf avant)", async () => {
    const { res, waves } = await wavesOf(seeded(), "/api/feed");
    const { posts } = res.json() as { posts: Post[] };
    expect(posts.map((post) => post.caption)).toEqual(["Publication 4", "Publication 3", "Publication 2", "Publication 1"]);
    expect(posts[1]!.wish).toMatchObject({ title: "Une envie" });
    expect(waves).toHaveLength(4);
    expect(waves[0]).toEqual(["follows", "reports"]);
  });
});

describe("ouvrir une conversation", () => {
  it("la même réponse, en quatre attentes (huit avant)", async () => {
    const { res, waves } = await wavesOf(seeded(), `/api/conversations/${CONVERSATION}?v=2`);
    const thread = res.json() as ConversationThread;
    expect(thread.other).toMatchObject({ username: "bruno" });
    expect(thread.messages.map((item) => item.text)).toEqual(["Message inventé 1", "Message inventé 2", "Message inventé 3"]);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(waves).toHaveLength(4);
  });

  it("depuis un profil (« Message ») : le blocage, le profil et la conversation se lisent ensemble (cinq attentes, neuf avant)", async () => {
    const { res, waves } = await wavesOf(seeded(), `/api/conversations/with/${BRUNO}?v=2`);
    expect((res.json() as ConversationThread).id).toBe(CONVERSATION);
    expect(waves[0]).toEqual(["blocks", "blocks", "conversations", "profiles"]);
    expect(waves).toHaveLength(5);
  });

  it.each([
    ["en blocage", { blocker_id: BRUNO, blocked_id: ANNA }],
    ["bloquée par la personne qui lit", { blocker_id: ANNA, blocked_id: BRUNO }],
  ])("conversation %s : introuvable, même si sa lecture était partie, et même si celle-ci échoue", async (_name, block) => {
    for (const failRead of [undefined, (table: string) => (table === "messages" || table === "profiles" ? { code: "57014", message: "délai dépassé" } : null)]) {
      const fake = seeded({ failRead });
      fake.table("blocks").push({ ...block, created_at: date(30) });
      const target = await routes(fake.db);
      const res = await get(target, `/api/conversations/${CONVERSATION}?v=2`);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "conversation_not_found", message: "Conversation introuvable." });
      await app?.close();
    }
  });

  // Bouton « Message » d'un profil : les blocages et la conversation se lisent d'avance. Refusée avant de
  // les attendre, la route laisse leur panne sans personne : elle arrêterait le serveur (vérifié après chaque test).
  it.each([
    ["membre inconnu", uuid("a", 99), "blocks"],
    ["membre inconnu", uuid("a", 99), "conversations"],
    ["membre sans nom d'utilisateur", CARL, "blocks"],
    ["membre sans nom d'utilisateur", CARL, "conversations"],
    ["membre en blocage", DORA, "conversations"],
  ])("depuis un profil, %s (%s), pendant une panne de « %s » : introuvable, et le serveur continue", async (_name, member, table) => {
    let broken = false;
    const fake = seeded({ failRead: (name) => (broken && name === table ? { code: "57014", message: "délai dépassé" } : null) });
    fake.table("profiles").find((row) => row.id === CARL)!.username = null;
    fake.table("blocks").push({ blocker_id: DORA, blocked_id: ANNA, created_at: date(30) });
    const target = await routes(fake.db);
    // Les sondes de la base sont connues avant la panne.
    expect((await get(target, `/api/conversations/with/${BRUNO}?v=2`)).statusCode).toBe(200);
    broken = true;
    const res = await get(target, `/api/conversations/with/${member}?v=2`);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: "recipient_not_found" });
    // Le même membre joignable : la panne est bien là, et elle est dite.
    expect((await get(target, `/api/conversations/with/${BRUNO}?v=2`)).statusCode).toBe(500);
  });

  it("conversation d'un autre, inconnue ou refusée : introuvable, et rien n'est lu d'elle", async () => {
    const read: string[] = [];
    const fake = seeded({ failRead: (table) => (read.push(table), null) });
    const target = await routes(fake.db);
    await get(target, `/api/conversations/${CONVERSATION}`);
    read.length = 0;
    expect((await get(target, `/api/conversations/${CONVERSATION}`, CARL)).statusCode).toBe(404);
    expect((await get(target, `/api/conversations/${uuid("f", 9)}`)).statusCode).toBe(404);
    fake.table("conversation_participants").find((row) => row.user_id === ANNA)!.invitation = "declined";
    expect((await get(target, `/api/conversations/${CONVERSATION}`)).statusCode).toBe(404);
    expect(read).not.toContain("messages");
    expect(read).not.toContain("profiles");
  });

  it("lecture des messages impossible : une erreur, jamais une conversation vide", async () => {
    const fake = seeded({ failRead: (table, columns) => (table === "messages" && columns.includes("body") ? { code: "57014", message: "délai dépassé" } : null) });
    expect((await get(await routes(fake.db), `/api/conversations/${CONVERSATION}?v=2`)).statusCode).toBeGreaterThanOrEqual(500);
  });
});

describe("les commentaires d'une publication", () => {
  it("les auteurs, les « j'aime », les mentions et les réponses se lisent ensemble", async () => {
    const { res, waves } = await wavesOf(seeded(), `/api/posts/${POST}/comments?v=2`);
    const page = res.json() as CommentsPage;
    expect(page.comments).toHaveLength(1);
    expect(page.comments[0]).toMatchObject({ body: "Très beau, @anna", author: { username: "carl" }, likeCount: 1, replyCount: 1 });
    // Cinq attentes (sept avant) ; la dernière, seulement pour un compte mentionné qui n'a rien écrit.
    expect(waves).toHaveLength(5);
    const reactions = waves.find((wave) => wave.includes("comment_reactions"))!;
    expect(reactions).toContain("profiles");
    // Les blocages et les signalements du lecteur partent avec le droit de voir la publication.
    expect(waves[0]).toEqual(expect.arrayContaining(["blocks", "posts", "reports"]));
  });

  it("les réponses d'un commentaire : même règle", async () => {
    const { res, waves } = await wavesOf(seeded(), `/api/comments/${uuid("9", 1)}/replies?v=2`);
    expect((res.json() as CommentsPage).comments.map((item) => item.body)).toEqual(["Je confirme"]);
    expect(waves[1]).toEqual(expect.arrayContaining(["blocks", "posts", "reports"]));
  });

  it("publication que le lecteur ne peut pas voir : introuvable, aucun commentaire lu, même si ses blocages sont illisibles", async () => {
    const read: string[] = [];
    let fail = false;
    const fake = seeded({ failRead: (table, columns) => (read.push(table), fail && table === "reports" && columns !== "" ? { code: "57014", message: "délai dépassé" } : null) });
    const target = await routes(fake.db);
    await get(target, `/api/posts/${POST}/comments?v=2`);
    fake.table("posts").find((row) => row.id === POST)!.privacy = "private";
    read.length = 0;
    fail = true;
    const res = await get(target, `/api/posts/${POST}/comments?v=2`);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "post_not_found", message: "Publication introuvable." });
    expect(read).not.toContain("comments");
  });
});
