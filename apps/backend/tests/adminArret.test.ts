import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// L'arrêt d'urgence (fiche rouge), le mode absence qu'il allume, les deux
// passages du jour et l'installation des codes. Réseau imité (tests/fakeAdminBackend.ts).
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { ALPHABET, LENGTH, makeStopSheet } from "../scripts/fiche-rouge.js";
import { absenceActive, autoHideThreshold } from "../src/lib/admin/absence.js";
import { parisDateTime, parisNow } from "../src/lib/admin/clock.js";
import { REFUSAL, resetLockAlert } from "../src/lib/admin/codes.js";
import { ADMIN_API_PREFIX, enrollOpenUntil } from "../src/lib/admin/config.js";
import { adminDailyTick, resetAdminDaily, startAdminDaily } from "../src/lib/admin/daily.js";
import { resetGateKeys } from "../src/lib/admin/gate.js";
import { forgetLive } from "../src/lib/admin/identity.js";
import { searchClosesInDays } from "../src/lib/admin/numbers.js";
import { normalizeStopSecret, resetStop, STOP_ALPHABET, STOP_SECRET_LENGTH, stopSecretHash } from "../src/lib/admin/stop.js";
import { isStoppedInMemory } from "../src/lib/admin/stopFlag.js";
import { scrubEvent } from "../src/lib/sentry.js";
import { resetInstallation } from "../src/routes/adminInstallation.js";
import { resetStopCounter } from "../src/routes/adminArret.js";
import { ADMIN_EMAIL, ADMIN_ID, ADMIN_SETTINGS, FACTOR_ID, FakeAdminBackend, makePass, MEMBER_ID, ORIGIN, PASSWORD, PASSWORD_MARK, TOKEN_MARK, type AdminSettings } from "./fakeAdminBackend.js";

const NOW = new Date("2027-01-14T07:12:00Z"); // 8 h 12 à Paris
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SECRET = "abcde-fghjk-lmnpq-rstuv-wxyz2";

let backend: FakeAdminBackend;
let app: FastifyInstance;
let logs: string;
let pass: string;

async function call(path: string, body: unknown = {}, session?: string) {
  const response = await app.inject({
    method: "POST",
    url: `${ADMIN_API_PREFIX}${path}`,
    headers: { "content-type": "application/json", origin: ORIGIN, "x-admin-gate": pass, ...(session ? { "x-admin-session": session } : {}) },
    payload: JSON.stringify(body),
  });
  expect(response.body).not.toContain(TOKEN_MARK);
  expect(response.body).not.toContain(ADMIN_EMAIL);
  return { status: response.statusCode, body: response.json() as Record<string, any> };
}
const press = (secret = SECRET) =>
  app.inject({ method: "POST", url: `/arret/${secret}`, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "" });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const key of Object.keys(settings)) delete settings[key];
  Object.assign(settings, ADMIN_SETTINGS satisfies AdminSettings);
  backend = new FakeAdminBackend();
  backend.install();
  resetGateKeys();
  resetLockAlert();
  resetStop();
  resetStopCounter();
  resetAdminDaily();
  resetInstallation();
  forgetLive();
  REFUSAL.minimumMs = 0;
  logs = "";
  app = await buildApp({ logger: { level: "trace", stream: { write: (line: string) => void (logs += line) } } });
  await app.ready();
  pass = makePass();
});

afterEach(async () => {
  resetStop();
  resetAdminDaily();
  await app.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  expect(logs).not.toMatch(/abcde|ABCDE/);
  expect(logs).not.toContain("boite-essai");
});

describe("La fiche rouge", () => {
  it("ouvrir l'adresse ne ferme rien ; le bouton ferme tout, prévient et allume le mode absence", async () => {
    const { body } = await call("/session/ouvrir", { password: PASSWORD, code: backend.code });
    const asked = await app.inject({ method: "GET", url: `/arret/${SECRET}` });
    expect(asked.statusCode).toBe(200);
    expect(asked.body).toContain("Tout fermer");
    expect(asked.headers["content-security-policy"]).toMatch(/^default-src 'none'; style-src 'sha256-[^']+'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'$/);
    expect(asked.body).not.toMatch(/<script|https?:/);
    expect(backend.state.site_open).toBe(true);

    const done = await press();
    expect(done.statusCode).toBe(200);
    expect(done.body).toContain("Tout est fermé");
    expect(backend.state).toMatchObject({ site_open: false, absence_until: null });
    expect((await call("/aujourdhui", {}, body.token)).status).toBe(423);
    expect((await call("/session/ouvrir", { password: PASSWORD, code: "222222" })).body).toEqual({ error: "stopped" });
    expect((await call("/etat")).body).toMatchObject({ mode: "stopped", numbers: null });
    expect(backend.logouts.at(-1)?.scope).toBe("global");
    expect(backend.emails.filter((email) => email.subject.includes("arrêt d'urgence"))).toHaveLength(1);
    await press();
    expect(backend.emails.filter((email) => email.subject.includes("arrêt d'urgence"))).toHaveLength(1);
    expect(await autoHideThreshold(app)).toBe(1);
  });

  it("marche site éteint, sans porte ni origine ; et n'existe pas sans empreinte", async () => {
    settings.ADMIN_SITE_ENABLED = false;
    expect((await press("ABCDEFGHJKLMNPQRSTUVWXYZ2")).body).toContain("Tout est fermé");
    settings.ADMIN_STOP_HASH = undefined;
    expect((await press()).statusCode).toBe(404);
  });

  it("une mauvaise adresse répond comme une adresse inconnue, sans toucher la base", async () => {
    const unknown = (await app.inject({ method: "GET", url: "/inconnue" })).json();
    for (const wrong of ["abcde-fghjk-lmnpq-rstuv-wxyz3", "abcde", "x".repeat(2_000), "%00", "0".repeat(25)]) {
      const response = await app.inject({ method: "GET", url: `/arret/${wrong}` });
      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(response.statusCode).toBeLessThan(500);
      if (response.statusCode === 404) expect(response.json()).toEqual(unknown);
      expect((await press(wrong)).statusCode).toBeLessThan(500);
    }
    expect(backend.databaseKeys.size).toBe(0);
    expect(backend.state.site_open).toBe(true);
  });

  it("depuis un appareil neuf, pendant mille appels par minute, l'arrêt passe", async () => {
    // Le filet commun (300 appels par minute) est coupé pendant les tests : allumé ici.
    vi.stubEnv("NODE_ENV", "production");
    const busy = await buildApp({ logger: false });
    try {
      const statuses = await Promise.all(Array.from({ length: 1_000 }, async () => (await busy.inject({ method: "GET", url: "/health/deep" })).statusCode));
      expect(statuses.filter((status) => status === 429)).toHaveLength(700);
      const wrong = await busy.inject({ method: "POST", url: "/arret/abcde-fghjk-lmnpq-rstuv-wxyz3" });
      expect(wrong.statusCode).toBe(404);
      const real = await busy.inject({ method: "POST", url: `/arret/${SECRET}`, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "" });
      expect(real.body).toContain("Tout est fermé");
      expect(backend.state.site_open).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      await busy.close();
    }
  });

  it("base muette : fermé de mémoire, la page le dit ; la base revient, l'arrêt y est écrit", async () => {
    const { body } = await call("/session/ouvrir", { password: PASSWORD, code: backend.code });
    backend.databaseDown = true;
    expect((await press()).body).toContain("Revenez à cette adresse dans dix minutes");
    expect(isStoppedInMemory()).toBe(true);
    backend.databaseDown = false;
    expect(await call("/aujourdhui", {}, body.token)).toMatchObject({ status: 423, body: { error: "stopped" } });
    expect((await call("/etat")).body.mode).toBe("stopped");
    expect((await press()).body).toContain("Tout est fermé");
    expect(isStoppedInMemory()).toBe(false);
    expect(backend.state.site_open).toBe(false);
  });

  it("la fiche : la commande donne une adresse et son empreinte, que le serveur reconnaît", () => {
    expect([ALPHABET, LENGTH]).toEqual([STOP_ALPHABET, STOP_SECRET_LENGTH]);
    const { address, hash } = makeStopSheet("https://serveur-essai.exemple");
    const printed = /^https:\/\/serveur-essai\.exemple\/arret\/((?:[A-Z2-9]{5}-){4}[A-Z2-9]{5})$/.exec(address)![1]!;
    expect(stopSecretHash(normalizeStopSecret(printed.toLowerCase().replaceAll("-", " "))!)).toBe(hash);
    expect(makeStopSheet("https://serveur-essai.exemple").address).not.toBe(address);
    for (const wrong of ["http://serveur-essai.exemple", "https://serveur-essai.exemple/chemin"]) expect(() => makeStopSheet(wrong)).toThrow();
  });

  it("l'adresse ne part pas chez Sentry", () => {
    const event = scrubEvent({ type: undefined, request: { url: `https://serveur-essai.exemple/arret/${SECRET}`, method: "POST" }, breadcrumbs: [{ data: { url: `/ARRET/${SECRET}?x=1` } }] });
    expect(JSON.stringify(event)).not.toMatch(/abcde/i);
    expect(event.request?.url).toBe("https://serveur-essai.exemple/arret/:secret");
  });
});

describe("Le mode absence dans l'app", () => {
  it("s'éteint seul le jour du retour", () => {
    const since = "2027-01-10T08:00:00Z";
    expect(absenceActive(null, null)).toBe(false);
    expect(absenceActive(since, null)).toBe(true);
    expect(absenceActive(since, "2027-01-15")).toBe(true);
    expect(absenceActive(since, "2027-01-14")).toBe(false);
  });

  it("un seul signalement masque pendant l'absence, trois sinon ; site jamais installé : la base n'est pas lue", async () => {
    expect(await autoHideThreshold(app)).toBe(3);
    Object.assign(backend.state, { absence_since: NOW.toISOString(), absence_until: "2027-01-20" });
    expect(await autoHideThreshold(app)).toBe(1);
    backend.databaseDown = true;
    expect(await autoHideThreshold(app)).toBe(3);
    backend.databaseDown = false;
    const reads = vi.spyOn(app.supabaseAdmin, "from");
    settings.ADMIN_SITE_ENABLED = false;
    settings.ADMIN_STOP_HASH = undefined;
    expect(await autoHideThreshold(app)).toBe(3);
    expect(reads).not.toHaveBeenCalled();
  });
});

describe("Les deux passages du jour", () => {
  const at = (text: string) => vi.setSystemTime(new Date(text));

  it("8 h : des nombres seulement, une fois ; pas la nuit ; pas site éteint", async () => {
    backend.reports = { count: 2, oldest: new Date(NOW.getTime() - 9 * HOUR).toISOString() };
    backend.calls = { month: 200, day: 4, week: 35, weekDays: 7, renewal: "2027-02-03" };
    at("2027-01-14T05:30:00Z");
    expect(await adminDailyTick(app)).toBe("nothing");
    at("2027-01-14T07:12:00Z");
    settings.ADMIN_SITE_ENABLED = false;
    expect(await adminDailyTick(app)).toBe("nothing");
    expect(startAdminDaily(app)).toBe(false);
    settings.ADMIN_SITE_ENABLED = true;
    expect(await adminDailyTick(app)).toBe("done");
    expect(await adminDailyTick(app)).toBe("nothing");
    expect(backend.emails).toHaveLength(1);
    expect(backend.emails[0]!.subject).toBe("mirabelle · ce qui vous attend");
    expect(backend.emails[0]!.text).toContain("2 signalements à traiter ; pour le plus ancien, il reste 15 heures.");
    expect(backend.emails[0]!.text).toContain("la recherche fermera dans 5 jours.");
    expect(backend.emails[0]!.text).not.toMatch(/https?:|@/);
  });

  it("l'heure est celle de Paris, été comme hiver", () => {
    expect(parisNow(new Date("2027-01-14T07:00:00Z")).hour).toBe(8);
    expect(parisNow(new Date("2027-07-14T06:00:00Z")).hour).toBe(8);
    expect(parisDateTime("2027-01-12 18:30")).toBe(Date.parse("2027-01-12T17:30:00Z"));
    expect(parisDateTime("2027-07-12T18:30")).toBe(Date.parse("2027-07-12T16:30:00Z"));
    expect(parisDateTime("2027-03-28 02:30")).toBeNull();
    expect(parisDateTime("bientôt")).toBeNull();
  });

  it("19 h : seulement si un signalement passe ses 24 heures avant le lendemain matin", async () => {
    at("2027-01-14T18:05:00Z");
    backend.reports = { count: 1, oldest: new Date(Date.now() - 5 * HOUR).toISOString() };
    expect(await adminDailyTick(app)).toBe("done");
    expect(backend.emails).toHaveLength(0);
    at("2027-01-15T18:05:00Z");
    backend.reports = { count: 1, oldest: new Date(Date.now() - 14 * HOUR).toISOString() };
    expect(await adminDailyTick(app)).toBe("done");
    expect(backend.emails.at(-1)?.text).toContain("les 24 heures promises finissent avant demain matin");
  });

  it("une demande de retrait d'image : dite à 8 h, et à 19 h si ses 48 heures finissent avant le matin", async () => {
    at("2027-01-14T07:12:00Z");
    backend.removals = [{ state: "open", due_at: new Date(Date.now() + 23 * HOUR).toISOString() }];
    expect(await adminDailyTick(app)).toBe("done");
    expect(backend.emails.at(-1)!.text).toContain("1 demande de retrait d'image ; pour la plus urgente, il reste 23 heures.");
    at("2027-01-14T18:05:00Z");
    expect(await adminDailyTick(app)).toBe("done");
    expect(backend.emails.at(-1)!.subject).toBe("mirabelle · un délai finit bientôt");
    expect(backend.emails.at(-1)!.text).toContain("ses 48 heures finissent avant demain matin");
  });

  it("base muette à 8 h : rien n'est perdu, le passage a lieu au battement suivant", async () => {
    backend.databaseDown = true;
    expect(await adminDailyTick(app)).toBe("nothing");
    backend.databaseDown = false;
    expect(await adminDailyTick(app)).toBe("done");
    expect(backend.emails[0]!.text).toContain("Rien ne vous attend.");
  });

  it("la date de fermeture de la recherche : au rythme de la semaine, et jamais après le nouveau cycle", () => {
    const numbers = { month_calls: 200, week_calls: 35, week_days: 7, next_renewal: "2027-02-03" };
    expect(searchClosesInDays(numbers, 225, NOW.getTime())).toBe(5);
    expect(searchClosesInDays(numbers, 1_000, NOW.getTime())).toBeNull();
    expect(searchClosesInDays({ ...numbers, week_calls: 0 }, 225, NOW.getTime())).toBeNull();
    expect(searchClosesInDays({ ...numbers, month_calls: 225 }, 225, NOW.getTime())).toBe(0);
    expect(searchClosesInDays({ ...numbers, month_calls: 6, week_calls: 6, week_days: 0.1 }, 225, NOW.getTime())).toBeNull();
  });
});

describe("L'installation des codes", () => {
  const until = "2027-01-14 10:00"; // une heure et 48 minutes plus tard
  beforeEach(() => {
    settings.ADMIN_SITE_ENABLED = false;
    settings.ADMIN_ENROLL_UNTIL = until;
    settings.ADMIN_FACTOR_IDS = "";
    settings.ADMIN_PASSWORD_MARK = "";
  });

  it("ouverte deux heures au plus ; une minute après son heure, elle n'existe plus", async () => {
    expect(enrollOpenUntil({ ADMIN_ENROLL_UNTIL: "2027-01-14 10:13" }, NOW.getTime())).toBeNull();
    expect((await call("/etat")).body).toMatchObject({ mode: "enroll", until: "2027-01-14T09:00:00.000Z" });
    expect((await call("/session/ouvrir", { password: PASSWORD, code: "111111" })).body).toEqual({ error: "enrolling" });
    vi.setSystemTime(new Date("2027-01-14T09:01:00Z"));
    pass = makePass();
    expect((await call("/installation/ouvrir", { password: PASSWORD })).status).toBe(404);
    settings.ADMIN_SITE_ENABLED = true;
    settings.ADMIN_FACTOR_IDS = FACTOR_ID;
    settings.ADMIN_PASSWORD_MARK = PASSWORD_MARK;
    expect((await call("/installation/ouvrir", { password: PASSWORD })).body).toEqual({ error: "not_enrolling" });
  });

  it("la première fois : préparer, confirmer par un code, et recopier deux valeurs", async () => {
    backend.factors = [backend.factor("fa000000-0000-4000-8000-000000000098", "unverified")];
    const { body } = await call("/installation/ouvrir", { password: PASSWORD });
    expect(body).toMatchObject({ registered: true, passwordMark: PASSWORD_MARK, factors: [] });
    const prepared = (await call("/installation/preparer", {}, body.token)).body;
    expect(prepared).toEqual({ factorId: expect.any(String), secret: "JBSWY3DPEHPK3PXP", uri: expect.stringMatching(/^otpauth:\/\/totp\//) });
    // L'essai abandonné a été retiré : il aurait fermé le site.
    expect(backend.factors.map((factor) => factor.id)).toEqual([prepared.factorId]);
    expect((await call("/installation/confirmer", { factorId: prepared.factorId, code: "999999" }, body.token)).body).toMatchObject({ error: "code_wrong", left: 4 });
    expect(backend.journal.at(-1)).toMatchObject({ action: "generateur_ajoute", outcome: "failed" });
    const confirmed = (await call("/installation/confirmer", { factorId: prepared.factorId, code: backend.code }, body.token)).body;
    expect(confirmed).toMatchObject({ factors: [{ id: prepared.factorId }], passwordMark: PASSWORD_MARK });
    expect(backend.emails.at(-1)?.text).toContain("Une application de codes vient d'être ajoutée");

    // Recopiées chez Render, elles ouvrent le site.
    Object.assign(settings, { ADMIN_SITE_ENABLED: true, ADMIN_ENROLL_UNTIL: "", ADMIN_FACTOR_IDS: confirmed.factors[0].id, ADMIN_PASSWORD_MARK: confirmed.passwordMark });
    backend.code = "222222";
    expect((await call("/session/ouvrir", { password: PASSWORD, code: "222222" })).status).toBe(200);
  });

  it("un générateur existe déjà : son code est exigé, et la réponse ne dit pas ce qui manque", async () => {
    expect((await call("/installation/ouvrir", { password: PASSWORD })).body).toEqual({ error: "code_wrong", left: 4 });
    expect((await call("/installation/ouvrir", { password: "autre" })).body).toEqual({ error: "code_wrong", left: 3 });
    const { body } = await call("/installation/ouvrir", { password: PASSWORD, code: backend.code });
    expect(body.factors).toEqual([{ id: FACTOR_ID, addedAt: expect.any(String) }]);
    // Le dernier ne se retire pas ; après un second, l'ancien iPhone, si.
    expect((await call("/installation/retirer", { factorId: FACTOR_ID }, body.token)).body).toEqual({ error: "last_factor" });
    const { factorId } = (await call("/installation/preparer", {}, body.token)).body;
    backend.code = "222222";
    await call("/installation/confirmer", { factorId, code: "222222" }, body.token);
    expect((await call("/installation/retirer", { factorId: FACTOR_ID }, body.token)).body.factors).toEqual([{ id: factorId, addedAt: expect.any(String) }]);
  });

  it("changer le mot de passe : 16 caractères au moins, et l'empreinte change", async () => {
    const { body } = await call("/installation/ouvrir", { password: PASSWORD, code: backend.code });
    expect((await call("/installation/mot-de-passe", { password: "trop court" }, body.token)).status).toBe(400);
    const changed = await call("/installation/mot-de-passe", { password: "huit bateaux de papier bleu" }, body.token);
    expect(changed.body.passwordMark).toMatch(/^[0-9a-f]{32}$/);
    expect(changed.body.passwordMark).not.toBe(PASSWORD_MARK);
    expect(backend.password).toBe("huit bateaux de papier bleu");
  });

  it("sans session d'installation, avec un autre laissez-passer ou un autre compte : rien", async () => {
    const { body } = await call("/installation/ouvrir", { password: PASSWORD, code: backend.code });
    expect((await call("/installation/preparer", {})).status).toBe(401);
    const same = pass;
    pass = makePass({ id: "autre" });
    expect((await call("/installation/preparer", {}, body.token)).status).toBe(401);
    pass = same;
    expect((await call("/installation/preparer", {}, body.token)).status).toBe(200);
    settings.ADMIN_ACCOUNT_ID = MEMBER_ID;
    expect((await call("/installation/ouvrir", { password: PASSWORD, code: "222222" })).body).toMatchObject({ error: "code_wrong" });
    expect(ADMIN_ID).not.toBe(MEMBER_ID);
  });

  it("après un arrêt d'urgence, elle s'ouvre encore : c'est par là qu'on revient", async () => {
    settings.ADMIN_ENROLL_UNTIL = "";
    await press();
    settings.ADMIN_ENROLL_UNTIL = until;
    expect((await call("/etat")).body.mode).toBe("enroll");
    expect((await call("/installation/ouvrir", { password: PASSWORD, code: backend.code })).status).toBe(200);
  });
});
