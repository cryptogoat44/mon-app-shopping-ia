import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import accountRoutes from "../src/routes/account.js";
import blocksRoutes from "../src/routes/blocks.js";
import commentsRoutes from "../src/routes/comments.js";
import meRoutes from "../src/routes/me.js";
import postsRoutes from "../src/routes/posts.js";
import productMatchesRoutes from "../src/routes/productMatches.js";
import searchesRoutes from "../src/routes/searches.js";
import usersRoutes from "../src/routes/users.js";
import vaultRoutes from "../src/routes/vault.js";
import wishlistRoutes from "../src/routes/wishlist.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Ménage avant le build 16, SANS base ni réseau : une panne passagère de la
// base ne doit jamais passer pour une réponse normale (« rien trouvé »), ni
// laisser une image cassée ou une copie en ligne ; une longue liste coupée par
// la base (« Max rows ») non plus.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const AT = "2026-12-01T10:00:00.000000+00:00";

/** Délai dépassé : la base est là, elle n'a pas répondu à temps. */
const TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

function profile(id: string, username: string): Row {
  return { id, username, display_name: username[0]!.toUpperCase() + username.slice(1), avatar_url: null, bio: null, locale: "fr", default_privacy: "private", piece_sends_from: "following", messages_from: "everyone", is_private: false, mentions_from: "everyone", created_at: AT, updated_at: AT };
}

type Routes = (fastify: FastifyInstance) => Promise<void>;

/** Les vraies routes sur une fausse base en mémoire, toujours pour Alice. */
async function world(routes: Routes[], options: FakeDbOptions = {}) {
  const fake = fakeSupabase(options);
  fake.table("profiles").push(profile(ALICE, "alice"), profile(BOB, "bob"));
  app = Fastify({ logger: false });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, _reply: FastifyReply) => {
    request.user = { id: ALICE, email: "alice@example.com" };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  for (const route of routes) await app.register(route);
  await app.ready();
  return { app, fake };
}

/** Formulaire multipart : des champs, puis une photo facultative. */
function form(fields: Record<string, string>, photo?: Buffer) {
  const boundary = "limiteDeTest";
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  if (photo) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), photo, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

const jpeg = () => sharp({ create: { width: 20, height: 20, channels: 3, background: "#654" } }).jpeg().toBuffer();

describe("changer la photo d'un achat (serveur-2)", () => {
  const ITEM = "10000000-0000-4000-8000-000000000001";
  const OLD_PATH = `${ALICE}/ancienne.jpg`;
  const OLD_URL = `${STORAGE_ORIGIN}/storage/v1/object/public/vault-media/${OLD_PATH}`;

  async function purchase(options: FakeDbOptions = {}) {
    const { app, fake } = await world([vaultRoutes], options);
    fake.table("vault_items").push({ id: ITEM, user_id: ALICE, title: "Montre", image_url: OLD_URL, category: "watches", verified: false, product_match_id: null, created_at: AT });
    fake.table("posts").push({ id: "20000000-0000-4000-8000-000000000001", user_id: ALICE, type: "purchase", vault_item_id: ITEM, media_url: OLD_URL, created_at: AT });
    fake.files.set(`vault-media/${OLD_PATH}`, Buffer.from("ancienne"));
    const change = async () => {
      const body = form({}, await jpeg());
      return app.inject({ method: "POST", url: `/api/vault/${ITEM}/photo`, headers: body.headers, payload: body.payload });
    };
    return { fake, change };
  }

  it("d'ordinaire : la publication montre la nouvelle photo, l'ancienne est effacée", async () => {
    const { fake, change } = await purchase();
    const res = await change();
    expect(res.statusCode).toBe(200);
    const [post] = fake.table("posts");
    expect(post!.media_url).toBe(res.json().imageUrl);
    expect(post!.media_url).not.toBe(OLD_URL);
    expect(fake.removed).toEqual([`vault-media/${OLD_PATH}`]);
  });

  it("la publication n'a pas pu être mise à jour : même réponse, mais l'ancienne photo reste (elle la montre encore)", async () => {
    const { fake, change } = await purchase({ failWrite: (table, action) => (table === "posts" && action === "update" ? TIMEOUT : null) });
    const res = await change();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: ITEM, title: "Montre" });
    expect(res.json().imageUrl).not.toBe(OLD_URL);
    expect(fake.table("posts")[0]!.media_url).toBe(OLD_URL);
    expect(fake.removed).toEqual([]);
    expect(fake.files.has(`vault-media/${OLD_PATH}`)).toBe(true);
  });
});

/** Une lecture de cette table, avec ces colonnes seulement, dépasse le délai. */
const failing = (table: string, columns: string, isOn: () => boolean = () => true) => (name: string, asked: string) => (name === table && asked === columns && isOn() ? TIMEOUT : null);
const AUTHOR_COLUMNS = "id, username, display_name, avatar_url";

describe("une lecture en échec n'est plus prise pour « rien » (serveur-3)", () => {
  const POST = "20000000-0000-4000-8000-000000000002";
  const COMMENT = "30000000-0000-4000-8000-000000000003";
  const get = (target: FastifyInstance, url: string) => target.inject({ method: "GET", url });

  function bobsPost(): Row {
    return { id: POST, user_id: BOB, type: "lifestyle", vault_item_id: null, wishlist_item_id: null, caption: "Mon look", media_kind: "photo", media_url: "https://images.example.test/look.jpg", media_thumb_url: null, media_removed_at: null, privacy: "public", hidden_at: null, created_at: AT };
  }

  async function social(options: FakeDbOptions = {}) {
    const { app, fake } = await world([postsRoutes, commentsRoutes, blocksRoutes, usersRoutes], options);
    fake.table("follows").push({ follower_id: ALICE, followee_id: BOB, created_at: AT });
    fake.table("posts").push(bobsPost());
    fake.table("comments").push({ id: COMMENT, post_id: POST, user_id: BOB, parent_id: null, body: "Bonjour", hidden_at: null, created_at: AT });
    return { app, fake };
  }

  it("fil : abonnements illisibles, une erreur ; jamais un fil réduit à ses propres publications", async () => {
    const usual = await get((await social()).app, "/api/feed");
    expect(usual.json().posts.map((post: { id: string }) => post.id)).toEqual([POST]);
    expect(usual.json().posts[0].author.displayName).toBe("Bob");
    await app?.close();

    const res = await get((await social({ failRead: failing("follows", "followee_id") })).app, "/api/feed");
    expect(res.statusCode).toBe(500);
    expect(res.json().posts).toBeUndefined();
  });

  it.each(["/api/feed", `/api/posts/${POST}`, `/api/users/${BOB}/posts`])("%s : auteurs illisibles, une erreur ; jamais un auteur sans nom", async (url) => {
    expect((await get((await social()).app, url)).statusCode).toBe(200);
    await app?.close();
    expect((await get((await social({ failRead: failing("profiles", AUTHOR_COLUMNS) })).app, url)).statusCode).toBe(500);
  });

  it("fil : une lecture secondaire en échec (pièces taguées) ne fait pas disparaître la page", async () => {
    const res = await get((await social({ failRead: (table) => (table === "post_tagged_pieces" ? TIMEOUT : null) })).app, "/api/feed");
    expect(res.statusCode).toBe(200);
    expect(res.json().posts.map((post: { id: string }) => post.id)).toEqual([POST]);
  });

  it.each([`/api/posts/${POST}/comments`, `/api/posts/${POST}/comments?v=2`])("%s : auteurs illisibles, une erreur", async (url) => {
    const usual = await get((await social()).app, url);
    expect(usual.json().comments[0].author.displayName).toBe("Bob");
    await app?.close();
    expect((await get((await social({ failRead: failing("profiles", AUTHOR_COLUMNS) })).app, url)).statusCode).toBe(500);
  });

  it("commentaire ENREGISTRÉ, auteur illisible ensuite : la réponse reste un succès (sinon il serait écrit deux fois)", async () => {
    const { app, fake } = await social({ failRead: failing("profiles", AUTHOR_COLUMNS) });
    const res = await app.inject({ method: "POST", url: `/api/posts/${POST}/comments`, payload: { body: "Superbe" } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ body: "Superbe", canDelete: true });
    expect(fake.table("comments")).toHaveLength(2);
  });

  it("comptes bloqués : profils illisibles, une erreur ; jamais une liste vide", async () => {
    const blocked = async (options: FakeDbOptions = {}) => {
      const { app, fake } = await world([blocksRoutes], options);
      fake.table("blocks").push({ blocker_id: ALICE, blocked_id: BOB, created_at: AT });
      return get(app, "/api/blocks");
    };
    expect((await blocked()).json().map((user: { id: string }) => user.id)).toEqual([BOB]);
    await app?.close();
    expect((await blocked({ failRead: failing("profiles", AUTHOR_COLUMNS) })).statusCode).toBe(500);
  });

  describe("publier et modifier une publication", () => {
    async function publish(options: FakeDbOptions, fields: Record<string, string> = {}) {
      const { app, fake } = await world([postsRoutes], options);
      const body = form({ type: "lifestyle", ...fields }, await jpeg());
      return { fake, res: await app.inject({ method: "POST", url: "/api/posts", headers: body.headers, payload: body.payload }) };
    }

    it("sans visibilité envoyée : celle du profil ; illisible, une erreur, rien n'est publié ni laissé dans le stockage", async () => {
      const usual = await publish({});
      expect(usual.res.statusCode).toBe(200);
      expect(usual.fake.table("posts")[0]!.privacy).toBe("private");
      await app?.close();

      const { fake, res } = await publish({ failRead: failing("profiles", "default_privacy") });
      expect(res.statusCode).toBe(500);
      expect(fake.table("posts")).toHaveLength(0);
      expect(fake.files.size).toBe(0);
    });

    it("visibilité envoyée par l'app : le réglage du profil n'est pas lu, la panne ne gêne pas", async () => {
      const { fake, res } = await publish({ failRead: failing("profiles", "default_privacy") }, { privacy: "public" });
      expect(res.statusCode).toBe(200);
      expect(fake.table("posts")[0]!.privacy).toBe("public");
    });

    it("publication ENREGISTRÉE, auteur illisible ensuite : la réponse reste un succès", async () => {
      const { fake, res } = await publish({ failRead: failing("profiles", AUTHOR_COLUMNS) }, { privacy: "public" });
      expect(res.statusCode).toBe(200);
      expect(fake.table("posts")).toHaveLength(1);
    });

    it("visibilité MODIFIÉE, auteur illisible ensuite : la réponse reste un succès", async () => {
      const { app, fake } = await world([postsRoutes], { failRead: failing("profiles", AUTHOR_COLUMNS) });
      fake.table("posts").push({ ...bobsPost(), user_id: ALICE });
      const res = await app.inject({ method: "PATCH", url: `/api/posts/${POST}`, payload: { privacy: "private" } });
      expect(res.statusCode).toBe(200);
      expect(res.json().privacy).toBe("private");
      expect(fake.table("posts")[0]!.privacy).toBe("private");
    });
  });

  it("envie supprimée : publication illisible, une erreur et rien n'est supprimé (sinon la copie de l'image resterait en ligne)", async () => {
    const WISH = "40000000-0000-4000-8000-000000000004";
    const COPY = `${ALICE}/envie.jpg`;
    const remove = async (options: FakeDbOptions = {}) => {
      const { app, fake } = await world([wishlistRoutes], options);
      fake.table("wishlist_items").push({ id: WISH, user_id: ALICE, title: "Veste", image_url: "https://images.example.test/veste.jpg", product_match_id: null, created_at: AT });
      fake.table("posts").push({ ...bobsPost(), user_id: ALICE, type: "wish", wishlist_item_id: WISH, media_url: `${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${COPY}` });
      fake.files.set(`post-media/${COPY}`, Buffer.from("copie"));
      return { fake, res: await app.inject({ method: "DELETE", url: `/api/wishlist/${WISH}` }) };
    };
    const usual = await remove();
    expect(usual.res.statusCode).toBe(204);
    expect(usual.fake.table("wishlist_items")).toHaveLength(0);
    expect(usual.fake.files.size).toBe(0);
    await app?.close();

    const { fake, res } = await remove({ failRead: failing("posts", "media_url, media_thumb_url") });
    expect(res.statusCode).toBe(500);
    expect(fake.table("wishlist_items")).toHaveLength(1);
    expect(fake.files.size).toBe(1);
  });

  describe("introuvable (404) seulement si la ligne n'existe pas", () => {
    const SEARCH = "50000000-0000-4000-8000-000000000005";
    const MATCH = "60000000-0000-4000-8000-000000000006";

    it("GET /api/me", async () => {
      expect((await get((await world([meRoutes])).app, "/api/me")).json()).toMatchObject({ id: ALICE, username: "alice" });
      await app?.close();

      const gone = await world([meRoutes]);
      gone.fake.table("profiles").splice(0);
      const missing = await get(gone.app, "/api/me");
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ error: "profile_not_found", message: "Profil introuvable." });
      await app?.close();

      const down = await get((await world([meRoutes], { failRead: failing("profiles", "*") })).app, "/api/me");
      expect(down.statusCode).toBe(500);
      expect(down.json().error).toBe("internal_error");
    });

    it("GET /api/searches/:id", async () => {
      const missing = await get((await world([searchesRoutes])).app, `/api/searches/${SEARCH}`);
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ error: "search_not_found", message: "Recherche introuvable." });
      await app?.close();

      const down = await get((await world([searchesRoutes], { failRead: failing("product_searches", "*") })).app, `/api/searches/${SEARCH}`);
      expect(down.statusCode).toBe(500);
      expect(down.json().error).toBe("internal_error");
    });

    it("clic vers la boutique : propriétaire de la recherche illisible, une erreur ; jamais « Produit introuvable »", async () => {
      const click = async (options: FakeDbOptions = {}) => {
        const { app, fake } = await world([productMatchesRoutes], options);
        fake.table("product_searches").push({ id: SEARCH, user_id: ALICE });
        fake.table("product_matches").push({ id: MATCH, search_id: SEARCH });
        fake.table("affiliate_links").push({ id: "70000000-0000-4000-8000-000000000007", product_match_id: MATCH, affiliate_url: "https://boutique.example.test/veste" });
        return app.inject({ method: "POST", url: `/api/product-matches/${MATCH}/click`, payload: {} });
      };
      expect((await click()).statusCode).toBe(200);
      await app?.close();
      expect((await click({ failRead: failing("product_searches", "id") })).statusCode).toBe(500);
    });
  });
});

describe("supprimer son compte : les copies des pièces reçues, chez qui les a envoyées (serveur-7)", () => {
  const RECEIVED = 7;
  const path = (i: number) => `post-media/${BOB}/recue-${i}.jpg`;
  const url = (i: number) => `${STORAGE_ORIGIN}/storage/v1/object/public/${path(i)}`;

  async function removeAccount(options: FakeDbOptions = {}) {
    const { app, fake } = await world([accountRoutes], options);
    for (let i = 0; i < RECEIVED; i += 1) {
      fake.table("piece_sends").push({ id: `80000000-0000-4000-8000-00000000000${i}`, sender_id: BOB, recipient_id: ALICE, title: "Veste", image_url: url(i), image_thumb_url: url(i), created_at: AT });
      fake.files.set(path(i), Buffer.from("copie"));
    }
    // Une pièce envoyée à quelqu'un d'autre : sa copie reste.
    fake.table("piece_sends").push({ id: "80000000-0000-4000-8000-000000000099", sender_id: ALICE, recipient_id: BOB, title: "Sac", image_url: url(99), image_thumb_url: url(99), created_at: AT });
    fake.files.set(path(99), Buffer.from("copie"));
    return { fake, res: await app.inject({ method: "DELETE", url: "/api/me", payload: { confirmation: "SUPPRIMER" } }) };
  }

  it.each([undefined, 2])("toutes effacées, même quand la base coupe ses listes (« Max rows » : %s)", async (maxRows) => {
    const { fake, res } = await removeAccount(maxRows === undefined ? {} : { maxRows });
    expect(res.statusCode).toBe(204);
    expect([...fake.files.keys()]).toEqual([path(99)]);
    expect(fake.deletedUsers).toEqual([ALICE]);
  });

  it("lecture impossible : la même réponse qu'avant, rien n'est effacé, le compte reste", async () => {
    const { fake, res } = await removeAccount({ failRead: (table) => (table === "piece_sends" ? TIMEOUT : null) });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "internal_error", message: "La suppression a échoué." });
    expect(fake.files.size).toBe(RECEIVED + 1);
    expect(fake.deletedUsers).toEqual([]);
  });
});
