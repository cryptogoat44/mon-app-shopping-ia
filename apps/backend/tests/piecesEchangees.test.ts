import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ExchangedPiecesPage, SendMessageResponse } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import conversationsRoutes from "../src/routes/conversations.js";
import reportsRoutes from "../src/routes/reports.js";
import { resetMessageActionsProbe, resetMessageReactionKindsProbe, resetMessagesProbe } from "../src/lib/messaging.js";
import { resetReadReceiptsProbe } from "../src/lib/readReceipts.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Pièces échangées dans une conversation (demande du fondateur, 23 décembre 2026), SANS base ni réseau : la vraie route
// sur une fausse base en mémoire. Les mêmes règles que la conversation : chacune a son test, avec le cas où elle refuse.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CHLOE = "c0000000-0000-4000-8000-000000000003";
const SINCE = "2026-10-01T00:00:00+00:00";

function profile(id: string, username: string): Row {
  return { id, username, display_name: username[0]!.toUpperCase() + username.slice(1), avatar_url: null, messages_from: "everyone", piece_sends_from: "following", read_receipts: true, read_receipts_since: SINCE };
}

function seeded(options: FakeDbOptions = {}) {
  const fake = fakeSupabase(options);
  fake.table("profiles").push(profile(ALICE, "alice"), profile(BOB, "bob"), profile(CHLOE, "chloe"));
  fake.table("follows").push({ follower_id: ALICE, followee_id: BOB, created_at: SINCE }, { follower_id: BOB, followee_id: ALICE, created_at: SINCE });
  return fake;
}
type Fake = ReturnType<typeof seeded>;

let app: FastifyInstance | null = null;

async function messagesApp(fake: Fake): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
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

const get = (target: FastifyInstance, user: string, url: string) => target.inject({ method: "GET", url, headers: { "x-test-user": user } });

/** Une conversation ouverte entre Alice et Bob (un message sans pièce). */
async function conversation(target: FastifyInstance): Promise<string> {
  const res = await target.inject({ method: "POST", url: "/api/messages?v=2", headers: { "x-test-user": ALICE }, payload: { recipientId: BOB, text: "Bonjour" } });
  expect(res.statusCode, res.body).toBe(201);
  return (res.json() as SendMessageResponse).conversationId;
}

let next = 0;
/** Une pièce jointe à un message, écrite dans la base comme le fait l'envoi. `minute` : son heure. */
function piece(fake: Fake, conversationId: string, sender: string, minute: number, extra: Row = {}): string {
  next += 1;
  const id = `f0000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  const at = `2032-05-01T${String(10 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00+00:00`;
  fake.table("messages").push({
    id,
    conversation_id: conversationId,
    sender_id: sender,
    body: null,
    wish_title: `Pièce ${minute}`,
    wish_image_url: `https://stockage.example/${id}.jpg`,
    wish_image_thumb_url: `https://stockage.example/${id}-mini.jpg`,
    wish_merchant_name: "Maison Rivière",
    wish_merchant_url: "https://boutique.example/piece",
    wish_product_match_id: null,
    wish_price_min: "89.00",
    wish_currency: "EUR",
    hidden_at: null,
    created_at: at,
    reply_to_id: null,
    post_id: null,
    shared_post: false,
    deleted_at: null,
    updated_at: at,
    ...extra,
  });
  return id;
}

/** Une pièce envoyée hors de la conversation (l'ancien « Envoyer à quelqu'un »). */
function directSend(fake: Fake, sender: string, recipient: string, minute: number, extra: Row = {}): string {
  next += 1;
  const id = `e0000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  fake.table("piece_sends").push({
    id,
    sender_id: sender,
    recipient_id: recipient,
    title: `Envoi ${minute}`,
    image_url: `https://stockage.example/${id}.jpg`,
    image_thumb_url: `https://stockage.example/${id}-mini.jpg`,
    merchant_name: "Atelier Lune",
    merchant_url: "https://boutique.example/envoi",
    product_match_id: null,
    price_min: "120.00",
    currency: "EUR",
    hidden_at: null,
    created_at: `2032-05-01T${String(10 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00+00:00`,
    ...extra,
  });
  return id;
}

async function pieces(target: FastifyInstance, user: string, conversationId: string, query = ""): Promise<ExchangedPiecesPage> {
  const res = await get(target, user, `/api/conversations/${conversationId}/pieces?v=2${query}`);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers["cache-control"]).toBe("no-store");
  return res.json();
}

beforeEach(() => {
  resetMessagesProbe();
  resetMessageActionsProbe();
  resetMessageReactionKindsProbe();
  resetReadReceiptsProbe();
});

afterEach(async () => {
  await app?.close();
  app = null;
});

describe("GET /api/conversations/:id/pieces", () => {
  it("les pièces des deux membres, de la plus récente à la plus ancienne, sans les messages sans pièce ; chacun voit les siennes comme « envoyées »", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const first = piece(fake, id, ALICE, 1);
    const second = piece(fake, id, BOB, 2);
    const page = await pieces(target, ALICE, id);
    expect(page.other).toEqual({ id: BOB, username: "bob", displayName: "Bob", avatarUrl: null });
    expect(page.pieces.map((one) => [one.id, one.mine])).toEqual([[second, false], [first, true]]);
    expect(page.hasOlder).toBe(false);
    expect(page.pieces[0]!.wish).toEqual({
      title: "Pièce 2",
      imageUrl: `https://stockage.example/${second}.jpg`,
      imageThumbUrl: `https://stockage.example/${second}-mini.jpg`,
      merchantName: "Maison Rivière",
      merchantUrl: "https://boutique.example/piece",
      isAffiliate: false,
      productMatchId: null,
      priceMin: 89,
      currency: "EUR",
    });
    expect((await pieces(target, BOB, id)).pieces.map((one) => one.mine)).toEqual([true, false]);
  });

  it("`from` : seulement les siennes, ou celles de l'autre ; une autre valeur est refusée", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const mine = piece(fake, id, ALICE, 1);
    const theirs = piece(fake, id, BOB, 2);
    expect((await pieces(target, ALICE, id, "&from=me")).pieces.map((one) => one.id)).toEqual([mine]);
    expect((await pieces(target, ALICE, id, "&from=them")).pieces.map((one) => one.id)).toEqual([theirs]);
    expect((await get(target, ALICE, `/api/conversations/${id}/pieces?from=${CHLOE}`)).statusCode).toBe(400);
    expect((await get(target, ALICE, `/api/conversations/${id}/pieces?before=hier`)).statusCode).toBe(400);
  });

  it("40 par page ; `before` donne la suite, sans rien répéter ni sauter", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const sent = Array.from({ length: 45 }, (_, minute) => piece(fake, id, minute % 2 ? ALICE : BOB, minute)).reverse();
    const page = await pieces(target, ALICE, id);
    expect(page.hasOlder).toBe(true);
    const rest = await pieces(target, ALICE, id, `&before=${encodeURIComponent(page.pieces.at(-1)!.createdAt)}`);
    expect(rest.hasOlder).toBe(false);
    expect([...page.pieces, ...rest.pieces].map((one) => one.id)).toEqual(sent);
    expect(page.pieces).toHaveLength(40);
  });

  it("jamais la pièce d'un message supprimé (même gardé pour la modération), masqué, signalé, ou d'avant ce qui a été effacé", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    piece(fake, id, BOB, 1);
    fake.table("conversation_participants").find((row) => row.user_id === ALICE)!.cleared_at = "2032-05-01T10:01:30+00:00";
    piece(fake, id, BOB, 2, { deleted_at: "2032-05-01T10:30:00+00:00" });
    piece(fake, id, BOB, 3, { hidden_at: "2032-05-01T10:30:00+00:00" });
    const reported = piece(fake, id, BOB, 4);
    const shown = piece(fake, id, BOB, 5);
    const res = await target.inject({ method: "POST", url: "/api/reports", headers: { "x-test-user": ALICE }, payload: { targetType: "message", targetId: reported, reason: "harassment" } });
    expect(res.statusCode, res.body).toBe(204);
    expect((await pieces(target, ALICE, id)).pieces.map((one) => one.id)).toEqual([shown]);
  });

  it("les pièces envoyées hors de la conversation y sont aussi, à leur date, dans les deux sens ; jamais celles d'une autre personne", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const inside = piece(fake, id, BOB, 2);
    const received = directSend(fake, BOB, ALICE, 3);
    const sent = directSend(fake, ALICE, BOB, 1);
    directSend(fake, CHLOE, ALICE, 4);
    directSend(fake, ALICE, CHLOE, 5);
    const page = await pieces(target, ALICE, id);
    expect(page.pieces.map((one) => [one.id, one.mine])).toEqual([[received, false], [inside, false], [sent, true]]);
    expect(page.pieces[0]!.wish).toMatchObject({ title: "Envoi 3", merchantName: "Atelier Lune", merchantUrl: "https://boutique.example/envoi", priceMin: 120, currency: "EUR" });
    expect((await pieces(target, ALICE, id, "&from=me")).pieces.map((one) => one.id)).toEqual([sent]);
    expect((await pieces(target, ALICE, id, "&from=them")).pieces.map((one) => one.id)).toEqual([received, inside]);
    expect((await pieces(target, BOB, id)).pieces.map((one) => one.mine)).toEqual([true, true, false]);
  });

  it("une pièce envoyée hors de la conversation : jamais masquée, signalée, sans image, ni d'avant ce qui a été effacé", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    directSend(fake, BOB, ALICE, 1);
    fake.table("conversation_participants").find((row) => row.user_id === ALICE)!.cleared_at = "2032-05-01T10:01:30+00:00";
    directSend(fake, BOB, ALICE, 2, { hidden_at: "2032-05-01T10:30:00+00:00" });
    directSend(fake, BOB, ALICE, 3, { image_url: null, image_thumb_url: null });
    const reported = directSend(fake, BOB, ALICE, 4);
    fake.table("reports").push({ reporter_id: ALICE, target_type: "piece", target_id: reported, created_at: SINCE });
    const shown = directSend(fake, BOB, ALICE, 5);
    expect((await pieces(target, ALICE, id)).pieces.map((one) => one.id)).toEqual([shown]);
  });

  it("les deux sortes mêlées : 40 par page, la suite sans rien répéter ni sauter", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const all = Array.from({ length: 90 }, (_, minute) => (minute % 3 ? piece(fake, id, BOB, minute) : directSend(fake, ALICE, BOB, minute))).reverse();
    const seen: string[] = [];
    let before = "";
    for (let page = 0; page < 3; page += 1) {
      const got = await pieces(target, ALICE, id, before);
      seen.push(...got.pieces.map((one) => one.id));
      expect(got.hasOlder).toBe(page < 2);
      before = `&before=${encodeURIComponent(got.pieces.at(-1)!.createdAt)}`;
    }
    expect(seen).toEqual(all);
  });

  it("404 uniforme : conversation d'un autre, inconnue, ou blocage dans un sens ou dans l'autre ; 401 sans compte", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    piece(fake, id, BOB, 1);
    const url = `/api/conversations/${id}/pieces`;
    const notFound = (await get(target, CHLOE, url)).json();
    expect(notFound.error).toBe("conversation_not_found");
    expect((await get(target, ALICE, `/api/conversations/99999999-9999-4999-8999-999999999999/pieces`)).json()).toEqual(notFound);
    expect((await target.inject({ method: "GET", url })).statusCode).toBe(401);
    fake.table("blocks").push({ blocker_id: BOB, blocked_id: ALICE, created_at: SINCE });
    for (const user of [ALICE, BOB]) {
      const res = await get(target, user, url);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(notFound);
    }
  });

  it("ouvrir la page ne marque rien comme lu", async () => {
    const fake = seeded();
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const unread = () => fake.table("conversation_participants").find((row) => row.user_id === BOB)!.unread;
    expect(unread()).toBe(true);
    await pieces(target, BOB, id);
    expect(unread()).toBe(true);
  });

  it("sans la migration 0044 : elle répond quand même, sans demander aucune de ses colonnes", async () => {
    const fake = seeded({ missing: ["message_reactions"], missingColumns: { messages: ["reply_to_id", "post_id", "shared_post", "deleted_at", "updated_at"] } });
    const target = await messagesApp(fake);
    const id = await conversation(target);
    const sent = piece(fake, id, BOB, 1);
    expect((await pieces(target, ALICE, id)).pieces.map((one) => one.id)).toEqual([sent]);
  });
});
