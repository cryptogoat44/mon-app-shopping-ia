import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import vaultRoutes from "../src/routes/vault.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Ménage avant le build 16, SANS base ni réseau : une panne passagère de la
// base ne doit jamais passer pour une réponse normale (« rien trouvé »), ni
// laisser une image cassée ou une copie en ligne.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const AT = "2026-12-01T10:00:00.000000+00:00";

/** Délai dépassé : la base est là, elle n'a pas répondu à temps. */
const TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

function profile(id: string, username: string): Row {
  return { id, username, display_name: username[0]!.toUpperCase() + username.slice(1), avatar_url: null };
}

type Routes = (fastify: FastifyInstance) => Promise<void>;

/** Les vraies routes sur une fausse base en mémoire, toujours pour Alice. */
async function world(routes: Routes[], options: FakeDbOptions = {}) {
  const fake = fakeSupabase(options);
  fake.table("profiles").push(profile(ALICE, "alice"));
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
