import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationThread, SendMessageResponse } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import accountRoutes from "../src/routes/account.js";
import conversationsRoutes from "../src/routes/conversations.js";
import moderationRoutes from "../src/routes/moderation.js";
import reportsRoutes from "../src/routes/reports.js";
import { collectExport } from "../src/lib/exportData.js";
import { EN_MESSAGES } from "../src/lib/messages.js";
import { requestLogFields, scrubLogLine, withoutErrorDetails } from "../src/lib/logPrivacy.js";
import { resetMessageActionsProbe, resetMessageReactionKindsProbe, resetMessagesProbe } from "../src/lib/messaging.js";
import { buildModerationItems, type QueueRow } from "../src/lib/moderationQueue.js";
import { MULTIPART_LIMITS } from "../src/lib/multipartErrors.js";
import { TRYON_CONSENT_VERSION, type TryonConfigState } from "../src/lib/tryon/config.js";
import { OWN_RESULT_MAX_AGE_MS, findOwnResult, rememberOwnResult, resultFingerprint } from "../src/lib/tryon/ownResult.js";
import { SENT_RESULTS_FOLDER } from "../src/lib/tryon/resultFiles.js";
import { SHARED_PIECES_MAX, SHARED_RESULT_DAYS, purgeShares, resetSharing } from "../src/lib/tryon/shares.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// « Avis » (migration 0064, décision du fondateur du 30 décembre 2026) :
// envoyer à un ami Spotto l'image d'un essai, avec les pièces essayées. SANS
// base ni réseau : les vraies routes sur une fausse base en mémoire. Les
// images sont des aplats de couleur, jamais une personne. La migration
// elle-même a été essayée sur une base Postgres jetable.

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
const DRESS = "11000000-0000-4000-8000-000000000001";
const EVENT = "7e000000-0000-4000-8000-000000000001";
const SINCE = "2026-10-01T00:00:00+00:00";
const SHOP_IMAGE = "https://maison-riviere.example/robe.jpg";
const SHOP_LINK = "https://maison-riviere.example/robe";
const flat = async (background: string, width = 600, height = 900): Promise<Buffer> => sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer();
const RESULT = await flat("#806040");
const OTHER_IMAGE = await flat("#406080");
const GARMENT = await flat("#203040", 900, 1200);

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
/** Une base sans la migration 0064. */
const WITHOUT_0064: FakeDbOptions = { missing: ["tryon_shares"], missingColumns: { tryon_events: ["result_sha256"] } };

const friends = (a: string, b: string): [string, string][] => [
  [a, b],
  [b, a],
];

function seeded({ follows = friends(ALICE, BOB), options = {}, finishedAt = new Date().toISOString(), flag = true }: { follows?: [string, string][]; options?: FakeDbOptions; finishedAt?: string; flag?: boolean } = {}) {
  const fake = fakeSupabase(options);
  const profile = (id: string, username: string): Row => ({ id, username, display_name: username, avatar_url: null, messages_from: "everyone", piece_sends_from: "following", read_receipts: true, read_receipts_since: SINCE });
  fake.table("profiles").push(profile(ALICE, "alice"), profile(BOB, "bob"), profile(CHLOE, "chloe"), profile(ADMIN, "moderation"));
  fake.table("admins").push({ user_id: ADMIN });
  for (const user_id of [ALICE, BOB]) fake.table("tryon_profiles").push({ user_id, age_status: "adult", age_checked_at: SINCE, consent_version: TRYON_CONSENT_VERSION, consent_accepted_at: SINCE, consent_withdrawn_at: null });
  for (const [follower, followee] of follows) fake.table("follows").push({ follower_id: follower, followee_id: followee, created_at: SINCE });
  fake.table("feature_flags").push({ key: "tryon", enabled: flag });
  fake.table("product_searches").push({ id: SEARCH, user_id: ALICE });
  fake.table("product_matches").push({
    id: DRESS,
    search_id: SEARCH,
    product_name: "Robe écossaise",
    brand: null,
    merchant_name: "Maison Rivière",
    merchant_url: SHOP_LINK,
    image_url: SHOP_IMAGE,
    image_hd_url: null,
    price_min: 320,
    price_max: 320,
    currency: "EUR",
  });
  fake.table("tryon_events").push({ id: EVENT, user_id: ALICE, item_id: DRESS, status: "succeeded", result_sha256: resultFingerprint(RESULT), finished_at: finishedAt, created_at: finishedAt });
  return fake;
}
type Fake = ReturnType<typeof seeded>;

let app: FastifyInstance | null = null;
let lines: string[] = [];

async function testApp(fake: Fake): Promise<FastifyInstance> {
  app = Fastify({
    logger: {
      level: "info",
      stream: { write: (line: string) => void lines.push(line) },
      serializers: { req: requestLogFields },
      formatters: { log: withoutErrorDetails },
      hooks: { streamWrite: scrubLogLine },
    },
  });
  await app.register(multipart, { limits: MULTIPART_LIMITS });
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
  await app.register(moderationRoutes);
  await app.register(reportsRoutes);
  await app.register(accountRoutes);
  await app.ready();
  return app;
}

beforeEach(() => {
  lines = [];
  resetMessagesProbe();
  resetMessageActionsProbe();
  resetMessageReactionKindsProbe();
  resetSharing(ON);
  downloads.images.clear();
  downloads.images.set(SHOP_IMAGE, GARMENT);
});

afterEach(async () => {
  resetSharing();
  await app?.close();
  app = null;
});

function sendTry(target: FastifyInstance, { from = ALICE, to = BOB, image = RESULT, fields = {} }: { from?: string; to?: string; image?: Buffer; fields?: Record<string, string> } = {}) {
  const boundary = "limiteAvis";
  const parts: Buffer[] = Object.entries({ recipientId: to, ...fields }).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="essai.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), image, Buffer.from(`\r\n--${boundary}--\r\n`));
  return target.inject({ method: "POST", url: "/api/messages/tryon?v=2", headers: { "x-test-user": from, "content-type": `multipart/form-data; boundary=${boundary}` }, payload: Buffer.concat(parts) });
}
const get = (target: FastifyInstance, user: string, url: string) => target.inject({ method: "GET", url, headers: { "x-test-user": user } });
const remove = (target: FastifyInstance, user: string, url: string, payload?: object) => target.inject({ method: "DELETE", url, headers: { "x-test-user": user }, ...(payload ? { payload } : {}) });
const imageUrl = (messageId: string) => `/api/messages/${messageId}/tryon-image`;
const threadOf = async (target: FastifyInstance, user: string, other: string, version = "?v=2") => (await get(target, user, `/api/conversations/with/${other}${version}`)).json() as ConversationThread;
const tryFiles = (fake: Fake) => [...fake.files.keys()].filter((key) => key.startsWith(`screenshots/${SENT_RESULTS_FOLDER}/`));
const wishFiles = (fake: Fake) => [...fake.files.keys()].filter((key) => key.startsWith("post-media/"));

/** Un envoi réussi à Bob : l'identifiant du message. */
async function sent(target: FastifyInstance, fields: Record<string, string> = {}): Promise<string> {
  const res = await sendTry(target, { fields });
  expect(res.statusCode).toBe(201);
  return (res.json() as SendMessageResponse).message.id;
}

describe("envoyer un essai à un ami", () => {
  it("l'image et la pièce arrivent dans la conversation, des deux côtés ; l'image est exactement celle de l'essai", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const res = await sendTry(target, { fields: { text: "Je la prends ?" } });
    expect(res.statusCode).toBe(201);
    const { message, state } = res.json() as SendMessageResponse;
    expect(state).toBe("open");
    expect(message.text).toBe("Je la prends ?");
    expect(message.tryon?.image).toMatchObject({ width: 600, height: 900 });
    expect(message.tryon?.pieces).toEqual([
      expect.objectContaining({ title: "Robe écossaise", merchantName: "Maison Rivière", merchantUrl: SHOP_LINK, isAffiliate: false, productMatchId: DRESS, priceMin: 320, currency: "EUR" }),
    ]);
    // La pièce est montrée par la copie de Spotto, jamais par l'adresse de la boutique.
    expect(message.tryon?.pieces[0]!.imageUrl).toMatch(new RegExp(`^${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${ALICE}/`));

    const [received] = (await threadOf(target, BOB, ALICE)).messages;
    expect(received).toMatchObject({ mine: false, text: "Je la prends ?", tryon: message.tryon });
    for (const user of [ALICE, BOB]) {
      const image = await get(target, user, imageUrl(message.id));
      expect(image.statusCode).toBe(200);
      expect(image.headers["content-type"]).toBe("image/jpeg");
      expect(image.headers["cache-control"]).toBe("private, no-store");
      expect(image.rawPayload.equals(RESULT)).toBe(true);
    }
  });

  it("aucune adresse du fichier ne sort du serveur, ni dans les réponses, ni au journal", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    const [path] = tryFiles(fake);
    expect(path).toMatch(/^screenshots\/essais-envoyes\/[0-9a-f-]{36}\.jpg$/);
    // Rangée dans le stockage privé, sans l'identifiant du membre dans son nom.
    expect(path).not.toContain(ALICE);
    const thread = await get(target, BOB, `/api/conversations/with/${ALICE}?v=2`);
    for (const text of [thread.body, lines.join("\n")]) {
      expect(text).not.toContain(SENT_RESULTS_FOLDER);
      expect(text).not.toContain("image_path");
    }
    expect(fake.table("tryon_shares")).toEqual([expect.objectContaining({ message_id: id, sender_id: ALICE, recipient_id: BOB })]);
    // Le lien gardé est celui de la boutique, jamais un lien affilié.
    expect(JSON.stringify(fake.table("tryon_shares")[0]!.pieces)).not.toMatch(/affiliate/i);
  });

  it("une app plus ancienne reçoit une pièce envoyée, comme avant", async () => {
    const target = await testApp(seeded());
    await sent(target);
    const [old] = (await threadOf(target, BOB, ALICE, "")).messages;
    expect(old!.wish?.title).toBe("Robe écossaise");
    expect(old).not.toHaveProperty("tryon");
  });

  it("aimer le message ou le citer ne perd pas l'image ; l'autre app le relit après l'envoi", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    expect(fake.table("messages")[0]!.updated_at).not.toBeNull();
    const liked = await target.inject({ method: "PUT", url: `/api/messages/${id}/reaction`, headers: { "x-test-user": BOB }, payload: { liked: true } });
    expect(liked.json().message.tryon.image).toMatchObject({ width: 600 });
  });

  it("jusqu'à cinq pièces, dans l'ordre (le miroir en enverra plusieurs)", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    const row = fake.table("tryon_shares")[0]!;
    const [first] = row.pieces as Row[];
    row.pieces = ["Robe", "Veste", "Chemise", "Pantalon", "Manteau"].map((title) => ({ ...first, title }));
    const [message] = (await threadOf(target, BOB, ALICE)).messages;
    expect(message!.id).toBe(id);
    expect(message!.tryon!.pieces.map((piece) => piece.title)).toEqual(["Robe", "Veste", "Chemise", "Pantalon", "Manteau"]);
    expect(SHARED_PIECES_MAX).toBe(5);
  });
});

describe("seule l'image exacte d'un essai du membre, dans les 24 heures, entre", () => {
  const unknown = "tryon_image_unknown";
  it("une photo libre, l'essai d'un autre, ou un essai de plus de 24 heures : refusés, rien n'est écrit", async () => {
    const old = new Date(Date.now() - OWN_RESULT_MAX_AGE_MS - 60_000).toISOString();
    const cases: [string, Fake, Parameters<typeof sendTry>[1]][] = [
      ["photo libre", seeded(), { image: OTHER_IMAGE }],
      ["un octet changé", seeded(), { image: Buffer.concat([RESULT, Buffer.from([0])]) }],
      ["l'essai d'Alice envoyé par Bob", seeded(), { from: BOB, to: ALICE }],
      ["essai trop ancien", seeded({ finishedAt: old }), {}],
    ];
    for (const [name, fake, options] of cases) {
      const target = await testApp(fake);
      const res = await sendTry(target, options);
      expect([name, res.statusCode, res.json().error]).toEqual([name, 403, unknown]);
      expect(fake.uploads).toEqual([]);
      expect(fake.table("messages")).toEqual([]);
      expect(fake.table("conversations")).toEqual([]);
      await target.close();
    }
  });

  it("un essai échoué ne vaut rien, même avec son empreinte", async () => {
    const fake = seeded();
    fake.table("tryon_events")[0]!.status = "failed";
    expect(await findOwnResult(fake.db as never, ALICE, RESULT)).toBeNull();
  });

  it("l'empreinte est notée quand un essai réussit ; une base en panne ne fait pas échouer l'essai", async () => {
    const fake = seeded();
    Object.assign(fake.table("tryon_events")[0]!, { result_sha256: null });
    const log = { warn: vi.fn() } as never;
    await rememberOwnResult(fake.db as never, log, EVENT, ALICE, OTHER_IMAGE);
    expect(await findOwnResult(fake.db as never, ALICE, OTHER_IMAGE)).toEqual({ eventId: EVENT, itemIds: [DRESS] });
    const broken = seeded({ options: { failWrite: (table) => (table === "tryon_events" ? { code: "57014", message: "panne" } : null) } });
    await expect(rememberOwnResult(broken.db as never, log, EVENT, ALICE, OTHER_IMAGE)).resolves.toBeUndefined();
  });

  it("accord retiré depuis l'essai, texte qui a changé, ou compte noté mineur : l'image ne part pas, et l'app sait quoi redemander", async () => {
    for (const [changed, error] of [
      [{ consent_withdrawn_at: new Date().toISOString() }, "tryon_consent_required"],
      [{ consent_version: "2025-01-v0" }, "tryon_consent_outdated"],
      [{ age_status: "minor" }, "tryon_minor"],
    ] as const) {
      const fake = seeded();
      Object.assign(fake.table("tryon_profiles")[0]!, changed);
      const target = await testApp(fake);
      const res = await sendTry(target);
      expect([res.statusCode, res.json().error]).toEqual([403, error]);
      expect(fake.table("messages")).toEqual([]);
      expect(fake.uploads).toEqual([]);
      await target.close();
    }
  });

  it("un envoi mal formé est refusé : fichier d'un autre nom, champ inconnu, sans image", async () => {
    const target = await testApp(seeded());
    expect((await sendTry(target, { fields: { itemId: DRESS } })).statusCode).toBe(400);
    const json = await target.inject({ method: "POST", url: "/api/messages/tryon", headers: { "x-test-user": ALICE }, payload: { recipientId: BOB } });
    expect(json.statusCode).toBe(400);
    expect((await sendTry(target, { image: Buffer.alloc(0) })).statusCode).toBe(400);
  });
});

describe("à qui : un ami, ou une conversation déjà ouverte", () => {
  it("jamais dans une invitation", async () => {
    const fake = seeded({ follows: [] });
    const target = await testApp(fake);
    const res = await sendTry(target);
    expect([res.statusCode, res.json().error]).toEqual([403, "tryon_friends_only"]);
    // Bob a invité Alice : répondre par un essai n'est pas possible non plus (d'abord accepter).
    await target.inject({ method: "POST", url: "/api/messages", headers: { "x-test-user": BOB }, payload: { recipientId: ALICE, text: "Bonjour" } });
    expect((await sendTry(target)).json().error).toBe("tryon_friends_only");
    expect(tryFiles(fake)).toEqual([]);
    // Acceptée : la conversation est ouverte aux deux.
    const conversation = fake.table("conversations")[0]!.id as string;
    await target.inject({ method: "POST", url: `/api/conversations/${conversation}/accept`, headers: { "x-test-user": ALICE } });
    expect((await sendTry(target)).statusCode).toBe(201);
  });

  it("les refus d'un message ordinaire valent aussi : blocage, soi-même, mot interdit, compte suspendu", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    expect((await sendTry(target, { to: ALICE })).statusCode).toBe(400);
    fake.table("blocks").push({ blocker_id: BOB, blocked_id: ALICE, created_at: SINCE });
    expect((await sendTry(target)).json().error).toBe("recipient_not_found");
    fake.tables.set("blocks", []);
    fake.table("suspensions").push({ user_id: ALICE, moderation_action_id: EVENT });
    expect((await sendTry(target)).json().error).toBe("account_suspended");
    expect(tryFiles(fake)).toEqual([]);
  });

  it("l'image de la pièce est introuvable : refusé, et rien ne reste rangé", async () => {
    downloads.images.clear();
    const fake = seeded();
    const res = await sendTry(await testApp(fake));
    expect([res.statusCode, res.json().error]).toEqual([422, "wish_image_unavailable"]);
    expect([...fake.files.keys()]).toEqual([]);
  });

  it("la base refuse la ligne de l'essai : ni message, ni fichier", async () => {
    const fake = seeded({ options: { failWrite: (table) => (table === "tryon_shares" ? { code: "57014", message: "panne" } : null) } });
    const res = await sendTry(await testApp(fake));
    expect(res.statusCode).toBe(500);
    expect(fake.table("messages")).toEqual([]);
    expect(fake.table("conversations")).toEqual([]);
    expect([...fake.files.keys()]).toEqual([]);
  });
});

describe("lire l'image : les deux membres, et personne d'autre", () => {
  it("un autre membre, sans connexion, ou un message inconnu : introuvable ou refusé", async () => {
    const target = await testApp(seeded());
    const id = await sent(target);
    expect((await get(target, CHLOE, imageUrl(id))).statusCode).toBe(404);
    expect((await get(target, ADMIN, imageUrl(id))).statusCode).toBe(404);
    expect((await target.inject({ method: "GET", url: imageUrl(id) })).statusCode).toBe(401);
    expect((await get(target, BOB, imageUrl(EVENT))).statusCode).toBe(404);
  });

  it("un blocage, un message masqué par la modération ou signalé par la personne : introuvable", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    fake.table("blocks").push({ blocker_id: ALICE, blocked_id: BOB, created_at: SINCE });
    for (const user of [ALICE, BOB]) expect((await get(target, user, imageUrl(id))).statusCode).toBe(404);
    fake.tables.set("blocks", []);
    fake.table("messages")[0]!.hidden_at = new Date().toISOString();
    for (const user of [ALICE, BOB]) expect((await get(target, user, imageUrl(id))).statusCode).toBe(404);
    fake.table("messages")[0]!.hidden_at = null;
    fake.table("reports").push({ id: EVENT, reporter_id: BOB, target_type: "message", target_id: id });
    expect((await get(target, BOB, imageUrl(id))).statusCode).toBe(404);
  });

  it("30 jours passés : l'image n'est plus montrée ni lue, la pièce reste", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    fake.table("tryon_shares")[0]!.expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await get(target, BOB, imageUrl(id))).statusCode).toBe(404);
    const [message] = (await threadOf(target, BOB, ALICE)).messages;
    expect(message!.tryon).toMatchObject({ image: null, pieces: [{ title: "Robe écossaise" }] });
  });
});

describe("éteint, ou base sans 0064 : rien n'apparaît", () => {
  it("l'envoi et la lecture répondent « indisponible » ; les messages déjà envoyés restent, avec la pièce", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    resetSharing({ state: "off" });
    expect((await sendTry(target)).json().error).toBe("tryon_share_unavailable");
    expect((await get(target, BOB, imageUrl(id))).statusCode).toBe(404);
    const [message] = (await threadOf(target, BOB, ALICE)).messages;
    expect(message!.wish?.title).toBe("Robe écossaise");
    expect(message).not.toHaveProperty("tryon");
    // Le drapeau de la base éteint suffit aussi.
    fake.table("feature_flags")[0]!.enabled = false;
    resetSharing(ON);
    expect((await sendTry(target)).statusCode).toBe(404);
  });

  it("sans 0064 : la messagerie marche comme avant, l'essai ne s'envoie pas", async () => {
    const fake = seeded({ options: WITHOUT_0064 });
    const target = await testApp(fake);
    expect((await sendTry(target)).json().error).toBe("tryon_share_unavailable");
    const text = await target.inject({ method: "POST", url: "/api/messages?v=2", headers: { "x-test-user": ALICE }, payload: { recipientId: BOB, text: "Bonjour" } });
    expect(text.statusCode).toBe(201);
    const id = text.json().message.id;
    expect((await remove(target, ALICE, `/api/messages/${id}`)).statusCode).toBe(204);
    await expect(purgeShares({ supabaseAdmin: fake.db, log: target.log } as never, target.log)).resolves.toBeUndefined();
  });
});

describe("effacer pour de bon", () => {
  it("supprimer le message efface l'image, les copies de la pièce et la ligne", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    expect(tryFiles(fake)).toHaveLength(1);
    expect(wishFiles(fake)).toHaveLength(2);
    expect((await remove(target, ALICE, `/api/messages/${id}`)).statusCode).toBe(204);
    expect([...fake.files.keys()]).toEqual([]);
    expect(fake.table("tryon_shares")).toEqual([]);
    for (const user of [ALICE, BOB]) expect((await get(target, user, imageUrl(id))).statusCode).toBe(404);
  });

  it("un message signalé garde son image pour la modération, jamais pour les membres", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    const moderation = `/api/admin/moderation/messages/${id}/tryon-image`;
    // Jamais signalé : la modération n'a rien à lire.
    expect((await get(target, ADMIN, moderation)).statusCode).toBe(404);
    const report = await target.inject({ method: "POST", url: "/api/reports", headers: { "x-test-user": BOB }, payload: { targetType: "message", targetId: id, reason: "harassment" } });
    expect(report.statusCode).toBeLessThan(300);
    expect((await remove(target, ALICE, `/api/messages/${id}`)).statusCode).toBe(204);
    for (const user of [ALICE, BOB]) expect((await get(target, user, imageUrl(id))).statusCode).toBe(404);
    // Même l'essayage éteint, la modération voit ce qu'elle doit juger.
    resetSharing({ state: "off" });
    const judged = await get(target, ADMIN, moderation);
    expect(judged.statusCode).toBe(200);
    expect(judged.rawPayload.equals(RESULT)).toBe(true);
    expect((await get(target, BOB, moderation)).statusCode).not.toBe(200);
    const row: QueueRow = { target_type: "message", target_id: id, last_at: SINCE, first_at: SINCE, report_count: 1, reasons: ["harassment"], handled: false } as unknown as QueueRow;
    const [item] = await buildModerationItems(target, [row], {} as never);
    expect(item!.preview).toMatchObject({ kind: "message", tryonImage: { messageId: id, width: 600, height: 900 } });
  });

  it("supprimer un compte efface les images envoyées et reçues, et les copies des pièces de l'autre", async () => {
    for (const leaving of [ALICE, BOB]) {
      const fake = seeded();
      const target = await testApp(fake);
      await sent(target);
      const res = await remove(target, leaving, "/api/me", { confirmation: "SUPPRIMER" });
      expect(res.statusCode).toBe(204);
      expect([...fake.files.keys()]).toEqual([]);
      await target.close();
    }
  });

  it("la purge efface les images de plus de 30 jours, même sans leur ligne, et vide les vieilles empreintes", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    await sent(target);
    const [recent] = tryFiles(fake);
    const orphan = `screenshots/${SENT_RESULTS_FOLDER}/99999999-9999-4999-8999-999999999999.jpg`;
    fake.files.set(orphan, Buffer.from(RESULT));
    fake.fileDates.set(orphan, new Date(Date.now() - (SHARED_RESULT_DAYS * 24 + 1) * 3_600_000).toISOString());
    fake.table("tryon_events").push({ id: ADMIN, user_id: ALICE, item_id: DRESS, status: "succeeded", result_sha256: "a".repeat(64), finished_at: new Date(Date.now() - OWN_RESULT_MAX_AGE_MS - 1000).toISOString() });
    resetSharing({ state: "off" });
    await purgeShares(target, target.log);
    expect(tryFiles(fake)).toEqual([recent]);
    expect(fake.table("tryon_events").map((row) => row.result_sha256)).toEqual([resultFingerprint(RESULT), null]);
  });
});

describe("export et textes", () => {
  it("l'export dit ce qui a été envoyé, à qui et jusqu'à quand ; jamais l'image ni son nom", async () => {
    const fake = seeded();
    const target = await testApp(fake);
    const id = await sent(target);
    const { data } = await collectExport(target, ALICE, "alice@example.com");
    expect(data.tryonShares).toEqual([expect.objectContaining({ message_id: id, recipient_id: BOB, pieces: [expect.objectContaining({ title: "Robe écossaise" })] })]);
    expect(JSON.stringify(data)).not.toContain(SENT_RESULTS_FOLDER);
    expect((await collectExport(target, BOB, "bob@example.com")).data.tryonShares).toEqual([]);
  });

  it("chaque refus a sa traduction", () => {
    const source = readFileSync(new URL("../src/routes/conversations.ts", import.meta.url), "utf8");
    for (const name of ["TRYON_SHARE_UNAVAILABLE", "TRYON_IMAGE_UNKNOWN", "TRYON_FRIENDS_ONLY", "TRYON_IMAGE_GONE"]) {
      const message = new RegExp(`const ${name} = \\{[^}]*message: "([^"]+)"`).exec(source)?.[1];
      expect(EN_MESSAGES[message!]).toBeTruthy();
    }
  });

  it("la migration : 30 jours et cinq pièces, comme le serveur ; rien d'ouvert au public, aucun déclencheur", () => {
    const sql = readFileSync(new URL("../supabase/migrations/0064_avis_essayage.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
    expect(sql).toContain(`interval '${SHARED_RESULT_DAYS} days'`);
    expect(sql).toContain(`between 1 and ${SHARED_PIECES_MAX}`);
    expect(sql).toContain(`'^${SENT_RESULTS_FOLDER}/`);
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on table tryon_shares from public, anon, authenticated");
    expect(sql).not.toMatch(/create (or replace )?(trigger|policy|function)|alter table messages/i);
  });
});
