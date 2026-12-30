import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { MembershipStatus } from "@monapp/shared-types";
import { PAYS_SANS_ESSAYAGE, PAYS_SANS_STATISTIQUES, PAYS_VIDEO_ET_MIROIR } from "../src/listes/paysReglementes.js";
import { countryCode } from "../src/lib/countryCodes.js";
import { deviceCountry } from "../src/lib/locale.js";
import { noteMemberCountry, requestCountries, resetMemberCountries, storedCountry } from "../src/lib/memberCountry.js";
import { TRYON_LIVE_CONSENT_VERSION } from "../src/lib/tryon/liveConfig.js";
import { FEATURE_DISABLED, GARMENT_UNREADABLE } from "../src/lib/tryon/replies.js";
import { CONFIG, DRESS, LIVE_CONFIG, USER, database, tryonBench, type BenchSetup } from "./essayageApp.js";
import { liveSwitches, membershipApp, restoreSwitches, switches } from "./fakeMembership.js";

// L'essayage fermé aux États-Unis PAR LE SERVEUR (décision du fondateur, 30
// décembre 2026), quel que soit l'interrupteur général : un seul signe suffit,
// le site compris. Sans base ni réseau.

let app: FastifyInstance | undefined;
beforeEach(resetMemberCountries);
afterEach(async () => {
  await app?.close();
  app = undefined;
  restoreSwitches();
});

/** member_country_seen (0073), imitée ; les autres fonctions viennent du banc d'essai. */
function base(setup: BenchSetup = {}, stored?: string) {
  const fake = database({ ...setup, country: null });
  const original = fake.db.rpc;
  fake.db.rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    if (fn !== "member_country_seen") return original(fn, args);
    const row = fake.table("member_country").find((entry) => entry.user_id === args.p_user_id);
    if (!row) fake.table("member_country").push({ user_id: args.p_user_id, country: args.p_country });
    else if (args.p_replace) row.country = args.p_country;
    return { data: fake.table("member_country").find((entry) => entry.user_id === args.p_user_id)!.country, error: null };
  };
  if (stored) fake.table("member_country").push({ user_id: USER, country: stored });
  return fake;
}
const fastifyOf = (fake: ReturnType<typeof base>) => ({ supabaseAdmin: fake.db, log: { warn: vi.fn(), error: vi.fn() } }) as unknown as Parameters<typeof storedCountry>[0];

/** Tout ce qui commence un essai, ou l'accord qui l'ouvre. */
const STARTS = [
  ["/api/tryon/age-gate", { birthDate: "1990-01-01" }],
  ["/api/tryon/consent", { mode: "photo", version: "x" }],
  ["/api/tryon", undefined],
  ["/api/tryon/video", undefined],
  ["/api/tryon/live", { itemId: DRESS, attestSelf: true }],
] as const;

describe("reconnaître le pays", () => {
  it("deux ou trois lettres ; un territoire américain compte comme les États-Unis ; une région inconnue ne compte pas", () => {
    expect(["USA", "us", "US", "FRA", "GBR", "UK"].map(countryCode)).toEqual(["US", "US", "US", "FR", "GB", "GB"]);
    expect(["", "ZZ", "EU", "XQQ", "419", "U", undefined, null].map(countryCode)).toEqual(Array(8).fill(null));
    expect(requestCountries({ headers: { "x-app-region": "PR" } })).toEqual(["US"]);
  });

  it("chaque signe seul suffit : App Store, téléphone en français, langue avec région, anglais sans région ; « fr » seul ne dit rien", () => {
    const seen = (headers: Record<string, string>) => requestCountries({ headers });
    expect(seen({ "accept-language": "fr", "x-store-country": "USA", "x-app-region": "FR" })).toEqual(["US", "FR"]);
    expect(seen({ "accept-language": "fr", "x-app-region": "US" })).toEqual(["US"]);
    expect(seen({ "accept-language": "en-US" })).toEqual(["US"]);
    expect(seen({ "accept-language": "en" })).toEqual(["US"]);
    expect(seen({ "accept-language": "en-GB" })).toEqual(["GB"]);
    expect(seen({ "accept-language": "fr" })).toEqual([]);
    expect(seen({})).toEqual([]);
    // Les statistiques lisent la même région, dans toutes les langues.
    expect(deviceCountry({ headers: { "accept-language": "fr", "x-app-region": "BE" } })).toBe("BE");
  });

  it("jamais l'adresse IP", () => {
    for (const file of ["memberCountry", "locale", "countryCodes"]) expect(readFileSync(new URL(`../src/lib/${file}.ts`, import.meta.url), "utf8")).not.toMatch(/request\.ip|\.ips\b|forwarded/i);
  });
});

describe("le pays gardé avec le compte (0073)", () => {
  const seen = (fake: ReturnType<typeof base>, headers: Record<string, string>) => noteMemberCountry(fastifyOf(fake), { headers }, USER);
  const kept = (fake: ReturnType<typeof base>) => fake.table("member_country").map((row) => row.country);

  it("l'iPhone corrige le pays ; le site peut ajouter les États-Unis, jamais les effacer", async () => {
    const fake = base();
    await seen(fake, { "accept-language": "fr", "x-app-region": "FR", "x-store-country": "FRA" });
    expect(kept(fake)).toEqual(["FR"]);
    // Le site, région américaine : ajouté ; puis le site, région française : gardé.
    expect(await seen(fake, { "accept-language": "fr", "x-app-region": "US" })).toBe(true);
    await seen(fake, { "accept-language": "fr", "x-app-region": "FR" });
    expect(kept(fake)).toEqual(["US"]);
    // L'iPhone, App Store et téléphone français : corrigé.
    expect(await seen(fake, { "accept-language": "fr", "x-app-region": "FR", "x-store-country": "FRA" })).toBe(false);
    expect(kept(fake)).toEqual(["FR"]);
  });

  it("l'anglais sans région est une supposition : jamais gardé ; « fr » seul non plus", async () => {
    const fake = base();
    await seen(fake, { "accept-language": "en" });
    await seen(fake, { "accept-language": "fr" });
    expect(kept(fake)).toEqual([]);
  });

  it("sans 0073 : rien de gardé, et rien ne casse", async () => {
    const fake = base({ db: { missing: ["member_country"] } });
    expect(await seen(fake, { "x-app-region": "US" })).toBe(false);
    expect(await storedCountry(fastifyOf(fake), USER)).toBeNull();
    app = await tryonBench(fake);
    expect((await app.inject({ method: "GET", url: "/api/tryon/status", headers: { "accept-language": "fr" } })).json().enabled).toBe(true);
  });
});

describe("l'essayage refusé par le serveur", () => {
  it.each([
    ["App Store américain", { "accept-language": "fr", "x-app-region": "FR", "x-store-country": "USA" }, undefined],
    ["téléphone ou navigateur américain, app en français", { "accept-language": "fr", "x-app-region": "US" }, undefined],
    ["site en anglais, sans aucun pays", { "accept-language": "en" }, undefined],
    ["compte vu aux États-Unis, site en français", { "accept-language": "fr" }, "US"],
  ])("%s : rien n'est proposé, rien ne commence, aucune photo lue", async (_name, headers, stored) => {
    const fake = base({}, stored);
    app = await tryonBench(fake);
    expect((await app.inject({ method: "GET", url: "/api/tryon/status", headers })).json()).toEqual({ enabled: false });
    for (const [url, payload] of STARTS) {
      const refused = await app.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) });
      expect([url, refused.statusCode, refused.json().error]).toEqual([url, 503, FEATURE_DISABLED.error]);
    }
    expect(fake.events()).toEqual([]);
    expect(fake.calls.filter(({ fn }) => fn.startsWith("tryon_reserve"))).toEqual([]);
  });

  it("France, Royaume-Uni, ou aucun signe : rien ne change", async () => {
    app = await tryonBench(base({}, "FR"));
    for (const headers of [{ "accept-language": "fr" }, { "accept-language": "en-GB", "x-app-region": "GB", "x-store-country": "GBR" }]) {
      expect((await app.inject({ method: "GET", url: "/api/tryon/status", headers })).json().enabled).toBe(true);
    }
  });

  it("pays du compte illisible : refusé, dans le doute", async () => {
    app = await tryonBench(base({ db: { failRead: (table) => (table === "member_country" ? { code: "57014", message: "panne" } : null) } }));
    expect((await app.inject({ method: "GET", url: "/api/tryon/status", headers: { "accept-language": "fr" } })).json()).toEqual({ enabled: false });
  });

  it("retirer son accord et le relire restent possibles", async () => {
    app = await tryonBench(base({}, "US"));
    expect((await app.inject({ method: "GET", url: "/api/tryon/consent" })).json().consent.given).toBe(true);
    expect((await app.inject({ method: "DELETE", url: "/api/tryon/consent" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/tryon/consent" })).json().consent.given).toBe(false);
  });

  it("aucun compteur d'essais dans la formule : l'app n'en montre pas, et ne vend pas de formule qui les promet", async () => {
    switches({ SUBSCRIPTIONS_ENABLED: true });
    const world = await membershipApp({ tryonConfig: { state: "ready", config: CONFIG } });
    world.fake.table("feature_flags").push({ key: "tryon", enabled: true });
    const read = async (headers: Record<string, string>) => (await world.app.inject({ method: "GET", url: "/api/membership", headers })).json<MembershipStatus>();
    expect((await read({ "x-app-region": "FR" })).photos).toEqual({ limit: 5, remaining: 3 });
    expect(await read({ "x-app-region": "US" })).toMatchObject({ photos: null, videos: null, live: null, searches: { limit: 250 } });
    await world.app.close();
  });

  it("à l'ouverture de l'app, le pays est retenu sans faire attendre", () => {
    expect(readFileSync(new URL("../src/routes/me.ts", import.meta.url), "utf8")).toMatch(/fastify\.get\("\/api\/me", [\s\S]{0,300}void memberSeen\(fastify, request, userId\)/);
    expect(readFileSync(new URL("../src/routes/membership.ts", import.meta.url), "utf8")).toContain("void memberSeen(fastify, request, userId);");
  });
});

// Avocat, 30 décembre 2026 : la vidéo et le miroir, en France SEULEMENT (liste des pays ouverts), site compris.
describe("la vidéo et le miroir, en France seulement", () => {
  const LIVE_ON = { live: { state: "ready", config: LIVE_CONFIG } } as const;
  const FRANCE = { "accept-language": "fr", "x-app-region": "FR" };
  const LIVE_STARTS = [
    ["/api/tryon/consent", { mode: "video", version: TRYON_LIVE_CONSENT_VERSION }],
    ["/api/tryon/consent", { mode: "live", version: TRYON_LIVE_CONSENT_VERSION }],
    ["/api/tryon/video", undefined],
    ["/api/tryon/live", { itemId: DRESS, attestSelf: true }],
    [`/api/tryon/live/${DRESS}/piece`, { itemId: DRESS }],
  ] as const;

  it.each([
    ["App Store belge", { ...FRANCE, "x-store-country": "BEL" }, undefined],
    ["téléphone ou navigateur suisse", { "accept-language": "fr", "x-app-region": "CH" }, "FR"],
    ["compte vu au Royaume-Uni", FRANCE, "GB"],
    ["aucun signe : pays inconnu", { "accept-language": "fr" }, undefined],
  ])("%s : la photo reste ouverte, la vidéo et le miroir n'existent pas", async (_name, headers, stored) => {
    const fake = base({}, stored);
    app = await tryonBench(fake, LIVE_ON);
    const status = (await app.inject({ method: "GET", url: "/api/tryon/status", headers })).json();
    expect(status.enabled).toBe(true);
    expect(status).not.toHaveProperty("video");
    expect(status).not.toHaveProperty("live");
    for (const [url, payload] of LIVE_STARTS) {
      const refused = await app.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) });
      expect([url, refused.statusCode, refused.json().error]).toEqual([url, 503, FEATURE_DISABLED.error]);
    }
    expect(fake.events()).toEqual([]);
    // Ce qui est donné se retire de partout.
    expect((await app.inject({ method: "DELETE", url: "/api/tryon/consent?mode=live", headers })).statusCode).toBe(200);
  });

  it("France : App Store, téléphone et compte d'accord, tout est là", async () => {
    app = await tryonBench(base({}, "FR"), LIVE_ON);
    const headers = { ...FRANCE, "x-store-country": "FRA" };
    expect((await app.inject({ method: "GET", url: "/api/tryon/status", headers })).json()).toMatchObject({ video: { available: true }, live: { available: true } });
    // Admis : seule l'image de la pièce manque ici (sans réseau). En anglais, région France : de même.
    for (const seen of [headers, { "accept-language": "en-FR", "x-app-region": "FR" }]) {
      const start = await app.inject({ method: "POST", url: "/api/tryon/live", headers: seen, payload: { itemId: DRESS, attestSelf: true } });
      expect(start.json().error).toBe(GARMENT_UNREADABLE.error);
    }
  });

  it("ailleurs, ni compteur de vidéo ou de miroir, ni formule en vente : elles les promettent", async () => {
    const world = await membershipApp({ country: "BE", tryonConfig: { state: "ready", config: CONFIG }, liveConfig: liveSwitches(true, true) });
    switches({ SUBSCRIPTIONS_ENABLED: true });
    world.fake.table("feature_flags").push({ key: "tryon", enabled: true });
    const seen = (await world.app.inject({ method: "GET", url: "/api/membership", headers: { "accept-language": "fr" } })).json<MembershipStatus>();
    expect(seen).toMatchObject({ videos: null, live: null, offers: [] });
    expect(seen.photos).not.toBeNull();
    await world.app.close();
  });

  it("pays du compte illisible : fermés, dans le doute", async () => {
    app = await tryonBench(base({ db: { failRead: (table) => (table === "member_country" ? { code: "57014", message: "panne" } : null) } }), LIVE_ON);
    expect((await app.inject({ method: "POST", url: "/api/tryon/live", headers: FRANCE, payload: { itemId: DRESS, attestSelf: true } })).statusCode).toBe(503);
  });
});

describe("les routes", () => {
  it("chaque route qui commence, change, publie ou envoie un essai porte la garde ; finir, effacer et signaler, non", () => {
    const source = (file: string) => readFileSync(new URL(`../src/routes/${file}.ts`, import.meta.url), "utf8");
    const routes = ["tryon", "tryonLive", "tryonPosts"].flatMap((file) =>
      [...source(file).matchAll(/fastify\.(post|put|patch|delete)\(\s*"([^"]+)",\s*\{[\s\S]*?preHandler: \[([^\]]*)\]/g)].map((match) => ({ route: `${match[1]} ${match[2]}`, guarded: /countryOpen|tryonCountryGuard/.test(match[3]!) }))
    );
    expect(routes.filter(({ guarded }) => guarded).map(({ route }) => route)).toEqual([
      "post /api/tryon/age-gate",
      "post /api/tryon/consent",
      "post /api/tryon",
      "post /api/tryon/video",
      "post /api/tryon/live",
      "post /api/tryon/live/:eventId/piece",
      "post /api/tryon/posts",
    ]);
    expect(routes.filter(({ guarded }) => !guarded).map(({ route }) => route)).toEqual([
      "delete /api/tryon/consent",
      "delete /api/tryon/images",
      "post /api/tryon/report",
      "post /api/tryon/live/:eventId/beat",
      "post /api/tryon/live/:eventId/end",
      "post /api/posts/:id/tryon-vote",
    ]);
    expect(source("conversations")).toMatch(/"\/api\/messages\/tryon", \{[^}]*tryonCountryGuard\(fastify\)/);
  });

  it("la vidéo et le miroir portent la garde de leur liste, plus courte : la France seule", () => {
    expect(PAYS_VIDEO_ET_MIROIR).toEqual(["FR"]);
    expect(readFileSync(new URL("../src/routes/tryonLive.ts", import.meta.url), "utf8")).toContain("const countryOpen = videoAndMirrorCountryGuard(fastify);");
  });

  it("les listes : des pays en deux lettres, les États-Unis dans les deux", () => {
    for (const list of [PAYS_SANS_ESSAYAGE, PAYS_SANS_STATISTIQUES]) {
      expect(list).toContain("US");
      for (const country of list) expect(countryCode(country)).toBe(country);
    }
  });
});
