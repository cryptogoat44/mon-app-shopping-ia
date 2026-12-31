import fp from "fastify-plugin";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase } from "./fakeSupabase.js";

// Un refus part toujours avec son message (31 décembre 2026,
// lib/answeredReplies.ts), SANS base : la VRAIE app (buildApp), avec ses étapes
// d'avant l'envoi (langue, images d'essais, adresses des photos), sur la fausse
// base. Les autres tests montent de petites apps sans ces étapes : ils ne
// voyaient pas que le bon code partait avec une réponse vide.

const ME = "a0000000-0000-4000-8000-000000000001";
const OTHER = "b0000000-0000-4000-8000-000000000002";
const CONVERSATION = "f0000000-0000-4000-8000-000000000001";
const UNKNOWN = "f0000000-0000-4000-8000-000000000009";

const world = vi.hoisted(() => ({ db: null as unknown, routes: [] as { method: string; url: string }[] }));
vi.mock("../src/plugins/supabase.js", () => ({
  default: fp(async (fastify: FastifyInstance) => {
    fastify.decorate("supabaseAdmin", world.db as FastifyInstance["supabaseAdmin"]);
    // Toutes les adresses de l'app, notées ici : ce module est branché avant elles.
    fastify.addHook("onRoute", (route) => {
      for (const method of [route.method].flat()) world.routes.push({ method, url: route.url });
    });
  }),
}));
vi.mock("../src/plugins/auth.js", async (original) => ({
  ...(await original<object>()),
  default: fp(async (fastify: FastifyInstance) => {
    fastify.decorateRequest("user", null);
    fastify.decorate("requireAuth", async (request: FastifyRequest) => {
      request.user = { id: ME, email: "membre@example.com" };
    });
  }),
}));

import { buildApp } from "../src/app.js";
import { waitForAnsweredReplies } from "../src/lib/answeredReplies.js";
import { resetMessagesProbe } from "../src/lib/messaging.js";

describe("la vraie app : un refus garde son message", () => {
  let app: FastifyInstance;
  let address: string;
  const logs: string[] = [];

  beforeAll(async () => {
    const fake = fakeSupabase();
    for (const [id, username] of [[ME, "moi"], [OTHER, "autre"]] as const) fake.table("profiles").push({ id, username, display_name: username, avatar_url: null, is_private: false, messages_from: "everyone" });
    // Une conversation ouverte, puis un blocage : introuvable pour ce membre.
    fake.table("conversations").push({ id: CONVERSATION, user_low: ME, user_high: OTHER, last_message_id: null, last_sender_id: null, last_message_at: "2026-11-02T00:00:00Z", created_at: "2026-11-01T00:00:00Z" });
    fake.table("conversation_participants").push({ conversation_id: CONVERSATION, user_id: ME, other_user_id: OTHER, invitation: "none", invitation_at: null, unread: false, last_read_at: null, cleared_at: null, last_message_at: "2026-11-02T00:00:00Z", created_at: "2026-11-01T00:00:00Z" });
    fake.table("blocks").push({ blocker_id: OTHER, blocked_id: ME });
    world.db = fake.db;
    resetMessagesProbe();
    app = await buildApp({ logger: { level: "error", stream: { write: (line: string) => void logs.push(line) } } });
    // De vraies demandes HTTP : c'est l'app iPhone qui perdait le message.
    address = await app.listen({ port: 0, host: "127.0.0.1" });
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => void logs.splice(0));

  it.each([
    ["curseur invalide", "/api/feed?cursor=abc", 400],
    ["identifiant invalide", "/api/posts/pas-un-id", 400],
    ["conversation inconnue", `/api/conversations/${UNKNOWN}`, 404],
    ["conversation avec un compte en blocage", `/api/conversations/${CONVERSATION}`, 404],
  ])("%s : le code, le nom de l'erreur et son message ; rien de noté comme une panne", async (_name, url, status) => {
    const response = await fetch(address + url);
    expect(response.status).toBe(status);
    const body = JSON.parse(await response.text()) as { error: string; message: string };
    expect(body.error).toMatch(/^[a-z_]+$/);
    expect(body.message.length).toBeGreaterThan(5);
    expect(logs).toEqual([]);
  });

  it("le même message en anglais pour une app en anglais", async () => {
    const [french, english] = await Promise.all(["fr", "en"].map(async (language) => (await fetch(`${address}/api/conversations/${UNKNOWN}`, { headers: { "accept-language": language } })).json())) as { error: string; message: string }[];
    expect(english!.error).toBe(french!.error);
    expect(english!.message).not.toBe(french!.message);
  });

  it("toutes les adresses qui portent un identifiant : un identifiant absurde n'est jamais refusé sans explication", async () => {
    const targets = world.routes.filter((route) => route.url.startsWith("/api/") && route.url.includes(":") && !["HEAD", "OPTIONS"].includes(route.method));
    expect(targets.length).toBeGreaterThan(60);
    const silent: string[] = [];
    for (const { method, url } of targets) {
      const response = await app.inject({ method: method as "GET", url: url.replace(/:[a-zA-Z]+/g, "pas-un-id"), ...(method === "GET" ? {} : { payload: {} }) });
      if (response.statusCode >= 400 && !/^\{"(error|message)":"/.test(response.body)) silent.push(`${method} ${url} : ${response.statusCode} « ${response.body.slice(0, 80)} »`);
    }
    expect(silent).toEqual([]);
    expect(logs.filter((line) => line.includes("ERR_HTTP_HEADERS_SENT"))).toEqual([]);
  });
});

describe("waitForAnsweredReplies", () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  /** Une petite app où chaque réponse passe par une étape lente, comme la signature des photos. */
  async function slowApp(add: (target: FastifyInstance) => void): Promise<FastifyInstance> {
    app = Fastify({ logger: false });
    waitForAnsweredReplies(app);
    app.addHook("preSerialization", async (_request, _reply, payload) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return payload;
    });
    add(app);
    await app.ready();
    return app;
  }

  it("une réponse envoyée puis « return; » : entière, même après une étape lente", async () => {
    const target = await slowApp((fastify) => {
      fastify.get("/refus", async (_request, reply) => {
        void reply.code(404).send({ error: "introuvable", message: "Introuvable." });
        return;
      });
    });
    const response = await target.inject("/refus");
    expect([response.statusCode, response.json()]).toEqual([404, { error: "introuvable", message: "Introuvable." }]);
  });

  it("le reste ne change pas : valeur rendue, `reply` rendu, route non asynchrone, erreur levée, et une route qui n'a rien répondu ne reste pas en attente", async () => {
    const target = await slowApp((fastify) => {
      fastify.get("/valeur", async () => ({ ok: true }));
      fastify.get("/reply", async (_request, reply) => reply.code(201).send({ ok: true }));
      fastify.get("/plus-tard", (_request, reply) => void setTimeout(() => void reply.send({ ok: true }), 10));
      fastify.get("/erreur", async () => {
        throw new Error("panne inventée");
      });
      fastify.get("/rien", async () => undefined);
      fastify.delete("/efface", async (_request, reply) => void reply.code(204).send());
    });
    const answers = await Promise.all((["/valeur", "/reply", "/plus-tard", "/erreur", "/rien"] as const).map((url) => target.inject(url)));
    expect(answers.map((answer) => answer.statusCode)).toEqual([200, 201, 200, 500, 200]);
    expect(answers.slice(0, 3).map((answer) => answer.json())).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(answers[4]!.body).toBe("");
    expect((await target.inject({ method: "DELETE", url: "/efface" })).statusCode).toBe(204);
  });
});
