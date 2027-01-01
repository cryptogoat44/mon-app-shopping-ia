import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// « Données » sur une VRAIE base : chaque liste, chaque filtre, chaque fiche et
// chaque décision, avec les vraies fonctions des migrations. Sauté partout, sauf
// sur un ordinateur qui a une base d'essai locale et jetable (ADMIN_TEST_PSQL,
// voir tests/adminVraieBase.test.ts). Refaire la base après chaque passage.
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key in settings ? settings[key as string] : target[key as keyof typeof target]) }) };
});

import { buildApp } from "../src/app.js";
import { REFUSAL } from "../src/lib/admin/codes.js";
import { ADMIN_API_PREFIX } from "../src/lib/admin/config.js";
import { LISTS } from "../src/lib/admin/data/view.js";
import { real, sql, withDatabase } from "./baseReelle.js";
import { FILES, LOU, MESSAGE, NOUR, POST, PRIVATE_POST, REMOVAL, REPORT_MESSAGE, REPORT_POST, REPORT_TRYON, SEARCH, SECRETS, SEED, SPAM_POST, TOM } from "./donneesEssai.js";
import { ADMIN_ID, ADMIN_SETTINGS, FakeAdminBackend, makePass, ORIGIN, PASSWORD, SUPABASE } from "./fakeAdminBackend.js";

type Body = Record<string, any>;

describe.skipIf(!withDatabase)("« Données » sur une vraie base", () => {
  let backend: FakeAdminBackend;
  let app: FastifyInstance;
  let pass: string;
  let session: string;
  let used = 222_222;
  const call = async (path: string, body: unknown = {}) => {
    // Les limites par heure ont leurs propres essais : ici, on ouvre tout.
    sql("delete from admin_hits;");
    const response = await app.inject({
      method: "POST",
      url: `${ADMIN_API_PREFIX}${path}`,
      headers: { "content-type": "application/json", origin: ORIGIN, "x-admin-gate": pass, "user-agent": "iPhone Safari/604", ...(session ? { "x-admin-session": session } : {}) },
      payload: JSON.stringify(body),
    });
    return { status: response.statusCode, body: response.json() as Body, text: response.body };
  };
  /** Un code neuf : chacun ne sert qu'une fois. */
  const code = () => (backend.code = String((used += 1)));

  beforeAll(async () => {
    sql(`insert into auth.users (id, email, encrypted_password) values ('${ADMIN_ID}', 'porte@boite-essai.example', '${PASSWORD}') on conflict (id) do nothing;
      insert into admins (user_id) values ('${ADMIN_ID}') on conflict do nothing;
      update admin_state set site_open = false; update admin_state set site_open = true;${SEED}`);
    Object.assign(settings, ADMIN_SETTINGS);
    REFUSAL.minimumMs = 0;
    backend = new FakeAdminBackend();
    backend.real = real;
    backend.realEverywhere = true;
    const picture = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#EEE4CA" } }).png().toBuffer();
    for (const file of FILES) backend.files[file] = picture;
    backend.install();
    app = await buildApp({ logger: false });
    pass = makePass();
    session = (await call("/session/ouvrir", { password: PASSWORD, code: code() })).body.token;
  });
  afterAll(async () => {
    await app?.close();
    vi.unstubAllGlobals();
  });

  it("le code de l'entrée ne compte pas : le premier geste en demande un, puis il suffit dix minutes", async () => {
    const wanted = { email: "personne@boite-essai.example", motive: "demande_donnees" };
    expect(await call("/donnees/chercher-email", wanted)).toMatchObject({ status: 403, body: { error: "code_needed" } });
    expect(await call("/donnees/chercher-email", { ...wanted, code: code() })).toMatchObject({ status: 200, body: { rows: [] } });
    expect((await call("/donnees/chercher-email", wanted)).status).toBe(200);
  });

  it("chaque liste s'ouvre avec chacun de ses filtres, et chaque ligne mène à un écran", async () => {
    expect((await call("/donnees/accueil")).body).toMatchObject({ readOnly: false, recent: [], reports: 2, removals: 1 });
    const waiting: { target: Body; unlock: boolean }[] = [];
    const seen = new Set<string>();
    const texts: string[] = [];
    const follow = (rows: Body[]) => {
      for (const row of rows) {
        expect(row.title, JSON.stringify(row)).toBeTruthy();
        // Toutes les parties d'une seule fiche suffisent : les autres ont les mêmes.
        if (row.open && row.open.to !== "talk" && (row.open.to !== "part" || row.open.member === TOM)) waiting.push({ target: row.open, unlock: Boolean(row.lock) });
      }
    };
    for (const [list, filters] of Object.entries(LISTS))
      for (const filter of filters) {
        const { status, body, text } = await call("/donnees/liste", { list, filter });
        expect(status, `${list} ${filter} ${text}`).toBe(200);
        texts.push(text);
        if (list === "costs") follow(body.blocks.flatMap((block: Body) => block.rows?.filter((row: Body) => row.title) ?? []));
        else follow(body.rows.slice(0, 6));
      }
    while (waiting.length > 0) {
      const { target, unlock } = waiting.shift()!;
      const key = JSON.stringify(target);
      if (seen.has(key)) continue;
      seen.add(key);
      const { to, ...rest } = target;
      const motive = unlock && to === "part" ? { motive: "aide_demandee" } : {};
      const { status, body, text } = await call(to === "member" ? "/donnees/fiche" : to === "part" ? "/donnees/partie" : "/donnees/objet", { ...rest, ...motive });
      expect(status, `${key} ${text}`).toBe(200);
      texts.push(text);
      if (body.member) waiting.push({ target: { to: "member", member: body.member.id }, unlock: false });
      for (const block of body.blocks) if (block.type === "rows") follow(block.rows.slice(0, 20));
    }
    // Trois membres, toutes les parties d'une fiche, et chaque sorte de chose.
    for (const member of [TOM, NOUR, LOU]) expect(seen.has(JSON.stringify({ to: "member", member })), member).toBe(true);
    const parts = new Set([...seen].map((key) => JSON.parse(key)).filter((target) => target.to === "part").map((target) => target.part));
    for (const part of ["searches", "pieces", "posts", "wishes", "purchases", "plan", "consents", "reports", "costs", "rest", "comments", "followers", "settings"]) expect(parts.has(part), part).toBe(true);
    for (const kind of ["search", "piece", "post", "wish", "purchase", "subscription", "report", "tryon_report", "removal"]) expect([...seen].some((key) => key.includes(`"kind":"${kind}"`)), kind).toBe(true);
    // Rien de privé n'est sorti : tout a été ouvert sans « unlock ».
    const all = texts.join("\n");
    for (const [name, secret] of Object.entries(SECRETS)) expect(all.includes(secret), name).toBe(false);
    expect(all).not.toContain(`${SUPABASE}/storage`);
  }, 110_000);

  it("la suite d'une liste commence où la première page s'arrête", async () => {
    const first = (await call("/donnees/liste", { list: "searches", filter: "all" })).body;
    expect(first.rows).toHaveLength(50);
    const second = (await call("/donnees/liste", { list: "searches", filter: "all", before: first.next })).body;
    expect(second.rows).toHaveLength(14);
    expect(second.next).toBeNull();
    const refs = [...first.rows, ...second.rows].map((row: Body) => row.open.ref);
    expect(new Set(refs).size).toBe(64);
  });

  it("chercher, ouvrir, et rien de privé sans un code ni un motif", async () => {
    expect((await call("/donnees/chercher", { start: "tom" })).body.rows.map((row: Body) => row.title)).toEqual(["tom_vsn", "tomate_bio"]);
    expect((await call("/donnees/chercher", { start: "to%" })).status).toBe(400);
    expect((await call("/donnees/chercher-email", { email: SECRETS.email, motive: "demande_donnees" })).body.rows).toMatchObject([{ title: "tom_vsn" }]);
    expect((await call("/donnees/chercher-email", { email: "personne@boite-essai.example", motive: "demande_donnees" })).body.rows).toEqual([]);
    expect((await call("/donnees/fiche", { member: TOM })).body).toMatchObject({ title: "tom_vsn" });
    expect((await call("/donnees/accueil")).body.recent.map((row: Body) => row.title)).toEqual(expect.arrayContaining(["tom_vsn"]));

    // Une publication « pour lui seul » : fermée, puis ouverte avec un motif.
    const shut = await call("/donnees/objet", { kind: "post", ref: PRIVATE_POST });
    expect(shut.body.blocks[0].type).toBe("locked");
    expect((await call("/donnees/objet", { kind: "post", ref: PRIVATE_POST, unlock: true })).status).toBe(400);
    const open = await call("/donnees/objet", { kind: "post", ref: PRIVATE_POST, unlock: true, motive: "abus_securite" });
    expect(open.text).toContain(SECRETS.privateCaption);

    // Un message signalé : lui seul, jamais celui d'avant.
    const letter = await call("/donnees/objet", { kind: "report", ref: REPORT_MESSAGE });
    expect(letter.text).not.toContain(SECRETS.reported);
    const read = await call("/donnees/objet", { kind: "report", ref: REPORT_MESSAGE, unlock: true });
    expect(read.text).toContain(SECRETS.reported);
    expect(read.text).not.toContain(SECRETS.unreported);
    expect((await call("/donnees/objet", { kind: "message", ref: MESSAGE })).status).toBe(400);

    // Une recherche par mots dit qu'elle en a, jamais lesquels.
    expect((await call("/donnees/objet", { kind: "search", ref: "c1000000-0000-4000-8000-000000000002" })).text).toContain("Jamais affichés");

    // Les essayages d'un membre et les deux adresses.
    expect((await call("/donnees/partie", { member: TOM, part: "tryons" })).status).toBe(400);
    expect((await call("/donnees/partie", { member: TOM, part: "tryons", motive: "aide_demandee" })).status).toBe(200);
    expect((await call("/donnees/objet", { kind: "tryon_report", ref: REPORT_TRYON })).status).toBe(200);
    expect((await call("/donnees/email", { of: "member", ref: TOM, motive: "aide_demandee" })).body).toMatchObject({ email: SECRETS.email });
    expect((await call("/donnees/email", { of: "removal", ref: REMOVAL })).body).toMatchObject({ email: SECRETS.asker, name: SECRETS.askerName });
  });

  it("une image ne sort qu'en réduction, avec le jeton de cette session", async () => {
    const view = (await call("/donnees/objet", { kind: "post", ref: POST })).body;
    const token = view.blocks.find((block: Body) => block.type === "image").image;
    const { body } = await call("/donnees/images", { images: [token, "00000000-0000-4000-8000-000000000000"] });
    expect((await sharp(Buffer.from(body.images[token], "base64")).metadata()).format).toBe("jpeg");
    expect(body.images["00000000-0000-4000-8000-000000000000"]).toBeNull();
  });

  it("décider, annuler, suspendre, lever, refuser : la base le garde, et le journal le dit", async () => {
    const report = async (ref: string) => (await call("/donnees/objet", { kind: "report", ref, unlock: true })).body;
    const buttons = (view: Body) => view.blocks.flatMap((block: Body) => (block.type === "actions" ? block.actions : []));
    expect(buttons(await report(REPORT_POST)).map((action: Body) => action.call.do)).toEqual(["decide", "decide", "suspend"]);

    expect((await call("/moderation/decider", { report: REPORT_POST, action: "hide", reason: "spam" })).status).toBe(200);
    expect(sql(`select hidden_at is not null from posts where id = '${SPAM_POST}';`)).toBe("t");
    expect((await call("/moderation/decider", { report: REPORT_POST, action: "hide", reason: "spam" })).status).toBe(409);
    const undo = buttons(await report(REPORT_POST)).find((action: Body) => action.call.do === "undo");
    expect((await call("/moderation/annuler", { action: undo.call.action })).status).toBe(200);
    expect(sql(`select hidden_at is null from posts where id = '${SPAM_POST}';`)).toBe("t");

    // Suspendre demande un code à chaque fois, même dix secondes après le dernier.
    expect((await call("/moderation/suspendre", { report: REPORT_MESSAGE, reason: "harassment" })).body).toMatchObject({ error: "code_needed" });
    expect((await call("/moderation/suspendre", { report: REPORT_MESSAGE, reason: "harassment", code: code() })).status).toBe(200);
    expect(sql(`select count(*) from suspensions where user_id = '${NOUR}';`)).toBe("1");
    expect((await call("/donnees/fiche", { member: NOUR })).body).toMatchObject({ alert: true });
    const lift = buttons((await call("/donnees/fiche", { member: NOUR })).body).find((action: Body) => action.call.do === "undo");
    expect((await call("/moderation/annuler", { action: lift.call.action })).status).toBe(200);
    expect(sql(`select count(*) from suspensions where user_id = '${NOUR}';`)).toBe("0");

    expect((await call("/moderation/refus", { request: REMOVAL, answer: "Cette photo ne montre personne." })).status).toBe(200);
    expect((await call("/moderation/refus", { request: REMOVAL, answer: "Encore" })).status).toBe(409);
    expect((await call("/donnees/objet", { kind: "removal", ref: REMOVAL })).text).toContain("Cette photo ne montre personne.");

    const journal = (await call("/journal")).body;
    expect(journal.complete).toBe(true);
    const titles = journal.lines.map((line: Body) => line.text?.[0]);
    for (const title of ["Demande de retrait refusée", "Suspension levée", "Compte suspendu", "Publication masquée", "Publication remontrée", "Fiche ouverte"]) expect(titles, title).toContain(title);
    for (const line of journal.lines) expect(JSON.stringify(line)).not.toMatch(/undefined|null \./);
    const text = JSON.stringify(journal);
    for (const [name, secret] of Object.entries(SECRETS)) expect(text.includes(secret), name).toBe(false);
    for (const member of [TOM, NOUR, LOU]) expect(text).not.toContain(member);
  });

  it("retirer une photo demandée par quelqu'un : la publication se masque, l'original part au bout de trente jours", async () => {
    sql(`insert into removal_requests (id, reference, kind, location, contact_name, contact_email, language, due_at) values ('e3000000-0000-4000-8000-000000000002', 'WXYZ-WXYZ-WXYZ', 'pictured', 'La veste', 'Une personne', 'une@boite-essai.example', 'fr', now() + interval '40 hours');`);
    const request = "e3000000-0000-4000-8000-000000000002";
    expect((await call("/moderation/retrait", { request, type: "post", ref: POST })).status).toBe(200);
    expect(sql(`select hidden_at is not null from posts where id = '${POST}';`)).toBe("t");
    expect((await call("/donnees/objet", { kind: "post", ref: POST })).status).toBe(200);
    expect((await call("/donnees/objet", { kind: "search", ref: SEARCH })).status).toBe(200);
  });

  it("un compte supprimé entre-temps : on le dit, sans erreur", async () => {
    sql(`delete from auth.users where id = '${TOM}';`);
    expect(await call("/donnees/fiche", { member: TOM })).toMatchObject({ status: 404, body: { error: "not_found" } });
    const journal = (await call("/journal")).body;
    expect(JSON.stringify(journal)).toContain("Compte supprimé depuis.");
  });
});
