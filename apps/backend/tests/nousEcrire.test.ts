import type { FastifyInstance, FastifyRequest } from "fastify";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

// « Nous écrire », côté membre (étape 2 du site d'administration, migration 0078).
// Les limites et les états sont dans la base : supabase/verifications/0078-essai.sql.
const { settings, sent } = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, sent: [] as unknown[][] }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});
vi.mock("../src/lib/push.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/push.js")>()),
  pushAvailable: async () => true,
  sendPush: async (...args: unknown[]) => void sent.push(args.slice(2)),
}));

import { BRAND } from "../src/lib/brand.js";
import { localizeMessage } from "../src/lib/messages.js";
import { announceReplies, cleanWritten, resetSupport, startSupport, supportTick } from "../src/lib/support.js";
import supportRoutes from "../src/routes/support.js";
import { fakeSupabase, type FakeDbOptions } from "./fakeSupabase.js";

const MEMBER = "0a000000-0000-4000-8000-000000000001";
const OTHER = "0a000000-0000-4000-8000-000000000002";
const THREAD = "0b000000-0000-4000-8000-000000000001";
const DETAILS = { version: "1.0.3 (17)", device: "iPhone 13, iOS 26.2", screen: "spotter > spot/result", errorCode: "503 search_paused", errorAt: "2026-12-30T14:21:00.000Z" };
const ASKED = { topic: "problem", body: "La recherche tourne et rien ne vient.", details: DETAILS };

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let who: string | null;
let rpcs: { fn: string; args: Record<string, unknown> }[];
let answers: Record<string, unknown>;

async function start({ open = true, ...options }: FakeDbOptions & { open?: boolean } = {}) {
  resetSupport();
  Object.assign(settings, { SUPPORT_FORM_ENABLED: open, ADMIN_SITE_ENABLED: true });
  rpcs = [];
  sent.length = 0;
  answers = { support_write: [{ outcome: "ok", thread_id: THREAD, retry_at: null }], support_list: [], support_departures: [], support_purge: 0 };
  fake = fakeSupabase({
    rpc: async (fn, args) => {
      rpcs.push({ fn, args });
      return { data: answers[fn] ?? null, error: null };
    },
    ...options,
  });
  who = MEMBER;
  app = Fastify();
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply) => {
    if (who === null) return reply.code(401).send({ error: "unauthorized", message: "Connexion requise." }) as never;
    request.user = { id: who, email: null };
  });
  await app.register(supportRoutes);
  return app;
}
const write = (payload: unknown = ASKED, headers: Record<string, string> = {}) => app!.inject({ method: "POST", url: "/api/support", headers, payload: payload as object });
const follow = (body: string) => app!.inject({ method: "POST", url: `/api/support/${THREAD}/messages`, payload: { body } });
const read = (url = "/api/support") => app!.inject({ method: "GET", url });

afterEach(async () => {
  resetSupport();
  await app?.close();
  app = null;
});

describe("Écrire", () => {
  it("part avec ce qui est joint, le texte nettoyé, dans la langue du membre", async () => {
    await start();
    const response = await write({ ...ASKED, body: "  Rien ne\u202Evient,\r\n\n\n\nmême après 👩‍👧.\u0000 " }, { "accept-language": "en" });
    expect([response.statusCode, response.json()]).toEqual([201, { id: THREAD }]);
    expect(rpcs).toEqual([{ fn: "support_write", args: { p_user: MEMBER, p_thread: null, p_topic: "problem", p_language: "en", p_body: "Rien nevient,\n\nmême après 👩‍👧.", p_details: DETAILS } }]);
    expect((await follow("Merci !")).statusCode).toBe(201);
    expect(rpcs[1]!.args).toMatchObject({ p_thread: THREAD, p_topic: null, p_body: "Merci !", p_details: {} });
  });

  it("un détail inattendu est oublié, jamais gardé, et n'empêche pas d'écrire", async () => {
    await start();
    const details = { version: "version <script>", device: "x".repeat(61), screen: "spotter?q=robe rouge", errorCode: "Je m'appelle Prénom", errorAt: "hier" };
    expect((await write({ ...ASKED, details })).statusCode).toBe(201);
    expect(rpcs[0]!.args.p_details).toEqual({ version: null, device: null, screen: null, errorCode: null, errorAt: null });
    for (const value of [undefined, null, "texte", { recherche: "robe rouge" }]) {
      expect((await write({ ...ASKED, details: value })).statusCode).toBe(201);
      expect(JSON.stringify(rpcs.at(-1)!.args.p_details)).not.toContain("robe");
    }
  });

  it("refuse un texte trop court ou trop long, un sujet inconnu", async () => {
    await start();
    for (const payload of [{ ...ASKED, body: "Bonjour" }, { ...ASKED, body: ` ${"\u200B".repeat(20)} ` }, { ...ASKED, body: "a".repeat(2_001) }, { ...ASKED, topic: "autre" }, {}]) {
      expect(await write(payload).then((r) => [r.statusCode, r.json().message])).toEqual([400, "Écrivez entre 10 et 2 000 caractères."]);
    }
    expect(rpcs).toEqual([]);
  });

  it("une minute, cinq par jour, messages coupés, conversation d'un autre : la phrase de chacun, traduite", async () => {
    await start();
    const cases = [
      ["minute", 429, "Votre message précédent vient de partir. Réessayez dans une minute."],
      ["day", 429, "Vous avez envoyé cinq messages en un jour. Réessayez demain."],
      ["muted", 429, "Vous ne pouvez pas nous écrire ici pour le moment. Une demande sur vos données passe toujours."],
      ["not_found", 404, "Cette conversation n'existe pas."],
    ] as const;
    for (const [outcome, status, message] of cases) {
      answers.support_write = [{ outcome, thread_id: null, retry_at: "2026-12-31T10:00:00+00:00" }];
      const response = await write();
      expect([response.statusCode, response.json().message]).toEqual([status, message]);
      expect(localizeMessage(message, status, "en")).not.toBe(localizeMessage("inconnu", status, "en"));
    }
  });

  it("formulaire éteint, site d'administration éteint, ou migration absente : fermé, rien n'est écrit", async () => {
    for (const options of [{ open: false }, { missing: ["support_mutes"] }]) {
      await start(options);
      expect(await write().then((r) => [r.statusCode, r.json().error])).toEqual([503, "support_unavailable"]);
      await app!.close();
    }
    await start();
    settings.ADMIN_SITE_ENABLED = false;
    expect((await write()).statusCode).toBe(503);
    expect(rpcs).toEqual([]);
  });

  it("une base muette : 500, sans rien dire du texte au journal", async () => {
    await start({ rpc: async () => ({ data: null, error: { code: "57014", message: "délai" } }) });
    const log = vi.spyOn(app!.log, "error");
    expect((await write()).statusCode).toBe(500);
    expect(JSON.stringify(log.mock.calls)).not.toContain("recherche tourne");
  });

  it("sans connexion : 401 partout", async () => {
    await start();
    who = null;
    expect([(await read()).statusCode, (await read(`/api/support/${THREAD}`)).statusCode, (await write()).statusCode, (await follow("Bonjour")).statusCode]).toEqual([401, 401, 401, 401]);
  });
});

describe("Lire", () => {
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  function fill() {
    fake.table("support_threads").push({ id: THREAD, user_id: MEMBER, topic: "problem", state: "answered" });
    fake.table("support_messages").push(
      { id: "0c000000-0000-4000-8000-000000000001", thread_id: THREAD, from_team: false, body: "Rien ne vient.", at: at(-60), read_at: null },
      { id: "0c000000-0000-4000-8000-000000000002", thread_id: THREAD, from_team: true, body: "Tout est revenu.", at: at(-1), read_at: null },
      { id: "0c000000-0000-4000-8000-000000000003", thread_id: THREAD, from_team: true, body: "Encore annulable.", at: at(1), read_at: null }
    );
  }

  it("ses conversations, même formulaire éteint", async () => {
    await start({ open: false });
    answers.support_list = [{ id: THREAD, topic: "problem", state: "closed", last_at: at(-1), excerpt: "Tout est revenu.", last_from_team: true, unread: true }];
    expect((await read()).json()).toEqual({ open: false, threads: [{ id: THREAD, topic: "problem", closed: true, lastAt: expect.any(String), excerpt: "Tout est revenu.", lastFromTeam: true, unread: true }] });
    expect(rpcs).toEqual([{ fn: "support_list", args: { p_state: null, p_user: MEMBER, p_limit: 50 } }]);
    await app!.close();
    await start({ missing: ["support_mutes"] });
    expect((await read()).json()).toEqual({ open: false, threads: [] });
  });

  it("une réponse encore annulable n'existe pas pour lui ; les autres sont notées lues", async () => {
    await start();
    fill();
    const { messages, ...rest } = (await read(`/api/support/${THREAD}`)).json();
    expect(rest).toEqual({ id: THREAD, topic: "problem", closed: false });
    expect(messages.map((message: { body: string; fromTeam: boolean }) => [message.fromTeam, message.body])).toEqual([[false, "Rien ne vient."], [true, "Tout est revenu."]]);
    expect(fake.table("support_messages").map((row) => row.read_at !== null)).toEqual([false, true, false]);
  });

  it("la conversation d'un autre membre n'existe pas, et n'est pas notée lue", async () => {
    await start();
    fill();
    who = OTHER;
    expect((await read(`/api/support/${THREAD}`)).statusCode).toBe(404);
    expect(fake.table("support_messages").every((row) => row.read_at === null)).toBe(true);
  });
});

describe("Annoncer et effacer", () => {
  it("« vous a répondu », jamais le texte, dans la langue de la conversation ; l'app ouvre ses messages", async () => {
    await start();
    answers.support_departures = [{ user_id: MEMBER, language: "fr" }, { user_id: OTHER, language: "en" }];
    await announceReplies(app!);
    expect(sent).toEqual([
      [MEMBER, { kind: "support", body: `${BRAND} vous a répondu.`, data: { screen: "support" } }],
      [OTHER, { kind: "support", body: `${BRAND} replied to you.`, data: { screen: "support" } }],
    ]);
  });

  it("l'effacement passe toutes les 6 heures, même formulaire éteint ; une seule horloge", async () => {
    await start({ open: false });
    const now = Date.now();
    await supportTick(app!, now);
    await supportTick(app!, now + 60_000);
    await supportTick(app!, now + 6 * 60 * 60_000);
    expect(rpcs.filter(({ fn }) => fn === "support_purge")).toHaveLength(2);
    expect([startSupport(app!), startSupport(app!)]).toEqual([true, false]);
  });

  it("garde les emojis récents et composés, retire l'invisible", () => {
    expect(cleanWritten("👨‍👩‍👧 🫩 é\u200F\u2066x\u2069")).toBe("👨‍👩‍👧 🫩 éx");
  });
});
