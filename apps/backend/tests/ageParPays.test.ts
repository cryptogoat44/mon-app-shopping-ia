import type { FastifyInstance, FastifyRequest } from "fastify";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCEPTED_CONSENT_VERSIONS, CONSENT_VERSIONS, MINIMUM_AGE, MINIMUM_AGE_BY_COUNTRY, ageDeclarationVersion, minimumAgeFor } from "@monapp/shared-types";
import { resetMemberCountries } from "../src/lib/memberCountry.js";
import { localizeMessage } from "../src/lib/messages.js";
import accountRoutes from "../src/routes/account.js";
import meRoutes from "../src/routes/me.js";
import { fakeSupabase } from "./fakeSupabase.js";

// Décision du fondateur du 30 décembre 2026 : « 18 ans et plus aux États-Unis au départ, la France reste à 15 ans ». Une seule
// table (MINIMUM_AGE_BY_COUNTRY), vérifiée par le serveur à l'inscription, relue par l'app. Aucun compte existant n'est touché.
const MEMBER = "0a000000-0000-4000-8000-000000000001";
const FIFTEEN = CONSENT_VERSIONS.age_declaration;
const EIGHTEEN = ageDeclarationVersion(18);
const FRENCH = { "accept-language": "fr", "x-app-region": "FR" };
const AMERICAN = { "accept-language": "en-US", "x-app-region": "US" };
const REQUIRED = { error: "minimum_age", message: "Dans votre pays, l'âge minimum pour s'inscrire est plus élevé. Confirmez votre âge pour continuer." };

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;

async function signingUp(username: string | null = null): Promise<FastifyInstance> {
  fake = fakeSupabase();
  fake.table("profiles").push({ id: MEMBER, username, display_name: username ?? "", bio: null, avatar_url: null, locale: "fr", default_privacy: "private", created_at: "2026-12-30T10:00:00+00:00", updated_at: "2026-12-30T10:00:00+00:00" });
  app = Fastify();
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: MEMBER, email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(accountRoutes);
  await app.register(meRoutes);
  return app;
}
const declare = (version: string, headers: Record<string, string>) =>
  app!.inject({ method: "POST", url: "/api/consents", headers, payload: { consents: [{ type: "terms", version: CONSENT_VERSIONS.terms }, { type: "age_declaration", version }] } });
const complete = (headers: Record<string, string>) => app!.inject({ method: "PATCH", url: "/api/me", headers, payload: { username: "camille", displayName: "Camille" } });

beforeEach(resetMemberCountries);
afterEach(async () => {
  await app?.close();
  app = null;
  vi.restoreAllMocks();
});

describe("la table des âges", () => {
  it("18 ans aux États-Unis, 15 ailleurs ; le plus élevé des pays connus", () => {
    expect([MINIMUM_AGE, MINIMUM_AGE_BY_COUNTRY]).toEqual([15, { US: 18 }]);
    expect([minimumAgeFor([]), minimumAgeFor(["FR"]), minimumAgeFor(["GB", "CA"]), minimumAgeFor(["FR", "US"])]).toEqual([15, 15, 15, 18]);
    // Jamais plus jeune que la règle de tous.
    for (const age of Object.values(MINIMUM_AGE_BY_COUNTRY)) expect(age).toBeGreaterThan(MINIMUM_AGE);
  });

  it("chaque âge a sa propre déclaration ; celle de 15 ans n'a pas changé, donc aucun compte n'a rien à refaire", () => {
    expect([ageDeclarationVersion(15), ageDeclarationVersion(18)]).toEqual(["15-ans-2026-09-25", "18-ans-2026-12-30"]);
    expect(ACCEPTED_CONSENT_VERSIONS.age_declaration).toEqual([FIFTEEN, EIGHTEEN]);
  });
});

describe("l'inscription", () => {
  it("en France : 15 ans suffit, comme avant, et rien de plus n'est lu", async () => {
    await signingUp();
    expect((await declare(FIFTEEN, FRENCH)).statusCode).toBe(204);
    expect((await complete(FRENCH)).statusCode).toBe(200);
  });

  it("aux États-Unis : la déclaration de 15 ans est refusée et n'est pas gardée ; celle de 18 ans ouvre le compte", async () => {
    await signingUp();
    const refused = await declare(FIFTEEN, AMERICAN);
    expect([refused.statusCode, refused.json()]).toEqual([403, REQUIRED]);
    expect(localizeMessage(REQUIRED.message, 403, "en")).toBe("The minimum age to sign up is higher in your country. Confirm your age to continue.");
    expect(fake.table("consents")).toEqual([]);
    expect((await complete(AMERICAN)).statusCode).toBe(403);
    expect(fake.table("profiles")[0]!.username).toBeNull();
    expect((await declare(EIGHTEEN, AMERICAN)).statusCode).toBe(204);
    expect((await complete(AMERICAN)).statusCode).toBe(200);
    expect(fake.table("consents").find((row) => row.type === "age_declaration")!.document_version).toBe(EIGHTEEN);
  });

  it("certifier 15 ans en France puis finir depuis un iPhone américain : 18 ans est demandé", async () => {
    await signingUp();
    expect((await declare(FIFTEEN, FRENCH)).statusCode).toBe(204);
    const refused = await complete(AMERICAN);
    expect([refused.statusCode, refused.json()]).toEqual([403, REQUIRED]);
    // Le compte est déjà connu comme américain : le site en français aussi.
    fake.table("member_country").push({ user_id: MEMBER, country: "US", seen_on: "2026-12-30" });
    resetMemberCountries();
    expect((await complete({ "accept-language": "fr" })).statusCode).toBe(403);
  });
});

// Relecture du build 17 : le serveur est mis en ligne AVANT l'app. Les builds 15 et 16 ne connaissent pas « minimum_age ».
describe("un iPhone encore sous le build 17", () => {
  it("finit son inscription comme avant, États-Unis compris ; à partir du build 17, 18 ans", async () => {
    await signingUp();
    const old = { ...AMERICAN, "x-spotto-build": "16" };
    expect((await declare(FIFTEEN, old)).statusCode).toBe(204);
    expect((await complete(old)).statusCode).toBe(200);
    await app!.close();
    await signingUp();
    const recent = { ...AMERICAN, "x-spotto-build": "17" };
    expect((await declare(FIFTEEN, recent)).statusCode).toBe(403);
    expect((await complete(recent)).statusCode).toBe(403);
    // Un numéro illisible ne lève pas la règle.
    expect((await declare(FIFTEEN, { ...AMERICAN, "x-spotto-build": "abc" })).statusCode).toBe(403);
  });
});

describe("les comptes existants", () => {
  it("un membre déjà inscrit change son profil partout, États-Unis compris, sans rien certifier de nouveau", async () => {
    await signingUp("camille");
    expect((await complete(FRENCH)).statusCode).toBe(200);
    expect((await complete(AMERICAN)).statusCode).toBe(200);
  });
});
