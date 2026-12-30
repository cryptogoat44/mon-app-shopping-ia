import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { CONSENT_TYPES, CONSENT_VERSIONS, type ConsentStatus } from "@monapp/shared-types";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import accountRoutes from "../src/routes/account.js";
import { renderExportHtml } from "../src/lib/exportHtml.js";
import { STORAGE, fixture, lookups, sectionHtml, visibleText } from "./exportFixture.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

// Preuve de TOUS les accords (relecture de l'avocat, 30 décembre 2026) : choix,
// date, version du texte, rien n'écrase l'ancien. Un seul endroit : la table
// `consents`. Ce que la base fait seule (le choix, l'essayage, l'interdiction
// de récrire) est essayé par supabase/verifications/0074-essai.sql.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const line = (type: string, choice: string | undefined, version: string, at: string): Row => ({
  id: `c0000000-0000-4000-8000-0000000000${at.slice(8, 10)}`, user_id: ALICE, type, document_version: version, created_at: at,
  granted_at: choice === "granted" ? at : null, revoked_at: choice === "granted" ? null : at, ...(choice ? { choice } : {}),
});
const JOURNAL = [
  line("tryon_photo", "granted", "2026-12-v2", "2026-12-01T10:00:00+00:00"),
  line("tryon_photo", "withdrawn", "2026-12-v2", "2026-12-02T10:00:00+00:00"),
  line("tryon_photo", "granted", "2026-12-v3", "2026-12-03T10:00:00+00:00"),
  line("tryon_live", "granted", "2026-12-v1", "2026-12-04T10:00:00+00:00"),
  line("affiliate_links", "refused", CONSENT_VERSIONS.affiliate_links, "2026-12-05T10:00:00+00:00"),
];

let app: FastifyInstance | null = null;
async function testApp(consents: Row[]) {
  const fake = fakeSupabase();
  fake.table("consents").push(...consents);
  app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, _reply: FastifyReply) => {
    request.user = { id: ALICE, email: null };
  });
  await app.register(rateLimitPlugin);
  await app.register(accountRoutes);
  await app.ready();
  return { app, fake };
}
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("un nouveau choix s'ajoute, il ne remplace rien", () => {
  it("affiliation et statistiques : accord, refus et retrait laissent chacun leur ligne, avec leur version", async () => {
    const { app, fake } = await testApp([]);
    for (const granted of [false, true, false]) {
      const consents = (["affiliate_links", "analytics"] as const).map((type) => ({ type, granted, version: CONSENT_VERSIONS[type] }));
      expect((await app.inject({ method: "POST", url: "/api/consents", payload: { consents } })).statusCode).toBe(204);
    }
    for (const type of ["affiliate_links", "analytics"] as const) {
      const rows = fake.table("consents").filter((row) => row.type === type);
      expect(rows.map((row) => row.granted_at !== null)).toEqual([false, true, false]);
      expect(rows.every((row) => row.document_version === CONSENT_VERSIONS[type] && (row.granted_at ?? row.revoked_at))).toBe(true);
    }
  });

  it("refusé : une app qui écrirait elle-même un accord d'essayage dans la preuve", async () => {
    const { app, fake } = await testApp([]);
    for (const type of ["tryon_photo", "tryon_live"]) {
      expect((await app.inject({ method: "POST", url: "/api/consents", payload: { consents: [{ type, granted: true, version: "2026-12-v3" }] } })).statusCode).toBe(400);
    }
    expect(fake.table("consents")).toEqual([]);
  });

  it("la lecture des accords, pour l'app, est la même qu'avant : l'essayage a sa propre route", async () => {
    const { app } = await testApp(JOURNAL);
    const statuses = (await app.inject({ url: "/api/consents" })).json<ConsentStatus[]>();
    expect(statuses.map((status) => status.type)).toEqual([...CONSENT_TYPES]);
    expect(statuses.find((status) => status.type === "affiliate_links")).toMatchObject({ grantedAt: null, decidedAt: "2026-12-05T10:00:00+00:00" });
  });

  it("aucun code du serveur ne modifie ni ne supprime une ligne de la preuve (elle part avec le compte)", () => {
    const src = join(import.meta.dirname, "../src");
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"))) {
      expect(readFileSync(join(src, file), "utf8"), file).not.toMatch(/from\("consents"\)\s*\.(update|upsert|delete)\(/);
    }
  });
});

describe("dans l'export des données", () => {
  const page = (locale: "fr" | "en", consents: Row[]) =>
    visibleText(sectionHtml(renderExportHtml({ ...fixture(), consents }, lookups(), { locale, timeZone: "Europe/Paris", storageOrigin: STORAGE }), "consents"));

  it("chaque accord, refus et retrait, nommé, avec sa version", () => {
    const text = page("fr", JOURNAL);
    for (const expected of ["Essayage virtuel photo", "Essayage virtuel, vidéo et miroir", "Suivi des achats par lien affilié", "Accord", "Refus", "Retrait de l'accord", "2026-12-v2", "2026-12-v3", "2026-12-v1"]) expect(text).toContain(expected);
    expect(text.match(/Essayage virtuel photo/g)).toHaveLength(3);
    const en = page("en", JOURNAL);
    for (const expected of ["Virtual try-on with a photo", "Agreed", "Declined", "Consent withdrawn"]) expect(en).toContain(expected);
  });

  it("sans la migration 0074 (pas de colonne `choice`) : comme avant", () => {
    const text = page("fr", [line("affiliate_links", undefined, "v1", "2026-12-05T10:00:00+00:00")]);
    expect(text).toContain("Refusé ou retiré le");
    expect(text).not.toContain("Choix");
  });
});

describe("la migration 0074", () => {
  const sql = readFileSync(join(import.meta.dirname, "../supabase/migrations/0074_photos_privees.sql"), "utf8");

  it("la base note elle-même le choix et l'essayage, et le serveur ne peut plus récrire une ligne", () => {
    expect(sql).toContain("create trigger consent_choice before insert on consents");
    expect(sql).toMatch(/create trigger tryon_consents_kept\s+after insert or update of consent_version/);
    expect(sql).toContain("revoke update on table consents from service_role;");
  });
});
