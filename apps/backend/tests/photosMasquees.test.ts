import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODERATION_ACTION_TYPES, type ModerationPage, type Profile, type UserProfile, type VaultItem } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import moderationRoutes from "../src/routes/moderation.js";
import meRoutes from "../src/routes/me.js";
import usersRoutes from "../src/routes/users.js";
import vaultRoutes from "../src/routes/vault.js";
import { resetAlertsForTests as resetAlerts } from "../src/lib/alerts.js";
import { QUARANTINE_BUCKET, REMOVED_IMAGE_DAYS, emptyQuarantine, moderationFilesSchemaState, resetModerationFiles, settleAfterDecision, settleModerationFiles } from "../src/lib/moderationFiles.js";
import { resetPostExtrasProbe } from "../src/lib/postExtras.js";
import { resetProfileModerationProbe } from "../src/lib/profileModeration.js";
import { STORAGE_ORIGIN, fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";
import { keepFiles, moderationFilesRpc } from "./fakeModerationFiles.js";

// La « quarantaine » (30 décembre 2026, migration 0069) : une photo masquée par
// la modération quitte son adresse publique et y revient si on la rétablit ;
// une image retirée est gardée 30 jours, puis effacée. Sans base ni réseau : les
// vraies routes, sur une fausse base et un faux stockage. Le vrai SQL est essayé
// par supabase/verifications/0069-essai.sql. Le vrai stockage de Supabase, lui,
// reste à essayer sur spotto-dev-2.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const ADMIN = "ad000000-0000-4000-8000-000000000006";
const LOOK = "10000000-0000-4000-8000-000000000001";
const ENVIE = "20000000-0000-4000-8000-000000000002";
const ACHAT = "30000000-0000-4000-8000-000000000003";
const SAC = "40000000-0000-4000-8000-000000000004";

const publicUrl = (key: string) => `${STORAGE_ORIGIN}/storage/v1/object/public/${key}`;
const file = (bucket: string, name: string) => `${bucket}/${ALICE}/${name}`;
/** Où un fichier d'Alice est rangé. */
const kept = (key: string) => `${QUARANTINE_BUCKET}/${ALICE}/${key.split("/")[0]}__${key.split("/")[2]}`;
const signed = (key: string, seconds: number) => `${STORAGE_ORIGIN}/storage/v1/object/sign/${kept(key)}?token=essai-${seconds}`;

const PHOTOS = [file("post-media", "look.jpg"), file("post-media", "look-mini.jpg"), file("post-media", "look2.jpg"), file("post-media", "look2-mini.jpg")] as const;
const COPIES = [file("post-media", "envie.jpg"), file("post-media", "envie-mini.jpg")] as const;
const AVATAR = file("avatars", "avatar-1.jpg");
const VAULT = file("vault-media", "sac.jpg");
const ALL = [...PHOTOS, ...COPIES, AVATAR, VAULT];

type Fake = ReturnType<typeof fakeSupabase>;
type Result = { data: unknown; error: { code?: string; message: string } | null };

/** Les décisions (0034, 0049 et 0069), imitées : ce qu'elles changent, sans leurs refus. */
function decisionsRpc(fake: Fake, fn: string, args: Record<string, unknown>): Result | undefined {
  const ok = (actionId: string): Result => ({ data: [{ outcome: "ok", action_id: actionId }], error: null });
  const target = (type: unknown): Row | undefined => fake.table(type === "post" ? "posts" : type === "piece" ? "piece_sends" : "profiles").find((row) => row.id === args.p_target_id);
  const ownerOf = (type: unknown, row: Row) => (type === "user" ? row.id : (row.user_id ?? row.sender_id));
  const note = (action: string, type: string, id: unknown, owner: unknown, undoes: unknown = null) => {
    const actionId = randomUUID();
    fake.table("moderation_actions").push({ id: actionId, admin_id: ADMIN, action, target_type: type, target_id: id, target_user_id: owner, reason: null, note: null, undoes_action_id: undoes, automatic: false, created_at: new Date().toISOString() });
    return actionId;
  };
  if (fn === "moderation_apply") {
    const row = target(args.p_target_type)!;
    const owner = ownerOf(args.p_target_type, row);
    const actionId = note(String(args.p_action), String(args.p_target_type), row.id, owner);
    if (args.p_action === "hide") row.hidden_at = new Date().toISOString();
    if (args.p_action === "suspend") fake.table("suspensions").push({ user_id: owner, moderation_action_id: actionId, created_at: new Date().toISOString() });
    return ok(actionId);
  }
  if (fn === "moderation_undo") {
    const action = fake.table("moderation_actions").find((row) => row.id === args.p_action_id)!;
    if (action.action === "hide") fake.table("posts").find((row) => row.id === action.target_id)!.hidden_at = null;
    else fake.tables.set("suspensions", fake.table("suspensions").filter((row) => row.moderation_action_id !== action.id));
    return ok(note(action.action === "hide" ? "restore" : "unsuspend", String(action.target_type), action.target_id, action.target_user_id, action.id));
  }
  if (fn === "moderation_remove_image_kept") {
    const row = target(args.p_target_type)!;
    const actionId = note("remove_image", String(args.p_target_type), row.id, ownerOf(args.p_target_type, row));
    keepFiles(fake, row.user_id, [row.media_url, row.media_thumb_url], actionId, Number(args.p_days));
    Object.assign(row, { media_url: null, media_thumb_url: null, media_removed_at: new Date().toISOString() });
    return ok(actionId);
  }
  if (fn === "moderation_remove_profile_part_kept") {
    const row = fake.table("profiles").find((profile) => profile.id === args.p_user_id)!;
    const actionId = note("remove_avatar", "user", row.id, row.id);
    keepFiles(fake, row.id, [row.avatar_url], actionId, Number(args.p_days));
    row.avatar_url = null;
    return ok(actionId);
  }
  // La sonde de 0037 : sans administrateur, elle refuse avant toute écriture.
  if (fn === "moderation_remove_profile_part") return { data: [{ outcome: "not_admin", action_id: null }], error: null };
  if (fn === "moderation_queue") {
    const rows = [...new Map(fake.table("reports").map((report) => [report.target_id, report])).values()];
    return { data: rows.map((report) => ({ target_type: report.target_type, target_id: report.target_id, report_count: 1, reasons: { inappropriate: 1 }, notes: [], first_at: report.created_at, last_at: report.created_at })), error: null };
  }
  return undefined;
}

interface World {
  fake: Fake;
  app: FastifyInstance;
  calls: string[];
  lines: string[];
  /** L'heure de la fausse base, que les tests avancent. */
  clock: { now: number };
}

let current: FastifyInstance | null = null;

async function world({ without0069 = false, mute = false, ...options }: FakeDbOptions & { without0069?: boolean; mute?: boolean } = {}): Promise<World> {
  const calls: string[] = [];
  const lines: string[] = [];
  const clock = { now: Date.now() };
  let fake: Fake | null = null;
  fake = fakeSupabase({
    rpc: async (fn, args) => {
      calls.push(fn);
      if (mute && fn === "moderation_files_version") return { data: null, error: { code: "57014", message: "trop lent" } };
      const files = without0069 ? undefined : moderationFilesRpc(fake!, fn, args, () => clock.now);
      return files ?? decisionsRpc(fake!, fn, args) ?? { data: null, error: { code: "PGRST202", message: "absente" } };
    },
    ...options,
  });
  const profile = (id: string, username: string, extra: Row = {}): Row => ({
    id, username, display_name: username, avatar_url: null, bio: null, locale: "fr", default_privacy: "public", piece_sends_from: "following", messages_from: "everyone",
    created_at: "2026-10-01T10:00:00Z", updated_at: "2026-10-01T10:00:00Z", ...extra,
  });
  fake.table("profiles").push(profile(ALICE, "alice", { avatar_url: publicUrl(AVATAR) }), profile(BOB, "bob"), profile(ADMIN, "admin"));
  fake.table("admins").push({ user_id: ADMIN });
  const post = (id: string, extra: Row): Row => ({ id, user_id: ALICE, type: "lifestyle", caption: null, privacy: "public", media_thumb_url: null, media_removed_at: null, hidden_at: null, created_at: "2026-12-01T10:00:00Z", ...extra });
  fake.table("posts").push(
    post(LOOK, { media_url: publicUrl(PHOTOS[0]), media_thumb_url: publicUrl(PHOTOS[1]) }),
    post(ENVIE, { type: "wish", media_url: publicUrl(COPIES[0]), media_thumb_url: publicUrl(COPIES[1]) }),
    post(ACHAT, { type: "purchase", vault_item_id: SAC, media_url: publicUrl(VAULT) })
  );
  fake.table("post_media").push({ id: randomUUID(), post_id: LOOK, user_id: ALICE, position: 2, media_url: publicUrl(PHOTOS[2]), media_thumb_url: publicUrl(PHOTOS[3]), created_at: "2026-12-01T10:00:00Z" });
  fake.table("vault_items").push({ id: SAC, user_id: ALICE, title: "Sac", image_url: publicUrl(VAULT), category: "bags", verified: false, product_match_id: null, created_at: "2026-12-01T10:00:00Z" });
  for (const [type, id] of [["post", LOOK], ["user", ALICE]] as const) fake.table("reports").push({ id: randomUUID(), reporter_id: BOB, target_type: type, target_id: id, reason: "inappropriate", note: null, handled_at: null, moderation_action_id: null, created_at: "2026-12-02T10:00:00Z" });
  for (const key of ALL) fake.files.set(key, Buffer.from(`octets de ${key}`));

  const app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } } });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: null };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  for (const routes of [moderationRoutes, meRoutes, usersRoutes, vaultRoutes]) await app.register(routes);
  await app.ready();
  current = app;
  return { fake, app, calls, lines, clock };
}

const get = (app: FastifyInstance, user: string, url: string) => app.inject({ method: "GET", url, headers: { "x-test-user": user } });
const post = (app: FastifyInstance, url: string, payload: object = {}) => app.inject({ method: "POST", url: `/api/admin/moderation/${url}`, headers: { "x-test-user": ADMIN }, payload });
const hide = (app: FastifyInstance, targetId: string) => post(app, "actions", { targetType: "post", targetId, action: "hide", reason: "inappropriate" });
const states = (fake: Fake) => fake.table("moderation_files").map((row) => row.state);

/** Le fichier est à un seul endroit (ou aux deux, au milieu d'une panne), avec tous ses octets : jamais perdu. */
function whereIs(fake: Fake, key: string): "public" | "rangé" | "les deux" {
  const bytes = `octets de ${key}`;
  const live = fake.files.get(key)?.toString() === bytes;
  const away = fake.files.get(kept(key))?.toString() === bytes;
  expect(live || away, `${key} : perdu`).toBe(true);
  return live && away ? "les deux" : live ? "public" : "rangé";
}

beforeEach(async () => {
  await resetModerationFiles();
  resetProfileModerationProbe();
  resetPostExtrasProbe();
  resetAlerts();
});
afterEach(async () => {
  await current?.close();
  current = null;
});

describe("masquer et rétablir une publication", () => {
  it("toutes ses photos quittent leur adresse publique ; rétablie, elles y reviennent, à la même adresse", async () => {
    const { fake, app } = await world();
    const hidden = await hide(app, LOOK);
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json()).toEqual({ actionId: expect.any(String) });
    for (const key of PHOTOS) expect(whereIs(fake, key), key).toBe("rangé");
    // Rien d'autre n'a bougé, et l'adresse écrite dans la publication est la même.
    for (const key of [...COPIES, AVATAR, VAULT]) expect(whereIs(fake, key), key).toBe("public");
    expect(fake.table("posts")[0]).toMatchObject({ media_url: publicUrl(PHOTOS[0]), media_thumb_url: publicUrl(PHOTOS[1]) });
    expect(states(fake)).toEqual(["held", "held", "held", "held"]);

    const undone = await post(app, `actions/${(hidden.json() as { actionId: string }).actionId}/undo`);
    expect(undone.json()).toEqual({ actionId: expect.any(String) });
    for (const key of ALL) expect(whereIs(fake, key), key).toBe("public");
    expect(states(fake)).toEqual([]);
  });

  it("l'administrateur voit toujours les photos : une adresse signée de dix minutes, la photo de profil aussi", async () => {
    const { app } = await world();
    const images = async () => {
      const page = (await get(app, ADMIN, "/api/admin/moderation")).json() as ModerationPage;
      const preview = page.items.find((item) => item.targetId === LOOK)!.preview;
      return preview.kind === "post" ? { imageUrl: preview.imageUrl, images: preview.images, avatarUrl: preview.author.avatarUrl } : null;
    };
    expect(await images()).toEqual({ imageUrl: publicUrl(PHOTOS[1]), images: [publicUrl(PHOTOS[1]), publicUrl(PHOTOS[3])], avatarUrl: publicUrl(AVATAR) });
    await hide(app, LOOK);
    await post(app, "actions", { targetType: "user", targetId: ALICE, action: "suspend", reason: "spam" });
    expect(await images()).toEqual({ imageUrl: signed(PHOTOS[1], 600), images: [signed(PHOTOS[1], 600), signed(PHOTOS[3], 600)], avatarUrl: signed(AVATAR, 600) });
  });

  it("le stockage ne signe pas : la file se lit quand même", async () => {
    const { app } = await world({ failStorage: (action) => action === "sign" });
    await hide(app, LOOK);
    const page = await get(app, ADMIN, "/api/admin/moderation");
    expect(page.statusCode).toBe(200);
    expect(JSON.stringify(page.json())).toContain(publicUrl(PHOTOS[1]));
  });

  it("ce qui était masqué avant la migration est rangé au premier passage", async () => {
    const { fake, app } = await world();
    fake.table("posts")[0]!.hidden_at = "2026-11-01T10:00:00Z";
    await settleModerationFiles(app);
    for (const key of PHOTOS) expect(whereIs(fake, key)).toBe("rangé");
  });

  it("la publication masquée supprimée par son auteur : ses photos rangées s'effacent", async () => {
    const { fake, app } = await world();
    await hide(app, LOOK);
    fake.tables.set("posts", fake.table("posts").filter((row) => row.id !== LOOK));
    fake.tables.set("post_media", []);
    await settleModerationFiles(app);
    expect([...fake.files.keys()].filter((key) => key.includes("look"))).toEqual([]);
    expect(states(fake)).toEqual([]);
  });
});

describe("une panne du stockage", () => {
  // Chaque étape d'un déplacement, en panne : la décision est prise, la réponse
  // le dit, aucun fichier n'est perdu ; la panne finie, tout se termine seul.
  const steps: [string, NonNullable<FakeDbOptions["failStorage"]>][] = [
    ["le dossier est illisible", (action) => action === "list"],
    ["la photo ne se lit pas", (action, key) => action === "download" && key.startsWith("post-media/")],
    ["l'espace privé refuse la copie", (action) => action === "upload"],
    ["la copie ne se relit pas", (action, key) => action === "download" && key.startsWith(QUARANTINE_BUCKET)],
    ["l'original ne s'efface pas", (action) => action === "remove"],
  ];
  for (const [name, failure] of steps) {
    it(`${name} : « pas encore rangée », rien n'est perdu, puis reprise`, async () => {
      let down = true;
      const { fake, app, clock } = await world({ failStorage: (action, key) => down && failure(action, key) });
      const hidden = await hide(app, LOOK);
      expect(hidden.json()).toEqual({ actionId: expect.any(String), filesPending: true });
      for (const key of PHOTOS) expect(whereIs(fake, key)).not.toBe("rangé");
      expect(new Set(states(fake))).toEqual(new Set(["pending"]));

      down = false;
      // Pas avant son tour ; puis tout se range.
      await settleModerationFiles(app);
      expect(new Set(states(fake))).toEqual(new Set(["pending"]));
      clock.now += 3 * 60_000;
      await settleModerationFiles(app);
      for (const key of PHOTOS) expect(whereIs(fake, key)).toBe("rangé");

      // Et au retour, la même panne : « pas encore revenue », sans rien perdre non plus.
      down = true;
      const undone = await post(app, `actions/${(hidden.json() as { actionId: string }).actionId}/undo`);
      const stuck = states(fake).length > 0;
      expect(undone.json()).toEqual({ actionId: expect.any(String), ...(stuck ? { filesPending: true } : {}) });
      for (const key of PHOTOS) whereIs(fake, key);
      down = false;
      clock.now += 3 * 60_000;
      await settleModerationFiles(app);
      for (const key of PHOTOS) expect(whereIs(fake, key)).toBe("public");
      expect(states(fake)).toEqual([]);
    });
  }

  it("une copie abîmée n'efface jamais l'original", async () => {
    const { fake, app } = await world();
    const from = fake.db.storage.from;
    fake.db.storage.from = (bucket: string) => {
      const files = from(bucket);
      return bucket === QUARANTINE_BUCKET ? { ...files, upload: async (path: string) => (fake.files.set(`${bucket}/${path}`, Buffer.from("coupé")), { error: null }) } : files;
    };
    expect((await hide(app, LOOK)).json()).toMatchObject({ filesPending: true });
    for (const key of PHOTOS) expect(whereIs(fake, key)).toBe("public");
  });

  it("un dossier de plus de 100 photos, et une recherche par nom qui ne joue pas : jamais « il n'y est plus »", async () => {
    const { fake, app } = await world();
    for (let index = 0; index < 150; index += 1) fake.files.set(file("post-media", `a-${String(index).padStart(3, "0")}.jpg`), Buffer.from("autre"));
    const from = fake.db.storage.from;
    fake.db.storage.from = (bucket: string) => {
      const files = from(bucket);
      return { ...files, list: async (folder?: string, options?: { limit?: number; offset?: number }) => files.list(folder, { limit: options?.limit, offset: options?.offset }) };
    };
    expect((await hide(app, LOOK)).json()).toMatchObject({ filesPending: true });
    expect(new Set(states(fake))).toEqual(new Set(["pending"]));
    for (const key of PHOTOS) expect(whereIs(fake, key)).toBe("public");
  });

  it("au 3e échec, le fondateur est prévenu, une fois, sans adresse ni compte", async () => {
    const { app, lines, clock } = await world({ failStorage: (action) => action === "upload" });
    await hide(app, LOOK);
    const alerts = () => lines.filter((line) => line.includes("fichier_masque"));
    expect(alerts()).toEqual([]);
    for (let round = 0; round < 4; round += 1) {
      clock.now += 61 * 60_000;
      await settleModerationFiles(app);
    }
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain("masquage");
    for (const line of lines.filter((entry) => entry.includes("Photos masquées") || entry.includes("fichier_masque"))) expect(line).not.toContain(ALICE);
  });

  it("trop lent : la réponse n'attend pas, et ne dit jamais « c'est fait »", async () => {
    const { fake, app } = await world();
    const from = fake.db.storage.from;
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    fake.db.storage.from = (bucket: string) => {
      const files = from(bucket);
      return { ...files, download: async (path: string) => (await slow, files.download(path)) };
    };
    fake.table("posts")[0]!.hidden_at = "2026-12-30T10:00:00Z";
    fake.table("moderation_actions").push({ id: LOOK, target_user_id: ALICE });
    expect(await settleAfterDecision(app, LOOK, 20)).toEqual({ filesPending: true });
    release();
    await vi.waitFor(() => expect(states(fake)).toEqual(["held", "held", "held", "held"]));
  });
});

describe("retirer une image", () => {
  it("elle ne s'efface plus tout de suite : gardée 30 jours dans l'espace privé, puis effacée", async () => {
    const { fake, app, calls, clock } = await world();
    const res = await post(app, "remove-image", { targetType: "post", targetId: ENVIE });
    expect(res.json()).toEqual({ actionId: expect.any(String) });
    expect(calls).toContain("moderation_remove_image_kept");
    expect(fake.table("posts")[1]).toMatchObject({ media_url: null, media_thumb_url: null });
    for (const key of COPIES) expect(whereIs(fake, key)).toBe("rangé");
    clock.now += (REMOVED_IMAGE_DAYS - 1) * 86_400_000;
    await settleModerationFiles(app);
    for (const key of COPIES) expect(whereIs(fake, key)).toBe("rangé");
    clock.now += 2 * 86_400_000;
    await settleModerationFiles(app);
    expect([...fake.files.keys()].filter((key) => key.includes("envie"))).toEqual([]);
    expect(states(fake)).toEqual([]);
  });

  it("le stockage refuse : la décision est prise, la réponse dit que le fichier est encore là", async () => {
    const { fake, app } = await world({ failStorage: (action) => action === "upload" });
    expect((await post(app, "remove-image", { targetType: "post", targetId: ENVIE })).json()).toEqual({ actionId: expect.any(String), filesPending: true });
    for (const key of COPIES) expect(whereIs(fake, key)).toBe("public");
    expect(states(fake)).toEqual(["pending", "pending"]);
  });

  it("la photo de profil : gardée aussi, et les vieux fichiers de son dossier effacés, mais seulement une fois la photo à l'abri", async () => {
    const old = file("avatars", "avatar.jpg");
    const ready = await world();
    ready.fake.files.set(old, Buffer.from("ancienne"));
    expect((await post(ready.app, "remove-profile-part", { userId: ALICE, part: "avatar", reason: "inappropriate" })).json()).toEqual({ actionId: expect.any(String) });
    expect(whereIs(ready.fake, AVATAR)).toBe("rangé");
    expect(ready.fake.files.has(old)).toBe(false);
    await ready.app.close();

    const down = await world({ failStorage: (action) => action === "upload" });
    down.fake.files.set(old, Buffer.from("ancienne"));
    expect((await post(down.app, "remove-profile-part", { userId: ALICE, part: "avatar", reason: "inappropriate" })).json()).toMatchObject({ filesPending: true });
    expect(whereIs(down.fake, AVATAR)).toBe("public");
    expect(down.fake.files.has(old)).toBe(true);
  });

  it("base qui ne répond pas à la sonde : rien n'est effacé ni décidé", async () => {
    const { fake, app, calls } = await world({ mute: true });
    expect(await moderationFilesSchemaState(app)).toBe("unknown");
    expect((await post(app, "remove-image", { targetType: "post", targetId: ENVIE })).statusCode).toBe(500);
    expect((await post(app, "remove-profile-part", { userId: ALICE, part: "avatar", reason: "spam" })).statusCode).toBe(500);
    for (const key of ALL) expect(whereIs(fake, key)).toBe("public");
    expect(calls.filter((fn) => fn.startsWith("moderation_remove_image"))).toEqual([]);
    expect(fake.table("moderation_actions")).toEqual([]);
  });
});

describe("les propres photos d'un membre", () => {
  it("compte suspendu : sa photo quitte son adresse, lui la voit encore, les autres non ; la suspension levée, elle revient", async () => {
    const { fake, app } = await world();
    const mine = async () => ((await get(app, ALICE, "/api/me")).json() as Profile).avatarUrl;
    const page = async (viewer: string) => ((await get(app, viewer, `/api/users/${ALICE}`)).json() as UserProfile).avatarUrl;
    expect(await mine()).toBe(publicUrl(AVATAR));
    const suspended = await post(app, "actions", { targetType: "user", targetId: ALICE, action: "suspend", reason: "spam" });
    expect(whereIs(fake, AVATAR)).toBe("rangé");
    expect(fake.table("profiles")[0]).toMatchObject({ avatar_url: publicUrl(AVATAR) });
    expect(await mine()).toBe(signed(AVATAR, 3600));
    expect(await page(ALICE)).toBe(signed(AVATAR, 3600));
    expect(await page(BOB)).toBeNull();
    await post(app, `actions/${(suspended.json() as { actionId: string }).actionId}/undo`);
    expect(await mine()).toBe(publicUrl(AVATAR));
    expect(await page(BOB)).toBe(publicUrl(AVATAR));
    expect(whereIs(fake, AVATAR)).toBe("public");
  });

  it("achat dont la publication est masquée : sa photo reste visible dans Mes achats, pour lui seul", async () => {
    const { fake, app } = await world();
    const pieces = async () => ((await get(app, ALICE, "/api/vault")).json() as { items: VaultItem[] }).items.map((item) => item.imageUrl);
    await hide(app, ACHAT);
    expect(whereIs(fake, VAULT)).toBe("rangé");
    expect(await pieces()).toEqual([signed(VAULT, 3600)]);
    expect(((await get(app, ALICE, `/api/vault/${SAC}`)).json() as VaultItem).imageUrl).toBe(signed(VAULT, 3600));
    // Publication supprimée : plus aucun contenu masqué ne la montre, elle revient.
    fake.tables.set("posts", fake.table("posts").filter((row) => row.id !== ACHAT));
    await settleModerationFiles(app);
    expect(whereIs(fake, VAULT)).toBe("public");
    expect(await pieces()).toEqual([publicUrl(VAULT)]);
  });

  it("images de boutiques seulement : la liste des achats ne demande rien de plus", async () => {
    const { fake, app, calls } = await world();
    fake.table("vault_items")[0]!.image_url = "https://boutique.exemple.invalid/sac.jpg";
    expect((await get(app, ALICE, "/api/vault")).statusCode).toBe(200);
    expect(calls).not.toContain("moderation_files_version");
  });
});

describe("compte supprimé", () => {
  it("son dossier privé est vidé, celui des autres reste", async () => {
    const { fake, app } = await world();
    await hide(app, LOOK);
    fake.files.set(`${QUARANTINE_BUCKET}/${BOB}/avatars__b.jpg`, Buffer.from("celle de Bob"));
    expect(await emptyQuarantine(app, ALICE)).toEqual([{ bucket: QUARANTINE_BUCKET, removed: 4, failed: 0, unreadable: false }]);
    expect([...fake.files.keys()].filter((key) => key.startsWith(QUARANTINE_BUCKET))).toEqual([`${QUARANTINE_BUCKET}/${BOB}/avatars__b.jpg`]);
  });

  /** La ligne disparaît pendant le déplacement : juste avant que le serveur dise « rangé ». */
  async function movedWhileRowGone(accountDeleted: boolean) {
    const { fake, app } = await world();
    fake.table("posts")[0]!.hidden_at = "2026-12-30T10:00:00Z";
    const rpc = fake.db.rpc;
    fake.db.rpc = async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "moderation_files_done") {
        fake.tables.set("moderation_files", []);
        if (accountDeleted) fake.tables.set("profiles", fake.table("profiles").filter((row) => row.id !== ALICE));
      }
      return rpc(fn, args);
    };
    await settleModerationFiles(app);
    return fake;
  }

  it("supprimé pendant un déplacement : plus aucune copie nulle part", async () => {
    const fake = await movedWhileRowGone(true);
    for (const key of PHOTOS) expect(fake.files.has(key) || fake.files.has(kept(key)), key).toBe(false);
  });

  it("mais une ligne finie par un autre passage n'efface rien", async () => {
    const fake = await movedWhileRowGone(false);
    for (const key of PHOTOS) whereIs(fake, key);
  });

  it("la route vide l'espace privé, avant la suppression du compte et juste après", () => {
    const route = readFileSync(join(__dirname, "../src/routes/account.ts"), "utf8").split('fastify.delete("/api/me"')[1]!;
    const [before, after] = route.split("auth.admin.deleteUser(userId)");
    expect(before).toContain("await emptyQuarantine(fastify, userId)");
    expect(after).toContain("await emptyQuarantine(fastify, userId)");
  });
});

describe("sans la migration 0069 : comme avant", () => {
  it("masquer ne touche aucun fichier ; suspendre change seulement l'adresse de la photo de profil", async () => {
    const { fake, app, calls } = await world({ without0069: true });
    expect((await hide(app, LOOK)).json()).toEqual({ actionId: expect.any(String) });
    for (const key of ALL) expect(whereIs(fake, key)).toBe("public");
    await post(app, "actions", { targetType: "user", targetId: ALICE, action: "suspend", reason: "spam" });
    expect(fake.files.has(AVATAR)).toBe(false);
    expect(fake.table("profiles")[0]!.avatar_url).toMatch(/avatars\/.+\/avatar-[0-9a-f-]{36}\.jpg$/);
    expect(((await get(app, ALICE, "/api/me")).json() as Profile).avatarUrl).toBe(fake.table("profiles")[0]!.avatar_url);
    expect(calls.filter((fn) => fn.startsWith("moderation_files_") && fn !== "moderation_files_version")).toEqual([]);
    // Une seule sonde, relue au bout de 5 minutes seulement.
    expect(calls.filter((fn) => fn === "moderation_files_version")).toHaveLength(1);
    expect(await emptyQuarantine(app, ALICE)).toEqual([]);
  });
});

describe("la migration 0069", () => {
  const read = (path: string) => readFileSync(join(__dirname, "../supabase", path), "utf8");
  const sql = read("migrations/0069_quarantaine.sql");

  it("l'espace est privé, la table fermée, chaque fonction réservée au serveur", () => {
    expect(sql).toContain("values ('quarantaine', 'quarantaine', false)");
    expect(sql).toContain("on conflict (id) do update set public = false");
    expect(sql).toContain("alter table moderation_files enable row level security;");
    const functions = [...sql.matchAll(/create or replace function (\w+)\(/g)].map((match) => match[1]!);
    expect(functions.length).toBeGreaterThanOrEqual(9);
    for (const name of functions) {
      expect(sql, name).toMatch(new RegExp(`revoke all on function ${name}\\([^)]*\\) from public, anon, authenticated;`));
      expect(sql, name).toMatch(new RegExp(`grant execute on function ${name}\\([^)]*\\) to service_role;`));
      expect(sql, `retour en arrière de ${name}`).toMatch(new RegExp(`--   drop function if exists ${name}\\(`));
    }
    expect(sql).not.toMatch(/create policy/i);
    expect(sql.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it("sa vérification ne fait que lire, son essai annule tout, et le registre la porte deux fois", () => {
    expect(read("verifications/0069-verification.sql")).not.toMatch(/^\s*(insert|update|delete|drop|create|alter)\b/im);
    expect(read("verifications/0069-essai.sql").trimEnd().endsWith("rollback;")).toBe(true);
    expect(read("REGISTRE-MIGRATIONS.md").match(/^\| 0069 \|/gm)).toHaveLength(2);
  });

  it("aucune décision nouvelle : « retirer » reste dans la liste des décisions connues", () => {
    expect(MODERATION_ACTION_TYPES).toEqual(expect.arrayContaining(["remove_image", "remove_avatar"]));
  });
});
