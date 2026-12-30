import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post, PublicLook, VaultItem, WishlistItem } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import accountRoutes from "../src/routes/account.js";
import blocksRoutes from "../src/routes/blocks.js";
import looksRoutes from "../src/routes/looks.js";
import meRoutes from "../src/routes/me.js";
import moderationRoutes from "../src/routes/moderation.js";
import postsRoutes from "../src/routes/posts.js";
import usersRoutes from "../src/routes/users.js";
import vaultRoutes from "../src/routes/vault.js";
import wishlistRoutes from "../src/routes/wishlist.js";
import { resetPrivateAccountsProbe } from "../src/lib/audience.js";
import { resetLookPagesProbe } from "../src/lib/lookPages.js";
import { resetModerationFiles } from "../src/lib/moderationFiles.js";
import { PHOTO_LINK_RENEW_MS, PHOTO_LINK_SECONDS, PRIVATE_BUCKETS, resetPhotoAddresses, addSignedPhotosToReplies, isMemberPhoto } from "../src/lib/photoAddresses.js";
import { resetPostExtrasProbe } from "../src/lib/postExtras.js";
import { resetProfileModerationProbe } from "../src/lib/profileModeration.js";
import { PHOTO_BUCKETS, closePhotos, photosRequest, reopenPhotos, reportPhotos, type PhotosTools } from "../scripts/lib/fermer-photos.js";
import { targetProjectOf } from "../scripts/lib/tryon-admin.js";
import { DEV_PROJECT_REF, PROD_PROJECT_REF } from "../scripts/lib/dev-database.js";
import { moderationFilesRpc } from "./fakeModerationFiles.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// « Photos vraiment privées » (30 décembre 2026, migration 0074). Les vraies
// routes, sur une fausse base et un faux stockage qui se conduit comme celui de
// Supabase : une adresse d'origine ne s'ouvre que si l'espace est public, une
// adresse signée que si son jeton est vivant et le fichier là. Le vrai SQL est
// essayé par supabase/verifications/0074-essai.sql ; le vrai stockage reste à
// essayer sur la base d'essai (scripts/fermer-photos.ts).

vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, LOOK_PAGES_ENABLED: true } };
});

// Alice publie. Bob est son abonné. Chloé est une inconnue.
const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const CHLOE = "c0000000-0000-4000-8000-000000000003";
const ADMIN = "ad000000-0000-4000-8000-000000000006";
const LOOK = "10000000-0000-4000-8000-000000000001";
const ACHAT = "30000000-0000-4000-8000-000000000003";
const SAC = "40000000-0000-4000-8000-000000000004";
const PAGE = "50000000-0000-4000-8000-000000000005";
const TOKEN = "AbCdEfGhIjKlMnOpQrSt_v";

const original = (key: string) => `${STORAGE_ORIGIN}/storage/v1/object/public/${key}`;
const NAMES = { un: "11111111-1111-4111-8111-111111111111", deux: "22222222-2222-4222-8222-222222222222", sac: "33333333-3333-4333-8333-333333333333" };
const PHOTOS = [`post-media/${ALICE}/${NAMES.un}.jpg`, `post-media/${ALICE}/${NAMES.un}-mini.jpg`, `post-media/${ALICE}/${NAMES.deux}.jpg`, `post-media/${ALICE}/${NAMES.deux}-mini.jpg`] as const;
const VAULT = `vault-media/${ALICE}/${NAMES.sac}.jpg`;
const AVATAR = `avatars/${ALICE}/avatar-1.jpg`;
const LOOK_IMAGE = `post-media/looks/${PAGE}.jpg`;

type Fake = ReturnType<typeof fakeSupabase>;

/** photo_files_renamed (0074), imitée au plus près du SQL. */
function renamed(fake: Fake, args: Record<string, unknown>): string[] {
  const from = args.p_from as string[];
  const to = args.p_to as string[];
  const places: [string, string][] = [["posts", "media_url"], ["posts", "media_thumb_url"], ["post_media", "media_url"], ["post_media", "media_thumb_url"], ["vault_items", "image_url"]];
  const inUse = new Set<string>();
  for (const [table, column] of places) {
    for (const row of fake.table(table).filter((candidate) => candidate.user_id === args.p_user_id)) {
      const at = from.indexOf(row[column] as string);
      if (at >= 0) row[column] = to[at];
      if (to.includes(row[column] as string)) inUse.add(row[column] as string);
    }
  }
  return [...inUse];
}

interface World {
  fake: Fake;
  app: FastifyInstance;
  calls: string[];
  /** Ferme les deux espaces, comme le script. */
  close: () => void;
  /** Cette adresse s'ouvre-t-elle, pour un inconnu qui la colle dans un navigateur ? */
  opens: (url: string | null | undefined) => boolean;
}

let current: FastifyInstance | null = null;

async function world({ without0074 = false, failRename = false, ...options }: FakeDbOptions & { without0074?: boolean; failRename?: boolean } = {}): Promise<World> {
  const calls: string[] = [];
  const tokens = new Map<string, number>();
  let closed = false;
  let fake: Fake | null = null;
  fake = fakeSupabase({
    signToken: (_key, seconds) => {
      const token = randomUUID();
      tokens.set(token, Date.now() + seconds * 1000);
      return token;
    },
    rpc: async (fn, args) => {
      calls.push(fn);
      if (!without0074 && fn === "private_photos_version") return { data: 1, error: null };
      if (!without0074 && fn === "photo_files_renamed") return failRename ? { data: null, error: { code: "57014", message: "trop lent" } } : { data: renamed(fake!, args), error: null };
      if (fn === "moderation_queue") {
        return { data: fake!.table("reports").map((report) => ({ target_type: report.target_type, target_id: report.target_id, report_count: 1, reasons: { inappropriate: 1 }, notes: [], first_at: report.created_at, last_at: report.created_at })), error: null };
      }
      return moderationFilesRpc(fake!, fn, args) ?? { data: null, error: { code: "PGRST202", message: "absente" } };
    },
    ...options,
  });
  const profile = (id: string, username: string, extra: Row = {}): Row => ({
    id, username, display_name: username, avatar_url: null, bio: null, locale: "fr", default_privacy: "public", piece_sends_from: "following", messages_from: "everyone", is_private: false,
    vault_visible: true, created_at: "2026-10-01T10:00:00Z", updated_at: "2026-10-01T10:00:00Z", ...extra,
  });
  fake.table("profiles").push(profile(ALICE, "alice", { avatar_url: original(AVATAR) }), profile(BOB, "bob"), profile(CHLOE, "chloe"), profile(ADMIN, "admin"));
  fake.table("admins").push({ user_id: ADMIN });
  fake.table("follows").push({ follower_id: BOB, followee_id: ALICE, created_at: "2026-10-02T10:00:00Z" });
  const post = (id: string, extra: Row): Row => ({
    id, user_id: ALICE, type: "lifestyle", caption: null, privacy: "public", vault_item_id: null, wishlist_item_id: null, media_thumb_url: null, media_removed_at: null, hidden_at: null, created_at: "2026-12-01T10:00:00Z", ...extra,
  });
  fake.table("posts").push(post(LOOK, { media_url: original(PHOTOS[0]), media_thumb_url: original(PHOTOS[1]) }), post(ACHAT, { type: "purchase", vault_item_id: SAC, media_url: original(VAULT) }));
  fake.table("post_media").push({ id: randomUUID(), post_id: LOOK, user_id: ALICE, position: 2, media_url: original(PHOTOS[2]), media_thumb_url: original(PHOTOS[3]), created_at: "2026-12-01T10:00:00Z" });
  fake.table("vault_items").push({ id: SAC, user_id: ALICE, title: "Sac", image_url: original(VAULT), category: "bags", verified: false, product_match_id: null, created_at: "2026-12-01T10:00:00Z" });
  for (const key of [...PHOTOS, VAULT, AVATAR, LOOK_IMAGE]) fake.files.set(key, Buffer.from(`octets de ${key}`));

  const app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: null };
  });
  addSignedPhotosToReplies(app);
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  for (const routes of [accountRoutes, blocksRoutes, looksRoutes, meRoutes, moderationRoutes, postsRoutes, usersRoutes, vaultRoutes, wishlistRoutes]) await app.register(routes);
  await app.ready();
  current = app;
  const opens = (url: string | null | undefined): boolean => {
    const found = /^(.*)\/storage\/v1\/object\/(public|sign)\/([^?]+)(?:\?token=(.+))?$/.exec(url ?? "");
    if (!found || found[1] !== STORAGE_ORIGIN || !fake!.files.has(found[3]!)) return false;
    if (found[2] === "public") return !closed || !(PRIVATE_BUCKETS as readonly string[]).includes(found[3]!.split("/")[0]!);
    return (tokens.get(found[4] ?? "") ?? 0) > Date.now();
  };
  return { fake, app, calls, close: () => (closed = true), opens };
}

const as = (app: FastifyInstance, user: string | null) => ({
  get: (url: string) => app.inject({ method: "GET", url, headers: user === null ? {} : { "x-test-user": user } }),
  patch: (url: string, payload: object) => app.inject({ method: "PATCH", url, headers: { "x-test-user": user! }, payload }),
  post: (url: string, payload: object = {}) => app.inject({ method: "POST", url, headers: { "x-test-user": user! }, payload }),
  delete: (url: string) => app.inject({ method: "DELETE", url, headers: { "x-test-user": user! } }),
});

/** Les adresses des photos d'une publication, telles que ce membre les reçoit (null : il ne la voit pas). */
async function photosSeen(app: FastifyInstance, user: string, id: string): Promise<string[] | null> {
  const res = await as(app, user).get(`/api/posts/${id}`);
  if (res.statusCode !== 200) return null;
  const post = res.json<Post>();
  return [post.mediaUrl, post.mediaThumbUrl, ...(post.media ?? []).flatMap((photo) => [photo.url, photo.thumbUrl])].filter((url): url is string => typeof url === "string");
}

beforeEach(async () => {
  await resetModerationFiles();
  resetPhotoAddresses();
  resetPostExtrasProbe();
  resetProfileModerationProbe();
  resetPrivateAccountsProbe();
  resetLookPagesProbe();
});
afterEach(async () => {
  vi.useRealTimers();
  await current?.close();
  current = null;
});

describe("une photo ne s'ouvre plus par son adresse d'origine", () => {
  it("espaces fermés : l'adresse d'origine est refusée à tous ; celle que le serveur donne à qui a le droit s'ouvre", async () => {
    const { app, close, opens } = await world();
    expect(opens(original(PHOTOS[0]))).toBe(true);
    close();
    for (const key of [...PHOTOS, VAULT]) expect(opens(original(key)), key).toBe(false);
    const seen = (await photosSeen(app, BOB, LOOK))!;
    expect(seen.length).toBeGreaterThanOrEqual(4);
    for (const url of seen) expect(opens(url), url).toBe(true);
    // La photo de profil, que tout membre voit, garde la sienne.
    expect((await as(app, BOB).get(`/api/users/${ALICE}`)).json().avatarUrl).toBe(original(AVATAR));
    expect(opens(original(AVATAR))).toBe(true);
  });

  it("l'adresse donnée expire : au-delà de sa durée, elle n'ouvre plus rien", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2031-03-10T10:00:00Z") });
    const { app, close, opens } = await world();
    close();
    const [url] = (await photosSeen(app, BOB, LOOK))!;
    vi.setSystemTime(Date.now() + PHOTO_LINK_SECONDS * 1000 + 1000);
    expect(opens(url)).toBe(false);
  });

  it("la même adresse à chaque réponse et pour chaque membre, tant qu'il lui reste une heure ; puis une autre", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2031-03-10T10:00:00Z") });
    const { app, close, opens } = await world();
    close();
    const first = await photosSeen(app, BOB, LOOK);
    expect(await photosSeen(app, BOB, LOOK)).toEqual(first);
    expect(await photosSeen(app, CHLOE, LOOK)).toEqual(first);
    vi.setSystemTime(Date.now() + PHOTO_LINK_SECONDS * 1000 - PHOTO_LINK_RENEW_MS - 1000);
    expect(await photosSeen(app, BOB, LOOK)).toEqual(first);
    vi.setSystemTime(Date.now() + 2000);
    const next = (await photosSeen(app, BOB, LOOK))!;
    expect(next).not.toEqual(first);
    // Celle d'avant s'ouvre encore : un écran déjà ouvert garde ses images.
    for (const url of [...first!, ...next]) expect(opens(url)).toBe(true);
  });

  it("deux réponses en même temps : la même adresse", async () => {
    const { app } = await world();
    const [one, two] = await Promise.all([photosSeen(app, BOB, LOOK), photosSeen(app, CHLOE, LOOK)]);
    expect(one).toEqual(two);
  });
});

describe("moins de monde peut voir la publication : les adresses déjà données s'éteignent aussitôt", () => {
  it("de « tout le monde » à « moi seul » : l'inconnu et l'ancien ami n'ouvrent plus rien ; l'auteur, si", async () => {
    const { fake, app, close, opens } = await world();
    close();
    const before = (await photosSeen(app, BOB, LOOK))!;
    const res = await as(app, ALICE).patch(`/api/posts/${LOOK}`, { privacy: "private" });
    expect(res.statusCode).toBe(200);
    expect(opens(res.json<Post>().mediaUrl)).toBe(true);
    for (const url of [...before, ...PHOTOS.map(original)]) expect(opens(url), url).toBe(false);
    expect(await photosSeen(app, BOB, LOOK)).toBeNull();
    const own = (await photosSeen(app, ALICE, LOOK))!;
    expect(own.length).toBe(before.length);
    for (const url of own) expect(opens(url)).toBe(true);
    // Les mêmes octets, sous un autre nom ; rien n'est perdu ni laissé derrière.
    const files = [...fake.files.keys()].filter((key) => key.startsWith(`post-media/${ALICE}/`));
    expect(files).toHaveLength(PHOTOS.length);
    expect(files.some((key) => (PHOTOS as readonly string[]).includes(key))).toBe(false);
    expect(files.map((key) => fake.files.get(key)!.toString()).sort()).toEqual(PHOTOS.map((key) => `octets de ${key}`).sort());
    // La photo et sa miniature gardent un nom commun.
    const row = fake.table("posts").find((post) => post.id === LOOK)!;
    expect(row.media_thumb_url).toBe(String(row.media_url).replace(/\.jpg$/, "-mini.jpg"));
  });

  it("de « tout le monde » à « abonnés » : l'inconnue n'ouvre plus rien, l'abonné reçoit la nouvelle adresse", async () => {
    const { app, close, opens } = await world();
    close();
    const before = (await photosSeen(app, CHLOE, LOOK))!;
    await as(app, ALICE).patch(`/api/posts/${LOOK}`, { privacy: "followers" });
    for (const url of before) expect(opens(url)).toBe(false);
    expect(await photosSeen(app, CHLOE, LOOK)).toBeNull();
    for (const url of (await photosSeen(app, BOB, LOOK))!) expect(opens(url)).toBe(true);
  });

  it("un achat publié : sa photo change de nom dans « Mes achats » aussi", async () => {
    const { fake, app, close, opens } = await world();
    close();
    const [before] = (await photosSeen(app, BOB, ACHAT))!;
    await as(app, ALICE).patch(`/api/posts/${ACHAT}`, { privacy: "private" });
    expect(opens(before)).toBe(false);
    expect(fake.table("vault_items")[0]!.image_url).toBe(fake.table("posts").find((post) => post.id === ACHAT)!.media_url);
    const [item] = (await as(app, ALICE).get("/api/vault")).json<{ items: VaultItem[] }>().items;
    expect(opens(item!.imageUrl)).toBe(true);
  });

  it("remise pour tout le monde : elle se rouvre, sans rien renommer", async () => {
    const { fake, app, close, opens, calls } = await world();
    close();
    await as(app, ALICE).patch(`/api/posts/${LOOK}`, { privacy: "private" });
    const files = [...fake.files.keys()];
    const renames = calls.filter((name) => name === "photo_files_renamed").length;
    await as(app, ALICE).patch(`/api/posts/${LOOK}`, { privacy: "public" });
    for (const url of (await photosSeen(app, CHLOE, LOOK))!) expect(opens(url)).toBe(true);
    expect([...fake.files.keys()]).toEqual(files);
    expect(calls.filter((name) => name === "photo_files_renamed")).toHaveLength(renames);
  });

  it("supprimée : plus rien ne s'ouvre ; l'achat garde sa photo pour son propriétaire seul", async () => {
    const { app, close, opens } = await world();
    close();
    const look = (await photosSeen(app, BOB, LOOK))!;
    const [bag] = (await photosSeen(app, BOB, ACHAT))!;
    expect((await as(app, ALICE).delete(`/api/posts/${LOOK}`)).statusCode).toBe(204);
    expect((await as(app, ALICE).delete(`/api/posts/${ACHAT}`)).statusCode).toBe(204);
    for (const url of [...look, bag]) expect(opens(url)).toBe(false);
    const [item] = (await as(app, ALICE).get("/api/vault")).json<{ items: VaultItem[] }>().items;
    expect(opens(item!.imageUrl)).toBe(true);
  });

  it.each([
    ["la copie échoue", { failStorage: (action: string, key: string) => action === "copy" && key === PHOTOS[2] }],
    ["la base ne répond pas", { failRename: true }],
  ])("%s : la publication est quand même privée, aucune photo n'est perdue", async (_name, options) => {
    const { fake, app, close, opens } = await world(options as FakeDbOptions);
    close();
    expect((await as(app, ALICE).patch(`/api/posts/${LOOK}`, { privacy: "private" })).statusCode).toBe(200);
    expect(await photosSeen(app, BOB, LOOK)).toBeNull();
    for (const key of PHOTOS) expect(fake.files.get(key)?.toString()).toBe(`octets de ${key}`);
    for (const url of (await photosSeen(app, ALICE, LOOK))!) expect(opens(url)).toBe(true);
    if (!("failRename" in options)) expect([...fake.files.keys()].filter((key) => key.startsWith("post-media/"))).toHaveLength(PHOTOS.length + 1);
  });
});

describe("ce que peut encore tenter un inconnu, un ancien ami, un membre bloqué", () => {
  it("bloqué : aucune réponse ne lui donne plus d'adresse", async () => {
    const { app, close } = await world();
    close();
    expect(await photosSeen(app, BOB, LOOK)).not.toBeNull();
    expect((await as(app, ALICE).post(`/api/blocks/${BOB}`)).statusCode).toBeLessThan(300);
    expect(await photosSeen(app, BOB, LOOK)).toBeNull();
    for (const url of ["/api/feed", `/api/users/${ALICE}/posts`, `/api/users/${ALICE}/vault`, `/api/users/${ALICE}`]) {
      expect((await as(app, BOB).get(url)).body, url).not.toMatch(/post-media|vault-media/);
    }
  });

  it("coller l'adresse d'une photo comme image d'une envie : refusé, et une envie d'avant ne la fait pas signer", async () => {
    const { fake, app, close, opens } = await world();
    close();
    const typed = { title: "Sac", merchantName: "Boutique", merchantUrl: "https://boutique.example/sac", imageUrl: original(VAULT) };
    const refused = await as(app, CHLOE).post("/api/wishlist", typed);
    expect(refused.statusCode).toBe(400);
    fake.table("wishlist_items").push({ id: randomUUID(), user_id: CHLOE, title: "Sac", image_url: original(VAULT), merchant_name: null, merchant_url: "https://boutique.example/sac", product_match_id: null, created_at: "2026-12-01T10:00:00Z" });
    const res = await as(app, CHLOE).get("/api/wishlist");
    const [wish] = res.json<{ items: WishlistItem[] }>().items;
    expect(wish!.imageUrl).toBe("");
    expect(opens(wish!.imageUrl)).toBe(false);
    expect(res.body).not.toContain("vault-media");
  });

  it("coller l'adresse d'une photo dans un texte : elle reste un texte", async () => {
    const { fake, app } = await world();
    fake.table("posts").push({ id: randomUUID(), user_id: CHLOE, type: "lifestyle", caption: original(VAULT), privacy: "public", vault_item_id: null, wishlist_item_id: null, media_url: null, media_thumb_url: null, media_removed_at: null, hidden_at: null, created_at: "2026-12-03T10:00:00Z" });
    const res = await as(app, CHLOE).get(`/api/users/${CHLOE}/posts`);
    expect(res.body).toContain(original(VAULT));
    expect(res.body).not.toContain("/object/sign/");
  });

  it("isMemberPhoto : seulement nos deux espaces, dans le dossier d'un compte", () => {
    expect(isMemberPhoto(original(PHOTOS[0]))).toBe(true);
    for (const url of [original(AVATAR), original(LOOK_IMAGE), `${original(PHOTOS[0])}?x=1`, `https://boutique.example/storage/v1/object/public/${PHOTOS[0]}`, "https://boutique.example/a.jpg", "pas une adresse"]) {
      expect(isMemberPhoto(url), url).toBe(false);
    }
  });
});

describe("les autres chemins d'une photo", () => {
  it("page look : l'image s'ouvre pour le visiteur, et s'éteint avec la page", async () => {
    const { fake, app, close, opens } = await world();
    close();
    const content = { v: 1, searchedOn: "2031-03-01", piece: { name: "Robe", brand: null }, verdict: null, offers: [{ shop: "Boutique", url: "https://boutique.example/robe", affiliate: false, price: 49, currency: "EUR", mark: null, inStock: null, section: "shared" }] };
    fake.table("shared_looks").push({ id: PAGE, user_id: ALICE, token: TOKEN, content, image_path: `looks/${PAGE}.jpg`, expires_at: "2099-01-01T00:00:00Z", created_at: "2031-03-01T10:00:00Z" });
    const res = await as(app, null).get(`/api/looks/public/${TOKEN}`);
    expect(res.statusCode).toBe(200);
    const image = res.json<PublicLook>().piece.image;
    expect(image).toMatch(/\/object\/sign\/post-media\/looks\//);
    expect(opens(image)).toBe(true);
    expect(opens(original(LOOK_IMAGE))).toBe(false);
  });

  it("modération : l'administrateur voit la photo signalée", async () => {
    const { fake, app, close, opens } = await world();
    close();
    fake.table("reports").push({ id: randomUUID(), reporter_id: BOB, target_type: "post", target_id: LOOK, reason: "inappropriate", note: null, handled_at: null, moderation_action_id: null, created_at: "2026-12-02T10:00:00Z" });
    const urls = (await as(app, ADMIN).get("/api/admin/moderation")).body.match(/https?:[^"]*\/(?:post-media|vault-media)\/[^"]*/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(opens(url), url).toBe(true);
  });

  it("« Mes données » : ses photos s'ouvrent un jour, sur les deux formats ; jamais celle qu'une envie désigne", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2031-03-10T10:00:00Z") });
    const { fake, app, close, opens } = await world();
    close();
    const other = `vault-media/${BOB}/${NAMES.sac}.jpg`;
    fake.files.set(other, Buffer.from("photo de Bob"));
    fake.table("wishlist_items").push({ id: randomUUID(), user_id: ALICE, title: "Sac", image_url: original(other), merchant_name: null, merchant_url: "https://boutique.example/sac", product_match_id: null, created_at: "2026-12-01T10:00:00Z" });
    const data = (await as(app, ALICE).get("/api/me/export")).json<Record<string, Row[]>>();
    const page = (await as(app, ALICE).get("/api/me/export?format=html")).body;
    vi.setSystemTime(Date.now() + 23 * 3_600_000);
    expect(opens(data.vaultItems![0]!.image_url as string)).toBe(true);
    expect(opens(data.posts!.find((post) => post.id === LOOK)!.media_url as string)).toBe(true);
    expect(data.wishlistItems![0]!.image_url).toBe(original(other));
    expect(page).toMatch(/<img[^>]+\/object\/sign\/vault-media\//);
    expect(page).toContain("24 heures");
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    expect(opens(data.vaultItems![0]!.image_url as string)).toBe(false);
  });

  it("le stockage ne signe pas : l'adresse d'origine reste, jamais une erreur", async () => {
    const { app, close } = await world({ failStorage: (action) => action === "sign" });
    close();
    expect((await photosSeen(app, BOB, LOOK))![0]).toBe(original(PHOTOS[0]));
  });
});

describe("sans la migration 0074 : tout continue comme avant", () => {
  it("les adresses d'origine, aucune signature, aucun renommage", async () => {
    const { fake, app, calls } = await world({ without0074: true });
    expect((await photosSeen(app, BOB, LOOK))![0]).toBe(original(PHOTOS[0]));
    await as(app, ALICE).patch(`/api/posts/${LOOK}`, { privacy: "private" });
    expect(await photosSeen(app, ALICE, LOOK)).toContain(original(PHOTOS[0]));
    for (const key of PHOTOS) expect(fake.files.has(key)).toBe(true);
    expect(calls).not.toContain("photo_files_renamed");
    const data = (await as(app, ALICE).get("/api/me/export")).json<Record<string, Row[]>>();
    expect(data.vaultItems![0]!.image_url).toBe(original(VAULT));
  });
});

describe("branché dans le vrai serveur", () => {
  const source = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

  it("sur toutes les réponses, après les autres changements de réponse", () => {
    const app = source("src/app.ts");
    const at = app.indexOf("  addSignedPhotosToReplies(fastify);");
    expect(at).toBeGreaterThan(app.lastIndexOf("addHook(\"preSerialization\""));
    expect(at).toBeGreaterThan(app.indexOf("  hideTryonPicturesFromOlderApps(fastify);"));
  });

  it("le script ferme les espaces que le serveur signe, et ceux-là seulement", () => {
    expect([...PHOTO_BUCKETS]).toEqual([...PRIVATE_BUCKETS]);
  });
});

describe("scripts/fermer-photos.ts", () => {
  const dev = targetProjectOf(`https://${DEV_PROJECT_REF}.supabase.co`);
  const prod = targetProjectOf(`https://${PROD_PROJECT_REF}.supabase.co`);

  it("sans option : l'essai à blanc ; la production demande un mot de plus ; une option mal écrite est refusée", () => {
    expect(photosRequest([], prod)).toBe("report");
    expect(photosRequest(["--fermer"], dev)).toBe("close");
    expect(photosRequest(["--rouvrir"], dev)).toBe("reopen");
    expect(photosRequest(["--fermer"], prod)).toHaveProperty("refused");
    expect(photosRequest(["--fermer", "--production"], prod)).toBe("close");
    expect(photosRequest(["--fermer", "--rouvrir"], dev)).toHaveProperty("refused");
    expect(photosRequest(["--ferme"], dev)).toHaveProperty("refused");
  });

  /** Un faux Supabase : ses deux espaces, leur réglage, et ce qu'un navigateur en obtient. */
  function storage({ version = 1 as number | null, signs = true, deaf = false } = {}) {
    const buckets = new Map(PHOTO_BUCKETS.map((id) => [id as string, { id: id as string, public: true, file_size_limit: 5_000_000 as number | null, allowed_mime_types: ["image/jpeg"] as string[] | null }]));
    const file = `${ALICE}/photo.jpg`;
    const updates: string[] = [];
    const lines: string[] = [];
    const client = {
      rpc: async () => (version === null ? { data: null, error: { code: "PGRST202" } } : { data: version, error: null }),
      from: () => ({ select: () => ({ like: async () => ({ count: 0, error: null }) }) }),
      storage: {
        getBucket: async (id: string) => ({ data: { ...buckets.get(id)! }, error: null }),
        updateBucket: async (id: string, options: { public: boolean; fileSizeLimit: number | null; allowedMimeTypes: string[] | null }) => {
          updates.push(`${id}:${options.public ? "ouvert" : "fermé"}`);
          buckets.set(id, { id, public: options.public, file_size_limit: options.fileSizeLimit, allowed_mime_types: options.allowedMimeTypes });
          return { data: { message: "ok" }, error: null };
        },
        from: (id: string) => ({
          list: async (folder: string) => ({ data: folder === "" ? [{ name: ALICE, id: null }] : [{ name: "photo.jpg", id: "1" }], error: null }),
          getPublicUrl: (path: string) => ({ data: { publicUrl: `https://stockage.invalid/public/${id}/${path}` } }),
          createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://stockage.invalid/sign/${id}/${path}?token=x` }, error: null }),
        }),
      },
    };
    const tools: PhotosTools = {
      client: client as unknown as PhotosTools["client"],
      fetch: (async (input: string) => {
        const [, kind, id] = /invalid\/(public|sign)\/([a-z-]+)\//.exec(input)!;
        return { ok: kind === "sign" ? signs : deaf || buckets.get(id!)!.public };
      }) as unknown as typeof fetch,
      say: (line) => void lines.push(line),
      wait: async () => undefined,
    };
    return { tools, buckets, updates, lines, file };
  }

  it("essai à blanc : compte, ne change rien, ne montre aucune adresse", async () => {
    const { tools, updates, lines } = storage();
    await reportPhotos(tools);
    expect(updates).toEqual([]);
    expect(lines.join("\n")).toMatch(/post-media : OUVERT.*1 fichier/);
    expect(lines.join("\n")).not.toMatch(/https?:|photo\.jpg|a0000000/);
  });

  it("ferme les deux, garde leurs limites, et le prouve", async () => {
    const { tools, buckets, updates } = storage();
    expect(await closePhotos(tools)).toBe(true);
    expect(updates).toEqual(["post-media:fermé", "vault-media:fermé"]);
    for (const bucket of buckets.values()) expect(bucket).toMatchObject({ public: false, file_size_limit: 5_000_000, allowed_mime_types: ["image/jpeg"] });
    expect(await reopenPhotos(tools)).toBe(true);
    for (const bucket of buckets.values()) expect(bucket.public).toBe(true);
  });

  it("sans la migration 0074 : refuse, sans rien changer", async () => {
    const { tools, updates } = storage({ version: null });
    expect(await closePhotos(tools)).toBe(false);
    expect(updates).toEqual([]);
  });

  it.each([
    ["une adresse signée ne s'ouvre pas", { signs: false }],
    ["une adresse d'origine s'ouvre encore", { deaf: true }],
  ])("%s : tout est rouvert", async (_name, options) => {
    const { tools, buckets } = storage(options);
    expect(await closePhotos(tools)).toBe(false);
    for (const bucket of buckets.values()) expect(bucket.public).toBe(true);
  });
});
