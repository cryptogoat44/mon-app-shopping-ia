import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { LENS_CATEGORY_FIELD, LENS_CATEGORY_IDS, isLensCategory } from "@monapp/shared-types";

// Build 9, lot « recherche précise » : la liste fermée, le mot envoyé à Google Lens, l'interrupteur, la clé du cache et
// la ligne de mesure. SerpApi n'est jamais joint : safeFetch est remplacé (comme dans tests/visualSearch.test.ts).
vi.mock("../src/lib/safeFetch.js", () => ({ safeFetch: vi.fn() }));

import { safeFetch } from "../src/lib/safeFetch.js";
import { env } from "../src/env.js";
import { LENS_CATEGORY_WORDS, lensCategoryEnabled, lensCategoryQuery, parseLensCategory } from "../src/services/lensCategories.js";
import { serpApiProvider } from "../src/services/serpapi.js";
import { searchProductsByImageUrl } from "../src/services/visualSearch.js";
import { lensCacheParts, lensStep, type LensAnswer } from "../src/lib/voieC.js";
import { cacheKey } from "../src/lib/searchCache.js";
import { measuredColumns, measureLogLine } from "../src/lib/searchMeasure.js";
import { assertEditableVariable } from "../scripts/lib/render-guard.js";

const safeFetchMock = vi.mocked(safeFetch);
const src = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const FR = { country: "fr", hl: "fr" };
const lensReply = () => new Response(JSON.stringify({ visual_matches: [] }), { status: 200, headers: { "content-type": "application/json" } });
const fakeFastify = () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }) as unknown as FastifyInstance;

beforeEach(() => {
  safeFetchMock.mockReset();
  safeFetchMock.mockImplementation(async () => lensReply());
});

afterEach(() => {
  Object.assign(env, { LENS_CATEGORY_ENABLED: false });
});

describe("la liste fermée et ses mots", () => {
  it("les 21 catégories de la fiche, chacune avec son mot français et anglais", () => {
    expect([...LENS_CATEGORY_IDS]).toEqual(["bag", "shoes", "dress", "jacket", "coat", "trousers", "jeans", "skirt", "shorts", "shirt", "top", "tshirt", "sweater", "glasses", "hat", "cap", "jewelry", "watch", "belt", "scarf", "swimwear"]);
    expect(Object.keys(LENS_CATEGORY_WORDS).sort()).toEqual([...LENS_CATEGORY_IDS].sort());
    expect(LENS_CATEGORY_WORDS.bag).toEqual({ fr: "sac", en: "bag" });
    expect(LENS_CATEGORY_WORDS.swimwear).toEqual({ fr: "maillot de bain", en: "swimsuit" });
    expect(LENS_CATEGORY_FIELD).toBe("category");
    // Aucun mot n'est un opérateur de Google ni ne porte de ponctuation qui en ferait un.
    for (const { fr, en } of Object.values(LENS_CATEGORY_WORDS)) for (const word of [fr, en]) expect(word, word).toMatch(/^[a-zà-ÿ]+(?:[ -][a-zà-ÿ]+)*$/);
  });

  it("lensCategoryQuery : le mot français si la recherche est en français, l'anglais sinon", () => {
    expect(lensCategoryQuery("bag", "fr")).toBe("sac");
    expect(lensCategoryQuery("bag", "en")).toBe("bag");
    expect(lensCategoryQuery("bag", "de")).toBe("bag");
    expect(lensCategoryQuery("shoes", "fr")).toBe("chaussures");
  });

  it("parseLensCategory : permis, un identifiant exact ; refusé, tout le reste → null (jamais une erreur)", () => {
    expect(parseLensCategory("bag")).toBe("bag");
    for (const id of LENS_CATEGORY_IDS) expect(parseLensCategory(id)).toBe(id);
    for (const value of ["sac", "BAG", " bag", "bag OR site:x", "bag\u0000", "b".repeat(500), "x".repeat(33), "", 42, null, undefined, ["bag"], { bag: true }]) {
      expect(() => parseLensCategory(value)).not.toThrow();
      expect(parseLensCategory(value), JSON.stringify(value)).toBeNull();
    }
    expect(isLensCategory("tshirt")).toBe(true);
    expect(isLensCategory("t-shirt")).toBe(false);
  });
});

describe("l'interrupteur LENS_CATEGORY_ENABLED", () => {
  it("éteint par défaut : seul \"true\" exact l'allume ; lu par lensCategoryEnabled", () => {
    const schema = src("src/env.ts");
    expect(schema).toMatch(/LENS_CATEGORY_ENABLED: z\n {4}\.string\(\)\n {4}\.optional\(\)\n {4}\.transform\(\(value\) => value === "true"\),/);
    expect(src(".env.example")).toContain("# LENS_CATEGORY_ENABLED=false");
    expect(lensCategoryEnabled()).toBe(false);
    Object.assign(env, { LENS_CATEGORY_ENABLED: true });
    expect(lensCategoryEnabled()).toBe(true);
  });

  it("refusé : aucun outil ne peut l'allumer ni le couper dans Render, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "LENS_CATEGORY_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("éteint, la catégorie est ignorée dès la lecture du formulaire ; l'IA qui resserre la zone l'écarte aussi", () => {
    const route = src("src/routes/searches.ts");
    expect(route).toContain("const category = lensCategoryEnabled() ? parseLensCategory(fields[LENS_CATEGORY_FIELD]) : null;");
    expect(route).toContain("return cropByAi ? null : form.category;");
    // Le mot n'est jamais journalisé : les seuls journaux qui parlent de la catégorie sont les deux lignes « Mesure
    // recherche », par measureLogLine, qui n'en garde qu'un oui / non (plus bas).
    const logs = route.split("\n").filter((line) => /log\.(info|warn|error|debug)\(/.test(line) && /category/i.test(line));
    expect(logs.map((line) => line.trim())).toEqual([
      "fastify.log.info(measureLogLine(measure, outcome.addedRanks, reply, undefined, categorySent), MEASURE_LOG_MESSAGE);",
      "fastify.log.info(measureLogLine(measure, outcome.addedRanks, provider, run.lensFromCache, categorySentMeasure(launch.category)), MEASURE_LOG_MESSAGE);",
    ]);
  });
});

describe("SerpApi : q seulement avec une catégorie", () => {
  it("permis : serpApiProvider passe le mot en q ; sans mot, aucun q (l'appel d'avant)", async () => {
    await serpApiProvider.searchByImage("https://exemple.test/photo.jpg", FR, undefined, "sac");
    await serpApiProvider.searchByImage("https://exemple.test/photo.jpg", FR);
    await serpApiProvider.searchByImage("https://exemple.test/photo.jpg", FR, undefined, null);
    const urls = safeFetchMock.mock.calls.map((call) => new URL(call[0] as string));
    expect(urls[0]!.searchParams.get("q")).toBe("sac");
    expect(urls[1]!.searchParams.has("q")).toBe(false);
    expect(urls[2]!.searchParams.has("q")).toBe(false);
    expect(urls.every((url) => url.searchParams.get("type") === "visual_matches")).toBe(true);
  });

  it("searchProductsByImageUrl : le mot de la catégorie en q ; sans lui, l'appel reste exactement celui d'avant", async () => {
    await searchProductsByImageUrl(fakeFastify(), "https://exemple.test/photo.jpg", { locale: FR, query: "sac" });
    await searchProductsByImageUrl(fakeFastify(), "https://exemple.test/photo.jpg", { locale: FR });
    await searchProductsByImageUrl(fakeFastify(), "https://exemple.test/photo.jpg", { locale: FR, query: null });
    await searchProductsByImageUrl(fakeFastify(), "https://exemple.test/photo.jpg", { locale: FR, query: "" });
    const urls = safeFetchMock.mock.calls.map((call) => new URL(call[0] as string));
    expect(urls.map((url) => url.searchParams.get("q"))).toEqual(["sac", null, null, null]);
  });

  it("le commentaire de callSerpApi dit la nouvelle vérité : une catégorie de la liste fermée, jamais les mots d'une personne", () => {
    const serpapi = src("src/services/serpapi.ts");
    expect(serpapi).not.toContain("Le serveur n'envoie plus jamais de mots avec l'image");
    expect(serpapi).toContain("LENS_CATEGORY_ENABLED est allumé. Le serveur n'envoie jamais les mots d'une");
  });
});

describe("la clé du cache de Lens", () => {
  it("sans catégorie : exactement la clé d'avant ce lot ; avec : la partie « cat:<identifiant> » en plus", () => {
    const hash = "c".repeat(64);
    expect(lensCacheParts(FR, hash)).toEqual(["v3", "google_lens", "visual_matches", "fr", "fr", hash]);
    expect(lensCacheParts(FR, hash, null)).toEqual(lensCacheParts(FR, hash));
    expect(lensCacheParts(FR, hash, undefined)).toEqual(lensCacheParts(FR, hash));
    expect(lensCacheParts(FR, hash, "bag")).toEqual(["v3", "google_lens", "visual_matches", "fr", "fr", hash, "cat:bag"]);
  });

  it("lensStep : la même image sans catégorie, avec bag, avec shoes → trois appels ; bag une seconde fois → servi par le cache", async () => {
    const entries = new Map<string, unknown>();
    const ports = {
      readCache: vi.fn(async (key: string) => (entries.get(key) ?? null) as never),
      writeCache: vi.fn(async (key: string, _step: unknown, payload: unknown) => {
        entries.set(key, payload);
      }),
      cacheKey,
    };
    const answer: LensAnswer = {
      matches: [],
      measure: { removedIncomplete: 0, removedSocial: 0, removedProfessional: 0, removedDuplicates: 0, received: 0, kept: 0, keptWithPrice: 0, keptOtherCurrency: 0, distinctSites: 0, sections: ["visual_matches"], googleState: null },
      addedRanks: [],
    };
    const call = vi.fn(async () => ({ answer }));
    const run = (category: "bag" | "shoes" | null) => lensStep(ports, { imageHash: "d".repeat(64), locale: FR, category, call, answerOf: (result) => result.answer });
    expect((await run(null)).lensFromCache).toBe(false);
    expect((await run("bag")).lensFromCache).toBe(false);
    expect((await run("shoes")).lensFromCache).toBe(false);
    await vi.waitFor(() => expect(entries.size).toBe(3));
    expect((await run("bag")).lensFromCache).toBe(true);
    expect(call).toHaveBeenCalledTimes(3);
    expect(ports.readCache.mock.calls[0]![0]).toBe(cacheKey("lens", lensCacheParts(FR, "d".repeat(64))));
  });
});

describe("la ligne « Mesure recherche »", () => {
  const columns = measuredColumns(
    { removedIncomplete: 0, removedSocial: 0, removedProfessional: 0, removedDuplicates: 0, received: 4, kept: 3, keptWithPrice: 2, keptOtherCurrency: 0, distinctSites: 3, sections: ["visual_matches"], googleState: null },
    3
  );
  const reply = { provider: "serpapi", statusCode: 200 };

  it("interrupteur éteint : la ligne d'avant (sans categorySent) ; allumé : oui / non, jamais le mot", () => {
    expect(measureLogLine(columns, [], reply)).not.toHaveProperty("categorySent");
    expect(measureLogLine(columns, [], reply, undefined, undefined)).toEqual(measureLogLine(columns, [], reply));
    expect(measureLogLine(columns, [], reply, undefined, true)).toMatchObject({ categorySent: true });
    expect(measureLogLine(columns, [], reply, false, false)).toMatchObject({ categorySent: false, fromCache: false });
    expect(JSON.stringify(measureLogLine(columns, [], reply, true, true))).not.toMatch(/sac|bag/);
  });
});
