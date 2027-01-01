import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// « Données » et les décisions, étapes 3 et 4 du site d'administration
// (migration 0079) : qui peut lire quoi, avec quel code, et ce que le journal en
// garde. Tout passe par la vraie application ; seul le réseau est imité. Les
// fonctions de la base sont prouvées par supabase/verifications/0079-essai.sql,
// et chaque écran par tests/adminDonneesVraieBase.test.ts, sur une vraie base.
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { REFUSAL, resetLockAlert } from "../src/lib/admin/codes.js";
import { ADMIN_API_PREFIX } from "../src/lib/admin/config.js";
import { forgetImages } from "../src/lib/admin/data/images.js";
import { journalSentence } from "../src/lib/admin/data/journal.js";
import { LISTS, PARTS } from "../src/lib/admin/data/view.js";
import * as say from "../src/lib/admin/data/words.js";
import { resetGateKeys } from "../src/lib/admin/gate.js";
import { forgetLive } from "../src/lib/admin/identity.js";
import { resetStop } from "../src/lib/admin/stop.js";
import { ADMIN_SETTINGS, FakeAdminBackend, makePass, MEMBER_ID, ORIGIN, PASSWORD, SUPABASE, type Row } from "./fakeAdminBackend.js";

const NOW = Date.parse("2027-01-14T07:12:00Z");
const AT = "2027-01-13T17:05:00+00:00";
const POST = "b0000000-0000-4000-8000-000000000001";
const SECRET_POST = "b0000000-0000-4000-8000-000000000002";
const REPORT = "e0000000-0000-4000-8000-000000000001";
const ACTION = "f0000000-0000-4000-8000-000000000001";
const REMOVAL = "e3000000-0000-4000-8000-000000000001";
const UNKNOWN = "99999999-0000-4000-8000-000000000000";
const SECRET = "Une légende gardée pour soi";
const LETTER = "Le message qu'on a signalé";
const ADDRESS = "membre@boite-essai.example";
const PHOTO = `${SUPABASE}/storage/v1/object/public/post-media/${MEMBER_ID}/photo.jpg`;

let backend: FakeAdminBackend;
let app: FastifyInstance;
let pass: string;
let logs = "";
let asked: [string, Row][];

async function call(path: string, body: unknown, session?: string) {
  const response = await app.inject({
    method: "POST",
    url: `${ADMIN_API_PREFIX}${path}`,
    headers: { "content-type": "application/json", origin: ORIGIN, "x-admin-gate": pass, "user-agent": "iPhone Safari/604", ...(session ? { "x-admin-session": session } : {}) },
    payload: JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.json() as Record<string, any>, text: response.body };
}
async function open(code = "111111"): Promise<string> {
  backend.code = code;
  const { status, body } = await call("/session/ouvrir", { password: PASSWORD, code });
  expect(status).toBe(200);
  return body.token as string;
}
/** Le journal des consultations et des gestes : action, suite, motif, valeurs, membre visé. */
const lines = (kind = "l") => backend.journal.filter((line) => line.kind === kind).map((line) => [line.action, line.outcome, line.reason, line.old_value, line.new_value, line.target]);

const found = { id: MEMBER_ID, username: "membre_essai", display_name: "Membre", avatar_url: null, created_at: AT, suspended: false };
const tally = { n: 0, at: null };
const member = {
  id: MEMBER_ID, username: "membre_essai", display_name: "Membre", avatar_url: null, bio: null, link_url: null, locale: "fr", is_private: false, created_at: AT, country: "FR", seen_on: null, suspended_at: null, suspension: null,
  age_version: "15-ans-2026-12", tryon: null, tryons: 1, searches: { n: 3, at: AT }, pieces: tally, posts: tally, wishes: tally, purchases: tally, consents: 2, reports_received: 0, reports_made: 0, support: 0, rest: {},
  settings: { default_privacy: "public", messages_from: "everyone", piece_sends_from: "everyone", mentions_from: "everyone", discoverable: true, wishes_shown: true, vault_shown: true, price_alerts: true, help_others: false, read_receipts: true },
};
const post = (id: string, caption: string, privacy: string) => ({ id, user_id: MEMBER_ID, username: "membre_essai", account_private: false, at: AT, caption, privacy, hidden_at: null, media_removed_at: null, video: false, images: [PHOTO], likes: 0, comments: 0, votes: null, reports: 0, open_report: null, piece: null });
const report = { user_id: MEMBER_ID, username: "membre_essai", id: REPORT, target_type: "message", target_id: POST, handled_at: null, first_at: AT, people: 1, reasons: { harassment: 1 }, notes: [], actions: [], text: LETTER, images: [], at: AT, hidden_at: null, suspended: false };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const key of Object.keys(settings)) delete settings[key];
  Object.assign(settings, ADMIN_SETTINGS);
  backend = new FakeAdminBackend();
  asked = [];
  const base: Record<string, (args: Row) => unknown> = {
    admin_find: ({ p_start }) => (String(p_start) === "membre" ? [found] : []),
    admin_email: ({ p_user, p_email }) => (p_user === MEMBER_ID || p_email === ADDRESS ? [{ user_id: MEMBER_ID, email: ADDRESS }] : []),
    admin_member: ({ p_user }) => (p_user === MEMBER_ID ? member : null),
    admin_list: () => [],
    admin_lock: ({ p_ref }) => ({ [POST]: [{ user_id: MEMBER_ID, locked: null }], [SECRET_POST]: [{ user_id: MEMBER_ID, locked: "private" }], [REPORT]: [{ user_id: MEMBER_ID, locked: "reported" }], [REMOVAL]: [{ user_id: null, locked: null }] })[String(p_ref)] ?? [],
    admin_object: ({ p_ref }) => ({ [POST]: post(POST, "Une veste", "public"), [SECRET_POST]: post(SECRET_POST, SECRET, "private"), [REPORT]: report })[String(p_ref)] ?? null,
    admin_costs: () => ({ calls: "3", failures_today: "2", searches: "3", photos: "1", videos: "0", live_seconds: "0", tryon_usd: "0.075", members: [] }),
    moderation_apply: () => [{ outcome: "ok", action_id: ACTION }],
    moderation_undo: () => [{ outcome: "ok", action_id: ACTION }],
    removal_take_down: () => [{ outcome: "ok" }],
  };
  backend.data = Object.fromEntries(Object.entries(base).map(([name, answer]) => [name, (args: Row) => (asked.push([name, args]), answer(args))]));
  backend.extra = { suspensions: [], reports: [{ id: REPORT, target_type: "message", target_id: POST }], moderation_files: [] };
  backend.support!.decisions.push({ id: ACTION, action: "hide", target_type: "message", target_user_id: MEMBER_ID });
  backend.removals = [{ id: REMOVAL, state: "open", contact_name: "Une personne", contact_email: "elle@boite-essai.example", created_at: AT, due_at: "2027-01-15T17:05:00+00:00" }];
  backend.files[`post-media/${MEMBER_ID}/photo.jpg`] = await sharp({ create: { width: 2_000, height: 1_000, channels: 3, background: "#8A5A34" } }).jpeg().withExif({ IFD0: { Artist: "Une personne" } }).toBuffer();
  backend.install();
  for (const reset of [resetGateKeys, resetLockAlert, resetStop, forgetLive, forgetImages]) reset();
  REFUSAL.minimumMs = 0;
  logs = "";
  app = await buildApp({ logger: { level: "trace", stream: { write: (line: string) => void (logs += line) } } });
  pass = makePass();
});
afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  // Ni un texte, ni une adresse, ni un pseudo, ni un mot cherché : nulle part où ils resteraient.
  const kept = JSON.stringify([logs, backend.journal, backend.emails, backend.pushes]);
  for (const text of [SECRET, LETTER, ADDRESS, "elle@boite-essai.example", "membre_essai", "personne_cherchee"]) expect(kept, text).not.toContain(text);
});

describe("Lire", () => {
  it("l'accueil ne s'inscrit pas au journal : les listes, ce qui attend, et les dernières fiches ouvertes", async () => {
    backend.reports = { count: 2, oldest: new Date(NOW - 3_600_000).toISOString() };
    const session = await open();
    const { status, body } = await call("/donnees/accueil", {}, session);
    expect(status).toBe(200);
    expect(body).toMatchObject({ readOnly: false, recent: [], reports: 2, removals: 1 });
    expect(body.lists.map((list: any) => [list.name, list.filters.map((filter: any) => filter.key)])).toEqual(Object.entries(LISTS).map(([name, filters]) => [name, [...filters]]));
    expect(lines()).toEqual([]);
    await call("/donnees/fiche", { member: MEMBER_ID }, session);
    expect((await call("/donnees/accueil", {}, session)).body.recent).toMatchObject([{ title: "membre_essai", open: { to: "member", member: MEMBER_ID } }]);
  });

  it("sans la migration 0079 : « Pas encore en service », et le reste du site continue", async () => {
    backend.data = {};
    const session = await open();
    expect(await call("/donnees/accueil", {}, session)).toMatchObject({ status: 503, body: { error: "not_ready" } });
    expect((await call("/aujourdhui", {}, session)).body).toMatchObject({ service: null });
    expect((await call("/journal", {}, session)).status).toBe(200);
  });

  it("chercher un pseudo : trois lettres au moins, jamais ce qui a été cherché au journal", async () => {
    const session = await open();
    expect((await call("/donnees/chercher", { start: " Membre " }, session)).body.rows).toMatchObject([{ title: "membre_essai" }]);
    expect((await call("/donnees/chercher", { start: "personne_cherchee" }, session)).body.rows).toEqual([]);
    for (const start of ["ab", "%%%", "a b c", "élo"]) expect((await call("/donnees/chercher", { start }, session)).status, start).toBe(400);
    expect(lines()).toEqual([
      ["recherche_pseudo", "done", null, null, null, null],
      ["recherche_pseudo", "done", null, null, null, null],
    ]);
  });

  it("chercher par e-mail : un motif et un code, avant de dire si l'adresse a un compte", async () => {
    const session = await open();
    expect((await call("/donnees/chercher-email", { email: ADDRESS }, session)).status).toBe(400);
    // Le code manque : la même réponse, que le compte existe ou non.
    for (const email of [ADDRESS, "personne@boite-essai.example"]) expect(await call("/donnees/chercher-email", { email, motive: "aide_demandee" }, session)).toMatchObject({ status: 403, body: { error: "code_needed" } });
    backend.code = "222222";
    expect((await call("/donnees/chercher-email", { email: ADDRESS, motive: "aide_demandee", code: "222222" }, session)).body.rows).toMatchObject([{ title: "membre_essai" }]);
    expect((await call("/donnees/chercher-email", { email: "personne@boite-essai.example", motive: "demande_donnees" }, session)).body.rows).toEqual([]);
    expect(lines()).toEqual([
      ["recherche_email", "done", "aide_demandee", null, "trouve", MEMBER_ID],
      ["recherche_email", "done", "demande_donnees", null, "aucun", null],
    ]);
  });

  it("une liste : ses filtres à elle, cinquante lignes, et la suite", async () => {
    const session = await open();
    backend.data.admin_list = () => Array.from({ length: 51 }, (_, n) => ({ ref: `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`, user_id: MEMBER_ID, username: "membre_essai", at: AT, title: null, data: { source: "tiktok", outcome: "found", kept: 2, erased: false } }));
    const { body } = await call("/donnees/liste", { list: "searches", filter: "found" }, session);
    expect(body.rows).toHaveLength(50);
    expect(body.next).toEqual({ at: AT, ref: "b0000000-0000-4000-8000-000000000049" });
    expect((await call("/donnees/liste", { list: "searches", filter: "handled" }, session)).status).toBe(400);
    expect((await call("/donnees/liste", { list: "members", filter: "all" }, session)).status).toBe(400);
    expect((await call("/donnees/liste", { list: "costs", filter: "last" }, session)).body).toMatchObject({ month: "décembre 2026", next: null });
    expect(asked.at(-1)).toEqual(["admin_costs", { p_month: "2026-12-31" }]);
    expect(lines().map((line) => line.slice(3, 5))).toEqual([["searches", "found"], ["costs", "last"]]);
  });

  it("une fiche : la ligne au journal d'abord ; si elle ne s'écrit pas, rien ne se lit", async () => {
    const session = await open();
    const { body } = await call("/donnees/fiche", { member: MEMBER_ID }, session);
    expect(body).toMatchObject({ title: "membre_essai", line: backend.journal.at(-1)!.n });
    expect(body.blocks[0]).toEqual({ type: "email", of: "member", ref: MEMBER_ID });
    expect(lines()).toEqual([["fiche_ouverte", "done", null, null, null, MEMBER_ID]]);
    expect(await call("/donnees/fiche", { member: UNKNOWN }, session)).toMatchObject({ status: 404, body: { error: "not_found" } });
    asked = [];
    backend.broken = "admin_note";
    expect((await call("/donnees/fiche", { member: MEMBER_ID }, session)).status).toBe(503);
    expect(asked.map(([name]) => name)).not.toContain("admin_member");
  });

  it("trente fiches par heure, pas une de plus", async () => {
    const session = await open();
    for (let n = 0; n < 30; n += 1) expect((await call("/donnees/fiche", { member: MEMBER_ID }, session)).status).toBe(200);
    expect(await call("/donnees/fiche", { member: MEMBER_ID }, session)).toMatchObject({ status: 429, body: { error: "limited" } });
  });

  it("chaque partie de la fiche s'ouvre ; les essayages demandent un motif et un code", async () => {
    const session = await open();
    backend.broken = null;
    for (const part of PARTS.filter((name) => name !== "tryons")) expect((await call("/donnees/partie", { member: MEMBER_ID, part }, session)).status, part).toBe(200);
    expect((await call("/donnees/partie", { member: MEMBER_ID, part: "tryons" }, session)).status).toBe(400);
    expect((await call("/donnees/partie", { member: MEMBER_ID, part: "tryons", motive: "aide_demandee" }, session)).body).toMatchObject({ error: "code_needed" });
    backend.code = "333333";
    expect((await call("/donnees/partie", { member: MEMBER_ID, part: "tryons", motive: "aide_demandee", code: "333333" }, session)).status).toBe(200);
    expect(lines().at(-1)).toEqual(["partie_ouverte", "done", "aide_demandee", "tryons", null, MEMBER_ID]);
    expect((await call("/donnees/partie", { member: MEMBER_ID, part: "messages" }, session)).status).toBe(400);
  });

  it("« pour lui seul » : l'enveloppe d'abord, puis un motif et un code", async () => {
    const session = await open();
    expect((await call("/donnees/objet", { kind: "post", ref: POST }, session)).text).toContain("Une veste");
    const shut = await call("/donnees/objet", { kind: "post", ref: SECRET_POST }, session);
    expect(shut.body.blocks.map((block: any) => block.type)).toEqual(["locked"]);
    expect(shut.text).not.toContain(SECRET);
    expect((await call("/donnees/objet", { kind: "post", ref: SECRET_POST, unlock: true }, session)).status).toBe(400);
    expect((await call("/donnees/objet", { kind: "post", ref: SECRET_POST, unlock: true, motive: "abus_securite" }, session)).body).toMatchObject({ error: "code_needed" });
    backend.code = "444444";
    expect((await call("/donnees/objet", { kind: "post", ref: SECRET_POST, unlock: true, motive: "abus_securite", code: "444444" }, session)).text).toContain(SECRET);
    expect(lines()).toEqual([
      ["objet_ouvert", "done", null, "post", POST, MEMBER_ID],
      ["objet_ouvert", "done", null, "post_enveloppe", SECRET_POST, MEMBER_ID],
      ["objet_ouvert", "done", "abus_securite", "post", SECRET_POST, MEMBER_ID],
    ]);
  });

  it("un message signalé : fermé, puis lui seul ; aucune adresse ne mène à un message", async () => {
    const session = await open();
    const shut = await call("/donnees/objet", { kind: "report", ref: REPORT }, session);
    expect(shut.text).not.toContain(LETTER);
    // Fermé, il ne se décide pas : on ne juge pas un message sans l'avoir lu.
    expect(shut.body.blocks.some((block: any) => block.type === "actions")).toBe(false);
    backend.code = "555555";
    const read = await call("/donnees/objet", { kind: "report", ref: REPORT, unlock: true, code: "555555" }, session);
    expect(read.text).toContain(LETTER);
    expect(read.body.blocks.find((block: any) => block.type === "actions").actions.map((action: any) => action.button)).toEqual(["Rien à reprocher", "Masquer le message", "Suspendre membre_essai"]);
    expect(lines().at(-1)).toEqual(["objet_ouvert", "done", "signalement", "report", REPORT, MEMBER_ID]);
    for (const kind of ["message", "conversation", "user"]) expect((await call("/donnees/objet", { kind, ref: POST }, session)).status, kind).toBe(400);
  });

  it("une adresse e-mail : un code, un motif pour un membre, et jamais l'adresse au journal", async () => {
    const session = await open();
    expect((await call("/donnees/email", { of: "member", ref: MEMBER_ID }, session)).status).toBe(400);
    expect((await call("/donnees/email", { of: "member", ref: MEMBER_ID, motive: "aide_demandee" }, session)).body).toMatchObject({ error: "code_needed" });
    backend.code = "666666";
    expect((await call("/donnees/email", { of: "member", ref: MEMBER_ID, motive: "aide_demandee", code: "666666" }, session)).body).toMatchObject({ email: ADDRESS, name: null });
    expect((await call("/donnees/email", { of: "removal", ref: REMOVAL }, session)).body).toMatchObject({ email: "elle@boite-essai.example", name: "Une personne" });
    expect(lines()).toEqual([
      ["email_affiche", "done", "aide_demandee", "member", null, MEMBER_ID],
      ["email_affiche", "done", "demande_retrait", "removal", REMOVAL, null],
    ]);
  });

  it("une image : un jeton de cette session, dix minutes, réduite et sans ses métadonnées", async () => {
    const session = await open();
    const view = await call("/donnees/objet", { kind: "post", ref: POST }, session);
    expect(view.text).not.toContain("/storage/");
    const token = view.body.blocks.find((block: any) => block.type === "image").image as string;
    const sent = async (with_ = session) => (await call("/donnees/images", { images: [token] }, with_)).body.images[token];
    const picture = await sharp(Buffer.from(await sent(), "base64")).metadata();
    expect([picture.format, Math.max(picture.width!, picture.height!), picture.exif]).toEqual(["jpeg", 1_000, undefined]);
    vi.setSystemTime(NOW + 11 * 60_000);
    expect(await sent()).toBeNull();
    vi.setSystemTime(NOW);
    // Une autre session ne lit pas les images de celle-ci.
    backend.code = "777777";
    const other = await open("777777");
    expect(await sent(other)).toBeNull();
    expect((await call("/donnees/images", { images: Array.from({ length: 13 }, () => token) }, other)).status).toBe(400);
  });

  it("en lecture seule (aucune alerte n'a pu partir) : rien d'un membre ne s'ouvre", async () => {
    backend.resend = "down";
    backend.push = "down";
    const session = await open();
    expect((await call("/donnees/accueil", {}, session)).body).toMatchObject({ readOnly: true, recent: [] });
    for (const [path, body] of [
      ["/donnees/chercher", { start: "membre" }],
      ["/donnees/liste", { list: "posts", filter: "all" }],
      ["/donnees/fiche", { member: MEMBER_ID }],
      ["/donnees/partie", { member: MEMBER_ID, part: "posts" }],
      ["/donnees/objet", { kind: "post", ref: POST }],
      ["/donnees/email", { of: "member", ref: MEMBER_ID, motive: "aide_demandee" }],
      ["/moderation/decider", { report: REPORT, action: "dismiss" }],
    ] as const) expect(await call(path, body, session), path).toMatchObject({ status: 403, body: { error: "read_only" } });
    // Le journal dit ce qui s'est passé, sans nommer personne.
    expect((await call("/journal", {}, session)).text).not.toContain("membre_essai");
  });
});

describe("Décider", () => {
  it("la cible vient du signalement, dans la base ; le motif est obligatoire pour masquer", async () => {
    const session = await open();
    expect((await call("/moderation/decider", { report: REPORT, action: "hide" }, session)).status).toBe(400);
    expect((await call("/moderation/decider", { report: REPORT, action: "hide", reason: "spam", type: "post" }, session)).status).toBe(400);
    expect((await call("/moderation/decider", { report: REPORT, action: "hide", reason: "spam" }, session)).body).toMatchObject({ error: "code_needed" });
    backend.code = "222222";
    const done = await call("/moderation/decider", { report: REPORT, action: "hide", reason: "spam", code: "222222" }, session);
    expect(done.status).toBe(200);
    expect(done.body.line).toBe(backend.journal.filter((line) => line.action === "decision").at(-1)!.n);
    expect(asked.find(([name]) => name === "moderation_apply")![1]).toMatchObject({ p_action: "hide", p_target_type: "message", p_target_id: POST, p_reason: "spam", p_admin_id: ADMIN_SETTINGS.ADMIN_ACCOUNT_ID });
    expect(lines("g")).toEqual([["decision", "done", "spam", "hide_message", REPORT, MEMBER_ID]]);
  });

  it("suspendre : un code à chaque fois, même juste après un autre", async () => {
    const session = await open();
    backend.code = "222222";
    expect((await call("/moderation/decider", { report: REPORT, action: "dismiss", code: "222222" }, session)).status).toBe(200);
    expect((await call("/moderation/suspendre", { report: REPORT, reason: "harassment" }, session)).body).toMatchObject({ error: "code_needed" });
    backend.code = "333333";
    expect((await call("/moderation/suspendre", { report: REPORT, reason: "harassment", code: "333333" }, session)).status).toBe(200);
    expect((await call("/moderation/annuler", { action: ACTION }, session)).status).toBe(200);
    expect(lines("g").map(([action, , reason, old]) => [action, reason, old])).toEqual([
      ["decision", null, "dismiss_message"],
      ["suspension", "harassment", "message"],
      ["decision_annulee", null, "hide_message"],
    ]);
  });

  it("si quelqu'un a décidé entre-temps, rien ne change, et le journal le garde comme un échec", async () => {
    backend.data.moderation_apply = () => [{ outcome: "already_handled", action_id: null }];
    const session = await open();
    backend.code = "222222";
    expect(await call("/moderation/decider", { report: REPORT, action: "dismiss", code: "222222" }, session)).toMatchObject({ status: 409, body: { error: "already_handled" } });
    expect(await call("/moderation/decider", { report: UNKNOWN, action: "dismiss" }, session)).toMatchObject({ status: 404 });
    expect(lines("g").map((line) => line.slice(0, 2))).toContainEqual(["decision", "failed"]);
  });

  it("une demande de retrait : retirer la photo, ou refuser en répondant", async () => {
    const session = await open();
    backend.code = "222222";
    expect((await call("/moderation/retrait", { request: REMOVAL, type: "post", ref: POST, code: "222222" }, session)).status).toBe(200);
    expect(asked.find(([name]) => name === "removal_take_down")![1]).toMatchObject({ p_request_id: REMOVAL, p_target_type: "post", p_target_id: POST, p_days: 30 });
    expect((await call("/moderation/retrait", { request: REMOVAL, type: "comment", ref: POST }, session)).status).toBe(400);
    expect((await call("/moderation/refus", { request: REMOVAL, answer: "  " }, session)).status).toBe(400);
    expect((await call("/moderation/refus", { request: REMOVAL, answer: "Cette photo ne montre personne." }, session)).status).toBe(200);
    expect(backend.removals[0]).toMatchObject({ state: "refused", answer: "Cette photo ne montre personne." });
    expect(await call("/moderation/refus", { request: REMOVAL, answer: "Encore" }, session)).toMatchObject({ status: 409, body: { error: "already_handled" } });
    expect(lines("g").map(([action, , reason]) => [action, reason])).toContainEqual(["photo_retiree", "demande_retrait"]);
  });
});

describe("Le journal des consultations", () => {
  it("se lit en français, avec le pseudo du jour, et se filtre à part", async () => {
    const session = await open();
    await call("/donnees/chercher", { start: "membre" }, session);
    await call("/donnees/fiche", { member: MEMBER_ID }, session);
    await call("/donnees/partie", { member: MEMBER_ID, part: "followers" }, session);
    await call("/donnees/liste", { list: "reports", filter: "open" }, session);
    const { body } = await call("/journal", { kind: "l" }, session);
    expect(body.lines.map((line: any) => line.text)).toEqual([
      ["Liste ouverte : Signalements", "À traiter."],
      ["Tout le reste : Abonnés", "membre_essai."],
      ["Fiche ouverte", "membre_essai."],
      ["Recherche par pseudo", ""],
    ]);
    expect(JSON.stringify(body)).not.toContain(MEMBER_ID);
    expect((await call("/journal", { kind: "g" }, session)).body.lines).toEqual([]);
  });

  it("sait dire chaque ligne que ces adresses écrivent", () => {
    const routes = readFileSync(new URL("../src/routes/adminDonnees.ts", import.meta.url), "utf8");
    const actions = [...routes.matchAll(/action: "(\w+)",\n\s+access: "session",\n\s+level: [^0]/g)].map((match) => match[1]!);
    expect(actions).toHaveLength(12);
    for (const action of actions) expect(journalSentence({ action, old_value: "hide_post", new_value: null, reason: null }, "x"), action).not.toBeNull();
    const line = (action: string, old: string | null, value: string | null, reason: string | null, who: string | null | undefined) => journalSentence({ action, old_value: old, new_value: value, reason }, who);
    expect(line("objet_ouvert", "post_enveloppe", POST, null, "ana")).toEqual(["Publication ouverte", "ana. Sans son contenu."]);
    expect(line("objet_ouvert", "post", POST, "abus_securite", "ana")).toEqual(["Publication privée affichée", "ana. Motif : abus ou sécurité."]);
    expect(line("objet_ouvert", "report", REPORT, "signalement", "ana")).toEqual(["Contenu signalé affiché", "ana."]);
    expect(line("email_affiche", "removal", REMOVAL, "demande_retrait", null)).toEqual(["E-mail affiché", "D’une demande de retrait."]);
    expect(line("fiche_ouverte", null, null, null, null)).toEqual(["Fiche ouverte", "Compte supprimé depuis."]);
    expect(line("fiche_ouverte", null, null, null, undefined)).toEqual(["Fiche ouverte", ""]);
    expect(line("session_ouverte", null, null, null, null)).toBeNull();
  });
});

describe("Les dates des listes", () => {
  it("l'heure, hier, puis le jour ; le mois et l'année au-delà de six mois", () => {
    const at = (text: string) => say.short(text, NOW).replace(/\s/g, " ");
    expect([at("2027-01-14T06:05:00Z"), at("2027-01-13T17:05:00Z"), at("2026-12-29T10:00:00Z"), at("2027-01-01T10:00:00Z"), at("2026-03-02T10:00:00Z")]).toEqual(["7 h 05", "hier", "29 déc.", "1er janv.", "mars 2026"]);
  });
});

describe("Migration 0079", () => {
  const folder = new URL("../supabase/", import.meta.url);
  const migration = readFileSync(new URL("migrations/0079_consultations.sql", folder), "utf8");
  const code = migration.replace(/--.*$/gm, "");
  const names = [...code.matchAll(/create or replace function (admin_\w+)/g)].map((match) => match[1]!);

  it("huit lectures, à chemin fixe, pour le serveur seul ; une seule voit les adresses e-mail", () => {
    expect(names).toEqual(["admin_find", "admin_email", "admin_reported_member", "admin_member", "admin_list", "admin_lock", "admin_object", "admin_costs"]);
    expect(code.match(/set search_path = pg_catalog, public, pg_temp/g)).toHaveLength(8);
    expect(code.match(/security definer/g)).toHaveLength(1);
    for (const name of names) {
      expect(code.slice(code.indexOf("p.proname in")), name).toContain(`'${name}'`);
      expect(migration, name).toMatch(new RegExp(`^--   drop function if exists ${name}\\(`, "m"));
    }
    // Elle lit, et rien d'autre : ni écriture, ni suppression, ni mot tapé dans une recherche.
    expect(code).not.toMatch(/\b(insert into|update \w+ set|delete from|drop table|truncate)\b/);
  });

  it("les listes et les parties que le serveur demande existent dans la base", () => {
    for (const list of ["searches", "pieces", "posts", "wishes", "purchases", "reports", "removals", "tryon_reports", "subscriptions"]) expect(code, list).toContain(`'${list}'`);
    for (const part of PARTS.filter((name) => !["plan", "costs", "rest", "settings", "reports"].includes(name))) expect(code, part).toContain(`'${part}'`);
  });

  it("inscrite au registre, avec sa vérification et son essai", () => {
    expect(readFileSync(new URL("REGISTRE-MIGRATIONS.md", folder), "utf8").match(/^\| 0079 \|/gm)).toHaveLength(2);
    const essai = readFileSync(new URL("verifications/0079-essai.sql", folder), "utf8");
    expect(essai).toContain("tout est bon");
    expect(essai.trimEnd()).toMatch(/rollback;$/);
    expect(readFileSync(new URL("verifications/0079-verification.sql", folder), "utf8").replace(/--.*$/gm, "").match(/;/g)).toHaveLength(1);
  });
});
