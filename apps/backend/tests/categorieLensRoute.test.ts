import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// Build 9, lot « recherche précise », sur la VRAIE route POST /api/searches/:id/run, avec une fausse base en mémoire
// (tests/fakeSupabase.ts) et un faux fournisseur de Google Lens (IMAGE_SEARCH_PROVIDER.searchByImage espionné : aucun
// appel réel, SerpApi reste refusé par tests/setup/noPaidCalls.ts). La catégorie du formulaire part en q seulement si
// LENS_CATEGORY_ENABLED est allumé ; éteint, l'appel et la clé du cache sont ceux d'avant. Jamais d'erreur 400.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, VOIE_C_ENABLED: false, VOIE_C_AI_ENABLED: false, LENS_CATEGORY_ENABLED: false } };
});
vi.mock("../src/lib/searchCapacity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCapacity.js")>();
  return { ...original, reserveSearch: vi.fn(), releaseReservation: vi.fn(async () => true), searchCapacityBeforeComplementAi: vi.fn(async () => ({ allowed: true })) };
});
vi.mock("../src/lib/searchBreaker.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchBreaker.js")>();
  return { ...original, breakerPause: vi.fn(async () => null), observeBreakerAfter: vi.fn(async () => undefined) };
});
vi.mock("../src/lib/searchCache.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCache.js")>();
  return { ...original, readCache: vi.fn(async () => null), writeCache: vi.fn(async () => undefined), purgeExpiredCache: vi.fn(async () => undefined) };
});

import { env } from "../src/env.js";
import searchesRoutes from "../src/routes/searches.js";
import { IMAGE_SEARCH_PROVIDER } from "../src/services/visualSearch.js";
import type { ImageSearchResponse } from "../src/services/searchProvider.js";
import { reserveSearch } from "../src/lib/searchCapacity.js";
import { cacheKey, readCache, writeCache } from "../src/lib/searchCache.js";
import { lensCacheParts, resetVoieCSchemaProbe } from "../src/lib/voieC.js";
import { fakeSupabase } from "./fakeSupabase.js";

const USER = "11111111-1111-4111-8111-111111111111";
const reserveMock = vi.mocked(reserveSearch);
const readCacheMock = vi.mocked(readCache);
const writeCacheMock = vi.mocked(writeCache);

const LENS_ANSWER: ImageSearchResponse = {
  matches: [
    { position: 1, title: "Sac à franges Exemple", link: "https://boutique-exemple.fr/sac-franges", source: "Boutique Exemple", thumbnail: "https://images.exemple.test/1.jpg", price: { value: "295 €", extracted_value: 295, currency: "€" } },
  ],
  received: 1,
  sections: ["visual_matches"],
  googleState: null,
  statusCode: 200,
};

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let provider: MockInstance<typeof IMAGE_SEARCH_PROVIDER.searchByImage>;
let cache: Map<string, unknown>;

beforeEach(() => {
  Object.assign(env, { VOIE_C_ENABLED: false, VOIE_C_AI_ENABLED: false, LENS_CATEGORY_ENABLED: false });
  resetVoieCSchemaProbe();
  fake = fakeSupabase();
  provider = vi.spyOn(IMAGE_SEARCH_PROVIDER, "searchByImage").mockImplementation(async () => LENS_ANSWER);
  let reservation = 100;
  reserveMock.mockReset();
  reserveMock.mockImplementation(async () => ({ allowed: true, reservationId: (reservation += 1) }));
  // Un cache en mémoire : ce que la voie C écrit, elle peut le relire.
  cache = new Map();
  readCacheMock.mockReset();
  readCacheMock.mockImplementation((async (_db: unknown, key: string, schema: { parse: (value: unknown) => unknown }) => (cache.has(key) ? schema.parse(cache.get(key)) : null)) as never);
  writeCacheMock.mockReset();
  writeCacheMock.mockImplementation((async (_db: unknown, key: string, _step: unknown, payload: unknown) => {
    cache.set(key, payload);
  }) as never);
});

afterEach(async () => {
  provider.mockRestore();
  await app?.close();
  app = null;
});

async function buildApp(): Promise<FastifyInstance> {
  const storage = {
    from: (bucket: string) => {
      const inner = fake.db.storage.from(bucket);
      return { ...inner, createSignedUrl: async () => ({ data: { signedUrl: "https://stockage.exemple.test/analyse-signee.jpg" }, error: null }) };
    },
  };
  const from = (table: string) => {
    const query = fake.db.from(table) as unknown as { insert: (value: Record<string, unknown> | Record<string, unknown>[]) => unknown };
    if (table !== "product_matches" && table !== "affiliate_links") return query;
    const insert = query.insert.bind(query);
    query.insert = (value) =>
      insert((Array.isArray(value) ? value : [value]).map((row) => ({ id: randomUUID(), ...(table === "product_matches" ? { origin: "lens", brand: null, lens_rank: null } : {}), created_at: new Date().toISOString(), ...row })));
    return query;
  };
  app = Fastify({ logger: false });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  app.decorate("supabaseAdmin", { ...fake.db, from, storage } as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: USER, email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(searchesRoutes);
  await app.ready();
  return app;
}

function preparedSearch(): string {
  const id = randomUUID();
  fake.table("product_searches").push({
    id,
    user_id: USER,
    source_url: null,
    source_platform: "photo",
    method: "manual_screenshot",
    thumbnail_url: null,
    screenshot_url: null,
    status: "pending",
    error_message: null,
    query: null,
    created_at: new Date().toISOString(),
    refused_before_call: 0,
    failure_kind: null,
    provider: null,
    run_started_at: null,
    complement_status: null,
    shopping_calls: 0,
    lens_from_cache: false,
    served_from_cache: false,
    text_suggested: false,
    text_requested_at: null,
    text_status: null,
    total_seconds: null,
    complement_deferred: null,
    complement_deferred_at: null,
  });
  return id;
}

/** Une capture fabriquée (aucune image réelle) : un sac brun sur fond clair. */
async function capture(): Promise<Buffer> {
  const bag = await sharp({ create: { width: 160, height: 140, channels: 3, background: { r: 120, g: 80, b: 50 } } }).png().toBuffer();
  return sharp({ create: { width: 420, height: 640, channels: 3, background: { r: 240, g: 238, b: 232 } } })
    .composite([{ input: bag, left: 130, top: 250 }])
    .png()
    .toBuffer();
}

function launch(target: FastifyInstance, id: string, file: Buffer, fields: Record<string, string>, language = "fr-FR") {
  const boundary = "limiteDeTest";
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="capture.png"\r\nContent-Type: image/png\r\n\r\n`), file, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return target.inject({
    method: "POST",
    url: `/api/searches/${id}/run`,
    payload: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}`, "accept-language": language },
  });
}

/** Ce que le faux fournisseur a reçu en q à chaque appel (undefined : aucun mot). */
const queriesSent = () => provider.mock.calls.map((call) => call[3]);

describe("jamais d'erreur 400 : une catégorie inattendue est ignorée, la recherche part comme avant", () => {
  for (const enabled of [false, true]) {
    it(`interrupteur ${enabled ? "allumé" : "éteint"} : « sac », « BAG », opérateurs, caractère nul, 500 caractères, nombre → 200, aucun q`, async () => {
      Object.assign(env, { LENS_CATEGORY_ENABLED: enabled });
      const target = await buildApp();
      const image = await capture();
      for (const value of ["sac", "BAG", "bag OR site:x", "bag\u0000", "b".repeat(500), "42", ""]) {
        const res = await launch(target, preparedSearch(), image, { category: value });
        expect(res.statusCode, JSON.stringify(value)).toBe(200);
      }
      expect(provider).toHaveBeenCalledTimes(7);
      expect(queriesSent().every((query) => query === undefined)).toBe(true);
    });
  }
});

describe("chemin d'avant la voie C (VOIE_C_ENABLED éteint)", () => {
  it("refusé : interrupteur ÉTEINT, category=bag → le fournisseur ne reçoit aucun q (appel identique à celui d'avant) ; ligne de mesure inchangée", async () => {
    const target = await buildApp();
    const journal = vi.spyOn(target.log, "info");
    const res = await launch(target, preparedSearch(), await capture(), { category: "bag" });
    expect(res.statusCode).toBe(200);
    expect(provider).toHaveBeenCalledTimes(1);
    // Même forme d'appel qu'avant ce lot : adresse et langue, rien d'autre.
    expect(provider.mock.calls[0]).toEqual(["https://stockage.exemple.test/analyse-signee.jpg", { country: "fr", hl: "fr" }]);
    const lignes = journal.mock.calls.filter((call) => call[1] === "Mesure recherche").map((call) => call[0] as Record<string, unknown>);
    expect(lignes).toHaveLength(1);
    expect(lignes[0]).not.toHaveProperty("categorySent");
  });

  it("permis : interrupteur ALLUMÉ → « sac » en français, « bag » en anglais ; categorySent dans la ligne de mesure, jamais le mot", async () => {
    Object.assign(env, { LENS_CATEGORY_ENABLED: true });
    const target = await buildApp();
    const journal = vi.spyOn(target.log, "info");
    expect((await launch(target, preparedSearch(), await capture(), { category: "bag" })).statusCode).toBe(200);
    expect((await launch(target, preparedSearch(), await capture(), { category: "bag" }, "en-FR")).statusCode).toBe(200);
    expect((await launch(target, preparedSearch(), await capture(), { category: "shoes" }, "en-GB")).statusCode).toBe(200);
    expect((await launch(target, preparedSearch(), await capture(), {})).statusCode).toBe(200);
    expect(provider.mock.calls.map((call) => [call[1], call[3]])).toEqual([
      [{ country: "fr", hl: "fr" }, "sac"],
      [{ country: "fr", hl: "en" }, "bag"],
      [{ country: "gb", hl: "en" }, "shoes"],
      [{ country: "fr", hl: "fr" }, undefined],
    ]);
    const lignes = journal.mock.calls.filter((call) => call[1] === "Mesure recherche").map((call) => call[0] as Record<string, unknown>);
    expect(lignes.map((ligne) => ligne.categorySent)).toEqual([true, true, true, false]);
    const tout = JSON.stringify(journal.mock.calls);
    expect(tout).not.toMatch(/"sac"|"bag"|"shoes"|chaussures/);
  });
});

describe("voie C (VOIE_C_ENABLED allumé) : la clé du cache de Lens", () => {
  const keysRead = () => readCacheMock.mock.calls.map((call) => call[1]);

  it("refusé : interrupteur ÉTEINT, category=bag → aucun q, et la clé est celle d'un lancement sans catégorie, comme avant ce lot", async () => {
    Object.assign(env, { VOIE_C_ENABLED: true });
    const target = await buildApp();
    const image = await capture();
    expect((await launch(target, preparedSearch(), image, { category: "bag" })).statusCode).toBe(200);
    cache.clear();
    expect((await launch(target, preparedSearch(), image, {})).statusCode).toBe(200);
    expect(queriesSent()).toEqual([undefined, undefined]);
    expect(keysRead()).toHaveLength(2);
    const [withCategory, without] = keysRead();
    expect(withCategory).toMatch(/^[0-9a-f]{64}$/);
    expect(withCategory).toBe(without);
    // La clé d'avant ce lot : les mêmes six parties, sans « cat: ».
    const parts = lensCacheParts({ country: "fr", hl: "fr" }, "0".repeat(64));
    expect(parts).toEqual(["v3", "google_lens", "visual_matches", "fr", "fr", "0".repeat(64)]);
  });

  it("permis : interrupteur ALLUMÉ → clés différentes sans catégorie, avec bag, avec shoes (même image) ; deux lancements identiques avec bag partagent le cache", async () => {
    Object.assign(env, { VOIE_C_ENABLED: true, LENS_CATEGORY_ENABLED: true });
    const target = await buildApp();
    const image = await capture();
    for (const fields of [{}, { category: "bag" }, { category: "shoes" }, { category: "bag" }] as Record<string, string>[]) {
      expect((await launch(target, preparedSearch(), image, fields)).statusCode).toBe(200);
    }
    expect(keysRead()).toHaveLength(4);
    const [none, bag, shoes, bagAgain] = keysRead();
    expect(new Set([none, bag, shoes]).size).toBe(3);
    expect(bagAgain).toBe(bag);
    // Le quatrième lancement est servi par le cache : trois appels au fournisseur seulement.
    expect(queriesSent()).toEqual([undefined, "sac", "chaussures"]);
    // Les clés : celle d'avant pour « sans catégorie », la même avec « cat:<identifiant> » sinon.
    expect(cacheKey("lens", lensCacheParts({ country: "fr", hl: "fr" }, "a".repeat(64), "bag"))).not.toBe(cacheKey("lens", lensCacheParts({ country: "fr", hl: "fr" }, "a".repeat(64))));
  });
});
