import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance, InjectOptions } from "fastify";
import { createClient } from "@supabase/supabase-js";
import type { ConversationThread, SendMessageResponse } from "@monapp/shared-types";
import { env } from "../src/env.js";
import { authHeaders, buildTestApp, createTestUser, deleteTestUser, type TestUser } from "./helpers.js";

// Messages, plus de confort (migration 0044), sur la vraie base de
// développement (spotto-dev-2, sur le Mac du fondateur) : ce que la fausse
// base ne peut pas prouver. La nouvelle règle de la table accepte un message
// supprimé et un message qui ne porte qu'une publication ; la suppression de
// la publication laisse le message valide ; les « j'aime » partent avec le
// message, la conversation et le compte. Sauté tant que 0044 n'est pas
// appliquée sur la base des tests. Les règles de confidentialité, une à une :
// messagerieConfort.test.ts (sans base).

const probeClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const migrated =
  !(await probeClient.from("messages").select("reply_to_id, post_id, shared_post, deleted_at, updated_at").limit(0)).error &&
  !(await probeClient.from("message_reactions").select("message_id").limit(0)).error;
// Lot réactions (migration 0060) : la réaction de chaque « j'aime ».
const withKinds = migrated && !(await probeClient.from("message_reactions").select("kind").limit(0)).error;
// Le petit « + » (migration 0061) : l'émoji choisi dans la grille.
const withEmojis = withKinds && !(await probeClient.from("message_reactions").select("emoji").limit(0)).error;

describe.skipIf(!migrated)("messages, plus de confort, sur la base de développement (0044)", () => {
  let app: FastifyInstance;
  let alice: TestUser; // amie de Bruno (chacun suit l'autre)
  let bruno: TestUser;
  let chloe: TestUser; // ne suit personne
  let postId: string;
  let conversationId: string;

  const request = (user: TestUser, method: InjectOptions["method"], url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(user.token), ...(payload ? { payload } : {}) });
  const send = async (from: TestUser, to: TestUser, body: { text?: string; postId?: string; replyToId?: string }): Promise<SendMessageResponse> => {
    const res = await request(from, "POST", "/api/messages?v=2", { recipientId: to.id, ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };
  const thread = async (user: TestUser, query = ""): Promise<ConversationThread> => (await request(user, "GET", `/api/conversations/${conversationId}?v=2${query}`)).json();
  const row = async (id: string) => {
    const { data, error } = await app.supabaseAdmin.from("messages").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data as Record<string, unknown> | null;
  };

  beforeAll(async () => {
    app = await buildTestApp();
    [alice, bruno, chloe] = await Promise.all([createTestUser(app, "cfa"), createTestUser(app, "cfb"), createTestUser(app, "cfc")]);
    await request(alice, "POST", `/api/follows/${bruno.id}`);
    await request(bruno, "POST", `/api/follows/${alice.id}`);
    // Une publication publique d'Alice, écrite directement (aucun envoi d'image).
    const { data, error } = await app.supabaseAdmin
      .from("posts")
      .insert({ user_id: alice.id, type: "lifestyle", media_kind: "photo", caption: "Légende de la publication", media_url: `${env.SUPABASE_URL}/storage/v1/object/public/post-media/${alice.id}/essai.jpg`, privacy: "public" })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("Publication de test non créée");
    postId = (data as { id: string }).id;
  }, 60_000);

  afterAll(async () => {
    for (const user of [alice, bruno, chloe]) if (user) await deleteTestUser(app, user.id);
    await app.close();
  });

  it("la messagerie dit que les actions sont disponibles", async () => {
    expect((await request(alice, "GET", "/api/messages/status")).json()).toMatchObject({ enabled: true, actions: true });
  });

  it("un message qui ne porte qu'une publication est accepté par la base, sans rien recopier d'elle", async () => {
    const sent = await send(alice, bruno, { postId });
    conversationId = sent.conversationId;
    expect(sent.message.post).toMatchObject({ available: true, id: postId, caption: "Légende de la publication" });
    expect(await row(sent.message.id)).toMatchObject({ body: null, wish_title: null, post_id: postId, shared_post: true, deleted_at: null });
    // Chloé ne fait pas partie de la conversation.
    expect((await request(chloe, "GET", `/api/conversations/${conversationId}?v=2`)).statusCode).toBe(404);
  });

  it("la règle de la table refuse toujours un message sans texte, sans carte, sans publication et non supprimé", async () => {
    const { error } = await app.supabaseAdmin.from("messages").insert({ conversation_id: conversationId, sender_id: alice.id });
    expect(error?.code).toBe("23514");
    const deleted = await app.supabaseAdmin.from("messages").insert({ conversation_id: conversationId, sender_id: alice.id, deleted_at: new Date().toISOString() }).select("id").single();
    expect(deleted.error).toBeNull();
    await app.supabaseAdmin.from("messages").delete().eq("id", (deleted.data as { id: string }).id);
  });

  it("répondre, aimer, relire ce qui a changé ; un « j'aime » ne touche ni « non lu » ni l'aperçu", async () => {
    const first = await send(alice, bruno, { text: "Tu as vu ce sac ?" });
    const reply = await send(bruno, alice, { text: "Oui !", replyToId: first.message.id });
    expect(reply.message.replyTo).toEqual({ id: first.message.id, mine: false, kind: "text", excerpt: "Tu as vu ce sac ?" });
    expect((await request(alice, "POST", `/api/conversations/${conversationId}/read`)).statusCode).toBe(204);
    const before = await thread(alice);
    const liked = await request(bruno, "PUT", `/api/messages/${first.message.id}/reaction`, { liked: true });
    expect(liked.statusCode).toBe(200);
    expect(liked.json().message.liked).toEqual({ mine: true, theirs: false });
    expect((await request(bruno, "PUT", `/api/messages/${first.message.id}/reaction`, { liked: true })).statusCode).toBe(200);
    const { count } = await app.supabaseAdmin.from("message_reactions").select("message_id", { count: "exact", head: true }).eq("message_id", first.message.id);
    expect(count).toBe(1);
    expect((await request(alice, "GET", "/api/messages/status")).json().unreadCount).toBe(0);
    const polled = await thread(alice, `&after=${encodeURIComponent(reply.message.createdAt)}&changedSince=${encodeURIComponent(before.syncedAt!)}`);
    expect(polled.messages).toEqual([]);
    expect(polled.changed?.map((message) => message.id)).toEqual([first.message.id]);
    expect(polled.changed?.[0]?.liked).toEqual({ mine: false, theirs: true });
    expect((await request(chloe, "PUT", `/api/messages/${first.message.id}/reaction`, { liked: true })).statusCode).toBe(404);
  });

  it("supprimer : le contenu est effacé de la base, les « j'aime » aussi ; signalé avant, il est conservé mais ne sort plus", async () => {
    const erased = await send(alice, bruno, { text: "À effacer" });
    expect((await request(bruno, "PUT", `/api/messages/${erased.message.id}/reaction`, { liked: true })).statusCode).toBe(200);
    expect((await request(bruno, "DELETE", `/api/messages/${erased.message.id}`)).statusCode).toBe(404);
    // 1er janvier 2027 : ouvert par Bruno ; sinon, il n'en resterait rien (essai suivant).
    expect((await request(bruno, "POST", `/api/conversations/${conversationId}/read`)).statusCode).toBe(204);
    expect((await request(alice, "DELETE", `/api/messages/${erased.message.id}`)).statusCode).toBe(204);
    expect(await row(erased.message.id)).toMatchObject({ body: null, post_id: null, reply_to_id: null, shared_post: false });
    expect((await row(erased.message.id))?.deleted_at).toEqual(expect.any(String));
    const { count } = await app.supabaseAdmin.from("message_reactions").select("message_id", { count: "exact", head: true }).eq("message_id", erased.message.id);
    expect(count).toBe(0);

    const kept = await send(alice, bruno, { text: "Signalé avant d'être supprimé" });
    expect((await request(bruno, "POST", "/api/reports", { targetType: "message", targetId: kept.message.id, reason: "harassment" })).statusCode).toBe(204);
    expect((await request(alice, "DELETE", `/api/messages/${kept.message.id}`)).statusCode).toBe(204);
    expect(await row(kept.message.id)).toMatchObject({ body: "Signalé avant d'être supprimé" });
    for (const user of [alice, bruno]) {
      const res = await request(user, "GET", `/api/conversations/${conversationId}?v=2&changedSince=2020-01-01T00:00:00.000Z`);
      expect(res.body).not.toContain("Signalé avant d'être supprimé");
      expect(res.body).not.toContain("À effacer");
    }
    // L'export de Bruno (qui l'a reçu) n'a pas le contenu conservé ; celui d'Alice (qui l'a écrit) l'a.
    const exportOf = async (user: TestUser) => (await request(user, "GET", "/api/me/export")).body;
    expect(await exportOf(bruno)).not.toContain("Signalé avant d'être supprimé");
    expect(await exportOf(alice)).toContain("Signalé avant d'être supprimé");
    // Un message supprimé peut encore être signalé.
    expect((await request(bruno, "POST", "/api/reports", { targetType: "message", targetId: erased.message.id, reason: "spam" })).statusCode).toBe(204);
  });

  // 1er janvier 2027 (lib/unsend.ts). Ce que la fausse base ne prouve pas : les dates à la microseconde dans les conditions
  // d'écriture, les clés étrangères (aperçu, citation) et le déclencheur de 0032 au message suivant.
  it("retirer un message pas encore ouvert : sa ligne part, la conversation de l'autre membre redevient exactement celle d'avant", async () => {
    const first = await send(alice, bruno, { text: "Déjà ouvert" });
    expect((await request(bruno, "POST", `/api/conversations/${conversationId}/read`)).statusCode).toBe(204);
    const listed = async (user: TestUser) => (await request(user, "GET", "/api/conversations?v=2")).json().conversations.find((one: { id: string }) => one.id === conversationId);
    const unread = async () => (await request(bruno, "GET", "/api/messages/status")).json().unreadCount;
    const before = { list: await listed(bruno), messages: (await thread(bruno)).messages };
    expect(before.list).toMatchObject({ unread: false, lastMessage: { text: "Déjà ouvert" } });
    const one = await send(alice, bruno, { text: "Retiré en premier", replyToId: first.message.id });
    const two = await send(alice, bruno, { text: "Retiré ensuite", replyToId: one.message.id });
    expect(two.unsendFrom).toBe(one.message.createdAt);
    expect((await thread(alice)).unsendFrom).toBe(one.message.createdAt);
    expect(await unread()).toBe(1);
    expect((await request(alice, "DELETE", `/api/messages/${one.message.id}`)).statusCode).toBe(204);
    expect(await row(one.message.id)).toBeNull();
    // L'autre, qui le citait, reste non lu, sans citation.
    expect(await unread()).toBe(1);
    expect(await row(two.message.id)).toMatchObject({ body: "Retiré ensuite", reply_to_id: null });
    expect(await listed(bruno)).toMatchObject({ unread: true, lastMessage: { text: "Retiré ensuite" } });
    expect((await request(alice, "DELETE", `/api/messages/${two.message.id}`)).statusCode).toBe(204);
    expect(await row(two.message.id)).toBeNull();
    expect(await unread()).toBe(0);
    expect(await listed(bruno)).toEqual(before.list);
    expect((await thread(bruno)).messages).toEqual(before.messages);
    expect(await listed(alice)).toMatchObject({ lastMessageAt: first.message.createdAt, lastMessage: { text: "Déjà ouvert" } });
    // Le message suivant repart d'un bon pied.
    const next = await send(alice, bruno, { text: "Le bon" });
    for (const user of [alice, bruno]) expect(await listed(user)).toMatchObject({ lastMessageAt: next.message.createdAt, lastMessage: { text: "Le bon" } });
    expect(await unread()).toBe(1);
  });

  it("la publication supprimée : le message reste valide (post_id vidé, shared_post vrai) et l'app reçoit « indisponible »", async () => {
    const shared = await send(alice, bruno, { text: "Regarde", postId });
    const { error } = await app.supabaseAdmin.from("posts").delete().eq("id", postId);
    expect(error).toBeNull();
    expect(await row(shared.message.id)).toMatchObject({ body: "Regarde", post_id: null, shared_post: true });
    for (const user of [alice, bruno]) {
      const message = (await thread(user)).messages.find((entry) => entry.id === shared.message.id);
      expect(message?.post).toEqual({ available: false });
    }
  });

  it("la suppression du compte emporte la conversation, ses messages et leurs « j'aime »", async () => {
    const last = await send(bruno, alice, { text: "Dernier message" });
    expect((await request(alice, "PUT", `/api/messages/${last.message.id}/reaction`, { liked: true })).statusCode).toBe(200);
    await deleteTestUser(app, bruno.id);
    const messages = await app.supabaseAdmin.from("messages").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId);
    expect(messages.count).toBe(0);
    const reactions = await app.supabaseAdmin.from("message_reactions").select("message_id", { count: "exact", head: true }).eq("user_id", alice.id);
    expect(reactions.count).toBe(0);
  });
});

// Lot réactions (migration 0060, décision du fondateur du 14 décembre 2026) :
// ce que la fausse base ne peut pas prouver. La règle de la table refuse
// toute autre clé, un « j'aime » écrit sans réaction est un cœur, une seule
// ligne par membre et par message, et changer de réaction réécrit la même
// ligne (« on conflict »). Sauté tant que 0060 n'est pas appliquée sur la
// base des tests. Les règles une à une : messagerieConfort.test.ts (sans base).
describe.skipIf(!withKinds)("réactions aux messages, sur la base de développement (0060)", () => {
  let app: FastifyInstance;
  let alice: TestUser;
  let bruno: TestUser;

  const request = (user: TestUser, method: InjectOptions["method"], url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(user.token), ...(payload ? { payload } : {}) });
  const send = async (from: TestUser, to: TestUser, text: string): Promise<SendMessageResponse> => {
    const res = await request(from, "POST", "/api/messages?v=2", { recipientId: to.id, text });
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };

  beforeAll(async () => {
    app = await buildTestApp();
    [alice, bruno] = await Promise.all([createTestUser(app, "rxa"), createTestUser(app, "rxb")]);
    await request(alice, "POST", `/api/follows/${bruno.id}`);
    await request(bruno, "POST", `/api/follows/${alice.id}`);
  }, 60_000);

  afterAll(async () => {
    for (const user of [alice, bruno]) if (user) await deleteTestUser(app, user.id);
    await app.close();
  });

  it("la messagerie dit que les six réactions sont possibles", async () => {
    expect((await request(alice, "GET", "/api/messages/status")).json()).toMatchObject({ enabled: true, actions: true, reactions: true });
  });

  it("une réaction, puis une autre : une seule ligne, la dernière ; la demande d'une app plus ancienne ne la change pas ; retirer l'efface", async () => {
    const sent = await send(alice, bruno, "Regarde ce manteau");
    const react = (body: object) => request(bruno, "PUT", `/api/messages/${sent.message.id}/reaction`, body);
    expect((await react({ liked: true, kind: "laugh" })).json().message.reactions).toEqual({ mine: "laugh", theirs: null });
    expect((await react({ liked: true, kind: "wow" })).json().message.reactions).toEqual({ mine: "wow", theirs: null });
    expect((await react({ liked: true })).json().message).toMatchObject({ liked: { mine: true, theirs: false }, reactions: { mine: "wow", theirs: null } });
    const rows = await app.supabaseAdmin.from("message_reactions").select("user_id, kind").eq("message_id", sent.message.id);
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([{ user_id: bruno.id, kind: "wow" }]);
    const read = (await request(alice, "GET", `/api/conversations/${sent.conversationId}?v=2`)).json() as ConversationThread;
    expect(read.messages.find((message) => message.id === sent.message.id)).toMatchObject({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "wow" } });
    expect((await react({ liked: true, kind: "fire" })).statusCode).toBe(400);
    expect((await react({ liked: false })).json().message.reactions).toEqual({ mine: null, theirs: null });
    const { count } = await app.supabaseAdmin.from("message_reactions").select("message_id", { count: "exact", head: true }).eq("message_id", sent.message.id);
    expect(count).toBe(0);
  });

  // Le petit « + » (migration 0061) : sauté tant qu'elle n'est pas appliquée sur la base des tests.
  it.skipIf(!withEmojis)("0061 : un émoji de la grille s'écrit à côté d'un cœur, sur la même ligne ; l'une des six l'efface ; un texte, un chiffre, un espace ou une valeur vide sont refusés par la table", async () => {
    const sent = await send(alice, bruno, "Et cette robe ?");
    const react = (body: object) => request(bruno, "PUT", `/api/messages/${sent.message.id}/reaction`, body);
    const row = async () => (await app.supabaseAdmin.from("message_reactions").select("kind, emoji").eq("message_id", sent.message.id)).data;
    expect((await request(alice, "GET", "/api/messages/status")).json()).toMatchObject({ reactions: true, reactionEmojis: true });
    expect((await react({ liked: true, kind: "laugh" })).statusCode).toBe(200);
    for (const emoji of ["🔥", "👗", "✌️"]) expect((await react({ liked: true, kind: emoji })).json().message.reactions, emoji).toEqual({ mine: emoji, theirs: null });
    expect(await row()).toEqual([{ kind: "heart", emoji: "✌️" }]);
    expect((await react({ liked: true, kind: "wow" })).json().message.reactions).toEqual({ mine: "wow", theirs: null });
    expect(await row()).toEqual([{ kind: "wow", emoji: null }]);
    for (const emoji of ["fire", "1", " ", "", "<b>"]) {
      expect((await app.supabaseAdmin.from("message_reactions").update({ emoji }).eq("message_id", sent.message.id)).error?.code, JSON.stringify(emoji)).toBe("23514");
    }
  });

  it("la règle de la table : une clé hors de la liste, un émoji, une majuscule ou une valeur vide sont refusés ; sans réaction, un cœur ; une seule ligne par membre", async () => {
    const sent = await send(bruno, alice, "Bonjour");
    const insert = (kind?: unknown) =>
      app.supabaseAdmin.from("message_reactions").insert({ message_id: sent.message.id, user_id: alice.id, ...(kind === undefined ? {} : { kind }) });
    for (const kind of ["fire", "❤️", "HEART", ""]) expect((await insert(kind)).error?.code, kind).toBe("23514");
    expect((await insert(null)).error?.code).toBe("23502");
    expect((await insert()).error).toBeNull();
    const row = await app.supabaseAdmin.from("message_reactions").select("kind").eq("message_id", sent.message.id).eq("user_id", alice.id).single();
    expect(row.data).toEqual({ kind: "heart" });
    expect((await insert("laugh")).error?.code).toBe("23505");
    // Supprimée avec le message.
    expect((await request(bruno, "DELETE", `/api/messages/${sent.message.id}`)).statusCode).toBe(204);
    const { count } = await app.supabaseAdmin.from("message_reactions").select("message_id", { count: "exact", head: true }).eq("message_id", sent.message.id);
    expect(count).toBe(0);
  });
});
