import type { FastifyInstance, FastifyRequest } from "fastify";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALERT_LOG_MESSAGE, resetAlertsForTests } from "../src/lib/alerts.js";
import { localizeMessage } from "../src/lib/messages.js";
import { resetModerationFiles } from "../src/lib/moderationFiles.js";
import { cleanReference, newReference, REMOVAL_CONTACT_DAYS, watchRemovals } from "../src/lib/removals.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import removalsRoutes from "../src/routes/removals.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Demandes de retrait d'une image, sans compte (avis de l'avocat américain, 30 décembre 2026 ; migration 0073) : numéro de
// suivi, 48 heures, alerte immédiate, copies identiques au retrait. Le retrait lui-même (removal_take_down) est prouvé sur une
// vraie base : supabase/verifications/0073-essai.sql. Noms et adresses inventés.
const ADMIN = "0a000000-0000-4000-8000-000000000001";
const MEMBER = "0a000000-0000-4000-8000-000000000002";
const POST = "0c000000-0000-4000-8000-000000000001";
const HOUR = 60 * 60_000;
const ASKED = { kind: "intimate", location: "Publication du compte exemple", name: "Prénom Nom", email: "personne@exemple.fr", statement: true };

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let alerts: Record<string, unknown>[];
let who: string | null;

async function start(options: FakeDbOptions = {}): Promise<FastifyInstance> {
  fake = fakeSupabase(options);
  fake.table("admins").push({ user_id: ADMIN });
  alerts = [];
  who = null;
  app = Fastify();
  vi.spyOn(app.log, "warn").mockImplementation(((fields: Record<string, unknown>, message: string) => {
    if (message === ALERT_LOG_MESSAGE) alerts.push(fields);
  }) as never);
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply) => {
    if (who === null) return reply.code(401).send({ error: "unauthorized", message: "Connexion requise." }) as never;
    request.user = { id: who, email: null };
  });
  await app.register(rateLimitPlugin);
  await app.register(moderationPlugin);
  await app.register(removalsRoutes);
  return app;
}
const ask = (payload: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  app!.inject({ method: "POST", url: "/api/removal-requests", headers, payload: { ...ASKED, ...payload } });
const follow = (reference: string) => app!.inject({ method: "GET", url: `/api/removal-requests/${encodeURIComponent(reference)}` });
const list = () => app!.inject({ method: "GET", url: "/api/admin/removals" });
const decide = (id: string, payload: Record<string, unknown>) => app!.inject({ method: "POST", url: `/api/admin/removals/${id}/decision`, payload });
const request = (row: Row = {}): Row => {
  const full: Row = {
    id: crypto.randomUUID(), reference: newReference(), kind: "intimate", location: "Là", work: null, contact_name: "Prénom Nom", contact_email: "personne@exemple.fr", language: "fr",
    created_at: new Date().toISOString(), due_at: new Date(Date.now() + 48 * HOUR).toISOString(), state: "open", handled_at: null, handled_by: null, answer: null, taken_down: 0, erased_at: null, ...row,
  };
  fake.table("removal_requests").push(full);
  return full;
};

beforeEach(() => {
  resetAlertsForTests();
});
afterEach(async () => {
  await app?.close();
  app = null;
  await resetModerationFiles();
  vi.restoreAllMocks();
});

describe("le numéro de suivi", () => {
  it("tiré au hasard, sans lettre qui se confond, et relu quelle que soit la façon de le taper", () => {
    const made = new Set(Array.from({ length: 500 }, newReference));
    expect(made.size).toBe(500);
    for (const one of made) expect(one).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect([" abcd 2345-efgh ", "ABCD2345EFGH", "ABCD-2345-EFGH"].map(cleanReference)).toEqual(Array(3).fill("ABCD-2345-EFGH"));
    expect(["", "ABCD-2345", "ABCD-2345-EFG0", "ABCD-2345-EFGH-J", "x".repeat(5000)].map(cleanReference)).toEqual(Array(5).fill(null));
  });
});

describe("envoyer une demande", () => {
  it("sans compte : un numéro, 48 heures, et le fondateur prévenu tout de suite, sans dire qui ni où", async () => {
    await start();
    const sent = await ask({}, { "accept-language": "en-US", "x-app-region": "US" });
    expect(sent.statusCode).toBe(201);
    const { reference, dueAt } = sent.json();
    expect(Date.parse(dueAt) - Date.now()).toBeGreaterThan(47.9 * HOUR);
    expect(Object.keys(sent.json())).toEqual(["reference", "dueAt"]);
    const [row] = fake.table("removal_requests");
    expect(row).toMatchObject({ reference, kind: "intimate", location: ASKED.location, contact_name: "Prénom Nom", contact_email: "personne@exemple.fr", work: null, language: "en" });
    expect(alerts).toEqual([{ alerte: "retrait_demande", motif: "intimate" }]);
    // Deux demandes : deux alertes, deux numéros.
    expect((await ask({ kind: "pictured" })).json().reference).not.toBe(reference);
    expect(alerts[1]).toEqual({ alerte: "retrait_demande", motif: "pictured" });
  });

  it("droit d'auteur : l'œuvre d'origine est obligatoire ; ailleurs, elle n'est jamais gardée", async () => {
    await start();
    expect((await ask({ kind: "copyright" })).statusCode).toBe(400);
    expect((await ask({ kind: "copyright", work: "Ma photo, publiée le 3 mai" })).statusCode).toBe(201);
    expect((await ask({ work: "sans rapport" })).statusCode).toBe(201);
    expect(fake.table("removal_requests").map((row) => row.work)).toEqual(["Ma photo, publiée le 3 mai", null]);
  });

  it("incomplète : 400 avec une phrase claire, rien d'enregistré, aucune alerte", async () => {
    await start();
    for (const wrong of [{ statement: false }, { name: "  " }, { email: "pas une adresse" }, { location: "" }, { location: "x".repeat(2001) }, { kind: "autre" }]) {
      const refused = await ask(wrong);
      expect(refused.statusCode, JSON.stringify(wrong)).toBe(400);
      expect(refused.json().message).toBe("Votre demande est incomplète. Vérifiez chaque champ.");
    }
    expect(fake.table("removal_requests")).toEqual([]);
    expect(alerts).toEqual([]);
  });

  it("sans la migration 0073 : le formulaire dit qu'il n'est pas ouvert (503), et où écrire, en français et en anglais", async () => {
    await start({ missing: ["removal_requests"] });
    for (const answer of [await ask(), await follow("ABCD-2345-EFGH")]) {
      expect([answer.statusCode, answer.json().error]).toEqual([503, "removal_unavailable"]);
      expect(answer.json().message).toContain("à l'adresse de nos mentions légales");
      expect(localizeMessage(answer.json().message, 503, "en")).toBe("This form isn't available right now. Please write to the address in our legal notice.");
    }
    expect(alerts).toEqual([]);
  });

  it("base en panne : 500, jamais un numéro qui n'existe pas", async () => {
    await start({ failWrite: () => ({ code: "57014", message: "trop lent" }) });
    expect((await ask()).statusCode).toBe(500);
    expect(alerts).toEqual([]);
  });

  it("contre les abus : 60 par heure pour tout le service, et la phrase donne un autre chemin", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      await start();
      for (let sent = 0; sent < 60; sent += 1) expect((await ask()).statusCode).toBe(201);
      const refused = await ask();
      expect([refused.statusCode, refused.json().error]).toEqual([429, "removal_limit"]);
      expect(refused.json().message).toContain("écrivez-nous");
      expect(localizeMessage(refused.json().message, 429, "en")).toContain("write to the address");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("suivre sa demande", () => {
  it("l'état et les dates, la réponse s'il y en a une ; jamais ce qui a été écrit", async () => {
    await start();
    const row = request({ state: "refused", handled_at: "2026-12-31T10:00:00+00:00", answer: "Cette image n'est pas chez nous." });
    const found = await follow(String(row.reference).toLowerCase().replaceAll("-", " "));
    expect(found.statusCode).toBe(200);
    expect(found.headers["cache-control"]).toBe("no-store");
    expect(found.json()).toEqual({
      reference: row.reference, state: "refused", createdAt: row.created_at, dueAt: row.due_at, handledAt: "2026-12-31T10:00:00+00:00", answer: "Cette image n'est pas chez nous.",
    });
    for (const unknown of ["ABCD-2345-EFGH", "n'importe quoi"]) expect((await follow(unknown)).statusCode).toBe(404);
  });
});

describe("répondre (administrateurs seulement)", () => {
  it("personne d'autre : 401 sans compte, 404 pour un membre", async () => {
    await start();
    const { id } = request();
    expect([(await list()).statusCode, (await decide(String(id), { decision: "done" })).statusCode]).toEqual([401, 401]);
    who = MEMBER;
    expect([(await list()).statusCode, (await decide(String(id), { decision: "done" })).statusCode]).toEqual([404, 404]);
    expect(fake.table("removal_requests")[0]!.state).toBe("open");
  });

  it("la liste : la plus urgente d'abord, avec les heures qui restent, puis les closes", async () => {
    await start();
    who = ADMIN;
    request({ location: "large", due_at: new Date(Date.now() + 40.5 * HOUR).toISOString() });
    request({ location: "close", state: "removed", handled_at: new Date().toISOString(), taken_down: 3 });
    request({ location: "en retard", due_at: new Date(Date.now() - 1.5 * HOUR).toISOString() });
    const { items } = (await list()).json();
    expect(items.map((item: { location: string; hoursLeft: number | null }) => [item.location, item.hoursLeft])).toEqual([["en retard", -2], ["large", 40], ["close", null]]);
    expect(items[0]).toMatchObject({ name: "Prénom Nom", email: "personne@exemple.fr", kind: "intimate", state: "open" });
  });

  it("retirer : la base masque l'image et ses copies identiques, et la réponse dit si un fichier est encore public", async () => {
    let pending = false;
    const calls: Record<string, unknown>[] = [];
    await start({
      rpc: async (fn, args) => {
        if (fn !== "removal_take_down") return { data: 0, error: null };
        calls.push(args);
        if (args.p_target_id !== POST) return { data: [{ outcome: "target_not_found", contents: 0, files: 0 }], error: null };
        Object.assign(fake.table("removal_requests").find((row) => row.id === args.p_request_id)!, { state: "removed", taken_down: 4 });
        if (pending) fake.table("moderation_files").push({ id: crypto.randomUUID(), state: "pending" });
        return { data: [{ outcome: "ok", contents: 4, files: 6 }], error: null };
      },
    });
    who = ADMIN;
    const { id } = request();
    expect((await decide(String(id), { decision: "remove", targetType: "post", targetId: MEMBER })).statusCode).toBe(404);
    const done = await decide(String(id), { decision: "remove", targetType: "post", targetId: POST });
    expect([done.statusCode, done.json()]).toEqual([200, { state: "removed", takenDown: 4, filesPending: false }]);
    expect(calls[1]).toEqual({ p_admin_id: ADMIN, p_request_id: id, p_target_type: "post", p_target_id: POST, p_days: 30 });
    // Un autre contenu, sur la même demande ; le stockage n'a pas encore suivi.
    pending = true;
    expect((await decide(String(id), { decision: "remove", targetType: "post", targetId: POST })).json().filesPending).toBe(true);
  });

  it("déjà parti, ou refusé avec une raison : une seule réponse par demande", async () => {
    await start();
    who = ADMIN;
    const first = String(request().id);
    const second = String(request().id);
    expect((await decide(first, { decision: "done" })).json()).toEqual({ state: "removed", takenDown: 0, filesPending: false });
    expect((await decide(second, { decision: "refuse" })).statusCode).toBe(400);
    expect((await decide(second, { decision: "refuse", answer: "Cette image n'est pas chez nous." })).json().state).toBe("refused");
    expect(fake.table("removal_requests")[1]).toMatchObject({ state: "refused", answer: "Cette image n'est pas chez nous.", handled_by: ADMIN });
    expect((await decide(second, { decision: "done" })).json().error).toBe("already_handled");
    expect((await decide(MEMBER, { decision: "done" })).statusCode).toBe(404);
    expect((await decide("abc", { decision: "done" })).statusCode).toBe(400);
  });
});

describe("le délai de 48 heures", () => {
  it("rappelé à 24 h, à 6 h, puis une fois passé : une alerte chacun, jamais pour une demande close", async () => {
    await start();
    const due = Date.now() + 48 * HOUR;
    request({ due_at: new Date(due).toISOString() });
    request({ due_at: new Date(due).toISOString(), state: "removed", handled_at: new Date().toISOString() });
    const steps = [];
    for (const left of [30, 23, 22, 5, 1, -1, -20]) {
      alerts.length = 0;
      await watchRemovals(app!, due - left * HOUR);
      steps.push(alerts.map((alert) => alert.etape));
    }
    expect(steps).toEqual([[], ["24h"], [], ["6h"], [], ["depasse"], []]);
  });

  it("un an après la réponse : le nom, l'adresse et la description s'effacent ; le numéro et la décision restent", async () => {
    await start();
    const now = Date.now();
    const days = (count: number) => new Date(now - count * 24 * HOUR).toISOString();
    request({ state: "removed", handled_at: days(REMOVAL_CONTACT_DAYS + 1), taken_down: 2 });
    request({ state: "refused", handled_at: days(REMOVAL_CONTACT_DAYS - 1) });
    request({ due_at: days(500) });
    await watchRemovals(app!, now);
    const [old, recent, open] = fake.table("removal_requests");
    expect(old).toMatchObject({ location: null, work: null, contact_name: null, contact_email: null, state: "removed", taken_down: 2 });
    expect(old!.erased_at).not.toBeNull();
    for (const kept of [recent, open]) expect(kept).toMatchObject({ contact_email: "personne@exemple.fr", erased_at: null });
  });

  it("sans 0073, ou base en panne : rien ne casse", async () => {
    await start({ missing: ["removal_requests"] });
    await expect(watchRemovals(app!)).resolves.toBeUndefined();
    await app!.close();
    await start({ failRead: () => ({ code: "57014", message: "trop lent" }) });
    await expect(watchRemovals(app!)).resolves.toBeUndefined();
    expect(alerts).toEqual([]);
  });
});
