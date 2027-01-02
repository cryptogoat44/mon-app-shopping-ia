import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Cacher une photo dès le premier signalement « inapproprié » (30 décembre
// 2026, migration 0069) : ÉTEINT par défaut, la décision est au fondateur.
// Sans base ni réseau. Les garde-fous (compte d'un jour, deux par jour, 1 000
// membres, déjà jugée) sont dans la base : supabase/verifications/0069-essai.sql.

const switches = vi.hoisted(() => ({ on: false }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key === "MODERATION_HIDE_FIRST_REPORT" ? switches.on : Reflect.get(target, key)) }) };
});

import { FIRST_REPORT_DAILY_MAX, FIRST_REPORT_MEMBER_MAX, resetAutoHideProbe } from "../src/lib/autoHide.js";
import { resetModerationFiles } from "../src/lib/moderationFiles.js";
import reportsRoutes from "../src/routes/reports.js";
import { assertEditableVariable } from "../scripts/lib/render-guard.js";
import { fakeSupabase } from "./fakeSupabase.js";

const REPORTER = "99999999-9999-4999-8999-999999999999";
const POST = "11111111-1111-4111-8111-111111111111";
const AUTHOR = "22222222-2222-4222-8222-222222222222";
const source = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

let app: FastifyInstance;
let calls: { fn: string; args: Record<string, unknown> }[];
let lines: string[];
/** Ce que la base répond à chaque fonction ; absente : la fonction n'existe pas. */
let answers: Record<string, string | "panne">;

beforeEach(async () => {
  switches.on = false;
  calls = [];
  lines = [];
  answers = { moderation_first_report_hide: "ok", moderation_auto_hide: "below_threshold" };
  resetAutoHideProbe();
  await resetModerationFiles();
  const fake = fakeSupabase({
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const outcome = answers[fn];
      if (outcome === undefined) return { data: null, error: { code: "PGRST202", message: "absente" } };
      if (outcome === "panne") return { data: null, error: { code: "57014", message: "trop lent" } };
      return { data: [{ outcome, action_id: null }], error: null };
    },
  });
  fake.table("posts").push({ id: POST, user_id: AUTHOR, type: "lifestyle", privacy: "public", hidden_at: null, created_at: "2026-11-01T12:00:00Z" });
  app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } } });
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: REPORTER } as never;
  });
  app.decorate("rateLimit", () => async () => {});
  app.decorate("supabaseAdmin", fake.db as never);
  await app.register(reportsRoutes);
  await app.ready();
});
afterEach(async () => app.close());

const report = (reason = "inappropriate") => app.inject({ method: "POST", url: "/api/reports", payload: { targetType: "post", targetId: POST, reason } });
const asked = () => calls.map((call) => call.fn).filter((fn) => fn.endsWith("_hide"));
const hidden = () => lines.some((line) => line.includes("Photo masquée automatiquement au premier signalement"));

describe("éteint (par défaut)", () => {
  it("la règle des trois personnes seule, comme avant : la nouvelle fonction n'est jamais appelée", async () => {
    expect((await report()).statusCode).toBe(204);
    expect(asked()).toEqual(["moderation_auto_hide"]);
  });

  it("seule la valeur exacte « true » l'allume, à la main dans Render ; SETUP.md l'explique", () => {
    expect(source("src/env.ts")).toMatch(/MODERATION_HIDE_FIRST_REPORT: z\s+\.string\(\)\s+\.optional\(\)\s+\.transform\(\(value\) => value === "true"\)/);
    expect(source("../../SETUP.md")).toMatch(/^\| `MODERATION_HIDE_FIRST_REPORT` \| non \(`false`\) \|/m);
    for (const service of ["spotto-api", "site"] as const) expect(() => assertEditableVariable(service, "MODERATION_HIDE_FIRST_REPORT", "true")).toThrow(/refusée/);
  });
});

describe("allumé", () => {
  beforeEach(() => {
    switches.on = true;
  });

  it("une photo signalée « inapproprié » : cachée tout de suite, avec les limites annoncées", async () => {
    expect((await report()).statusCode).toBe(204);
    expect(asked()).toEqual(["moderation_first_report_hide"]);
    expect(calls[0]!.args).toEqual({ p_target_id: POST, p_reporter_id: REPORTER, p_daily_max: 2, p_member_max: 1000 });
    expect([FIRST_REPORT_DAILY_MAX, FIRST_REPORT_MEMBER_MAX]).toEqual([2, 1000]);
    expect(hidden()).toBe(true);
    // Rien au journal sur la personne qui signale.
    expect(lines.filter((line) => line.includes("masquée")).join("")).not.toContain(REPORTER);
  });

  it("un autre motif : trois personnes, comme avant", async () => {
    await report("spam");
    expect(asked()).toEqual(["moderation_auto_hide"]);
  });

  it("un garde-fou de la base refuse : la règle des trois personnes s'applique encore", async () => {
    for (const outcome of ["daily_limit", "too_many_members", "already_judged", "not_eligible"]) {
      calls = [];
      answers.moderation_first_report_hide = outcome;
      expect((await report()).statusCode, outcome).toBe(204);
      expect(asked(), outcome).toEqual(["moderation_first_report_hide", "moderation_auto_hide"]);
    }
    expect(hidden()).toBe(false);
  });

  it("sans la migration 0069, ou base en panne : le signalement passe, trois personnes comme avant", async () => {
    answers.moderation_first_report_hide = "panne";
    expect((await report()).statusCode).toBe(204);
    expect(asked()).toEqual(["moderation_first_report_hide", "moderation_auto_hide"]);
    delete answers.moderation_first_report_hide;
    calls = [];
    expect((await report()).statusCode).toBe(204);
    expect((await report()).statusCode).toBe(204);
    // Absente : demandée une fois, puis plus pendant 5 minutes.
    expect(asked()).toEqual(["moderation_first_report_hide", "moderation_auto_hide", "moderation_auto_hide"]);
  });
});
