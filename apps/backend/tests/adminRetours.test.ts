import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// « Retours », étape 2 du site d'administration (migration 0078) : lire et
// répondre. Comme tests/adminPorte.test.ts, tout passe par la vraie application ;
// seul le réseau est imité. Les fonctions de la base elles-mêmes sont prouvées
// par supabase/verifications/0078-essai.sql et tests/adminVraieBase.test.ts.
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { REFUSAL, resetLockAlert } from "../src/lib/admin/codes.js";
import { ADMIN_API_PREFIX } from "../src/lib/admin/config.js";
import { resetGateKeys } from "../src/lib/admin/gate.js";
import { forgetLive } from "../src/lib/admin/identity.js";
import { eveningLines, morningLines, waitingView } from "../src/lib/admin/numbers.js";
import { hasAddress } from "../src/lib/admin/retours.js";
import { resetStop } from "../src/lib/admin/stop.js";
import type { AdminNumbers } from "../src/lib/admin/store.js";
import { resetSupport } from "../src/lib/support.js";
import { ADMIN_SETTINGS, FakeAdminBackend, makePass, MEMBER_ID, ORIGIN, PASSWORD } from "./fakeAdminBackend.js";

const NOW = Date.parse("2027-01-14T07:12:00Z");
const HOUR = 3_600_000;
const SECRET = "La recherche tourne et rien ne vient, depuis hier.";

let backend: FakeAdminBackend;
let app: FastifyInstance;
let pass: string;
let logs = "";

async function call(path: string, body: unknown, session?: string) {
  const response = await app.inject({
    method: "POST",
    url: `${ADMIN_API_PREFIX}${path}`,
    headers: { "content-type": "application/json", origin: ORIGIN, "x-admin-gate": pass, "user-agent": "iPhone Safari/604", ...(session ? { "x-admin-session": session } : {}) },
    payload: JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.json() as Record<string, any> };
}
async function open(code = "111111"): Promise<string> {
  backend.code = code;
  const { status, body } = await call("/session/ouvrir", { password: PASSWORD, code });
  expect(status).toBe(200);
  return body.token as string;
}
const lines = () => backend.journal.filter((line) => line.kind === "g").map((line) => [line.action, line.outcome, line.reason, line.new_value, line.code_asked, line.target]);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const key of Object.keys(settings)) delete settings[key];
  Object.assign(settings, ADMIN_SETTINGS, { SUPPORT_FORM_ENABLED: true });
  backend = new FakeAdminBackend();
  backend.install();
  resetGateKeys();
  resetLockAlert();
  resetStop();
  resetSupport();
  forgetLive();
  REFUSAL.minimumMs = 0;
  logs = "";
  app = await buildApp({ logger: { level: "trace", stream: { write: (line: string) => void (logs += line) } } });
  pass = makePass();
});
afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  // Ni un message, ni une réponse, ni un pseudo : ni au journal du serveur, ni à celui du site, ni dans une alerte.
  const kept = JSON.stringify([logs, backend.journal, backend.emails, backend.pushes]);
  for (const text of [SECRET, "Tout est revenu", "membre_essai"]) expect(kept).not.toContain(text);
});

describe("Lire", () => {
  it("la liste, puis une conversation : l'ouvrir s'inscrit au journal, avec le membre visé rangé à part", async () => {
    const number = backend.memberWrote("problem", SECRET, NOW - 35 * HOUR, { app_version: "1.0.3 (17)", device: "iPhone 13, iOS 26.2", screen: "spotter", error_code: "503 search_paused", error_at: "2027-01-12T20:00:00+00:00" });
    backend.memberWrote("data", "Je voudrais tout ce que vous avez sur moi.", NOW - 10 * 24 * HOUR);
    const session = await open();
    const { body } = await call("/retours", { state: "waiting" }, session);
    expect(body).toMatchObject({ waiting: 2, more: false });
    expect(body.items[0]).toMatchObject({ number, topic: "problem", username: "membre_essai", excerpt: SECRET, dueAt: null });
    expect(body.items[1].dueAt).not.toBeNull();
    expect(lines()).toEqual([]);

    const opened = await call("/retours/ouvrir", { number }, session);
    expect(opened.body).toMatchObject({
      number,
      topic: "problem",
      state: "waiting",
      username: "membre_essai",
      mutedUntil: null,
      decision: null,
      attached: { version: "1.0.3 (17)", device: "iPhone 13, iOS 26.2", screen: "spotter", errorCode: "503 search_paused" },
      messages: [{ fromTeam: false, body: SECRET, read: false }],
    });
    // Depuis l'étape 3 (1er janvier 2027), la conversation mène à la fiche : son numéro arrive avec elle, jamais avec la liste.
    expect(opened.body.member).toBe(MEMBER_ID);
    expect(JSON.stringify(body)).not.toContain(MEMBER_ID);
    expect(lines()).toEqual([["conversation_ouverte", "done", null, `conversation_${number}`, false, MEMBER_ID]]);
    expect(JSON.stringify((await call("/journal", {}, session)).body)).not.toContain(MEMBER_ID);
  });

  it("une contestation montre la dernière décision prise sur ce compte", async () => {
    backend.support!.decisions.push({ target_user_id: MEMBER_ID, action: "suspend", target_type: "user", reason: "spam", created_at: "2027-01-13T09:00:00+00:00" });
    const number = backend.memberWrote("decision", "Je vends mes propres sacs, ce n'est pas du spam.");
    expect((await call("/retours/ouvrir", { number }, await open())).body.decision).toEqual({ action: "suspend", target: "user", reason: "spam", at: "2027-01-13T09:00:00+00:00" });
  });

  it("conversation inconnue : 404, rien au journal ; sans la migration : « pas encore en service », jamais une boîte vide", async () => {
    const session = await open();
    expect(await call("/retours/ouvrir", { number: 99 }, session)).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect(lines()).toEqual([]);
    backend.support = null;
    expect(await call("/retours", { state: "waiting" }, session)).toMatchObject({ status: 503, body: { error: "not_ready" } });
    backend.support = { threads: [], messages: [], mutes: [], decisions: [] };
    backend.databaseDown = true;
    expect(await call("/retours", { state: "waiting" }, session)).toMatchObject({ status: 503, body: { error: "unverifiable" } });
  });

  it("session en lecture seule (aucune alerte confirmée) : ni pseudo, ni texte, ni conversation, ni réponse", async () => {
    const number = backend.memberWrote("problem", SECRET);
    Object.assign(backend, { resend: "down", push: "down" });
    const session = await open();
    expect((await call("/retours", { state: "waiting" }, session)).body.items[0]).toMatchObject({ number, username: null, excerpt: null });
    for (const [path, body] of [["/retours/ouvrir", { number }], ["/retours/repondre", { number, text: "Bonjour" }]] as const) expect(await call(path, body, session)).toMatchObject({ status: 403, body: { error: "read_only" } });
    expect(backend.support!.messages).toHaveLength(1);
  });

  it("sans session, aucune de ces adresses ne répond", async () => {
    const number = backend.memberWrote("problem", SECRET);
    for (const [path, body] of Object.entries({ "/retours": { state: "waiting" }, "/retours/ouvrir": { number }, "/retours/repondre": { number, text: "x" }, "/retours/annuler": { number, id: MEMBER_ID }, "/retours/terminer": { number, closed: true }, "/retours/sourdine": { number, muted: true } })) {
      expect(await call(path, body), path).toMatchObject({ status: 401, body: { error: "session" } });
    }
  });
});

describe("Répondre", () => {
  it("part dans dix secondes ; une seule à la fois ; s'annule avant, plus après", async () => {
    const number = backend.memberWrote("problem", SECRET, NOW - HOUR);
    const session = await open();
    const sent = await call("/retours/repondre", { number, text: "  Tout est revenu.\u202E\r\n " }, session);
    expect(sent.status).toBe(200);
    expect(Date.parse(sent.body.leavesAt) - Date.parse(sent.body.now)).toBe(10_000);
    expect(backend.support!.messages.at(-1)).toMatchObject({ from_team: true, body: "Tout est revenu." });
    expect(await call("/retours/repondre", { number, text: "Encore" }, session)).toMatchObject({ status: 409, body: { error: "pending" } });
    expect((await call("/retours/annuler", { number, id: sent.body.id }, session)).body).toEqual({ cancelled: true });
    expect((await call("/retours", { state: "waiting" }, session)).body.waiting).toBe(1);

    const again = await call("/retours/repondre", { number, text: "Tout est revenu, vraiment." }, session);
    vi.setSystemTime(NOW + 11_000);
    expect(await call("/retours/annuler", { number, id: again.body.id }, session)).toMatchObject({ status: 409, body: { error: "already_left" } });
    expect((await call("/retours", { state: "answered" }, session)).body).toMatchObject({ waiting: 0, items: [{ number, fromTeam: true }] });
    expect(lines().map((line) => [line[0], line[1]])).toEqual([
      ["reponse_envoyee", "done"],
      ["reponse_envoyee", "done"],
      ["reponse_envoyee", "failed"],
      ["reponse_annulee", "done"],
      ["reponse_envoyee", "done"],
      ["reponse_annulee", "done"],
      ["reponse_annulee", "failed"],
    ]);
  });

  it("une adresse, un e-mail ou un numéro : un code frais, et sa propre limite de dix par heure", async () => {
    const number = backend.memberWrote("problem", SECRET);
    const session = await open();
    const text = "Écrivez à aide@exemple.invalid";
    expect(await call("/retours/repondre", { number, text }, session)).toMatchObject({ status: 403, body: { error: "code_needed" } });
    expect(backend.support!.messages).toHaveLength(1);
    // Le code de la connexion ne compte pas deux fois.
    expect(await call("/retours/repondre", { number, text, code: "111111" }, session)).toMatchObject({ status: 403, body: { error: "code_used" } });
    backend.code = "222222";
    expect((await call("/retours/repondre", { number, text, code: "222222" }, session)).status).toBe(200);
    expect(lines().at(-1)).toEqual(["reponse_envoyee", "done", null, `conversation_${number}`, true, MEMBER_ID]);
    // Le code vaut dix minutes : sept autres passent, puis la limite.
    const statuses: number[] = [];
    for (let i = 0; i < 9; i += 1) statuses.push((await call("/retours/repondre", { number: backend.memberWrote("problem", "Bonjour, un souci."), text }, session)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 200, 429, 429]);
  });

  it("sans adresse : cinq par heure sans code, un code dès la sixième", async () => {
    const session = await open();
    const reply = (code?: string) => call("/retours/repondre", { number: backend.memberWrote("problem", "Bonjour, un souci."), text: "Bonjour, c'est réparé.", ...(code ? { code } : {}) }, session);
    for (let i = 0; i < 5; i += 1) expect((await reply()).status).toBe(200);
    expect(await reply()).toMatchObject({ status: 403, body: { error: "code_needed" } });
    backend.code = "333333";
    expect((await reply("333333")).status).toBe(200);
    expect((await reply()).status).toBe(200);
  });

  it("2 000 caractères accentués passent ; un de plus, ou rien d'écrit, non", async () => {
    const number = backend.memberWrote("idea", "Une petite idée pour vous.");
    const session = await open();
    expect((await call("/retours/repondre", { number, text: "’".repeat(2_000) }, session)).status).toBe(200);
    for (const text of ["a".repeat(2_001), " \n\u200B "]) expect(await call("/retours/repondre", { number, text }, session)).toMatchObject({ status: 400, body: { error: "invalid" } });
  });

  it("reconnaît une adresse déguisée, et laisse passer une phrase ordinaire", () => {
    for (const text of ["voir exemple.com", "www.exemple", "HTTPS://x", "a@b", "exemple point com", "ｅｘｅｍｐｌｅ．ｃｏｍ", "06 12 34 56 78", "+33 (0)6.12.34.56.78", "boutique.paris"]) expect(hasAddress(text), text).toBe(true);
    for (const text of ["Bonjour, la recherche s'est arrêtée hier de 14 h 05 à 15 h 10.", "Version 1.0.3, build 17", "C'est réparé. Merci !", "Un prix de 1 299,00 €"]) expect(hasAddress(text), text).toBe(false);
  });
});

describe("Ranger, couper", () => {
  it("terminée, rouverte ; ses messages coupés 30 jours, puis de nouveau reçus", async () => {
    const number = backend.memberWrote("problem", SECRET);
    const session = await open();
    expect((await call("/retours/terminer", { number, closed: true }, session)).body).toEqual({ closed: true });
    expect((await call("/retours", { state: "closed" }, session)).body).toMatchObject({ waiting: 0, items: [{ number }] });
    expect((await call("/retours/terminer", { number, closed: false }, session)).body).toEqual({ closed: false });
    expect((await call("/retours", { state: "waiting" }, session)).body.waiting).toBe(1);
    const until = new Date(NOW + 30 * 24 * HOUR).toISOString();
    expect((await call("/retours/sourdine", { number, muted: true }, session)).body).toEqual({ mutedUntil: until });
    expect(backend.support!.mutes).toEqual([{ user_id: MEMBER_ID, until }]);
    expect((await call("/retours/ouvrir", { number }, session)).body.mutedUntil).toBe(until);
    expect((await call("/retours/sourdine", { number, muted: false }, session)).body).toEqual({ mutedUntil: null });
    expect(backend.support!.mutes).toEqual([]);
    expect(lines().map((line) => line[2])).toEqual(["terminee", "rouverte", "coupes", null, "retablis"]);
  });
});

describe("Les nombres", () => {
  const numbers = (waiting: AdminNumbers["waiting"]): AdminNumbers => ({ reports: 0, oldest_report: null, month_calls: 0, day_calls: 0, week_calls: 0, week_days: 7, next_renewal: "2027-02-03", removals: 0, removal_due: null, waiting });
  const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

  it("« Aujourd'hui » : combien, et le délai visé ; éteint ou sans migration : pas encore en service", async () => {
    backend.memberWrote("problem", SECRET, NOW - 35 * HOUR);
    backend.memberWrote("idea", "Une petite idée pour vous.", NOW - 2 * HOUR);
    backend.memberWrote("data", "Je voudrais tout ce que vous avez sur moi.", NOW - 10 * 24 * HOUR);
    const wanted = { messages: { count: 2, hoursLeft: 37 }, dataRequests: { count: 1, hoursLeft: 21 * 24 } };
    expect((await call("/etat", {})).body.numbers).toMatchObject(wanted);
    expect((await call("/aujourdhui", {}, await open())).body).toMatchObject(wanted);
    expect(waitingView(numbers(null), NOW)).toEqual({ messages: null, dataRequests: null });
    const empty = { messages: 0, oldest_message: null, data: 0, data_due: null };
    expect(waitingView(numbers(empty), NOW).messages).toEqual({ count: 0, oldest: null, hoursLeft: null });
    // Formulaire éteint : rien n'attend, pas en service ; mais ce qui attend encore reste montré.
    settings.SUPPORT_FORM_ENABLED = false;
    expect(waitingView(numbers(empty), NOW)).toEqual({ messages: null, dataRequests: null });
    expect(waitingView(numbers({ ...empty, messages: 1, oldest_message: at(-1) }), NOW).messages?.count).toBe(1);
  });

  it("l'e-mail de 8 h et celui de 19 h : des nombres et des délais, jamais un texte", () => {
    expect(morningLines(numbers({ messages: 7, oldest_message: at(-35), data: 1, data_due: at(21 * 24 + 3) }), NOW)).toEqual([
      "1 membre demande ses données ; pour la plus ancienne, il reste 21 jours.",
      "7 messages sans réponse ; pour le plus ancien, il reste 37 heures.",
    ]);
    expect(morningLines(numbers({ messages: 1, oldest_message: at(-80), data: 2, data_due: at(-1) }), NOW)).toEqual([
      "2 membres demandent leurs données ; pour la plus ancienne, le mois prévu par la loi est dépassé.",
      "1 message sans réponse ; pour le plus ancien, les 3 jours visés sont dépassés.",
    ]);
    expect(eveningLines(numbers({ messages: 1, oldest_message: at(-20), data: 1, data_due: at(48) }), NOW)).toBeNull();
    expect(eveningLines(numbers({ messages: 1, oldest_message: at(-65), data: 1, data_due: at(5) }), NOW)).toEqual([
      "Un membre attend ses données : le mois prévu par la loi finit avant demain matin.",
      "Un message attend une réponse : les 3 jours visés finissent avant demain matin.",
    ]);
  });
});

describe("Migration 0078", () => {
  const folder = new URL("../supabase/", import.meta.url);
  const migration = readFileSync(new URL("migrations/0078_retours.sql", folder), "utf8");
  const code = migration.replace(/--.*$/gm, "");
  const names = [...code.matchAll(/create or replace function (support_\w+)/g)].map((match) => match[1]!);

  it("tables fermées à tous sauf au serveur ; fonctions à chemin fixe, pour lui seul", () => {
    const tables = [...code.matchAll(/create table if not exists (\w+)/g)].map((match) => match[1]!);
    expect(tables).toEqual(["support_threads", "support_messages", "support_mutes"]);
    expect(code).toContain(`foreach t in array array[${tables.map((table) => `'${table}'`).join(", ")}] loop`);
    expect(code).toContain("revoke all on table %I from public, anon, authenticated");
    expect(names).toHaveLength(8);
    expect(code.match(/set search_path = pg_catalog, public, pg_temp/g)).toHaveLength(8);
    for (const name of names) {
      expect(code.slice(code.indexOf("p.proname in")), name).toContain(`'${name}'`);
      expect(migration, name).toMatch(new RegExp(`^--   drop function if exists ${name}\\(`, "m"));
    }
  });

  it("les durées dites, et l'inscription au registre avec sa vérification et son essai", () => {
    expect(code).toContain("last_at < clock_timestamp() - interval '12 months'");
    expect(code).toContain("last_at < clock_timestamp() - interval '30 days'");
    expect(readFileSync(new URL("REGISTRE-MIGRATIONS.md", folder), "utf8").match(/^\| 0078 \|/gm)).toHaveLength(2);
    const essai = readFileSync(new URL("verifications/0078-essai.sql", folder), "utf8");
    expect(essai).toContain("tout est bon");
    expect(essai.trimEnd()).toMatch(/rollback;$/);
    expect(readFileSync(new URL("verifications/0078-verification.sql", folder), "utf8").replace(/--.*$/gm, "").match(/;/g)).toHaveLength(1);
  });
});
