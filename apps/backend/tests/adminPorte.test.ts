import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Le site d'administration, étape 1 : « il n'ouvre que si chaque essai échoue
// comme prévu » (plan, annexe A.11). Tout passe par la vraie application et le
// vrai client Supabase ; seul le réseau est imité (tests/fakeAdminBackend.ts).
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { BRAND } from "../src/lib/brand.js";
import { REFUSAL, resetLockAlert } from "../src/lib/admin/codes.js";
import { ADMIN_API_PREFIX } from "../src/lib/admin/config.js";
import { resetGateKeys } from "../src/lib/admin/gate.js";
import { adminRoute, assertAdminRoute } from "../src/lib/admin/guard.js";
import { forgetLive } from "../src/lib/admin/identity.js";
import { resetStop } from "../src/lib/admin/stop.js";
import {
  ADMIN_EMAIL,
  ADMIN_ID,
  ADMIN_SETTINGS,
  ANON_KEY,
  FACTOR_ID,
  FakeAdminBackend,
  makePass,
  MEMBER_ID,
  ORIGIN,
  PASSWORD,
  SERVICE_KEY,
  TOKEN_MARK,
  type AdminSettings,
} from "./fakeAdminBackend.js";

const NOW = new Date("2027-01-14T07:12:00Z"); // 8 h 12 à Paris
const MINUTE = 60_000;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Mobile/15E148 Safari/604.1";

let backend: FakeAdminBackend;
let app: FastifyInstance;
let logs: string;
let answers: string[];

interface CallOptions {
  pass?: string | null;
  origin?: string | null;
  session?: string | null;
  headers?: Record<string, string>;
}
let pass: string;

async function call(path: string, body: unknown = {}, options: CallOptions = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": IPHONE, ...options.headers };
  const usedPass = options.pass === undefined ? pass : options.pass;
  if (usedPass) headers["x-admin-gate"] = usedPass;
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  if (options.session) headers["x-admin-session"] = options.session;
  const response = await app.inject({ method: "POST", url: `${ADMIN_API_PREFIX}${path}`, headers, payload: JSON.stringify(body) });
  answers.push(`${response.body}${JSON.stringify(response.headers)}`);
  return { status: response.statusCode, body: response.json() as Record<string, any>, headers: response.headers };
}

const login = (options: CallOptions = {}, code = backend.code, password = PASSWORD) => call("/session/ouvrir", { password, code }, options);

async function openSession(): Promise<string> {
  const { status, body } = await login();
  expect(status).toBe(200);
  return body.token as string;
}

const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const key of Object.keys(settings)) delete settings[key];
  Object.assign(settings, ADMIN_SETTINGS satisfies AdminSettings);
  backend = new FakeAdminBackend();
  backend.install();
  resetGateKeys();
  resetLockAlert();
  resetStop();
  forgetLive();
  REFUSAL.minimumMs = 0;
  logs = "";
  answers = [];
  app = await buildApp({ logger: { level: "trace", stream: { write: (line: string) => void (logs += line) } } });
  await app.ready();
  pass = makePass();
});

afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  // Après CHAQUE essai : aucune réponse ni aucun journal ne porte un jeton de
  // Supabase, le laissez-passer, l'e-mail, le mot de passe ou un code.
  for (const text of [...answers, logs]) {
    expect(text).not.toContain(TOKEN_MARK);
    expect(text).not.toContain(ADMIN_EMAIL);
    expect(text).not.toContain("boite-essai");
    expect(text).not.toContain(PASSWORD);
  }
  expect(logs).not.toContain(pass.split(".")[2]);
  // Le client commun du serveur garde sa clé, quoi qu'il arrive.
  expect([...backend.databaseKeys].filter((key) => key !== `Bearer ${SERVICE_KEY}`)).toEqual([]);
});

describe("Site éteint", () => {
  it("ses adresses n'existent pas : la même réponse qu'une adresse inconnue", async () => {
    settings.ADMIN_SITE_ENABLED = false;
    const unknown = await app.inject({ method: "POST", url: "/api/inconnue", payload: {} });
    for (const path of ["/etat", "/session/ouvrir", "/aujourdhui", "/journal", "/session/fermer-tout", "/absence", "/installation/ouvrir"]) {
      const { status, body } = await call(path);
      expect([status, body]).toEqual([unknown.statusCode, unknown.json()]);
    }
    expect(backend.gateReads).toBe(0);
    expect(backend.databaseKeys.size).toBe(0);
  });

  it("une valeur manquante ou mal recopiée le garde fermé et dit laquelle", async () => {
    settings.ADMIN_PASSWORD_MARK = "trop court";
    settings.ADMIN_STOP_HASH = undefined;
    expect((await call("/etat")).body).toMatchObject({ mode: "settings", missing: ["ADMIN_PASSWORD_MARK", "ADMIN_STOP_HASH"], numbers: null });
    expect(await login()).toMatchObject({ status: 503, body: { error: "settings" } });
    settings.ADMIN_GATE_TEAM = "";
    expect(await call("/etat")).toMatchObject({ status: 503, body: { error: "settings", missing: ["ADMIN_GATE_TEAM"] } });
  });

  it("la boîte réservée ne peut pas recevoir les alertes", async () => {
    settings.ADMIN_ALERT_EMAIL = ADMIN_EMAIL;
    expect((await call("/etat")).body).toMatchObject({ mode: "settings", missing: ["ADMIN_ALERT_EMAIL"] });
  });

  it("migration absente : « pas encore en service » ; base muette : le premier écran le dit", async () => {
    backend.migrationMissing = true;
    expect((await call("/etat")).body).toMatchObject({ mode: "not_ready", numbers: null });
    expect(await login()).toMatchObject({ status: 503, body: { error: "not_ready" } });
    backend.migrationMissing = false;
    backend.databaseDown = true;
    expect((await call("/etat")).body).toMatchObject({ mode: "database_down", numbers: null });
    expect(await login()).toMatchObject({ status: 503, body: { error: "unverifiable" } });
  });
});

describe("La porte", () => {
  const refused = { status: 403, body: { error: "pass" } };
  const seconds = Math.floor(NOW.getTime() / 1000);

  it.each([
    ["aucun", null],
    ["illisible", "ceci.nest.pas"],
    ["signé par une autre clé", () => makePass({ signWith: "other" })],
    ["le relais affirme « c'est bon », sans signature", () => makePass({ signWith: "none" })],
    ["algorithme « none »", () => makePass({ algorithm: "none", signWith: "none" })],
    ["algorithme HS256", () => makePass({ algorithm: "HS256" })],
    ["clé inconnue", () => makePass({ kid: "cle-inventee" })],
    ["périmé", () => makePass({ issuedAt: seconds - 1_800, expiresAt: seconds - 1 })],
    ["pas encore valable", () => makePass({ notBefore: seconds + 300 })],
    ["daté du futur", () => makePass({ issuedAt: seconds + 300 })],
    ["d'un autre site de la même équipe", () => makePass({ audience: ["cd".repeat(32)] })],
    ["d'une autre équipe", () => makePass({ issuer: "https://autre-equipe.cloudflareaccess.com" })],
    ["d'un autre e-mail", () => makePass({ email: "quelquun@boite-essai.example" })],
    ["jeton d'équipe, pas d'application", () => makePass({ type: "org" })],
  ])("laissez-passer refusé : %s", async (_name, make) => {
    const wrong = typeof make === "function" ? make() : make;
    for (const path of ["/etat", "/session/ouvrir", "/aujourdhui"]) expect(await call(path, {}, { pass: wrong })).toMatchObject(refused);
    // Aucun appel de la base : un robot ne la fait pas travailler.
    expect(backend.databaseKeys.size).toBe(0);
  });

  it("un vrai laissez-passer retouché n'est plus vrai", async () => {
    const [head, body, signature] = pass.split(".") as [string, string, string];
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, unknown>;
    const forged = `${head}.${Buffer.from(JSON.stringify({ ...claims, exp: seconds + 90_000 })).toString("base64url")}.${signature}`;
    expect(await call("/etat", {}, { pass: forged })).toMatchObject(refused);
  });

  it("vrai, mais de plus d'une heure : refusé, même si la porte a été réglée plus longue", async () => {
    const old = makePass({ issuedAt: seconds - 3_700, expiresAt: seconds + 20_000 });
    expect(await call("/etat", {}, { pass: old })).toMatchObject({ status: 403, body: { error: "pass_too_old" } });
  });

  it("l'en-tête de Cloudflare suffit aussi ; un en-tête du relais faux n'est pas rattrapé par lui", async () => {
    expect((await call("/etat", {}, { pass: null, headers: { "cf-access-jwt-assertion": pass } })).status).toBe(200);
    expect(await call("/etat", {}, { pass: "c-est-bon", headers: { "cf-access-jwt-assertion": pass } })).toMatchObject(refused);
  });

  it("clés publiques illisibles : refus, jamais un « oui » ; et les clés ne sont relues qu'une fois par minute", async () => {
    backend.gateDown = true;
    expect(await call("/etat")).toMatchObject({ status: 503, body: { error: "unverifiable" } });
    expect(await call("/etat")).toMatchObject({ status: 503, body: { error: "unverifiable" } });
    expect(backend.gateReads).toBe(1);
    backend.gateDown = false;
    advance(MINUTE);
    expect((await call("/etat")).status).toBe(200);
    for (let index = 0; index < 5; index += 1) await call("/etat", {}, { pass: makePass({ kid: `faux-${index}` }) });
    expect(backend.gateReads).toBe(2);
    // Cloudflare en panne plus tard : les clés déjà lues servent encore, six heures au plus.
    backend.gateDown = true;
    advance(5 * 60 * MINUTE);
    expect((await call("/etat", {}, { pass: makePass() })).status).toBe(200);
    advance(2 * 60 * MINUTE);
    expect((await call("/etat", {}, { pass: makePass() })).status).toBe(503);
  });

  it("une autre origine, ou aucune : refusé ; aucun autre site n'est autorisé à lire", async () => {
    for (const origin of ["https://autre.exemple", `${ORIGIN}.autre.exemple`, "null", null]) {
      expect(await call("/etat", {}, { origin })).toMatchObject({ status: 403, body: { error: "origin" } });
    }
    const allowed = await call("/etat");
    expect(allowed.status).toBe(200);
    expect(allowed.headers["access-control-allow-origin"]).toBeUndefined();
    expect(allowed.headers["cache-control"]).toBe("no-store");
    const preflight = await app.inject({ method: "OPTIONS", url: `${ADMIN_API_PREFIX}/etat`, headers: { origin: "https://autre.exemple", "access-control-request-method": "POST" } });
    expect(preflight.statusCode).toBe(404);
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
    // Les routes des membres, elles, ne changent pas.
    const member = await app.inject({ method: "OPTIONS", url: "/api/me", headers: { origin: "https://site.exemple", "access-control-request-method": "GET" } });
    expect(member.headers["access-control-allow-origin"]).toBe("https://site.exemple");
  });

  it("la porte seule montre des nombres : ni date, ni appareil, ni pays, ni geste possible", async () => {
    backend.reports = { count: 2, oldest: new Date(NOW.getTime() - 9 * 60 * MINUTE).toISOString() };
    backend.calls = { month: 200, day: 4, week: 35, weekDays: 7, renewal: "2027-02-03" };
    const { status, body } = await call("/etat");
    expect(status).toBe(200);
    expect(body).toEqual({
      brand: BRAND,
      now: NOW.toISOString(),
      passEndsAt: new Date(NOW.getTime() + 60 * MINUTE).toISOString(),
      mode: "open",
      until: null,
      numbers: { reports: 2, reportHoursLeft: 15, removals: 0, removalHoursLeft: null, dataRequests: null, messages: null, searchClosesInDays: 5 },
      search: "ok",
    });
    // Un second passkey posé avec la seule boîte e-mail ne donne donc rien de plus.
    for (const [path, wanted] of [["/aujourdhui", {}], ["/journal", {}], ["/session/fermer-tout", {}], ["/absence", { until: null, code: backend.code }]] as const) {
      expect(await call(path, wanted)).toMatchObject({ status: 401, body: { error: "session" } });
    }
  });
});

describe("Ouvrir une session", () => {
  it("mot de passe et code justes : une session, une alerte avec le mot et sans lien, une ligne au journal", async () => {
    const { status, body } = await login();
    expect(status).toBe(200);
    expect(body).toEqual({
      token: expect.stringMatching(/^[\w-]{43}$/),
      session: { openedAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 60 * MINUTE).toISOString(), readOnly: false, device: "iPhone, Safari", country: "France" },
    });
    expect(backend.emails).toHaveLength(1);
    expect(backend.emails[0]).toMatchObject({ to: ["tous-les-jours@boite-essai.example"], subject: "mirabelle · session ouverte" });
    expect(backend.emails[0]!.text).toContain("Votre mot : mirabelle");
    expect(backend.emails[0]!.text).toContain("iPhone, Safari, France");
    expect(backend.emails[0]!.text).not.toMatch(/https?:|www\.|\.fr|\.com|@/);
    expect(backend.journal.map((line) => line.action)).toEqual(["session_ouverte"]);
    // La base ne garde que l'empreinte du numéro.
    expect(JSON.stringify(backend.sessions)).not.toContain(body.token);
  });

  it("la clé du serveur ne change pas : après une connexion d'administration, une route de membre répond", async () => {
    const session = await openSession();
    expect((await call("/aujourdhui", {}, { session })).status).toBe(200);
    const member = backend.token(MEMBER_ID, "aal1");
    const response = await app.inject({ method: "GET", url: "/api/messages/status", headers: { authorization: `Bearer ${member}` } });
    expect(response.statusCode).toBe(200);
    expect([...backend.databaseKeys]).toEqual([`Bearer ${SERVICE_KEY}`]);
    expect([...backend.databaseKeys]).not.toContain(`Bearer ${ANON_KEY}`);
  });

  it("le compte d'administration est refusé sur les routes des membres et les anciennes routes, même site éteint", async () => {
    const outside = backend.token(ADMIN_ID, "aal2");
    for (const enabled of [true, false]) {
      settings.ADMIN_SITE_ENABLED = enabled;
      for (const [method, url] of [["GET", "/api/me"], ["GET", "/api/messages/status"], ["GET", "/api/admin/moderation"], ["POST", "/api/admin/moderation/actions"], ["POST", "/api/admin/moderation/remove-image"], ["POST", "/api/admin/moderation/remove-profile-part"]] as const) {
        expect((await app.inject({ method, url, headers: { authorization: `Bearer ${outside}` } })).statusCode, url).toBe(401);
      }
    }
  });

  it("un jeton de membre, ou un jeton d'administration obtenu ailleurs, n'est pas une session", async () => {
    for (const token of [backend.token(MEMBER_ID, "aal1"), backend.token(ADMIN_ID, "aal1"), backend.token(ADMIN_ID, "aal2")]) {
      expect(await call("/aujourdhui", {}, { session: token, headers: { authorization: `Bearer ${token}` } })).toMatchObject({ status: 401 });
    }
    expect(await call("/aujourdhui", {}, { session: "A".repeat(43) })).toMatchObject({ status: 401, body: { error: "session" } });
  });

  it("mot de passe faux ou code faux : la même réponse, qui ne dit jamais pourquoi", async () => {
    const wrongPassword = await login({}, "222222", "un autre mot de passe");
    const wrongCode = await login({}, "333333");
    expect(wrongPassword).toMatchObject({ status: 403, body: { error: "code_wrong", left: 4 } });
    expect(wrongCode).toMatchObject({ status: 403, body: { error: "code_wrong", left: 3 } });
    expect(Object.keys(wrongPassword.body)).toEqual(Object.keys(wrongCode.body));
    // La connexion commencée chez Supabase (« aal1 ») est refermée, elle seule.
    expect(backend.logouts.map((logout) => logout.scope)).toEqual(["local"]);
    expect(backend.emails).toHaveLength(0);
  });

  it("un code déjà servi ne sert pas deux fois", async () => {
    await openSession();
    expect(await login()).toMatchObject({ status: 403, body: { error: "code_used" } });
  });

  it("base muette au dernier moment : rien n'est ouvert, et la connexion se ferme aussi chez Supabase", async () => {
    backend.broken = "admin_open_session";
    expect(await login()).toMatchObject({ status: 503, body: { error: "unverifiable" } });
    expect(backend.logouts.at(-1)?.scope).toBe("global");
    expect(backend.sessions).toEqual([]);
  });

  it("cinq refus ferment tout 30 minutes, préviennent, et n'écrivent aucun nom", async () => {
    const session = await openSession();
    for (let index = 1; index <= 4; index += 1) expect((await login({}, `00000${index}`)).body).toMatchObject({ error: "code_wrong", left: 5 - index });
    expect(await login({}, "000005")).toMatchObject({ status: 423, body: { error: "locked" } });
    // Même le bon code, même la session déjà ouverte : tout est fermé.
    backend.code = "444444";
    expect(await login()).toMatchObject({ status: 423, body: { error: "locked" } });
    expect(await call("/aujourdhui", {}, { session })).toMatchObject({ status: 423, body: { error: "locked" } });
    expect((await call("/etat")).body).toMatchObject({ mode: "locked", until: new Date(NOW.getTime() + 30 * MINUTE).toISOString() });
    expect(backend.emails.filter((email) => email.subject.includes("cinq codes refusés"))).toHaveLength(1);
    expect(backend.logouts.at(-1)?.scope).toBe("global");
    const lines = backend.journal.filter((line) => line.action === "code_refuse");
    expect(lines).toHaveLength(5);
    expect(JSON.stringify(backend.journal)).not.toMatch(/@|"0000/);
    advance(30 * MINUTE + 1);
    expect((await call("/aujourdhui", {}, { session })).status).toBe(401);
    backend.code = "555555";
    expect((await login({ pass: makePass() })).status).toBe(200);
  });

  it("vingt essais lancés ensemble : cinq vérifiés au plus, et une alerte", async () => {
    const all = await Promise.all(Array.from({ length: 12 }, (_, index) => login({}, String(700_000 + index))));
    expect(all.filter(({ body }) => body.error === "code_wrong").length).toBeLessThanOrEqual(5);
    expect(all.some(({ status }) => status === 200)).toBe(false);
    expect((await call("/etat")).body.mode).toBe("locked");
    expect(backend.emails.filter((email) => email.subject.includes("cinq codes refusés"))).toHaveLength(1);
  });

  it("Supabase muet ou débordé : rien n'est vérifié, rien n'est compté, rien ne s'ouvre", async () => {
    for (const breakdown of ["authDown", "authTooMany"] as const) {
      backend[breakdown] = true;
      expect(await login()).toMatchObject({ status: 503, body: { error: "unverifiable" } });
      backend[breakdown] = false;
      expect(backend.state.attempts).toBe(0);
    }
    expect((await login()).status).toBe(200);
  });

  it.each([
    ["un générateur ajouté, même pas confirmé", () => void backend.factors.push(backend.factor("fa000000-0000-4000-8000-000000000099", "unverified")), "generateur_inconnu"],
    ["le compte absent de la table admins", () => void (backend.registered = false), "compte_non_inscrit"],
    ["un autre compte dans ADMIN_ACCOUNT_ID", () => void (settings.ADMIN_ACCOUNT_ID = "ad000000-0000-4000-8000-000000000002"), "autre_compte"],
  ])("anomalie : %s. Rien ne s'ouvre, tout se ferme, l'alerte part", async (_name, change, reason) => {
    change();
    expect(await login()).toMatchObject({ status: 403, body: { error: "code_wrong" } });
    expect(backend.emails.at(-1)?.subject).toBe("mirabelle · le compte a changé, le site est fermé");
    expect(backend.journal.find((line) => line.action === "session_fermee")).toMatchObject({ reason });
    expect(backend.logouts.at(-1)?.scope).toBe("global");
  });

  it("mot de passe changé par la boîte e-mail : le nouveau n'ouvre rien et prévient", async () => {
    const session = await openSession();
    backend.password = "un mot de passe de voleur";
    backend.code = "222222";
    expect(await login({}, "222222", "un mot de passe de voleur")).toMatchObject({ status: 403, body: { error: "code_wrong" } });
    expect(backend.emails.at(-1)?.text).toContain("Le mot de passe du compte d'administration a changé.");
    expect((await call("/aujourdhui", {}, { session })).status).toBe(401);
  });

  it("une seule session : la seconde ferme la première, et l'alerte le dit", async () => {
    const first = await openSession();
    backend.code = "222222";
    const second = await openSession();
    expect((await call("/aujourdhui", {}, { session: first })).status).toBe(401);
    expect((await call("/aujourdhui", {}, { session: second })).status).toBe(200);
    expect(backend.emails.at(-1)?.text).toContain("Une autre session était ouverte : elle vient de se fermer.");
  });

  it("aucune alerte confirmée : lecture seule, et fermer reste possible", async () => {
    backend.resend = "refused";
    const { body } = await login();
    expect(body.session.readOnly).toBe(true);
    const session = body.token as string;
    expect((await call("/aujourdhui", {}, { session })).status).toBe(200);
    backend.code = "222222";
    expect(await call("/absence", { until: "2027-01-21", code: "222222" }, { session })).toMatchObject({ status: 403, body: { error: "read_only" } });
    expect((await call("/session/fermer-tout", {}, { session })).status).toBe(200);
  });

  it("la notification sur l'iPhone suffit à confirmer, avec son interrupteur à elle", async () => {
    settings.RESEND_API_KEY = undefined;
    settings.ADMIN_ALERT_PUSH_ENABLED = true;
    expect((await login()).body.session.readOnly).toBe(false);
    expect(backend.pushes).toEqual(["Administration : session ouverte"]);
  });
});

describe("Garder une session", () => {
  it("61 minutes : fermée ; 16 minutes sans rien faire : fermée ; l'activité la garde", async () => {
    const session = await openSession();
    for (let index = 0; index < 5; index += 1) {
      advance(11 * MINUTE);
      expect((await call("/aujourdhui", {}, { session })).status).toBe(200);
    }
    advance(6 * MINUTE);
    pass = makePass({ issuedAt: Math.floor(NOW.getTime() / 1000), expiresAt: Math.floor(NOW.getTime() / 1000) + 3_600 });
    expect((await call("/aujourdhui", {}, { session, pass })).status).toBe(403); // le laissez-passer aussi a une heure
    expect((await call("/aujourdhui", {}, { session, pass: makePass() })).status).toBe(401);

    backend.code = "222222";
    pass = makePass();
    const other = await openSession();
    advance(16 * MINUTE);
    expect((await call("/aujourdhui", {}, { session: other })).status).toBe(401);
    expect(backend.sessions.map((row) => row.closed_reason)).toEqual(["une_heure", "inactivite"]);
  });

  it("un autre laissez-passer, même vrai : la session se ferme", async () => {
    const session = await openSession();
    expect((await call("/aujourdhui", {}, { session, pass: makePass({ id: "autre" }) })).status).toBe(401);
    expect((await call("/aujourdhui", {}, { session })).status).toBe(401);
    expect(backend.sessions[0]!.closed_reason).toBe("autre_laissez_passer");
  });

  it("un redémarrage du serveur ferme la session", async () => {
    const session = await openSession();
    forgetLive();
    expect((await call("/aujourdhui", {}, { session })).status).toBe(401);
    expect(backend.sessions[0]!.closed_reason).toBe("jeton_perdu");
  });

  it("un générateur ajouté pendant la session la ferme et prévient ; Supabase muet la refuse sans la fermer", async () => {
    const session = await openSession();
    backend.authDown = true;
    expect(await call("/aujourdhui", {}, { session })).toMatchObject({ status: 503, body: { error: "unverifiable" } });
    backend.authDown = false;
    expect((await call("/aujourdhui", {}, { session })).status).toBe(200);
    backend.factors.push(backend.factor("fa000000-0000-4000-8000-000000000099", "verified"));
    expect((await call("/aujourdhui", {}, { session })).status).toBe(401);
    expect(backend.emails.at(-1)?.text).toContain("application de codes inconnue");
  });

  it("« Fermer toutes mes sessions » : plus rien ne s'ouvre avec l'ancienne, et Supabase ferme aussi", async () => {
    const session = await openSession();
    expect((await call("/session/fermer-tout", {}, { session })).body).toEqual({ closed: true });
    expect((await call("/aujourdhui", {}, { session })).status).toBe(401);
    expect(backend.logouts.at(-1)?.scope).toBe("global");
    expect(backend.journal.at(-1)).toMatchObject({ action: "session_fermee", reason: "par_vous" });
  });

  it("« Fermer toutes mes sessions » marche même quand Supabase Auth ne répond pas ; le reste, non", async () => {
    const session = await openSession();
    backend.authDown = true;
    expect(await call("/aujourdhui", {}, { session })).toMatchObject({ status: 503, body: { error: "unverifiable" } });
    expect((await call("/session/fermer-tout", {}, { session })).body).toEqual({ closed: true });
    backend.authDown = false;
    expect(await call("/aujourdhui", {}, { session })).toMatchObject({ status: 401, body: { error: "session" } });
  });

  it("trop de demandes : 429, compté dans la base", async () => {
    for (let index = 0; index < 15; index += 1) await login({}, backend.code, PASSWORD);
    expect(await login()).toMatchObject({ status: 429, body: { error: "limited" } });
  });
});

describe("Un geste sensible demande un code à lui", () => {
  const until = "2027-01-21";

  it("sans code, avec celui de la connexion, un code déjà servi à un autre geste ou un code faux : rien n'est fait", async () => {
    const session = await openSession();
    expect(await call("/absence", { until }, { session })).toMatchObject({ status: 403, body: { error: "code_needed" } });
    expect(await call("/absence", { until, code: backend.code }, { session })).toMatchObject({ status: 403, body: { error: "code_used", left: 4 } });
    expect(await call("/absence", { until, code: "999999" }, { session })).toMatchObject({ status: 403, body: { error: "code_wrong", left: 3 } });
    expect(backend.state.absence_since).toBeNull();
    expect(backend.journal.filter((line) => line.action === "mode_absence")).toEqual([]);
  });

  it("code neuf : la ligne au journal, le geste, l'alerte ; et le même code ne sert pas au geste suivant", async () => {
    const session = await openSession();
    backend.code = "222222";
    expect((await call("/absence", { until, code: "222222" }, { session })).body).toEqual({ until });
    expect(backend.state).toMatchObject({ absence_until: until });
    expect(backend.journal.at(-1)).toMatchObject({ kind: "g", action: "mode_absence", outcome: "done", old_value: "eteint", new_value: until, code_asked: true, account_id: ADMIN_ID });
    expect(await call("/absence", { until: null, code: "222222" }, { session })).toMatchObject({ body: { error: "code_used" } });
    backend.code = "333333";
    expect((await call("/absence", { until: null, code: "333333" }, { session })).status).toBe(200);
    expect(backend.journal.at(-1)).toMatchObject({ old_value: until, new_value: "eteint" });
  });

  it("une date de retour passée, d'aujourd'hui ou au-delà de deux mois est refusée", async () => {
    const session = await openSession();
    for (const wrong of ["2027-01-14", "2027-01-01", "2027-04-01", "demain", 12]) expect((await call("/absence", { until: wrong, code: "222222" }, { session })).status).toBe(400);
  });

  it("le journal ne s'écrit pas : le geste n'a pas lieu", async () => {
    const session = await openSession();
    backend.code = "222222";
    const rpc = vi.spyOn(app.supabaseAdmin, "rpc");
    const real = rpc.getMockImplementation() ?? Object.getPrototypeOf(app.supabaseAdmin).rpc;
    rpc.mockImplementation(function (this: unknown, ...args: any[]) {
      return real.apply(app.supabaseAdmin, args[0] === "admin_note" ? ["admin_inconnue", {}] : args);
    } as never);
    expect((await call("/absence", { until, code: "222222" }, { session })).status).toBe(503);
    expect(backend.state.absence_since).toBeNull();
    rpc.mockRestore();
  });

  it("niveau 2 : dix minutes après un code, jamais avec celui de la connexion, plus à la onzième", async () => {
    // Aucune route de niveau 2 n'existe encore : une route d'essai, par le vrai point de contrôle.
    await app.close();
    app = await buildApp({ logger: false });
    const done: number[] = [];
    const { z } = await import("zod");
    adminRoute(app, { path: "/essai", action: "essai", access: "session", level: 2, limit: { hour: 30, day: 30 }, journal: true, body: z.object({ code: z.string().optional() }), handler: async ({ reply }) => (done.push(1), reply.send({ ok: true })) });
    await app.ready();
    const session = await openSession();
    expect(await call("/essai", {}, { session })).toMatchObject({ status: 403, body: { error: "code_needed" } });
    backend.code = "222222";
    expect((await call("/essai", { code: "222222" }, { session })).status).toBe(200);
    advance(9 * MINUTE);
    expect((await call("/essai", {}, { session })).status).toBe(200);
    advance(2 * MINUTE);
    expect(await call("/essai", {}, { session })).toMatchObject({ status: 403, body: { error: "code_needed" } });
    expect(done).toHaveLength(2);
  });
});

describe("Une route mal déclarée empêche le serveur de démarrer", () => {
  const good = { path: "/essai", action: "essai", access: "session", level: 1, limit: { hour: 1, day: 1 }, journal: true, body: {} as never, handler: async () => null } as const;
  it.each([
    ["sans niveau", { level: undefined }],
    ["niveau 3", { level: 3 }],
    ["sans limite", { limit: undefined }],
    ["limite nulle", { limit: { hour: 0, day: 10 } }],
    ["sans ligne de journal", { journal: undefined }],
    ["un geste dispensé de journal", { journal: { none: "pressé" } }],
    ["une dispense sans raison", { level: 0, journal: { none: "" } }],
    ["un geste sans session", { access: "login" }],
  ])("%s", (_name, change) => {
    expect(() => assertAdminRoute({ ...good, ...change } as never)).toThrow();
  });

  it("bien déclarée, elle passe ; ajoutée à côté du point de contrôle, elle arrête tout", async () => {
    expect(() => assertAdminRoute(good as never)).not.toThrow();
    await app.close();
    app = await buildApp({ logger: false });
    const { ADMIN_PREFLIGHT } = await import("../src/lib/admin/guard.js");
    expect(() => app.get(`${ADMIN_API_PREFIX}/en-douce`, async () => "oui")).toThrow("hors du point de contrôle");
    expect(() => app.post(`${ADMIN_API_PREFIX}/en-douce`, { config: { adminRoute: {} } }, async () => "oui")).toThrow("hors du point de contrôle");
    expect(() => app.post(`${ADMIN_API_PREFIX}/en-douce`, { config: { adminRoute: ADMIN_PREFLIGHT } }, async () => "oui")).toThrow("hors du point de contrôle");
  });
});

describe("« Aujourd'hui » et « Sécurité »", () => {
  it("les détails, la dernière visite et les essais refusés", async () => {
    backend.reports = { count: 1, oldest: new Date(NOW.getTime() - 30 * 60 * MINUTE).toISOString() };
    const due = (hours: number, state = "open") => ({ state, due_at: new Date(NOW.getTime() + hours * 60 * MINUTE).toISOString() });
    backend.removals = [due(40), due(20), due(2, "removed")];
    await openSession();
    advance(5 * MINUTE);
    backend.code = "222222";
    await login({}, "999999");
    const session = await openSession();
    const { body } = await call("/aujourdhui", {}, { session });
    expect(body).toMatchObject({
      session: { readOnly: false, device: "iPhone, Safari", country: "France" },
      reports: { count: 1, hoursLeft: -7 },
      // Deux demandes de retrait ouvertes ; la plus urgente d'abord, celle déjà traitée ne compte pas.
      removals: { count: 2, hoursLeft: 19 },
      search: { state: "ok", closesInDays: null, closesOn: null, used: 60, perDay: 4, renewsOn: "2027-02-03" },
      lastVisit: { session: { device: "iPhone, Safari", country: "France" }, refusedSince: 1 },
    });
  });

  it("le journal : complet, filtré, par pages ; une ligne qui manque se voit et prévient", async () => {
    const session = await openSession();
    for (let index = 0; index < 60; index += 1) backend.journal.push({ ...backend.journal[0], n: (backend.state.last_number += 1), kind: "g", action: "mode_absence" });
    const first = (await call("/journal", {}, { session })).body;
    expect(first).toMatchObject({ complete: true, first: 1, last: 61, more: true });
    expect(first.lines).toHaveLength(50);
    expect(first.lines[0].n).toBe(61);
    expect(Object.keys(first.lines[0])).not.toContain("account_id");
    const second = (await call("/journal", { before: first.lines.at(-1).n }, { session })).body;
    expect(second.lines.map((line: { n: number }) => line.n)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect((await call("/journal", { kind: "c" }, { session })).body.lines.map((line: { action: string }) => line.action)).toEqual(["session_ouverte"]);
    backend.journal.splice(5, 1);
    expect((await call("/journal", {}, { session })).body.complete).toBe(false);
    expect(backend.emails.at(-1)?.subject).toBe("mirabelle · il manque des lignes au journal");
    expect(FACTOR_ID).toBeTruthy();
  });
});
