import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MESSAGE_REACTION,
  MESSAGE_REACTION_EMOJI_GROUPS,
  MESSAGE_REACTION_GLYPHS,
  MESSAGE_REACTION_KINDS,
  isMessageReaction,
  isMessageReactionEmoji,
  isMessageReactionKind,
  reactionOfEmoji,
  type ChatMessage,
  type ConversationThread,
  type ConversationsPage,
  type MessageReactionRequest,
  type MessagesStatus,
  type SendMessageResponse,
} from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import conversationsRoutes from "../src/routes/conversations.js";
import reportsRoutes from "../src/routes/reports.js";
import { speaksV2 } from "../src/lib/clientLevel.js";
import { collectExport, messagesForExport } from "../src/lib/exportData.js";
import { EN_MESSAGES } from "../src/lib/messages.js";
import { FALLBACK_TEXT, reactionKindOf, reactionOfRow } from "../src/lib/messageActions.js";
import { messageActionsReady, messageReactionEmojisReady, messageReactionKindsReady, resetMessageActionsProbe, resetMessageReactionKindsProbe, resetMessagesProbe } from "../src/lib/messaging.js";
import { buildModerationItems, type QueueRow } from "../src/lib/moderationQueue.js";
import { pushBody } from "../src/lib/push.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { resetReadReceiptsProbe } from "../src/lib/readReceipts.js";
import { requestLogFields, scrubLogLine, withoutErrorDetails } from "../src/lib/logPrivacy.js";
import { unopenedBy } from "../src/lib/unsend.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Messages, plus de confort (migration 0044), SANS base ni réseau : les
// vraies routes sur une fausse base en mémoire (tests/fakeSupabase.ts).
// Aimer un message, répondre à un message précis, supprimer un de ses
// messages, envoyer une publication. Chaque règle de confidentialité de la
// fiche a son test, avec le cas où elle doit refuser. Le même parcours sur la
// vraie base de développement : messagerieConfortBase.test.ts (sur le Mac,
// une fois 0044 appliquée sur spotto-dev-2).

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CHLOE = "c0000000-0000-4000-8000-000000000003";
const DAN = "d0000000-0000-4000-8000-000000000004";
const POST = "e0000000-0000-4000-8000-000000000005";
const POST_2 = "e0000000-0000-4000-8000-000000000006";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";
const SINCE = "2026-10-01T00:00:00+00:00";
const CAPTION = "Ma veste en daim, légende secrète";
const POST_IMAGE = "https://stockage.example/post-media/veste.jpg";
const POST_THUMB = "https://stockage.example/post-media/veste-mini.jpg";
const INSULT = "Texte très blessant à garder pour la modération";

function profile(id: string, username: string, messagesFrom = "everyone"): Row {
  return {
    id,
    username,
    display_name: username[0]!.toUpperCase() + username.slice(1),
    avatar_url: `https://stockage.example/avatars/${username}.jpg`,
    messages_from: messagesFrom,
    piece_sends_from: "following",
    read_receipts: true,
    read_receipts_since: SINCE,
  };
}

function post(id: string, author: string, privacy: "public" | "followers" | "private" = "public"): Row {
  return { id, user_id: author, type: "lifestyle", caption: CAPTION, media_url: POST_IMAGE, media_thumb_url: POST_THUMB, media_removed_at: null, privacy, hidden_at: null, created_at: SINCE };
}

/** Une base sans la migration 0044 : ni ses colonnes, ni sa table. */
const WITHOUT_0044: FakeDbOptions = {
  missing: ["message_reactions"],
  missingColumns: { messages: ["reply_to_id", "post_id", "shared_post", "deleted_at", "updated_at"] },
};
const WITHOUT_0043: FakeDbOptions = { missingColumns: { profiles: ["read_receipts", "read_receipts_since"] } };

interface Seed {
  follows?: [string, string][];
  blocks?: [string, string][];
  suspended?: string[];
  posts?: Row[];
}

const friends = (a: string, b: string): [string, string][] => [
  [a, b],
  [b, a],
];

function seeded(seed: Seed = {}, options: FakeDbOptions = {}) {
  const fake = fakeSupabase(options);
  fake.table("profiles").push(profile(ALICE, "alice"), profile(BOB, "bob"), profile(CHLOE, "chloe"), profile(DAN, "dan"));
  for (const [follower, followee] of seed.follows ?? friends(ALICE, BOB)) fake.table("follows").push({ follower_id: follower, followee_id: followee, created_at: SINCE });
  for (const [blocker, blocked] of seed.blocks ?? []) fake.table("blocks").push({ blocker_id: blocker, blocked_id: blocked, created_at: SINCE });
  for (const id of seed.suspended ?? []) fake.table("suspensions").push({ user_id: id, moderation_action_id: UNKNOWN });
  fake.table("posts").push(...(seed.posts ?? []));
  return fake;
}
type Fake = ReturnType<typeof seeded>;

let app: FastifyInstance | null = null;

async function messagesApp(db: unknown, logLines?: string[]): Promise<FastifyInstance> {
  app = Fastify({
    logger: logLines
      ? {
          level: "info",
          stream: { write: (line: string) => void logLines.push(line) },
          serializers: { req: requestLogFields },
          formatters: { log: withoutErrorDetails },
          hooks: { streamWrite: scrubLogLine },
        }
      : false,
  });
  app.decorate("supabaseAdmin", db as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: `${id.slice(0, 4)}@example.com` };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  await app.register(conversationsRoutes);
  await app.register(reportsRoutes);
  await app.ready();
  return app;
}

/** Les demandes d'un membre. `english` : l'app est en anglais sur cet appareil. */
function as(target: FastifyInstance, user: string, english = false) {
  const headers = { "x-test-user": user, ...(english ? { "accept-language": "en-GB" } : {}) };
  return {
    get: (url: string) => target.inject({ method: "GET", url, headers }),
    post: (url: string, payload?: object) => target.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) }),
    put: (url: string, payload: object) => target.inject({ method: "PUT", url, headers, payload }),
    del: (url: string) => target.inject({ method: "DELETE", url, headers }),
  };
}

type Body = { text?: string; postId?: string; replyToId?: string; wishId?: string };

/** Envoi par la nouvelle app (`v=2`). */
async function send(target: FastifyInstance, from: string, to: string, body: Body): Promise<SendMessageResponse> {
  const res = await as(target, from).post("/api/messages?v=2", { recipientId: to, ...body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

/** La conversation, telle que la nouvelle app la reçoit. */
async function thread(target: FastifyInstance, user: string, id: string, query = ""): Promise<ConversationThread> {
  const res = await as(target, user).get(`/api/conversations/${id}?v=2${query}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

async function list(target: FastifyInstance, user: string, v2 = true): Promise<ConversationsPage> {
  const res = await as(target, user).get(`/api/conversations${v2 ? "?v=2" : ""}`);
  expect(res.statusCode).toBe(200);
  return res.json();
}

/** Aimer, ou réagir (`kind`, lot réactions) ; sans `kind`, la demande d'une app du build 10. */
const like = (target: FastifyInstance, user: string, messageId: string, liked = true, kind?: string) =>
  as(target, user).put(`/api/messages/${messageId}/reaction`, kind === undefined ? { liked } : { liked, kind });
/** Ouvrir la conversation : tout ce qu'elle contient est lu. */
async function open(target: FastifyInstance, user: string, id: string): Promise<void> {
  expect((await as(target, user).post(`/api/conversations/${id}/read`)).statusCode).toBe(204);
}
const remove = (target: FastifyInstance, user: string, messageId: string) => as(target, user).del(`/api/messages/${messageId}`);
const report = (target: FastifyInstance, user: string, targetType: "message" | "post", targetId: string) =>
  as(target, user).post("/api/reports", { targetType, targetId, reason: "harassment" });

const messageRow = (fake: Fake, id: string): Row => fake.table("messages").find((row) => row.id === id)!;
const sideRow = (fake: Fake, user: string): Row => fake.table("conversation_participants").find((row) => row.user_id === user)!;
const byId = (messages: ChatMessage[], id: string): ChatMessage => messages.find((message) => message.id === id)!;

/** Compte les lectures et écritures d'une table de la fausse base. */
function counting(fake: Fake, table: string): { db: unknown; count: () => number } {
  let calls = 0;
  const db = {
    ...fake.db,
    from: (name: string) => {
      if (name === table) calls += 1;
      return fake.db.from(name);
    },
  };
  return { db, count: () => calls };
}

// L'horloge du serveur avance à la demande : chaque geste a sa date, et la
// fausse base date ses lignes d'après la même horloge (jamais en arrière).
let clock = Date.parse("2032-03-01T08:00:00.000Z");
function later(ms = 60 * 60_000): string {
  clock += ms;
  vi.setSystemTime(clock);
  return new Date(clock).toISOString();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  later();
  resetMessagesProbe();
  resetMessageActionsProbe();
  resetMessageReactionKindsProbe();
  resetReadReceiptsProbe();
});

afterEach(async () => {
  vi.useRealTimers();
  await app?.close();
  app = null;
});

describe("niveau de l'app (paramètre v)", () => {
  it("seule une app qui dit « v=2 » (ou plus) reçoit le nouveau vocabulaire", () => {
    for (const v of ["2", "3", "10"]) expect(speaksV2({ query: { v } }), v).toBe(true);
    for (const query of [{}, { v: "1" }, { v: "" }, { v: "deux" }, { v: "2.5" }, { v: ["2", "2"] }, { v: 2 }, null, undefined, "v=2"]) {
      expect(speaksV2({ query }), JSON.stringify(query)).toBe(false);
    }
  });
});

describe("sans la migration 0044", () => {
  it("la messagerie fonctionne comme avant ; l'app est prévenue (actions: false) ; réponse, publication, « j'aime » et suppression répondent « indisponible »", async () => {
    const fake = seeded({ posts: [post(POST, ALICE)] }, WITHOUT_0044);
    const target = await messagesApp(fake.db);
    expect(await messageActionsReady(target)).toBe(false);
    expect((await as(target, ALICE).get("/api/messages/status")).json()).toEqual({ enabled: true, unreadCount: 0, push: false, actions: false, reactions: false, reactionEmojis: false, unsend: false, activityPush: false } satisfies MessagesStatus);
    // Un message ordinaire part et se lit, avec ou sans « v=2 » : aucune colonne de 0044 n'est demandée.
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    expect(sent.message).toEqual({ id: sent.message.id, mine: true, text: "Bonjour", wish: null, createdAt: sent.message.createdAt });
    const read = await thread(target, BOB, sent.conversationId, "&changedSince=2020-01-01T00:00:00.000Z");
    expect(read.messages).toEqual([{ id: sent.message.id, mine: false, text: "Bonjour", wish: null, createdAt: sent.message.createdAt }]);
    expect(read).not.toHaveProperty("changed");
    expect(read).not.toHaveProperty("syncedAt");
    expect((await list(target, BOB)).conversations[0]!.lastMessage).toEqual({ text: "Bonjour", hasWish: false, mine: false, hidden: false, createdAt: sent.message.createdAt });

    const unavailable = { error: "message_actions_unavailable", message: "Cette action sur les messages n'est pas encore disponible." };
    for (const body of [{ text: "Réponse", replyToId: sent.message.id }, { postId: POST }, { text: "Regarde", postId: POST }]) {
      const res = await as(target, BOB).post("/api/messages?v=2", { recipientId: ALICE, ...body });
      expect(res.statusCode, JSON.stringify(body)).toBe(404);
      expect(res.json()).toEqual(unavailable);
    }
    expect((await like(target, BOB, sent.message.id)).json()).toEqual(unavailable);
    expect((await remove(target, ALICE, sent.message.id)).json()).toEqual(unavailable);
    // Rien n'a été écrit, et le message est toujours là.
    expect(fake.table("messages")).toHaveLength(1);
    expect(messageRow(fake, sent.message.id).body).toBe("Bonjour");
    expect(EN_MESSAGES[unavailable.message]).toBe("This action on messages isn't available yet.");
  });

  it("la sonde est refaite au bout de 5 minutes, puis mémorisée une fois la migration vue", async () => {
    const options: FakeDbOptions = { missing: ["message_reactions"] };
    const fake = seeded({}, options);
    const target = await messagesApp(fake.db);
    expect(await messageActionsReady(target)).toBe(false);
    options.missing = [];
    expect(await messageActionsReady(target)).toBe(false);
    later(5 * 60_000);
    expect(await messageActionsReady(target)).toBe(true);
    options.missing = ["message_reactions"];
    expect(await messageActionsReady(target)).toBe(true);
  });
});

describe("envoyer une publication", () => {
  it("la personne qui la reçoit et qui a le droit de la voir reçoit la carte ; rien de la publication n'est recopié dans le message, aucune image n'est copiée", async () => {
    const fake = seeded({ posts: [post(POST, ALICE)] });
    const logLines: string[] = [];
    const target = await messagesApp(fake.db, logLines);
    expect((await as(target, ALICE).get("/api/messages/status")).json().actions).toBe(true);
    const sent = await send(target, ALICE, BOB, { postId: POST });
    const card = { available: true, id: POST, author: { id: ALICE, username: "alice", displayName: "Alice", avatarUrl: "https://stockage.example/avatars/alice.jpg" }, thumbUrl: POST_THUMB, caption: CAPTION };
    expect(sent.message).toEqual({ id: sent.message.id, mine: true, text: null, wish: null, createdAt: sent.message.createdAt, liked: { mine: false, theirs: false }, reactions: { mine: null, theirs: null }, replyTo: null, post: card });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id).post).toEqual(card);
    // La ligne ne porte que l'identifiant : ni légende, ni image, ni auteur.
    const stored = messageRow(fake, sent.message.id);
    expect(stored).toMatchObject({ post_id: POST, shared_post: true, body: null, wish_title: null, wish_image_url: null, wish_image_thumb_url: null });
    expect(JSON.stringify(stored)).not.toContain("daim");
    expect(JSON.stringify(stored)).not.toContain("veste");
    expect(fake.uploads).toEqual([]);
    // L'aperçu de la liste dit seulement qu'il y a une publication.
    expect((await list(target, BOB)).conversations[0]!.lastMessage).toEqual({ text: null, hasWish: false, mine: false, hidden: false, createdAt: sent.message.createdAt, hasPost: true });
    // Le journal dit la nature du message, jamais la légende ni l'identifiant de la publication.
    const journal = logLines.join("\n");
    expect(journal).toContain('"withPost":true');
    expect(journal).not.toContain("daim");
    expect(journal).not.toContain(POST);
  });

  it("règle 1 : la personne qui la reçoit sans avoir le droit de la voir reçoit « indisponible », jamais l'auteur, la légende ni l'image", async () => {
    // Publication « abonnés » de Chloé : Alice la suit, Bob non.
    const fake = seeded({ follows: [...friends(ALICE, BOB), [ALICE, CHLOE]], posts: [post(POST, CHLOE, "followers")] });
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Regarde", postId: POST });
    expect(sent.message.post).toMatchObject({ available: true, author: { username: "chloe" } });
    const res = await as(target, BOB).get(`/api/conversations/${sent.conversationId}?v=2`);
    expect(byId((res.json() as ConversationThread).messages, sent.message.id)).toMatchObject({ text: "Regarde", post: { available: false } });
    expect(byId((res.json() as ConversationThread).messages, sent.message.id).post).toEqual({ available: false });
    for (const secret of ["chloe", "Chloe", CHLOE, CAPTION, "daim", POST_IMAGE, POST_THUMB, POST]) expect(res.body, secret).not.toContain(secret);
    // Relu à chaque lecture : dès que Bob suit Chloé, il la voit ; dès qu'elle le bloque, plus rien.
    fake.table("follows").push({ follower_id: BOB, followee_id: CHLOE, created_at: SINCE });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id).post).toMatchObject({ available: true, id: POST, caption: CAPTION });
    fake.table("blocks").push({ blocker_id: CHLOE, blocked_id: BOB, created_at: SINCE });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id).post).toEqual({ available: false });
  });

  it("règle 1 : une publication que la personne qui lit a signalée est « indisponible » pour elle, pas pour l'autre", async () => {
    const fake = seeded({ posts: [post(POST, CHLOE)] });
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { postId: POST });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id).post).toMatchObject({ available: true });
    expect((await report(target, BOB, "post", POST)).statusCode).toBe(204);
    const res = await as(target, BOB).get(`/api/conversations/${sent.conversationId}?v=2`);
    expect(byId((res.json() as ConversationThread).messages, sent.message.id).post).toEqual({ available: false });
    expect(res.body).not.toContain("daim");
    expect(byId((await thread(target, ALICE, sent.conversationId)).messages, sent.message.id).post).toMatchObject({ available: true });
    // Et elle ne peut pas l'envoyer à son tour.
    expect((await as(target, BOB).post("/api/messages?v=2", { recipientId: ALICE, postId: POST })).statusCode).toBe(404);
  });

  it("règle 1 : une seule vérification par publication et par réponse, quel que soit le nombre de messages qui la portent", async () => {
    const fake = seeded({ posts: [post(POST, CHLOE), post(POST_2, CHLOE)] });
    const plain = await messagesApp(fake.db);
    let conversationId = "";
    for (let index = 0; index < 6; index += 1) conversationId = (await send(plain, ALICE, BOB, { postId: index === 5 ? POST_2 : POST })).conversationId;
    await plain.close();
    const counted = counting(fake, "posts");
    const target = await messagesApp(counted.db);
    const read = await thread(target, BOB, conversationId);
    expect(read.messages.filter((message) => message.post?.available === true)).toHaveLength(6);
    // Deux publications distinctes : une vérification chacune, puis une lecture commune pour les cartes.
    expect(counted.count()).toBe(3);
  });

  it("règle 2 : la personne qui l'a envoyée reçoit aussi « indisponible » quand la publication est masquée, supprimée, ou qu'elle n'a plus le droit de la voir", async () => {
    const fake = seeded({ follows: [...friends(ALICE, BOB), [ALICE, CHLOE]], posts: [post(POST, CHLOE, "followers")] });
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { postId: POST });
    const seenByAlice = async () => byId((await thread(target, ALICE, sent.conversationId)).messages, sent.message.id).post;
    expect(await seenByAlice()).toMatchObject({ available: true });
    const stored = fake.table("posts")[0]!;
    // Masquée par la modération.
    stored.hidden_at = later();
    expect(await seenByAlice()).toEqual({ available: false });
    stored.hidden_at = null;
    // Alice ne suit plus Chloé : la publication « abonnés » ne lui est plus montrée.
    fake.tables.set("follows", fake.table("follows").filter((row) => !(row.follower_id === ALICE && row.followee_id === CHLOE)));
    expect(await seenByAlice()).toEqual({ available: false });
    fake.table("follows").push({ follower_id: ALICE, followee_id: CHLOE, created_at: SINCE });
    expect(await seenByAlice()).toMatchObject({ available: true });
    // Passée en privé par son auteur.
    stored.privacy = "private";
    expect(await seenByAlice()).toEqual({ available: false });
    stored.privacy = "followers";
    // Supprimée : la base vide post_id, shared_post reste vrai, la ligne reste valide.
    fake.tables.set("posts", []);
    messageRow(fake, sent.message.id).post_id = null;
    const res = await as(target, ALICE).get(`/api/conversations/${sent.conversationId}?v=2`);
    expect(byId((res.json() as ConversationThread).messages, sent.message.id)).toMatchObject({ text: null, post: { available: false } });
    expect(res.body).not.toContain("daim");
  });

  it("une publication que l'expéditeur ne peut pas voir ne part pas (404, la même réponse qu'une publication inexistante) ; une seule carte par message", async () => {
    const fake = seeded({ posts: [post(POST, CHLOE, "private"), post(POST_2, CHLOE, "followers")] });
    const target = await messagesApp(fake.db);
    const notFound = { error: "post_not_found", message: "Publication introuvable." };
    for (const postId of [POST, POST_2, UNKNOWN]) {
      const res = await as(target, ALICE).post("/api/messages?v=2", { recipientId: BOB, postId });
      expect(res.statusCode, postId).toBe(404);
      expect(res.json()).toEqual(notFound);
    }
    expect(fake.table("messages")).toHaveLength(0);
    expect(fake.table("conversations")).toHaveLength(0);
    // Une envie ET une publication : refusé avant toute lecture.
    const both = await as(target, ALICE).post("/api/messages?v=2", { recipientId: BOB, postId: POST, wishId: UNKNOWN });
    expect(both.statusCode).toBe(400);
    expect(both.json().error).toBe("invalid_body");
    for (const extra of [{ matchId: UNKNOWN }, { collectionItemId: UNKNOWN }]) {
      expect((await as(target, ALICE).post("/api/messages?v=2", { recipientId: BOB, postId: POST, ...extra })).statusCode).toBe(400);
    }
  });

  it("règle 8 : la notification sur le téléphone ne dit rien de la publication (phrase fixe)", () => {
    for (const locale of ["fr", "en"]) {
      const body = pushBody("direct", "alice", locale);
      expect(body).toContain("alice");
      expect(body).not.toMatch(/publication|post\b|daim/i);
    }
    // La phrase ne dépend que de la nature de l'envoi (direct ou invitation) et du nom : jamais du contenu.
    expect(pushBody.length).toBe(3);
  });
});

describe("répondre à un message", () => {
  it("le message cité est renvoyé avec un extrait de 80 caractères au plus, à chacun des deux membres", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const long = `Une très longue phrase pour dire que ce sac est beau. ${"x".repeat(100)}`;
    const first = await send(target, ALICE, BOB, { text: long });
    const reply = await send(target, BOB, ALICE, { text: "Oui !", replyToId: first.message.id });
    expect(reply.message.replyTo).toEqual({ id: first.message.id, mine: false, kind: "text", excerpt: long.slice(0, 80) });
    expect(messageRow(fake, reply.message.id).reply_to_id).toBe(first.message.id);
    expect(byId((await thread(target, ALICE, first.conversationId)).messages, reply.message.id).replyTo).toEqual({ id: first.message.id, mine: true, kind: "text", excerpt: long.slice(0, 80) });
    expect(byId((await thread(target, ALICE, first.conversationId)).messages, first.message.id).replyTo).toBeNull();
  });

  it("une publication citée ne montre jamais rien d'elle dans la citation", async () => {
    const fake = seeded({ posts: [post(POST, ALICE)] });
    const target = await messagesApp(fake.db);
    const shared = await send(target, ALICE, BOB, { postId: POST });
    const reply = await send(target, BOB, ALICE, { text: "Jolie", replyToId: shared.message.id });
    expect(reply.message.replyTo).toEqual({ id: shared.message.id, mine: false, kind: "post", excerpt: null });
  });

  it("on ne répond qu'à un message de CETTE conversation qui vous est montré : sinon 404, la même réponse", async () => {
    const fake = seeded({ follows: [...friends(ALICE, BOB), ...friends(ALICE, CHLOE)] });
    const target = await messagesApp(fake.db);
    const withBob = await send(target, ALICE, BOB, { text: "Pour Bob" });
    const withChloe = await send(target, ALICE, CHLOE, { text: "Pour Chloé" });
    const hidden = await send(target, BOB, ALICE, { text: "Masqué par la modération" });
    const reported = await send(target, BOB, ALICE, { text: "Signalé par Alice" });
    const deleted = await send(target, BOB, ALICE, { text: "Supprimé" });
    messageRow(fake, hidden.message.id).hidden_at = later();
    expect((await report(target, ALICE, "message", reported.message.id)).statusCode).toBe(204);
    expect((await remove(target, BOB, deleted.message.id)).statusCode).toBe(204);
    const notFound = { error: "message_not_found", message: "Message introuvable." };
    const refused = async (from: string, to: string, replyToId: string, why: string) => {
      const res = await as(target, from).post("/api/messages?v=2", { recipientId: to, text: "Réponse", replyToId });
      expect(res.statusCode, why).toBe(404);
      expect(res.json(), why).toEqual(notFound);
    };
    await refused(ALICE, BOB, withChloe.message.id, "message d'une autre de ses conversations");
    await refused(BOB, ALICE, withChloe.message.id, "message d'une conversation dont il n'est pas membre");
    await refused(ALICE, BOB, UNKNOWN, "message inexistant");
    await refused(ALICE, BOB, hidden.message.id, "message masqué");
    await refused(ALICE, BOB, reported.message.id, "message qu'elle a signalé");
    await refused(ALICE, BOB, deleted.message.id, "message supprimé");
    await refused(ALICE, DAN, withBob.message.id, "première prise de contact : aucune conversation");
    // Bob, lui, peut encore répondre au message qu'Alice a signalé (il le voit toujours).
    expect((await send(target, BOB, ALICE, { text: "Suite", replyToId: reported.message.id })).message.replyTo).toMatchObject({ kind: "text", mine: true });
    expect(fake.table("messages").filter((row) => row.body === "Réponse")).toHaveLength(0);
    expect(EN_MESSAGES[notFound.message]).toBe("Message not found.");
  });

  it("règle 4 : un message cité masqué, supprimé, signalé par la personne qui lit ou d'avant ce qu'elle a effacé est « indisponible », sans extrait", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const secret = "Secret du message cité";
    const quoted = await send(target, ALICE, BOB, { text: secret });
    const reply = await send(target, BOB, ALICE, { text: "Réponse", replyToId: quoted.message.id });
    const id = quoted.conversationId;
    const unavailable = { id: quoted.message.id, mine: false, kind: "unavailable", excerpt: null };
    const quoteFor = async (user: string) => {
      const res = await as(target, user).get(`/api/conversations/${id}?v=2`);
      return { quote: byId((res.json() as ConversationThread).messages, reply.message.id).replyTo, body: res.body };
    };
    expect((await quoteFor(ALICE)).quote).toMatchObject({ kind: "text", excerpt: secret });

    // Signalé par Bob : indisponible pour lui (le message lui-même a disparu de sa vue), encore cité pour Alice.
    expect((await report(target, BOB, "message", quoted.message.id)).statusCode).toBe(204);
    const forBob = await quoteFor(BOB);
    expect(forBob.quote).toEqual(unavailable);
    expect(forBob.body).not.toContain(secret);
    expect((await quoteFor(ALICE)).quote).toMatchObject({ kind: "text", excerpt: secret });
    fake.tables.set("reports", []);

    // D'avant ce que Bob a effacé de sa vue.
    sideRow(fake, BOB).cleared_at = messageRow(fake, quoted.message.id).created_at;
    const cleared = await quoteFor(BOB);
    expect(cleared.quote).toEqual(unavailable);
    expect(cleared.body).not.toContain(secret);
    sideRow(fake, BOB).cleared_at = null;
    expect((await quoteFor(BOB)).quote).toMatchObject({ kind: "text" });

    // Masqué par la modération : pour les deux.
    messageRow(fake, quoted.message.id).hidden_at = later();
    for (const user of [ALICE, BOB]) {
      const seen = await quoteFor(user);
      expect(seen.quote, user).toEqual(unavailable);
      expect(seen.body, user).not.toContain(secret);
    }
    messageRow(fake, quoted.message.id).hidden_at = null;

    // Supprimé par son auteur : pour les deux, et l'app de Bob l'apprend à sa relecture.
    // 1er janvier 2027 : ouvert par l'autre membre ; sinon, il n'en resterait rien (« Retirer », plus bas).
    await open(target, BOB, id);
    const before = (await thread(target, BOB, id)).syncedAt!;
    later();
    expect((await remove(target, ALICE, quoted.message.id)).statusCode).toBe(204);
    for (const user of [ALICE, BOB]) {
      const seen = await quoteFor(user);
      expect(seen.quote, user).toEqual(unavailable);
      expect(seen.body, user).not.toContain(secret);
    }
    const changed = (await thread(target, BOB, id, `&after=${encodeURIComponent(reply.message.createdAt)}&changedSince=${encodeURIComponent(before)}`)).changed!;
    expect(changed.map((message) => message.id).sort()).toEqual([quoted.message.id, reply.message.id].sort());
    expect(byId(changed, reply.message.id).replyTo).toEqual(unavailable);
  });
});

describe("aimer un message", () => {
  it("le sien ou celui de l'autre ; refaire la même demande ne change rien ; chacun voit « le mien » et « le sien »", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Tu as vu ce sac ?" });
    const first = await like(target, BOB, sent.message.id);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      message: { id: sent.message.id, mine: false, text: "Tu as vu ce sac ?", wish: null, createdAt: sent.message.createdAt, liked: { mine: true, theirs: false }, reactions: { mine: "heart", theirs: null }, replyTo: null, post: null },
    });
    const touched = messageRow(fake, sent.message.id).updated_at;
    expect(touched).toBe(new Date(clock).toISOString());
    later();
    expect((await like(target, BOB, sent.message.id)).json().message.liked).toEqual({ mine: true, theirs: false });
    expect(fake.table("message_reactions")).toHaveLength(1);
    // Déjà aimé : rien n'est réécrit, l'app de l'autre membre n'a rien à relire.
    expect(messageRow(fake, sent.message.id).updated_at).toBe(touched);
    expect((await like(target, ALICE, sent.message.id)).json().message.liked).toEqual({ mine: true, theirs: true });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id).liked).toEqual({ mine: true, theirs: true });
    expect((await like(target, BOB, sent.message.id, false)).json().message.liked).toEqual({ mine: false, theirs: true });
    expect((await like(target, BOB, sent.message.id, false)).json().message.liked).toEqual({ mine: false, theirs: true });
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ message_id: sent.message.id, user_id: ALICE })]);
    // Demande illisible.
    for (const payload of [{}, { liked: "oui" }, { liked: null }]) expect((await as(target, BOB).put(`/api/messages/${sent.message.id}/reaction`, payload)).statusCode).toBe(400);
    expect((await as(target, BOB).put("/api/messages/pas-un-id/reaction", { liked: true })).statusCode).toBe(400);
    expect(EN_MESSAGES["Réaction invalide."]).toBe("Invalid reaction.");
  });

  it("règle 8 : un « j'aime » ne prévient personne : ni « non lu », ni aperçu, ni ordre de la liste, ni notification", async () => {
    const fake = seeded();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    expect((await as(target, BOB).post(`/api/conversations/${sent.conversationId}/read`)).statusCode).toBe(204);
    const before = JSON.stringify([fake.table("conversations"), fake.table("conversation_participants")]);
    fetchSpy.mockClear();
    later();
    expect((await like(target, ALICE, sent.message.id)).statusCode).toBe(200);
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    expect(JSON.stringify([fake.table("conversations"), fake.table("conversation_participants")])).toBe(before);
    expect(sideRow(fake, BOB).unread).toBe(false);
    expect((await as(target, BOB).get("/api/messages/status")).json().unreadCount).toBe(0);
    expect(fake.table("notifications")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    // Et dans le code : ni l'une ni l'autre de ces routes n'appelle l'envoi d'une notification.
    const routes = readFileSync(join(__dirname, "../src/routes/conversations.ts"), "utf8");
    const actions = routes.slice(routes.indexOf('"/api/messages/:id/reaction"'), routes.indexOf("function sendLimit"));
    expect(actions).toContain('fastify.delete("/api/messages/:id"');
    expect(actions).not.toMatch(/notifyNewMessage|notifications|unread/);
  });

  it("seulement dans une conversation ouverte aux deux : 409 pour une invitation en attente, d'un côté comme de l'autre", async () => {
    // Bob ne suit pas Alice : son premier message est une invitation.
    const fake = seeded({ follows: [] });
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour, on se connaît ?" });
    expect(sent.state).toBe("invitation_sent");
    const notOpen = { error: "conversation_not_open", message: "Cette conversation n'est pas encore ouverte : vous pourrez aimer un message quand elle le sera." };
    for (const user of [ALICE, BOB]) {
      const res = await like(target, user, sent.message.id);
      expect(res.statusCode, user).toBe(409);
      expect(res.json()).toEqual(notOpen);
    }
    expect(fake.table("message_reactions")).toHaveLength(0);
    expect(messageRow(fake, sent.message.id).updated_at).toBeNull();
    expect(EN_MESSAGES[notOpen.message]).toBeTruthy();
    // Acceptée : possible.
    expect((await as(target, BOB).post(`/api/conversations/${sent.conversationId}/accept`)).statusCode).toBe(204);
    expect((await like(target, BOB, sent.message.id)).statusCode).toBe(200);
  });

  it("règle 5 : ni « j'aime », ni réponse, ni suppression à travers un blocage ou depuis une conversation refusée : 404", async () => {
    const fake = seeded({ follows: [] });
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    const notFound = { error: "message_not_found", message: "Message introuvable." };
    // Refusée par Bob : pour lui, la conversation n'existe plus.
    expect((await as(target, BOB).post(`/api/conversations/${sent.conversationId}/decline`)).statusCode).toBe(204);
    expect((await like(target, BOB, sent.message.id)).json()).toEqual(notFound);
    expect((await as(target, BOB).post("/api/messages?v=2", { recipientId: ALICE, text: "Réponse", replyToId: sent.message.id })).json()).toEqual(notFound);
    expect(fake.table("messages")).toHaveLength(1);

    // Blocage, dans un sens comme dans l'autre.
    for (const [blocker, blocked] of [
      [ALICE, BOB],
      [BOB, ALICE],
    ] as const) {
      const blockedFake = seeded({ blocks: [] });
      await app?.close();
      const blockedTarget = await messagesApp(blockedFake.db);
      const message = await send(blockedTarget, ALICE, BOB, { text: "Avant le blocage" });
      blockedFake.table("blocks").push({ blocker_id: blocker, blocked_id: blocked, created_at: SINCE });
      for (const user of [ALICE, BOB]) {
        const liked = await like(blockedTarget, user, message.message.id);
        expect(liked.statusCode, `${blocker} bloque, ${user} aime`).toBe(404);
        expect(liked.json()).toEqual(notFound);
      }
      const deleted = await remove(blockedTarget, ALICE, message.message.id);
      expect(deleted.statusCode).toBe(404);
      expect(deleted.json()).toEqual(notFound);
      expect((await as(blockedTarget, BOB).post("/api/messages?v=2", { recipientId: ALICE, text: "Réponse", replyToId: message.message.id })).statusCode).toBe(404);
      expect(messageRow(blockedFake, message.message.id)).toMatchObject({ body: "Avant le blocage", deleted_at: null });
      expect(blockedFake.table("message_reactions")).toHaveLength(0);
    }
  });

  it("règle 6 : une personne qui n'est pas membre de la conversation ne peut ni aimer, ni supprimer, ni voir les « j'aime »", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Entre nous" });
    expect((await like(target, BOB, sent.message.id)).statusCode).toBe(200);
    const notFound = { error: "message_not_found", message: "Message introuvable." };
    for (const liked of [true, false]) {
      const res = await like(target, CHLOE, sent.message.id, liked);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(notFound);
      expect(res.body).not.toContain("Entre nous");
    }
    const deleted = await remove(target, CHLOE, sent.message.id);
    expect(deleted.statusCode).toBe(404);
    expect(deleted.json()).toEqual(notFound);
    // Le message de l'autre membre non plus : seul son auteur le supprime.
    expect((await remove(target, BOB, sent.message.id)).json()).toEqual(notFound);
    expect((await as(target, CHLOE).get(`/api/conversations/${sent.conversationId}?v=2`)).statusCode).toBe(404);
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ user_id: BOB })]);
    expect(messageRow(fake, sent.message.id)).toMatchObject({ body: "Entre nous", deleted_at: null });
    // Sans compte : rien.
    expect((await target.inject({ method: "PUT", url: `/api/messages/${sent.message.id}/reaction`, payload: { liked: true } })).statusCode).toBe(401);
    expect((await target.inject({ method: "DELETE", url: `/api/messages/${sent.message.id}` })).statusCode).toBe(401);
  });

  it("un compte suspendu ne peut plus aimer, mais peut toujours supprimer ses messages ; la limite est de 300 par heure", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Avant la suspension" });
    fake.table("suspensions").push({ user_id: ALICE, moderation_action_id: UNKNOWN });
    expect((await like(target, ALICE, sent.message.id)).statusCode).toBe(403);
    expect(fake.table("message_reactions")).toHaveLength(0);
    await open(target, BOB, sent.conversationId);
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, sent.message.id).body).toBeNull();
    expect(RATE_LIMITS.messageReact).toMatchObject({ max: 300, windowMs: 60 * 60_000, error: "message_react_limit" });
    expect(EN_MESSAGES[RATE_LIMITS.messageReact.message]).toBeTruthy();
  });

  it("on n'aime ni un message supprimé, ni un message masqué, ni un message qu'on a signalé", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const deleted = await send(target, ALICE, BOB, { text: "Supprimé" });
    const hidden = await send(target, ALICE, BOB, { text: "Masqué" });
    const reported = await send(target, ALICE, BOB, { text: "Signalé" });
    expect((await remove(target, ALICE, deleted.message.id)).statusCode).toBe(204);
    messageRow(fake, hidden.message.id).hidden_at = later();
    expect((await report(target, BOB, "message", reported.message.id)).statusCode).toBe(204);
    for (const id of [deleted.message.id, hidden.message.id, reported.message.id, UNKNOWN]) expect((await like(target, BOB, id)).statusCode, id).toBe(404);
    expect(fake.table("message_reactions")).toHaveLength(0);
  });
});

// Lot réactions (migration 0060, décision du fondateur du 14 décembre 2026,
// build 11) : six réactions, une par membre et par message ; en choisir une
// autre la remplace. Les mêmes vérifications que pour « j'aime » (membres
// seulement, conversation ouverte aux deux, blocages, messages supprimés,
// masqués ou signalés, compte suspendu, même limite). Le passage de la
// migration elle-même : reactionsMessagesMigration.test.ts ; sur la vraie
// base de développement : messagerieConfortBase.test.ts (sauté sans 0060).

/** Une base avec 0044 mais sans 0060 : les « j'aime », sans leur réaction. */
const WITHOUT_0060: FakeDbOptions = { missingColumns: { message_reactions: ["kind", "emoji"] } };
/** Une base avec 0060 mais sans 0061 : les six réactions, sans l'émoji du « + ». */
const WITHOUT_0061: FakeDbOptions = { missingColumns: { message_reactions: ["emoji"] } };

describe("réagir à un message (migration 0060)", () => {
  it("la liste fermée des six réactions, partagée avec l'app ; un cœur par défaut ; une ligne sans réaction lisible est un cœur", () => {
    expect(MESSAGE_REACTION_KINDS).toEqual(["heart", "laugh", "wow", "sad", "angry", "thumbs"]);
    expect(DEFAULT_MESSAGE_REACTION).toBe("heart");
    for (const kind of MESSAGE_REACTION_KINDS) expect(isMessageReactionKind(kind), kind).toBe(true);
    for (const value of ["", "HEART", "❤️", "fire", " heart", null, undefined, 1, ["heart"], { kind: "heart" }]) {
      expect(isMessageReactionKind(value), JSON.stringify(value)).toBe(false);
    }
    // La ligne existe : le message est aimé, jamais « sans réaction ».
    for (const value of [null, undefined, "", "fire"]) expect(reactionKindOf(value), String(value)).toBe("heart");
    expect(reactionKindOf("laugh")).toBe("laugh");
    // `kind` est facultatif dans la demande : l'app du build 10 n'en envoie pas.
    const requests: MessageReactionRequest[] = [{ liked: true }, { liked: false }, { liked: true, kind: "thumbs" }];
    expect(requests.map((request) => request.kind ?? DEFAULT_MESSAGE_REACTION)).toEqual(["heart", "heart", "thumbs"]);
  });

  it("choisir une réaction, puis une autre : elle remplace la première (une seule ligne) ; chacun voit la sienne et celle de l'autre ; « liked » reste vrai pour les apps plus anciennes", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    expect((await as(target, ALICE).get("/api/messages/status")).json()).toEqual({ enabled: true, unreadCount: 0, push: false, actions: true, reactions: true, reactionEmojis: true, unsend: true, activityPush: false } satisfies MessagesStatus);
    const sent = await send(target, ALICE, BOB, { text: "Regarde ce manteau" });
    const first = await like(target, BOB, sent.message.id, true, "laugh");
    expect(first.statusCode).toBe(200);
    expect(first.json().message).toMatchObject({ liked: { mine: true, theirs: false }, reactions: { mine: "laugh", theirs: null } });
    const touched = messageRow(fake, sent.message.id).updated_at;
    expect(touched).toBe(new Date(clock).toISOString());
    // La même réaction : rien n'est réécrit, l'app de l'autre membre n'a rien à relire.
    later();
    expect((await like(target, BOB, sent.message.id, true, "laugh")).json().message.reactions).toEqual({ mine: "laugh", theirs: null });
    expect(messageRow(fake, sent.message.id).updated_at).toBe(touched);
    // Une autre : elle remplace la première, et l'autre membre l'apprend à sa relecture.
    later();
    expect((await like(target, BOB, sent.message.id, true, "wow")).json().message.reactions).toEqual({ mine: "wow", theirs: null });
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ message_id: sent.message.id, user_id: BOB, kind: "wow" })]);
    expect(messageRow(fake, sent.message.id).updated_at).toBe(new Date(clock).toISOString());
    expect((await like(target, ALICE, sent.message.id, true, "thumbs")).json().message).toMatchObject({ liked: { mine: true, theirs: true }, reactions: { mine: "thumbs", theirs: "wow" } });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id)).toMatchObject({ liked: { mine: true, theirs: true }, reactions: { mine: "wow", theirs: "thumbs" } });
    // Chacune des six est acceptée, toujours sur la même ligne.
    for (const kind of MESSAGE_REACTION_KINDS) expect((await like(target, BOB, sent.message.id, true, kind)).json().message.reactions.mine, kind).toBe(kind);
    expect(fake.table("message_reactions")).toHaveLength(2);
    // Retirer : quelle que soit la réaction, même avec une autre clé que la sienne.
    expect((await like(target, ALICE, sent.message.id, false, "heart")).json().message).toMatchObject({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "thumbs" } });
    expect((await like(target, BOB, sent.message.id, false)).json().message).toMatchObject({ liked: { mine: false, theirs: false }, reactions: { mine: null, theirs: null } });
    expect(fake.table("message_reactions")).toHaveLength(0);
  });

  it("compatibilité : la demande du build 10 (sans « kind ») aime avec un cœur, et ne change jamais une réaction déjà choisie ; une app sans v=2 ne reçoit rien de nouveau", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    // Exactement le corps qu'envoie l'app du build 10.
    const old = await as(target, BOB).put(`/api/messages/${sent.message.id}/reaction`, { liked: true });
    expect(old.statusCode).toBe(200);
    expect(old.json().message).toMatchObject({ liked: { mine: true, theirs: false }, reactions: { mine: "heart", theirs: null } });
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ user_id: BOB, kind: "heart" })]);
    // Une réaction choisie depuis une app récente : « Aimer » depuis l'ancienne ne la change pas (elle aime déjà).
    expect((await like(target, BOB, sent.message.id, true, "sad")).statusCode).toBe(200);
    const touched = messageRow(fake, sent.message.id).updated_at;
    later();
    expect((await like(target, BOB, sent.message.id)).json().message).toMatchObject({ liked: { mine: true, theirs: false }, reactions: { mine: "sad", theirs: null } });
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ user_id: BOB, kind: "sad" })]);
    expect(messageRow(fake, sent.message.id).updated_at).toBe(touched);
    // Une app sans v=2 : ni « liked » ni « reactions » ; avec v=2 (build 10 compris), « liked » comme avant, et la réaction à côté.
    const page = await as(target, ALICE).get(`/api/conversations/${sent.conversationId}`);
    expect(page.statusCode).toBe(200);
    for (const field of ['"liked"', '"reactions"', '"sad"']) expect(page.body, field).not.toContain(field);
    expect(byId((await thread(target, ALICE, sent.conversationId)).messages, sent.message.id)).toMatchObject({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "sad" } });
    // Retirer depuis l'ancienne app : la réaction part, quelle qu'elle soit.
    expect((await like(target, BOB, sent.message.id, false)).json().message.reactions).toEqual({ mine: null, theirs: null });
    expect(fake.table("message_reactions")).toHaveLength(0);
  });

  it("une clé hors de la liste, un émoji, une majuscule, une valeur vide ou d'un autre type : 400, rien n'est écrit", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    const invalid = { error: "invalid_body", message: "Réaction invalide." };
    const payloads = [
      { liked: true, kind: "fire" },
      { liked: true, kind: "❤️" },
      { liked: true, kind: "HEART" },
      { liked: true, kind: " heart" },
      { liked: true, kind: "" },
      { liked: true, kind: null },
      { liked: true, kind: 1 },
      { liked: true, kind: ["heart"] },
      { liked: false, kind: "fire" },
      { kind: "heart" },
    ];
    for (const payload of payloads) {
      const res = await as(target, BOB).put(`/api/messages/${sent.message.id}/reaction`, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json()).toEqual(invalid);
    }
    expect(fake.table("message_reactions")).toHaveLength(0);
    expect(messageRow(fake, sent.message.id).updated_at).toBeNull();
  });

  it("les mêmes règles que « j'aime » : conversation ouverte aux deux, membres seulement, ni message supprimé, masqué ou signalé, ni blocage, ni compte suspendu ; la même limite ; personne n'est prévenu", async () => {
    const fake = seeded({ follows: [] });
    const target = await messagesApp(fake.db);
    const invitation = await send(target, ALICE, BOB, { text: "Bonjour, on se connaît ?" });
    for (const user of [ALICE, BOB]) expect((await like(target, user, invitation.message.id, true, "laugh")).statusCode, user).toBe(409);
    expect((await as(target, BOB).post(`/api/conversations/${invitation.conversationId}/accept`)).statusCode).toBe(204);
    const notFound = { error: "message_not_found", message: "Message introuvable." };
    for (const liked of [true, false]) {
      const res = await like(target, CHLOE, invitation.message.id, liked, "angry");
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(notFound);
      expect(res.body).not.toContain("on se connaît");
    }
    const deleted = await send(target, ALICE, BOB, { text: "Supprimé" });
    const hidden = await send(target, ALICE, BOB, { text: "Masqué" });
    const reported = await send(target, ALICE, BOB, { text: "Signalé" });
    expect((await remove(target, ALICE, deleted.message.id)).statusCode).toBe(204);
    messageRow(fake, hidden.message.id).hidden_at = later();
    expect((await report(target, BOB, "message", reported.message.id)).statusCode).toBe(204);
    for (const id of [deleted.message.id, hidden.message.id, reported.message.id, UNKNOWN]) expect((await like(target, BOB, id, true, "wow")).statusCode, id).toBe(404);
    fake.table("blocks").push({ blocker_id: BOB, blocked_id: ALICE, created_at: SINCE });
    for (const user of [ALICE, BOB]) expect((await like(target, user, invitation.message.id, true, "sad")).json(), user).toEqual(notFound);
    fake.tables.set("blocks", []);
    fake.table("suspensions").push({ user_id: ALICE, moderation_action_id: UNKNOWN });
    expect((await like(target, ALICE, invitation.message.id, true, "thumbs")).statusCode).toBe(403);
    expect((await target.inject({ method: "PUT", url: `/api/messages/${invitation.message.id}/reaction`, payload: { liked: true, kind: "laugh" } })).statusCode).toBe(401);
    expect(fake.table("message_reactions")).toHaveLength(0);
    expect(fake.table("notifications")).toHaveLength(0);
    // Dans le code : une seule route, une seule limite (300 par heure, toutes réactions confondues), aucun envoi de notification.
    const routes = readFileSync(join(__dirname, "../src/routes/conversations.ts"), "utf8");
    const route = routes.slice(routes.indexOf('"/api/messages/:id/reaction"'), routes.indexOf('fastify.delete("/api/messages/:id"'));
    expect(route).toContain('preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("messageReact")]');
    expect(route.match(/rateLimit\(/g)).toHaveLength(1);
    expect(route).not.toMatch(/notifyNewMessage|notifications|unread/);
    expect(RATE_LIMITS.messageReact).toMatchObject({ max: 300, windowMs: 60 * 60_000 });
  });

  it("sans la migration 0060 : « Aimer » fonctionne comme avant (un cœur) ; une autre réaction répond « indisponible » sans rien écrire ; l'app est prévenue (reactions: false)", async () => {
    const fake = seeded({}, WITHOUT_0060);
    const target = await messagesApp(fake.db);
    expect(await messageReactionKindsReady(target)).toBe(false);
    expect((await as(target, ALICE).get("/api/messages/status")).json()).toEqual({ enabled: true, unreadCount: 0, push: false, actions: true, reactions: false, reactionEmojis: false, unsend: true, activityPush: false } satisfies MessagesStatus);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    const unavailable = { error: "message_reactions_unavailable", message: "Cette réaction n'est pas encore disponible : vous pouvez aimer ce message." };
    for (const kind of MESSAGE_REACTION_KINDS.filter((kind) => kind !== DEFAULT_MESSAGE_REACTION)) {
      const res = await like(target, BOB, sent.message.id, true, kind);
      expect(res.statusCode, kind).toBe(404);
      expect(res.json()).toEqual(unavailable);
    }
    expect(fake.table("message_reactions")).toHaveLength(0);
    expect(messageRow(fake, sent.message.id).updated_at).toBeNull();
    expect(EN_MESSAGES[unavailable.message]).toBe("This reaction isn't available yet: you can like this message.");
    // Un cœur, avec ou sans « kind » : la colonne n'est jamais nommée (la fausse base refuserait l'écriture, et la lecture ne montrerait aucun « j'aime »).
    expect((await like(target, BOB, sent.message.id)).json().message).toMatchObject({ liked: { mine: true, theirs: false }, reactions: { mine: "heart", theirs: null } });
    expect((await like(target, ALICE, sent.message.id, true, "heart")).json().message).toMatchObject({ liked: { mine: true, theirs: true }, reactions: { mine: "heart", theirs: "heart" } });
    expect(fake.table("message_reactions")).toHaveLength(2);
    // Retirer, même avec une autre clé : permis.
    expect((await like(target, BOB, sent.message.id, false, "laugh")).json().message.reactions).toEqual({ mine: null, theirs: "heart" });
    expect(byId((await thread(target, BOB, sent.conversationId)).messages, sent.message.id)).toMatchObject({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "heart" } });
    // L'export : chaque « j'aime » est un cœur.
    const exported = await collectExport(target, ALICE, "alice@example.com");
    expect(exported.failures).toEqual([]);
    expect(exported.data.messageReactions).toEqual([{ message_id: sent.message.id, conversation_id: sent.conversationId, other_user_id: BOB, kind: "heart", created_at: expect.any(String) }]);
  });

  it("la sonde de 0060 est refaite au bout de 5 minutes, puis mémorisée une fois la colonne vue", async () => {
    const options: FakeDbOptions = { missingColumns: { message_reactions: ["kind", "emoji"] } };
    const fake = seeded({}, options);
    const target = await messagesApp(fake.db);
    expect(await messageReactionKindsReady(target)).toBe(false);
    options.missingColumns = {};
    expect(await messageReactionKindsReady(target)).toBe(false);
    later(5 * 60_000);
    expect(await messageReactionKindsReady(target)).toBe(true);
    options.missingColumns = { message_reactions: ["kind"] };
    expect(await messageReactionKindsReady(target)).toBe(true);
  });

  it("l'export : votre réaction, telle que la base la garde ; jamais celle de l'autre membre", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, BOB, ALICE, { text: "Bonjour" });
    expect((await like(target, ALICE, sent.message.id, true, "angry")).statusCode).toBe(200);
    expect((await like(target, BOB, sent.message.id, true, "laugh")).statusCode).toBe(200);
    const forAlice = (await collectExport(target, ALICE, "alice@example.com")).data;
    expect(forAlice.messageReactions).toEqual([{ message_id: sent.message.id, conversation_id: sent.conversationId, other_user_id: BOB, kind: "angry", created_at: expect.any(String) }]);
    expect(JSON.stringify(forAlice.messageReactions)).not.toContain("laugh");
    const forBob = (await collectExport(target, BOB, "bob@example.com")).data;
    expect(forBob.messageReactions).toEqual([{ message_id: sent.message.id, conversation_id: sent.conversationId, other_user_id: ALICE, kind: "laugh", created_at: expect.any(String) }]);
  });
});

// Le petit « + » (migration 0061, retour du fondateur sur le build 15, 28
// décembre 2026) : un autre émoji de la grille partagée avec l'app. Le passage
// de la migration elle-même : reactionsEmojisMigration.test.ts.
describe("réagir avec un autre émoji (migration 0061)", () => {
  const FIRE = reactionOfEmoji("🔥")!;
  const DRESS = reactionOfEmoji("👗")!;

  it("la grille : aucun doublon, les six à leur place (leur clé, jamais leur émoji), tout le reste est lui-même sa clé", () => {
    const all: string[] = MESSAGE_REACTION_EMOJI_GROUPS.flatMap(({ emojis }) => emojis);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(100);
    for (const kind of MESSAGE_REACTION_KINDS) {
      const glyph = MESSAGE_REACTION_GLYPHS[kind];
      expect(isMessageReactionEmoji(glyph), kind).toBe(false);
      if (all.includes(glyph)) expect(reactionOfEmoji(glyph), kind).toBe(kind);
    }
    for (const emoji of all) {
      const reaction = reactionOfEmoji(emoji);
      expect(reaction, emoji).not.toBeNull();
      expect(isMessageReaction(reaction), emoji).toBe(true);
      // La règle de la base (0061) les accepte tous : courts, sans lettre, chiffre ni espace.
      expect([...emoji].length, emoji).toBeLessThanOrEqual(16);
      expect(emoji).not.toMatch(/[A-Za-z0-9<>&\s]/);
    }
    for (const value of ["", "fire", "🔥🔥", " 🔥", "🏴‍☠️", null, undefined, 1, ["🔥"]]) expect(isMessageReaction(value), JSON.stringify(value)).toBe(false);
    expect(reactionOfEmoji("🏴‍☠️")).toBeNull();
  });

  it("un émoji remplace la réaction d'avant et l'inverse, sur la même ligne ; « kind » reste un cœur à côté de lui ; l'autre membre le voit ; le retirer efface la ligne", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Regarde ce manteau" });
    const reactions = async (kind: string) => (await like(target, BOB, sent.message.id, true, kind)).json().message.reactions;
    expect(await reactions("laugh")).toEqual({ mine: "laugh", theirs: null });
    expect(await reactions(FIRE)).toEqual({ mine: "🔥", theirs: null });
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ user_id: BOB, kind: "heart", emoji: "🔥" })]);
    // La même : rien n'est réécrit. Un cœur, lui, est une autre réaction : l'émoji s'en va.
    const touched = messageRow(fake, sent.message.id).updated_at;
    later();
    expect(await reactions(FIRE)).toEqual({ mine: "🔥", theirs: null });
    expect(messageRow(fake, sent.message.id).updated_at).toBe(touched);
    expect(await reactions("heart")).toEqual({ mine: "heart", theirs: null });
    expect(fake.table("message_reactions")).toEqual([expect.objectContaining({ user_id: BOB, kind: "heart", emoji: null })]);
    expect(await reactions(DRESS)).toEqual({ mine: "👗", theirs: null });
    expect(byId((await thread(target, ALICE, sent.conversationId)).messages, sent.message.id)).toMatchObject({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "👗" } });
    // Une app plus ancienne qui « aime » déjà ne change pas l'émoji.
    expect((await like(target, BOB, sent.message.id)).json().message.reactions).toEqual({ mine: "👗", theirs: null });
    // L'export : l'émoji tel quel.
    expect((await collectExport(target, BOB, "bob@example.com")).data.messageReactions).toEqual([expect.objectContaining({ message_id: sent.message.id, kind: "👗" })]);
    expect((await like(target, BOB, sent.message.id, false)).json().message.reactions).toEqual({ mine: null, theirs: null });
    expect(fake.table("message_reactions")).toHaveLength(0);
  });

  it("un émoji hors de la grille, deux émojis, un mot : 400, rien n'est écrit ; un émoji retiré de la grille depuis se lit comme un cœur", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    for (const kind of ["🏴‍☠️", "🔥🔥", "🔥 ", "fire", "<b>", "😂"]) expect((await like(target, BOB, sent.message.id, true, kind)).statusCode, kind).toBe(400);
    expect(fake.table("message_reactions")).toHaveLength(0);
    expect(reactionOfRow({ kind: "heart", emoji: "🏴‍☠️" })).toBe("heart");
    expect(reactionOfRow({ kind: "wow", emoji: null })).toBe("wow");
    expect(reactionOfRow({ kind: "heart", emoji: "🔥" })).toBe("🔥");
  });

  it("sans la migration 0061 : les six réactions comme avant, un autre émoji répond « indisponible » sans rien écrire, et l'app est prévenue (reactionEmojis: false)", async () => {
    const fake = seeded({}, WITHOUT_0061);
    const target = await messagesApp(fake.db);
    expect(await messageReactionEmojisReady(target)).toBe(false);
    expect((await as(target, ALICE).get("/api/messages/status")).json()).toMatchObject({ reactions: true, reactionEmojis: false });
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    const refused = await like(target, BOB, sent.message.id, true, FIRE);
    expect(refused.statusCode).toBe(404);
    expect(refused.json().error).toBe("message_reactions_unavailable");
    expect(fake.table("message_reactions")).toHaveLength(0);
    for (const kind of MESSAGE_REACTION_KINDS) expect((await like(target, BOB, sent.message.id, true, kind)).json().message.reactions.mine, kind).toBe(kind);
    expect(byId((await thread(target, ALICE, sent.conversationId)).messages, sent.message.id)).toMatchObject({ reactions: { mine: null, theirs: "thumbs" } });
    expect((await collectExport(target, BOB, "bob@example.com")).data.messageReactions).toEqual([expect.objectContaining({ kind: "thumbs" })]);
  });
});

describe("supprimer un de ses messages", () => {
  it("règle 3 : un message supprimé arrive vide à l'autre membre, dans la conversation, dans « changed » et dans l'aperçu, et quitte celle de son auteur ; son contenu est effacé de la base, ses « j'aime » aussi", async () => {
    const fake = seeded({ posts: [post(POST, ALICE)] });
    const target = await messagesApp(fake.db);
    const first = await send(target, ALICE, BOB, { text: "Premier" });
    const sent = await send(target, ALICE, BOB, { text: "À effacer", postId: POST, replyToId: first.message.id });
    expect((await like(target, BOB, sent.message.id)).statusCode).toBe(200);
    const id = sent.conversationId;
    // 1er janvier 2027 : ouvert par l'autre membre ; sinon, il n'en resterait rien (« Retirer », plus bas).
    await open(target, BOB, id);
    const before = (await thread(target, BOB, id)).syncedAt!;
    later();
    const res = await remove(target, ALICE, sent.message.id);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    const at = new Date(clock).toISOString();
    expect(messageRow(fake, sent.message.id)).toMatchObject({ body: null, wish_title: null, post_id: null, shared_post: false, reply_to_id: null, deleted_at: at, updated_at: at });
    expect(fake.table("message_reactions")).toHaveLength(0);
    const empty = (mine: boolean) => ({ id: sent.message.id, mine, text: null, wish: null, post: null, deleted: true, createdAt: sent.message.createdAt });
    for (const user of [ALICE, BOB]) {
      const page = await as(target, user).get(`/api/conversations/${id}?v=2&changedSince=${encodeURIComponent(before)}`);
      const read: ConversationThread = page.json();
      // 1er janvier 2027 : son auteur n'en garde plus la ligne ; `changed` le dit encore (un autre de ses appareils la retire).
      expect(byId(read.messages, sent.message.id), user).toEqual(user === ALICE ? undefined : empty(false));
      expect(read.changed, user).toEqual([empty(user === ALICE)]);
      expect(page.body, user).not.toContain("À effacer");
      expect(page.body, user).not.toContain("daim");
      const preview = (await list(target, user)).conversations[0]!.lastMessage;
      expect(preview, user).toEqual(
        user === ALICE
          ? { text: "Premier", hasWish: false, mine: true, hidden: false, createdAt: first.message.createdAt }
          : { text: null, hasWish: false, mine: false, hidden: false, createdAt: sent.message.createdAt, deleted: true }
      );
    }
    // Une seconde suppression : 204, rien ne change.
    later();
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, sent.message.id)).toMatchObject({ deleted_at: at, updated_at: at });
  });

  it("déjà signalé (signalement ouvert OU déjà traité) : le contenu reste dans la base pour la modération, mais n'est plus jamais renvoyé aux deux membres", async () => {
    for (const handled of [false, true]) {
      const fake = seeded();
      await app?.close();
      const logLines: string[] = [];
      const target = await messagesApp(fake.db, logLines);
      const sent = await send(target, BOB, ALICE, { text: INSULT });
      const id = sent.conversationId;
      const next = await send(target, BOB, ALICE, { text: "Suite" });
      expect((await like(target, ALICE, sent.message.id)).statusCode).toBe(200);
      // Signalé par un autre chemin que la personne qui lit (elle le verrait disparaître) : la ligne seule compte.
      fake.table("reports").push({ id: UNKNOWN, reporter_id: CHLOE, target_type: "message", target_id: sent.message.id, reason: "harassment", handled_at: handled ? later() : null });
      later();
      expect((await remove(target, BOB, sent.message.id)).statusCode, String(handled)).toBe(204);
      const at = new Date(clock).toISOString();
      // Conservé : seules les deux dates sont écrites.
      expect(messageRow(fake, sent.message.id)).toMatchObject({ body: INSULT, deleted_at: at, updated_at: at });
      expect(fake.table("message_reactions")).toHaveLength(0);
      expect(logLines.join("\n")).toContain('"kept":true');
      expect(logLines.join("\n")).not.toContain("blessant");
      // Règle 3 : conservé ou non, la réponse est la même, et le texte ne sort plus.
      for (const user of [ALICE, BOB]) {
        for (const url of [`/api/conversations/${id}?v=2`, `/api/conversations/${id}?v=2&changedSince=2020-01-01T00:00:00.000Z`, `/api/conversations/${id}`, `/api/conversations/with/${user === ALICE ? BOB : ALICE}?v=2`, "/api/conversations?v=2", "/api/conversations"]) {
          const page = await as(target, user).get(url);
          expect(page.statusCode, url).toBe(200);
          expect(page.body, `${user} ${url}`).not.toContain("blessant");
        }
        const read = await thread(target, user, id, "&changedSince=2020-01-01T00:00:00.000Z");
        const empty = { id: sent.message.id, mine: user === BOB, text: null, wish: null, post: null, deleted: true, createdAt: sent.message.createdAt };
        expect(byId(read.messages, sent.message.id)).toEqual(user === BOB ? undefined : empty);
        expect(byId(read.changed!, sent.message.id)).toEqual(empty);
      }
      // Ni par une réponse, ni par un « j'aime » : le message n'est plus atteignable.
      expect((await as(target, ALICE).post("/api/messages?v=2", { recipientId: BOB, text: "Réponse", replyToId: sent.message.id })).statusCode).toBe(404);
      const liked = await like(target, ALICE, sent.message.id);
      expect(liked.statusCode).toBe(404);
      expect(liked.body).not.toContain("blessant");
      expect(messageRow(fake, next.message.id).body).toBe("Suite");
    }
  });

  it("la copie de l'image d'une envie jointe est effacée du stockage, sauf si le contenu est conservé pour la modération", async () => {
    for (const reportedBefore of [false, true]) {
      const fake = seeded();
      await app?.close();
      const target = await messagesApp(fake.db);
      const opened = await send(target, ALICE, BOB, { text: "Bonjour" });
      const image = `${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${ALICE}/copie.jpg`;
      const thumb = `${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${ALICE}/copie-mini.jpg`;
      fake.files.set(`post-media/${ALICE}/copie.jpg`, Buffer.alloc(1));
      fake.files.set(`post-media/${ALICE}/copie-mini.jpg`, Buffer.alloc(1));
      const inserted = await fake.db
        .from("messages")
        .insert({ conversation_id: opened.conversationId, sender_id: ALICE, wish_title: "Sac cabas", wish_image_url: image, wish_image_thumb_url: thumb, wish_merchant_url: "https://boutique.example/sac" })
        .select("id")
        .single();
      const wishMessage = (inserted.data as { id: string }).id;
      await open(target, BOB, opened.conversationId);
      if (reportedBefore) expect((await report(target, BOB, "message", wishMessage)).statusCode).toBe(204);
      expect((await remove(target, ALICE, wishMessage)).statusCode).toBe(204);
      if (reportedBefore) {
        expect(fake.removed).toEqual([]);
        expect(messageRow(fake, wishMessage)).toMatchObject({ wish_title: "Sac cabas", wish_image_url: image, wish_image_thumb_url: thumb });
      } else {
        expect(fake.removed.sort()).toEqual([`post-media/${ALICE}/copie-mini.jpg`, `post-media/${ALICE}/copie.jpg`]);
        expect(messageRow(fake, wishMessage)).toMatchObject({ wish_title: null, wish_image_url: null, wish_image_thumb_url: null, wish_merchant_url: null });
      }
      // Dans les deux cas, la carte ne sort plus.
      const page = await as(target, ALICE).get(`/api/conversations/${opened.conversationId}?v=2`);
      expect(byId((page.json() as ConversationThread).messages, wishMessage)).toBeUndefined();
      if (!reportedBefore) expect(byId((await thread(target, BOB, opened.conversationId)).messages, wishMessage)).toMatchObject({ wish: null, deleted: true });
      expect(page.body).not.toContain("Sac cabas");
    }
  });

  it("si les signalements ne peuvent pas être lus, rien n'est effacé (500)", async () => {
    const fake = seeded();
    // La table des signalements tombe en panne à la demande ; le reste de la base répond.
    let failing = false;
    const broken = fakeSupabase({ missing: ["reports"] });
    const db = { ...fake.db, from: (name: string) => (name === "reports" && failing ? broken.db.from(name) : fake.db.from(name)) };
    const target = await messagesApp(db);
    const sent = await send(target, ALICE, BOB, { text: "À garder dans le doute" });
    failing = true;
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(500);
    expect(messageRow(fake, sent.message.id)).toMatchObject({ body: "À garder dans le doute", deleted_at: null, updated_at: null });
    failing = false;
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
  });

  it("un message supprimé peut encore être signalé par la personne qui l'a reçu ; supprimé AVANT le signalement, son contenu est vraiment effacé", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, BOB, ALICE, { text: INSULT });
    await open(target, ALICE, sent.conversationId);
    expect((await remove(target, BOB, sent.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, sent.message.id).body).toBeNull();
    expect((await report(target, ALICE, "message", sent.message.id)).statusCode).toBe(204);
    expect(fake.table("reports")).toEqual([expect.objectContaining({ reporter_id: ALICE, target_type: "message", target_id: sent.message.id })]);
    // Jamais le sien, ni celui d'une conversation dont on n'est pas membre.
    expect((await report(target, BOB, "message", sent.message.id)).statusCode).toBe(404);
    expect((await report(target, CHLOE, "message", sent.message.id)).statusCode).toBe(404);
    // Limite connue (décision 3) : la modération voit qui, quand, et la date de suppression, pas le contenu.
    const [item] = await buildModerationItems(target, [queueRow(sent.message.id)]);
    expect(item!.preview).toMatchObject({ kind: "message", author: { id: BOB }, text: null, wishTitle: null, createdAt: sent.message.createdAt, deletedAt: messageRow(fake, sent.message.id).deleted_at });
    expect(JSON.stringify(item)).not.toContain("blessant");
  });
});

// 1er janvier 2027, demande du fondateur : « la possibilité de retirer le message avant que le destinataire le reçoive, que le
// message disparaisse sans trace, sinon ensuite on peut le supprimer » (lib/unsend.ts).
describe("retirer un message que l'autre membre n'a pas encore ouvert", () => {
  const ids = (read: ConversationThread) => read.messages.map((message) => message.id);
  const listedFor = async (target: FastifyInstance, user: string) => (await list(target, user)).conversations;
  const unreadOf = async (target: FastifyInstance, user: string) => (await as(target, user).get("/api/messages/status")).json().unreadCount;

  it("sans laisser de trace : ni ligne, ni « changed », ni aperçu, ni pastille, et la conversation reprend sa place ; la même réponse que pour un message déjà vu", async () => {
    const fake = seeded({ follows: [...friends(ALICE, BOB), ...friends(CHLOE, BOB)] });
    const target = await messagesApp(fake.db);
    const first = await send(target, ALICE, BOB, { text: "Bonjour" });
    const id = first.conversationId;
    await open(target, BOB, id);
    later();
    const other = await send(target, CHLOE, BOB, { text: "Et toi ?" });
    await open(target, BOB, other.conversationId);
    later();
    const before = { list: await listedFor(target, BOB), thread: await thread(target, BOB, id) };
    expect(before.list.map((row) => row.id)).toEqual([other.conversationId, id]);
    const sent = await send(target, ALICE, BOB, { text: "Erreur de personne", replyToId: first.message.id });
    expect(await unreadOf(target, BOB)).toBe(1);
    expect((await listedFor(target, BOB)).map((row) => row.id)).toEqual([id, other.conversationId]);
    later();
    const res = await remove(target, ALICE, sent.message.id);
    expect([res.statusCode, res.body]).toEqual([204, ""]);
    // Chez Bob, tout est exactement comme avant l'envoi.
    expect(messageRow(fake, sent.message.id)).toBeUndefined();
    expect(await unreadOf(target, BOB)).toBe(0);
    expect(await listedFor(target, BOB)).toEqual(before.list);
    const after = await thread(target, BOB, id, "&changedSince=2020-01-01T00:00:00.000Z");
    expect(after.messages).toEqual(before.thread.messages);
    expect(JSON.stringify(after.changed)).not.toContain(sent.message.id);
    // Chez Alice aussi.
    expect(ids(await thread(target, ALICE, id))).toEqual([first.message.id]);
    expect((await listedFor(target, ALICE))[0]!.lastMessage).toMatchObject({ text: "Bonjour" });
    // Il n'existe plus : ni réponse, ni réaction, ni seconde suppression.
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(404);
    expect((await like(target, BOB, sent.message.id)).statusCode).toBe(404);
  });

  // Essai du Mac (fc6f9ebc, 1er janvier 2027) : la date de suppression s'écrivait d'abord, la ligne partait 0,9 à 1,3 s après ;
  // entre les deux, la liste de l'autre membre montrait « Message supprimé » et un non-lu.
  it("à aucun instant du retrait l'autre membre ne peut lire « Message supprimé » : chaque écriture, relue depuis sa liste et sa conversation", async () => {
    let target: FastifyInstance | null = null;
    const looks: { step: string; listed: unknown; unread: number; shown: boolean[] }[] = [];
    let armed = false;
    let conversation = "";
    const fake = seeded();
    const look = async (step: string) => {
      armed = false;
      const row = (await listedFor(target!, BOB))[0]!;
      const held = structuredClone(sideRow(fake, BOB));
      looks.push({ step, listed: row.lastMessage, unread: await unreadOf(target!, BOB), shown: (await thread(target!, BOB, conversation)).messages.map((message) => message.deleted === true) });
      // Il regarde sans rien changer : ouvrir la conversation compterait comme une lecture.
      Object.assign(sideRow(fake, BOB), held);
      armed = true;
    };
    const db = {
      ...fake.db,
      from: (name: string) => {
        const chain = fake.db.from(name) as Record<string, unknown>;
        if (!armed) return chain;
        const watched = (action: string) => (...args: unknown[]) => {
          const query = (chain[action] as (...values: unknown[]) => PromiseLike<unknown>)(...args);
          const proxy = (inner: PromiseLike<unknown>): unknown =>
            new Proxy(inner as object, {
              get: (source, key) => {
                const value = Reflect.get(source, key) as unknown;
                if (key === "then") return (done: (result: unknown) => unknown, failed?: (reason: unknown) => unknown) => inner.then(async (result) => (await look(`${action} ${name}`), result)).then(done, failed);
                return typeof value === "function" ? (...rest: unknown[]) => proxy((value as (...values: unknown[]) => PromiseLike<unknown>).apply(source, rest)) : value;
              },
            });
          return proxy(query);
        };
        return { ...chain, update: watched("update"), delete: watched("delete") };
      },
    };
    target = await messagesApp(db as typeof fake.db);
    const first = await send(target, ALICE, BOB, { text: "Bonjour" });
    conversation = first.conversationId;
    await open(target, BOB, conversation);
    later();
    const sent = await send(target, ALICE, BOB, { text: "Erreur de personne" });
    later();
    armed = true;
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    armed = false;
    // Sa liste remise en place, l'aperçu d'avant, puis la ligne : trois instants au moins, tous sans trace.
    expect(looks.map((entry) => entry.step)).toEqual(expect.arrayContaining(["update conversation_participants", "update conversations", "delete messages"]));
    for (const entry of looks) {
      expect(JSON.stringify(entry.listed), entry.step).not.toContain('"deleted":true');
      expect(entry.shown, entry.step).not.toContain(true);
    }
    // Dès que l'aperçu a repris celui d'avant, plus rien ne bouge chez lui.
    const settled = looks.slice(looks.findIndex((entry) => entry.step === "update conversations"));
    for (const entry of settled) expect([entry.unread, entry.listed], entry.step).toEqual([0, expect.objectContaining({ text: "Bonjour" })]);
    expect(messageRow(fake, sent.message.id)).toBeUndefined();
  });

  it("le premier message d'une conversation entre amis : elle quitte les deux listes ; le suivant la ramène", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Oups" });
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    for (const user of [ALICE, BOB]) expect(await listedFor(target, user), user).toEqual([]);
    expect(await unreadOf(target, BOB)).toBe(0);
    expect((await as(target, BOB).get(`/api/conversations/with/${ALICE}?v=2`)).json()).toMatchObject({ id: sent.conversationId, state: "open", messages: [] });
    later();
    const next = await send(target, ALICE, BOB, { text: "Bonjour Bob" });
    expect(next.conversationId).toBe(sent.conversationId);
    for (const user of [ALICE, BOB]) expect((await listedFor(target, user))[0]!.lastMessage, user).toMatchObject({ text: "Bonjour Bob" });
  });

  it("parmi plusieurs messages pas encore ouverts : lui seul part, les autres restent non lus ; le dernier ou pas", async () => {
    for (const which of [0, 1, 2]) {
      await app?.close();
      const fake = seeded();
      const target = await messagesApp(fake.db);
      const sent: SendMessageResponse[] = [];
      for (const text of ["Un", "Deux", "Trois"]) {
        later();
        sent.push(await send(target, ALICE, BOB, { text }));
      }
      expect((await remove(target, ALICE, sent[which]!.message.id)).statusCode).toBe(204);
      const left = sent.filter((_, index) => index !== which);
      expect(messageRow(fake, sent[which]!.message.id)).toBeUndefined();
      for (const user of [ALICE, BOB]) {
        expect(ids(await thread(target, user, sent[0]!.conversationId)), `${user} ${which}`).toEqual(left.map((one) => one.message.id));
        expect((await listedFor(target, user))[0], `${user} ${which}`).toMatchObject({ lastMessageAt: left[1]!.message.createdAt, lastMessage: { createdAt: left[1]!.message.createdAt } });
      }
      expect(await unreadOf(target, BOB)).toBe(1);
      expect(fake.table("conversations")[0]).toMatchObject({ last_message_id: left[1]!.message.id, last_sender_id: ALICE });
    }
  });

  // Essai du Mac du 2 janvier 2027 (2 fois sur une quarantaine) : la ligne part entre les deux lectures de la liste.
  it("retiré pendant que la liste se lit : la conversation y reste, avec le message d'avant", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const first = await send(target, ALICE, BOB, { text: "Bonjour" });
    later();
    await send(target, ALICE, BOB, { text: "Pardon" });
    Object.assign(fake.table("conversations")[0]!, { last_message_id: randomUUID() });
    for (const user of [ALICE, BOB]) expect((await listedFor(target, user))[0], user).toMatchObject({ id: first.conversationId, lastMessage: { text: "Pardon" } });
    // Le message d'avant est un des siens, supprimé : il n'en montre rien, comme dans sa conversation.
    Object.assign(fake.table("messages")[1]!, { deleted_at: new Date().toISOString(), text: null });
    expect((await listedFor(target, ALICE))[0]).toMatchObject({ lastMessage: { text: "Bonjour" } });
  });

  it("déjà ouvert : « Message supprimé » reste chez l'autre membre, à sa place ; chez son auteur, tout est pareil dans les deux cas", async () => {
    const seenBy = async (opened: boolean) => {
      await app?.close();
      const fake = seeded({ follows: [...friends(ALICE, BOB), ...friends(ALICE, CHLOE)] });
      const target = await messagesApp(fake.db);
      const first = await send(target, ALICE, BOB, { text: "Bonjour" });
      await open(target, BOB, first.conversationId);
      later();
      const chloe = await send(target, ALICE, CHLOE, { text: "Coucou" });
      later();
      const sent = await send(target, ALICE, BOB, { text: "Je retire" });
      if (opened) await open(target, BOB, first.conversationId);
      later();
      const res = await remove(target, ALICE, sent.message.id);
      const mine = { status: res.statusCode, body: res.body, order: (await listedFor(target, ALICE)).map((row) => (row.id === chloe.conversationId ? "chloe" : row.lastMessage?.text)), thread: (await thread(target, ALICE, first.conversationId)).messages.map((message) => message.text) };
      return { fake, sent, mine, bob: byId((await thread(target, BOB, first.conversationId)).messages, sent.message.id), listed: (await listedFor(target, BOB))[0]!.lastMessage };
    };
    const opened = await seenBy(true);
    const unopened = await seenBy(false);
    expect(opened.mine).toEqual(unopened.mine);
    expect(opened.mine).toEqual({ status: 204, body: "", order: ["chloe", "Bonjour"], thread: ["Bonjour"] });
    expect(opened.bob).toMatchObject({ deleted: true, text: null });
    expect(opened.listed).toMatchObject({ deleted: true });
    expect(unopened.bob).toBeUndefined();
    expect(unopened.listed).toMatchObject({ text: "Bonjour" });
  });

  it("le seul message, déjà ouvert : la conversation quitte la liste de son auteur, comme s'il ne l'avait pas été ; l'autre membre la garde", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Seul" });
    await open(target, BOB, sent.conversationId);
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    expect(await listedFor(target, ALICE)).toEqual([]);
    expect((await listedFor(target, BOB))[0]!.lastMessage).toMatchObject({ deleted: true, mine: false });
  });

  it("une invitation qui attend : « Message supprimé » reste, regardée ou non (celle qui invite n'apprend rien, celle qui reçoit peut toujours signaler)", async () => {
    for (const looked of [false, true]) {
      await app?.close();
      const fake = seeded({ follows: [] });
      const target = await messagesApp(fake.db);
      const sent = await send(target, ALICE, BOB, { text: "Invitation" });
      expect(sent.state).toBe("invitation_sent");
      expect(sent).not.toHaveProperty("unsendFrom");
      if (looked) await open(target, BOB, sent.conversationId);
      expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
      expect(messageRow(fake, sent.message.id)).toMatchObject({ body: null, deleted_at: expect.any(String) });
      expect((await list(target, BOB)).invitations).toHaveLength(1);
      expect((await listedFor(target, ALICE))[0]).toMatchObject({ state: "invitation_sent", lastMessage: null });
    }
  });

  it("née d'une invitation, acceptée sans un mot après que son texte a été supprimé : la conversation reste dans la liste de celle qui invitait", async () => {
    const fake = seeded({ follows: [] });
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Une faute" });
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    expect((await as(target, BOB).post(`/api/conversations/${sent.conversationId}/accept`)).statusCode).toBe(204);
    expect(await listedFor(target, ALICE)).toMatchObject([{ id: sent.conversationId, state: "open", lastMessage: null }]);
  });

  it("sa propre réponse au message retiré : la même chose à la relecture, que l'autre membre l'ait ouvert ou non", async () => {
    const seen: unknown[] = [];
    for (const looked of [false, true]) {
      await app?.close();
      const fake = seeded();
      const target = await messagesApp(fake.db);
      const first = await send(target, ALICE, BOB, { text: "Un" });
      if (looked) await open(target, BOB, first.conversationId);
      later();
      const answer = await send(target, ALICE, BOB, { text: "Deux", replyToId: first.message.id });
      const since = new Date().toISOString();
      later();
      expect((await remove(target, ALICE, first.message.id)).statusCode).toBe(204);
      const read = await thread(target, ALICE, first.conversationId, `&changedSince=${since}`);
      const mine = [...read.messages, ...(read.changed ?? [])].filter((message) => message.id === answer.message.id);
      expect(mine.length).toBeGreaterThan(0);
      seen.push(mine.map((message) => message.replyTo ?? null));
      expect(messageRow(fake, answer.message.id).reply_to_id).toBeNull();
    }
    expect(seen[0]).toEqual(seen[1]);
  });

  it("signalé : sa ligne et son contenu restent pour la modération, même pas encore ouvert", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const sent = await send(target, BOB, ALICE, { text: INSULT });
    fake.table("reports").push({ id: UNKNOWN, reporter_id: CHLOE, target_type: "message", target_id: sent.message.id, reason: "harassment", handled_at: null });
    expect((await remove(target, BOB, sent.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, sent.message.id)).toMatchObject({ body: INSULT, deleted_at: expect.any(String) });
  });

  it("l'autre membre ouvre la conversation pendant le retrait : rien n'est retiré de chez lui, « Message supprimé » reste", async () => {
    const fake = seeded();
    // Il l'ouvre juste après la lecture de son côté, avant l'écriture.
    let armed = false;
    const db = {
      ...fake.db,
      from: (name: string) => {
        const chain = fake.db.from(name);
        if (name !== "conversation_participants" || !armed) return chain;
        return { ...chain, update: (value: Row) => {
          if ("last_message_at" in value || value.unread === false) Object.assign(sideRow(fake, BOB), { unread: false, last_read_at: new Date(clock).toISOString() });
          return chain.update(value);
        } };
      },
    };
    const target = await messagesApp(db);
    const first = await send(target, ALICE, BOB, { text: "Bonjour" });
    later();
    const sent = await send(target, ALICE, BOB, { text: "Trop tard" });
    later();
    armed = true;
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    armed = false;
    expect(messageRow(fake, sent.message.id)).toMatchObject({ body: null, deleted_at: expect.any(String) });
    const read = await thread(target, BOB, first.conversationId);
    expect(byId(read.messages, sent.message.id)).toMatchObject({ deleted: true });
    expect(sideRow(fake, BOB)).toMatchObject({ unread: false, last_message_at: sent.message.createdAt });
  });

  it("la base refuse la suite : le contenu est parti quand même, la réponse reste 204, le journal ne dit ni qui ni quoi", async () => {
    let failing = false;
    const fake = seeded({}, { failWrite: (table, action) => (failing && table === "messages" && action === "delete" ? { code: "XX000", message: "panne" } : null) });
    const logLines: string[] = [];
    const target = await messagesApp(fake.db, logLines);
    const sent = await send(target, ALICE, BOB, { text: "Texte privé" });
    failing = true;
    expect((await remove(target, ALICE, sent.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, sent.message.id)).toMatchObject({ body: null, deleted_at: expect.any(String) });
    expect(logLines.join("\n")).toContain("sa trace reste chez l'autre membre");
    for (const secret of ["Texte privé", ALICE, BOB]) expect(logLines.filter((line) => line.includes("sa trace")).join(), secret).not.toContain(secret);
  });

  it("ouvert ou non (règle) : du non-lu, et une dernière lecture d'avant ce message ; date illisible : ouvert", () => {
    const at = "2032-03-01T10:00:00.123456+00:00";
    expect(unopenedBy({ unread: true, last_read_at: null }, at)).toBe(true);
    expect(unopenedBy({ unread: true, last_read_at: "2032-03-01T10:00:00.122Z" }, at)).toBe(true);
    for (const read of ["2032-03-01T10:00:00.123Z", "2032-03-01T10:00:01.000Z", "illisible"]) expect(unopenedBy({ unread: true, last_read_at: read }, at), read).toBe(false);
    expect(unopenedBy({ unread: false, last_read_at: null }, at)).toBe(false);
  });
});

function queueRow(targetId: string): QueueRow {
  return { target_type: "message", target_id: targetId, report_count: 1, reasons: { harassment: 1 }, notes: [], first_at: "2032-03-01T09:00:00.000Z", last_at: "2032-03-01T09:00:00.000Z" };
}

describe("file de modération", () => {
  it("règle 3 : le message signalé montre son contenu conservé et la date de suppression ; un message supprimé AUTOUR de lui ne montre que « supprimé »", async () => {
    const fake = seeded({ posts: [post(POST, ALICE)] });
    const target = await messagesApp(fake.db);
    const around = await send(target, ALICE, BOB, { text: "Message voisin supprimé, jamais montré" });
    const shared = await send(target, ALICE, BOB, { postId: POST });
    const reportedMessage = await send(target, BOB, ALICE, { text: INSULT });
    const after = await send(target, ALICE, BOB, { text: "Voisin conservé" });
    expect((await report(target, ALICE, "message", reportedMessage.message.id)).statusCode).toBe(204);
    // Le voisin est lui aussi conservé dans la base (signalé par ailleurs) : la file ne le montre pas pour autant.
    fake.table("reports").push({ id: UNKNOWN, reporter_id: CHLOE, target_type: "message", target_id: around.message.id, reason: "spam", handled_at: null });
    expect((await remove(target, ALICE, around.message.id)).statusCode).toBe(204);
    expect((await remove(target, BOB, reportedMessage.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, around.message.id).body).toBe("Message voisin supprimé, jamais montré");

    const [item] = await buildModerationItems(target, [queueRow(reportedMessage.message.id)]);
    const preview = item!.preview;
    if (preview.kind !== "message") throw new Error("aperçu inattendu");
    expect(preview).toMatchObject({ text: INSULT, deletedAt: messageRow(fake, reportedMessage.message.id).deleted_at, hidden: false });
    expect(preview.context).toEqual([
      { authorUsername: "alice", text: null, wishTitle: null, createdAt: around.message.createdAt, reported: false, hidden: false, deleted: true },
      { authorUsername: "alice", text: null, wishTitle: null, createdAt: shared.message.createdAt, reported: false, hidden: false, sharedPost: true },
      { authorUsername: "bob", text: INSULT, wishTitle: null, createdAt: reportedMessage.message.createdAt, reported: true, hidden: false, deleted: true },
      { authorUsername: "alice", text: "Voisin conservé", wishTitle: null, createdAt: after.message.createdAt, reported: false, hidden: false },
    ]);
    expect(JSON.stringify(item)).not.toContain("jamais montré");
    // Rien de la publication envoyée : ni légende, ni image.
    expect(JSON.stringify(item)).not.toContain("daim");
  });

  it("sans la migration 0044, la file se lit comme avant (aucune de ses colonnes n'est demandée)", async () => {
    const fake = seeded({}, WITHOUT_0044);
    const target = await messagesApp(fake.db);
    const sent = await send(target, BOB, ALICE, { text: INSULT });
    const [item] = await buildModerationItems(target, [queueRow(sent.message.id)]);
    expect(item!.preview).toMatchObject({ kind: "message", text: INSULT });
    expect(item!.preview).not.toHaveProperty("deletedAt");
  });
});

describe("relecture : ce qui a changé", () => {
  it("« changed » n'est lu que si l'app envoie changedSince : une seule lecture de plus ; « syncedAt » recule de 10 secondes sur l'horloge du serveur", async () => {
    const fake = seeded();
    const plain = await messagesApp(fake.db);
    const sent = await send(plain, ALICE, BOB, { text: "Bonjour" });
    await plain.close();
    const counted = counting(fake, "messages");
    const target = await messagesApp(counted.db);
    const id = sent.conversationId;
    const first = await thread(target, BOB, id);
    const without = counted.count();
    expect(first).not.toHaveProperty("changed");
    expect(first.syncedAt).toBe(new Date(clock - 10_000).toISOString());
    const second = await thread(target, BOB, id, `&changedSince=${encodeURIComponent(first.syncedAt!)}`);
    expect(counted.count() - without).toBe(without + 1);
    expect(second.changed).toEqual([]);
    // Un « j'aime » d'Alice : le message revient par « changed », pas par « after ».
    later();
    expect((await like(target, ALICE, sent.message.id)).statusCode).toBe(200);
    // Dans les 10 secondes qui suivent, il serait renvoyé deux fois (sans effet : l'app le remplace par son identifiant).
    later();
    const polled = await thread(target, BOB, id, `&after=${encodeURIComponent(sent.message.createdAt)}&changedSince=${encodeURIComponent(second.syncedAt!)}`);
    expect(polled.messages).toEqual([]);
    expect(polled.changed).toEqual([
      { id: sent.message.id, mine: false, text: "Bonjour", wish: null, createdAt: sent.message.createdAt, liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "heart" }, replyTo: null, post: null },
    ]);
    // Relu une fois, il ne revient plus.
    later();
    expect((await thread(target, BOB, id, `&changedSince=${encodeURIComponent(polled.syncedAt!)}`)).changed).toEqual([]);
    // Date illisible : refusée.
    expect((await as(target, BOB).get(`/api/conversations/${id}?v=2&changedSince=hier`)).statusCode).toBe(400);
  });

  it("« changed » suit les mêmes filtres que la conversation : jamais un message masqué, signalé par la personne qui lit, ou d'avant ce qu'elle a effacé", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const hidden = await send(target, ALICE, BOB, { text: "Masqué" });
    const reported = await send(target, ALICE, BOB, { text: "Signalé par Bob" });
    const cleared = await send(target, ALICE, BOB, { text: "Effacé de la vue de Bob" });
    const shown = await send(target, ALICE, BOB, { text: "Montré" });
    const id = shown.conversationId;
    for (const message of [hidden, reported, cleared, shown]) expect((await like(target, ALICE, message.message.id)).statusCode).toBe(200);
    const all = (await thread(target, BOB, id, "&changedSince=2020-01-01T00:00:00.000Z")).changed!;
    expect(all).toHaveLength(4);
    messageRow(fake, hidden.message.id).hidden_at = later();
    expect((await report(target, BOB, "message", reported.message.id)).statusCode).toBe(204);
    const page = await as(target, BOB).get(`/api/conversations/${id}?v=2&changedSince=2020-01-01T00:00:00.000Z`);
    expect((page.json() as ConversationThread).changed!.map((message) => message.id).sort()).toEqual([cleared.message.id, shown.message.id].sort());
    sideRow(fake, BOB).cleared_at = messageRow(fake, cleared.message.id).created_at;
    const after = await as(target, BOB).get(`/api/conversations/${id}?v=2&changedSince=2020-01-01T00:00:00.000Z`);
    expect((after.json() as ConversationThread).changed!.map((message) => message.id)).toEqual([shown.message.id]);
    for (const secret of ["Masqué", "Signalé par Bob", "Effacé de la vue"]) expect(after.body).not.toContain(secret);
    // Alice, elle, les reçoit tous sauf le message masqué.
    expect((await thread(target, ALICE, id, "&changedSince=2020-01-01T00:00:00.000Z")).changed).toHaveLength(3);
  });
});

describe("anciennes versions de l'app (sans v=2)", () => {
  it("un message supprimé ou qui ne porte qu'une publication arrive avec une phrase fixe, dans la langue de l'app, sur les quatre lectures ; aucun nouveau champ", async () => {
    const fake = seeded({ posts: [post(POST, ALICE)] });
    const target = await messagesApp(fake.db);
    const first = await send(target, ALICE, BOB, { text: "Premier" });
    const id = first.conversationId;
    const reply = await send(target, BOB, ALICE, { text: "Réponse", replyToId: first.message.id });
    const withText = await send(target, ALICE, BOB, { text: "Regarde ça", postId: POST });
    const deleted = await send(target, ALICE, BOB, { text: "À effacer" });
    expect((await like(target, BOB, first.message.id)).statusCode).toBe(200);
    await open(target, BOB, id);
    expect((await remove(target, ALICE, deleted.message.id)).statusCode).toBe(204);
    // POST /api/messages, sans « v=2 » : la réponse garde l'ancien vocabulaire.
    const posted = await as(target, ALICE).post("/api/messages", { recipientId: BOB, postId: POST });
    expect(posted.statusCode).toBe(201);
    const postOnly: ChatMessage = posted.json().message;
    expect(postOnly).toEqual({ id: postOnly.id, mine: true, text: "Publication partagée", wish: null, createdAt: postOnly.createdAt });
    expect((await as(target, ALICE, true).post("/api/messages", { recipientId: BOB, postId: POST })).json().message.text).toBe("Shared post");
    fake.tables.set("messages", fake.table("messages").slice(0, 5));
    Object.assign(fake.table("conversations")[0]!, { last_message_id: postOnly.id });

    const old = (message: ChatMessage, mine: boolean, text: string) => ({ id: message.id, mine, text, wish: null, createdAt: message.createdAt });
    for (const [english, removedText, sharedText] of [
      [false, "Message supprimé", "Publication partagée"],
      [true, "Message deleted", "Shared post"],
    ] as const) {
      expect([removedText, sharedText]).toEqual([FALLBACK_TEXT.deleted[english ? "en" : "fr"], FALLBACK_TEXT.sharedPost[english ? "en" : "fr"]]);
      const expected = [old(first.message, false, "Premier"), old(reply.message, true, "Réponse"), old(withText.message, false, "Regarde ça"), old(deleted.message, false, removedText), old(postOnly, false, sharedText)];
      for (const url of [`/api/conversations/${id}`, `/api/conversations/with/${ALICE}`, `/api/conversations/${id}?v=1`, `/api/conversations/${id}?changedSince=2020-01-01T00:00:00.000Z`]) {
        const page = await as(target, BOB, english).get(url);
        expect(page.statusCode, url).toBe(200);
        const read: ConversationThread = page.json();
        expect(read.messages, url).toEqual(expected);
        expect(read, url).not.toHaveProperty("changed");
        expect(read, url).not.toHaveProperty("syncedAt");
        for (const field of ['"liked"', '"reactions"', '"replyTo"', '"post"', '"deleted"', "daim", "À effacer"]) expect(page.body, `${url} ${field}`).not.toContain(field);
      }
      // GET /api/conversations : l'aperçu.
      const listed = await as(target, BOB, english).get("/api/conversations");
      expect((listed.json() as ConversationsPage).conversations[0]!.lastMessage).toEqual({ text: sharedText, hasWish: false, mine: false, hidden: false, createdAt: postOnly.createdAt });
      Object.assign(fake.table("conversations")[0]!, { last_message_id: deleted.message.id });
      expect(((await as(target, BOB, english).get("/api/conversations")).json() as ConversationsPage).conversations[0]!.lastMessage).toEqual({
        text: removedText,
        hasWish: false,
        mine: false,
        hidden: false,
        createdAt: deleted.message.createdAt,
      });
      Object.assign(fake.table("conversations")[0]!, { last_message_id: postOnly.id });
    }
    // La nouvelle app, elle, reçoit tout sur la même conversation.
    const rich = await thread(target, BOB, id);
    expect(byId(rich.messages, reply.message.id).replyTo).toMatchObject({ kind: "text", excerpt: "Premier" });
    expect(byId(rich.messages, withText.message.id).post).toMatchObject({ available: true });
    expect(byId(rich.messages, deleted.message.id)).toMatchObject({ text: null, deleted: true });
    expect(byId(rich.messages, first.message.id).liked).toEqual({ mine: true, theirs: false });
  });
});

describe("règle 7 : « Vu » jamais sous un message supprimé", () => {
  /** Ouvrir la conversation dans l'app : elle est marquée comme lue. */
  const open = async (target: FastifyInstance, user: string, id: string) => expect((await as(target, user).post(`/api/conversations/${id}/read`)).statusCode).toBe(204);

  it("le serveur renvoie la date d'un message encore montré : après la suppression du dernier, celle du précédent ; sans autre message, rien", async () => {
    const fake = seeded();
    const target = await messagesApp(fake.db);
    const first = await send(target, ALICE, BOB, { text: "Premier" });
    later();
    const second = await send(target, ALICE, BOB, { text: "Second" });
    const id = first.conversationId;
    later();
    await open(target, BOB, id);
    expect((await thread(target, ALICE, id)).readReceipts).toEqual({ seenAt: second.message.createdAt });
    expect((await remove(target, ALICE, second.message.id)).statusCode).toBe(204);
    expect((await thread(target, ALICE, id)).readReceipts).toEqual({ seenAt: first.message.createdAt });
    // Un message supprimé AVANT d'être lu : « Envoyé » porte sur le précédent, déjà vu.
    later();
    const third = await send(target, ALICE, BOB, { text: "Troisième" });
    expect(third.readReceipts).toEqual({ seenAt: null });
    expect((await remove(target, ALICE, third.message.id)).statusCode).toBe(204);
    expect((await thread(target, ALICE, id)).readReceipts).toEqual({ seenAt: first.message.createdAt });
    // Plus aucun message d'Alice encore montré : aucune date.
    expect((await remove(target, ALICE, first.message.id)).statusCode).toBe(204);
    expect((await thread(target, ALICE, id)).readReceipts).toEqual({ seenAt: null });
    // Le contenu conservé pour la modération ne compte pas davantage.
    later();
    const kept = await send(target, ALICE, BOB, { text: INSULT });
    later();
    await open(target, BOB, id);
    expect((await thread(target, ALICE, id)).readReceipts).toEqual({ seenAt: kept.message.createdAt });
    fake.table("reports").push({ id: UNKNOWN, reporter_id: CHLOE, target_type: "message", target_id: kept.message.id, reason: "harassment", handled_at: null });
    expect((await remove(target, ALICE, kept.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, kept.message.id).body).toBe(INSULT);
    expect((await thread(target, ALICE, id)).readReceipts).toEqual({ seenAt: null });
  });

  it("0044 sans 0043 : les actions fonctionnent, aucune confirmation de lecture ; 0043 sans 0044 : « Vu » fonctionne, sans jamais nommer deleted_at", async () => {
    // 0044 présente, 0043 absente.
    const without0043 = seeded({}, WITHOUT_0043);
    for (const row of without0043.table("profiles")) {
      delete row.read_receipts;
      delete row.read_receipts_since;
    }
    const first = await messagesApp(without0043.db);
    const sent = await send(first, ALICE, BOB, { text: "Bonjour" });
    await open(first, BOB, sent.conversationId);
    expect(sent.readReceipts).toBeNull();
    expect((await thread(first, ALICE, sent.conversationId)).readReceipts).toBeNull();
    expect((await like(first, BOB, sent.message.id)).statusCode).toBe(200);
    expect((await send(first, BOB, ALICE, { text: "Réponse", replyToId: sent.message.id })).message.replyTo).toMatchObject({ kind: "text" });
    expect((await remove(first, ALICE, sent.message.id)).statusCode).toBe(204);
    expect((await as(first, ALICE).get("/api/messages/status")).json().actions).toBe(true);
    await first.close();

    // 0043 présente, 0044 absente : nommer deleted_at ferait échouer la lecture (et « Vu » disparaîtrait).
    resetMessagesProbe();
    resetMessageActionsProbe();
    resetReadReceiptsProbe();
    const without0044 = seeded({}, WITHOUT_0044);
    const second = await messagesApp(without0044.db);
    const message = await send(second, ALICE, BOB, { text: "Bonjour" });
    expect(message.readReceipts).toEqual({ seenAt: null });
    later();
    await open(second, BOB, message.conversationId);
    expect((await thread(second, ALICE, message.conversationId)).readReceipts).toEqual({ seenAt: message.message.createdAt });
    expect((await as(second, ALICE).get("/api/messages/status")).json().actions).toBe(false);
  });
});

describe("règle 9 : export des données", () => {
  it("l'export de l'AUTRE membre ne contient jamais le contenu conservé d'un message supprimé ; celui de son auteur le garde", async () => {
    const fake = seeded({ posts: [post(POST, BOB)] });
    const target = await messagesApp(fake.db);
    const insult = await send(target, BOB, ALICE, { text: INSULT, postId: POST });
    const kept = await send(target, BOB, ALICE, { text: "Message ordinaire" });
    expect((await like(target, ALICE, kept.message.id)).statusCode).toBe(200);
    expect((await report(target, ALICE, "message", insult.message.id)).statusCode).toBe(204);
    expect((await remove(target, BOB, insult.message.id)).statusCode).toBe(204);
    expect(messageRow(fake, insult.message.id)).toMatchObject({ body: INSULT, post_id: POST });

    const forAlice = (await collectExport(target, ALICE, "alice@example.com")).data;
    const forBob = (await collectExport(target, BOB, "bob@example.com")).data;
    const row = (rows: Record<string, unknown>[], id: string) => rows.find((entry) => entry.id === id)!;
    // Alice (qui l'a reçu, et signalé) : la ligne, sa date de suppression, aucun contenu.
    expect(row(forAlice.messages, insult.message.id)).toMatchObject({ sender_id: BOB, body: null, post_id: null, shared_post: false, reply_to_id: null, deleted_at: messageRow(fake, insult.message.id).deleted_at });
    expect(JSON.stringify(forAlice)).not.toContain("blessant");
    expect(row(forAlice.messages, kept.message.id).body).toBe("Message ordinaire");
    // Bob (qui l'a écrit) : son propre contenu, conservé.
    expect(row(forBob.messages, insult.message.id)).toMatchObject({ sender_id: BOB, body: INSULT, post_id: POST, shared_post: true });
    // « J'aime » : seulement les siens, avec l'autre membre de la conversation.
    expect(forAlice.messageReactions).toEqual([{ message_id: kept.message.id, conversation_id: kept.conversationId, other_user_id: BOB, kind: "heart", created_at: expect.any(String) }]);
    expect(forBob.messageReactions).toEqual([]);
  });

  it("une publication reçue n'est jamais désignée dans l'export ; sans la migration 0044, les messages sont exportés comme avant et la section des « j'aime » est vide", async () => {
    const mine = { id: "1", sender_id: ALICE, body: "à moi", post_id: POST, shared_post: true, deleted_at: "2032-03-01T10:00:00+00:00" };
    const received = { id: "2", sender_id: BOB, body: "Regarde", post_id: POST, shared_post: true, deleted_at: null };
    const receivedDeleted = { id: "3", sender_id: BOB, body: INSULT, wish_title: "Envie", wish_image_url: "https://x.example/a.jpg", post_id: POST, shared_post: true, reply_to_id: "1", deleted_at: "2032-03-01T10:00:00+00:00" };
    const old = { id: "4", sender_id: BOB, body: "Base sans 0044" };
    expect(messagesForExport([mine, received, receivedDeleted, old], ALICE)).toEqual([
      mine,
      { ...received, post_id: null },
      { id: "3", sender_id: BOB, body: null, wish_title: null, wish_image_url: null, post_id: null, shared_post: false, reply_to_id: null, deleted_at: "2032-03-01T10:00:00+00:00" },
      old,
    ]);

    const fake = seeded({}, WITHOUT_0044);
    const target = await messagesApp(fake.db);
    const sent = await send(target, ALICE, BOB, { text: "Bonjour" });
    const exported = await collectExport(target, BOB, "bob@example.com");
    expect(exported.failures).toEqual([]);
    expect(exported.data.messages.map((entry) => entry.id)).toEqual([sent.message.id]);
    expect(exported.data.messageReactions).toEqual([]);
  });
});
