import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Le même parcours, avec les VRAIES fonctions des migrations 0070 et 0078 : la preuve
// que la base imitée par tests/fakeAdminBackend.ts dit la même chose. Sauté
// partout, sauf sur un ordinateur qui a une base d'essai locale et jetable :
//
//   ADMIN_TEST_PSQL="psql -h /chemin -p 5462 -d ma_base" npx vitest run tests/adminVraieBase.test.ts
//
// Le journal ne s'efface pas : refaire la base après chaque passage.
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { REFUSAL } from "../src/lib/admin/codes.js";
import { ADMIN_API_PREFIX } from "../src/lib/admin/config.js";
import { real, sql, withDatabase } from "./baseReelle.js";
import { ADMIN_ID, ADMIN_SETTINGS, FakeAdminBackend, makePass, MEMBER_ID, ORIGIN, PASSWORD } from "./fakeAdminBackend.js";

describe.skipIf(!withDatabase)("Le parcours entier sur une vraie base", () => {
  let backend: FakeAdminBackend;
  let app: FastifyInstance;
  let pass: string;
  const call = async (path: string, body: unknown = {}, session?: string) => {
    const response = await app.inject({
      method: "POST",
      url: `${ADMIN_API_PREFIX}${path}`,
      headers: { "content-type": "application/json", origin: ORIGIN, "x-admin-gate": pass, "user-agent": "iPhone Safari/604", ...(session ? { "x-admin-session": session } : {}) },
      payload: JSON.stringify(body),
    });
    return { status: response.statusCode, body: response.json() as Record<string, any> };
  };

  beforeAll(async () => {
    sql(`insert into auth.users (id, email, encrypted_password) values ('${ADMIN_ID}', 'porte@boite-essai.example', '${PASSWORD}') on conflict (id) do nothing;
      insert into admins (user_id) values ('${ADMIN_ID}') on conflict do nothing;
      update admin_state set site_open = false; update admin_state set site_open = true;`);
    Object.assign(settings, ADMIN_SETTINGS);
    REFUSAL.minimumMs = 0;
    backend = new FakeAdminBackend();
    backend.real = real;
    backend.install();
    app = await buildApp({ logger: false });
    pass = makePass();
  });
  afterAll(async () => {
    await app?.close();
    vi.unstubAllGlobals();
  });

  it("entrer, lire, un geste avec un code, cinq refus, l'arrêt, la réouverture, un journal complet", async () => {
    expect((await call("/etat")).body).toMatchObject({ mode: "open", numbers: { reports: 0, searchClosesInDays: null }, search: "ok" });
    const opened = await call("/session/ouvrir", { password: PASSWORD, code: "111111" });
    expect(opened).toMatchObject({ status: 200, body: { session: { readOnly: false, device: "iPhone, Safari", country: "France" } } });
    const session = opened.body.token as string;
    expect((await call("/aujourdhui", {}, session)).body).toMatchObject({ reports: { count: 0, oldest: null }, search: { used: 0 } });

    const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    expect((await call("/absence", { until, code: "111111" }, session)).body).toEqual({ error: "code_used", left: 4 });
    backend.code = "222222";
    expect((await call("/absence", { until, code: "222222" }, session)).body).toEqual({ until });
    const journal = (await call("/journal", {}, session)).body;
    expect(journal).toMatchObject({ complete: true, absence: { active: true, until } });
    expect(journal.lines.slice(0, 3).map((line: any) => [line.action, line.newValue, line.codeAsked])).toEqual([
      ["mode_absence", until, true],
      ["code_refuse", "1_sur_5", true],
      ["session_ouverte", null, true],
    ]);

    for (let left = 4; left >= 1; left -= 1) expect((await call("/session/ouvrir", { password: PASSWORD, code: `90000${left}` })).body).toEqual({ error: "code_wrong", left });
    expect((await call("/session/ouvrir", { password: PASSWORD, code: "900000" })).body).toEqual({ error: "locked" });
    expect((await call("/aujourdhui", {}, session)).status).toBe(423);
    expect((await call("/etat")).body.mode).toBe("locked");

    const stopped = await app.inject({ method: "POST", url: "/arret/ABCDEFGHJKLMNPQRSTUVWXYZ2" });
    expect(stopped.body).toContain("Tout est fermé");
    expect((await call("/etat")).body.mode).toBe("stopped");
    sql("update admin_state set site_open = true;");
    backend.code = "333333";
    const again = await call("/session/ouvrir", { password: PASSWORD, code: "333333" });
    expect(again.status).toBe(200);
    expect((await call("/journal", {}, again.body.token)).body).toMatchObject({ complete: true, absence: { active: false, until: null } });
    expect((await call("/session/fermer-tout", {}, again.body.token)).body).toEqual({ closed: true });
    expect((await call("/journal", {}, again.body.token)).status).toBe(401);
  });

  it("Retours : lire, répondre, annuler, laisser partir, ranger ; le membre visé n'est rangé que dans la base", async () => {
    sql(`insert into auth.users (id, email) values ('${MEMBER_ID}', 'membre@boite-essai.example') on conflict (id) do nothing;
      insert into profiles (id, display_name) values ('${MEMBER_ID}', 'Membre') on conflict (id) do nothing;
      select * from support_write('${MEMBER_ID}', null, 'problem', 'fr', 'La recherche tourne et rien ne vient.', '{"errorCode":"503 search_paused"}');`);
    sql("update admin_state set site_open = true;");
    backend.code = "444444";
    const session = (await call("/session/ouvrir", { password: PASSWORD, code: "444444" })).body.token as string;
    expect((await call("/aujourdhui", {}, session)).body).toMatchObject({ messages: { count: 1, hoursLeft: 71 }, dataRequests: { count: 0 } });
    const { items } = (await call("/retours", { state: "waiting" }, session)).body;
    // Un compte tout neuf : la base n'a pas encore son pseudo, et la liste s'ouvre quand même.
    expect(items).toMatchObject([{ username: null, topic: "problem" }]);
    sql(`update profiles set username = 'membre_essai' where id = '${MEMBER_ID}';`);
    const { number } = items[0];
    expect((await call("/retours/ouvrir", { number }, session)).body).toMatchObject({ username: "membre_essai", state: "waiting", attached: { errorCode: "503 search_paused" }, messages: [{ fromTeam: false }] });
    const first = (await call("/retours/repondre", { number, text: "Bonjour, tout est revenu." }, session)).body;
    expect((await call("/retours/repondre", { number, text: "Encore" }, session)).body).toEqual({ error: "pending" });
    expect((await call("/retours/annuler", { number, id: first.id }, session)).body).toEqual({ cancelled: true });
    const second = (await call("/retours/repondre", { number, text: "Bonjour, tout est revenu." }, session)).body;
    sql(`update support_messages set at = now() - interval '1 second' where id = '${second.id}';`);
    expect(await call("/retours/annuler", { number, id: second.id }, session)).toMatchObject({ status: 409, body: { error: "already_left" } });
    expect((await call("/retours", { state: "answered" }, session)).body.items).toHaveLength(1);
    expect((await call("/retours/terminer", { number, closed: true }, session)).body).toEqual({ closed: true });
    expect(sql(`select state from support_threads where number = ${number};`)).toBe("closed");
    const journal = (await call("/journal", {}, session)).body;
    expect(journal).toMatchObject({ complete: true });
    expect(journal.lines[0]).toMatchObject({ action: "conversation_rangee", reason: "terminee", newValue: `conversation_${number}` });
    expect(JSON.stringify(journal)).not.toContain(MEMBER_ID);
    expect(Number(sql(`select count(*) from admin_journal_targets where user_id = '${MEMBER_ID}';`))).toBeGreaterThan(5);
  });

  it("le serveur ne peut ni modifier, ni effacer, ni vider le journal, ni l'écrire à la main", () => {
    for (const attempt of ["update admin_journal set action = 'x_y'", "delete from admin_journal", "truncate admin_journal cascade", "insert into admin_journal (n, kind, action, outcome) values (0, 'g', 'faux', 'done')", "update admin_state set site_open = true", "select * from admin_used_codes"]) {
      expect(() => sql(`${attempt};`, "service_role"), attempt).toThrow("permission denied");
    }
    // Et pour le propriétaire des tables, le déclencheur prend le relais.
    for (const attempt of ["update admin_journal set action = 'x_y'", "delete from admin_journal", "truncate admin_journal cascade"]) expect(() => sql(`${attempt};`), attempt).toThrow("ajout seulement");
  });
});
