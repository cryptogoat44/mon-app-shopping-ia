import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Lot 8.2 (retours du build 7) : la préparation d'une recherche
// (POST /api/searches/prepare) répond dès que la recherche est créée et
// relue ; ses sept nettoyages de la base partent APRÈS l'envoi de la réponse,
// une seule fois, sans jamais la retarder ni la changer. Sans base ni réseau :
// une fausse base en mémoire (tests/fakeSupabase.ts) et les sept nettoyages
// simulés, qui notent leurs passages (leur effet réel a ses propres essais :
// searchCache, imagesAnalysees, alertesPrixEnvoi, essayagePurge,
// formulesRecherches, searchRetention, effacerHistorique).
vi.mock("../src/lib/safeFetch.js", () => ({ safeFetch: vi.fn() }));
vi.mock("../src/lib/searchCache.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCache.js")>();
  return { ...original, purgeExpiredCache: vi.fn() };
});
vi.mock("../src/lib/storage.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/storage.js")>();
  return { ...original, purgeStaleAnalysisImages: vi.fn() };
});
vi.mock("../src/lib/wishAlertsSend.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/wishAlertsSend.js")>();
  return { ...original, purgeWishAlerts: vi.fn() };
});
vi.mock("../src/lib/tryon/purge.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/tryon/purge.js")>();
  return { ...original, purgeTryonHistory: vi.fn() };
});
// Le septième, venu avec les trois formules (migration 0063).
vi.mock("../src/lib/formulas/purge.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/formulas/purge.js")>();
  return { ...original, purgeFormulas: vi.fn() };
});
vi.mock("../src/lib/searchRetention.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchRetention.js")>();
  return { ...original, purgeExpiredSearches: vi.fn() };
});
vi.mock("../src/lib/searchErase.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchErase.js")>();
  return { ...original, purgeErasedSearches: vi.fn() };
});

import searchesRoutes, { waitForPrepareCleanups } from "../src/routes/searches.js";
import { purgeExpiredCache } from "../src/lib/searchCache.js";
import { purgeStaleAnalysisImages } from "../src/lib/storage.js";
import { purgeWishAlerts } from "../src/lib/wishAlertsSend.js";
import { purgeTryonHistory } from "../src/lib/tryon/purge.js";
import { purgeFormulas } from "../src/lib/formulas/purge.js";
import { purgeExpiredSearches } from "../src/lib/searchRetention.js";
import { purgeErasedSearches } from "../src/lib/searchErase.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

const USER = "00000000-0000-4000-8000-00000000c001";

const cleanups = {
  cache: vi.mocked(purgeExpiredCache),
  images: vi.mocked(purgeStaleAnalysisImages),
  alertes: vi.mocked(purgeWishAlerts),
  essayage: vi.mocked(purgeTryonHistory),
  formules: vi.mocked(purgeFormulas),
  historique: vi.mocked(purgeExpiredSearches),
  effacees: vi.mocked(purgeErasedSearches),
};
type CleanupName = keyof typeof cleanups;

/** Ordre des événements : la réponse (« réponse ») et chaque nettoyage. */
let events: string[] = [];

/** Chaque nettoyage note son départ et rend tout de suite (comportement par défaut). */
function quickCleanups(): void {
  for (const [name, mock] of Object.entries(cleanups) as [CleanupName, (typeof cleanups)[CleanupName]][]) {
    mock.mockReset();
    // Les signatures diffèrent (void ou nombre de lignes) : seul le passage compte ici.
    (mock as unknown as { mockImplementation(fn: () => Promise<number>): void }).mockImplementation(async () => {
      events.push(name);
      return 0;
    });
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Laisse passer les événements suivants (« close » vient après « finish »). */
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

let app: FastifyInstance | null = null;
let logLines: { msg?: string }[] = [];

beforeEach(() => {
  events = [];
  logLines = [];
  quickCleanups();
});

afterEach(async () => {
  await waitForPrepareCleanups();
  await app?.close();
  app = null;
});

/** L'app réduite aux routes des recherches : connexion simulée, valeurs par
 * défaut de la base à l'insertion, journal gardé en mémoire (erreurs).
 * `onArrived` : la connexion du membre ne passe qu'une fois son téléphone
 * déconnecté (il a annulé pendant la création de la recherche). */
async function searchesApp(options: FakeDbOptions = {}, onArrived?: () => void): Promise<FastifyInstance> {
  const fake = fakeSupabase(options);
  const defaults = (): Row => ({
    id: randomUUID(),
    screenshot_url: null,
    error_message: null,
    query: null,
    created_at: new Date().toISOString(),
    refused_before_call: 0,
    failure_kind: null,
    provider: null,
    run_started_at: null,
  });
  const db = {
    ...fake.db,
    from(name: string) {
      const chain = fake.db.from(name);
      if (name !== "product_searches") return chain;
      const insert = chain.insert;
      chain.insert = (value) => insert(Array.isArray(value) ? value.map((row) => ({ ...defaults(), ...row })) : { ...defaults(), ...value });
      return chain;
    },
  };
  app = Fastify({ logger: { level: "error", stream: { write: (line: string) => void logLines.push(JSON.parse(line)) } } });
  app.decorate("supabaseAdmin", db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: USER, email: null };
    if (!onArrived) return;
    const gone = new Promise<void>((resolve) => request.raw.socket.once("close", () => resolve()));
    onArrived();
    await gone;
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  // Juste avant l'envoi de la réponse : tout nettoyage noté avant serait parti trop tôt.
  app.addHook("onSend", async () => {
    events.push("réponse");
  });
  await app.register(searchesRoutes);
  await app.ready();
  return app;
}

function prepare(target: FastifyInstance) {
  return target.inject({ method: "POST", url: "/api/searches/prepare", payload: {} });
}

/** Le corps sans ce qui change d'une recherche à l'autre (identifiant, date). */
function stableBody(body: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, createdAt: _createdAt, ...rest } = body;
  return rest;
}

const ALL_SEVEN: CleanupName[] = ["cache", "images", "alertes", "essayage", "formules", "historique", "effacees"];

describe("préparer une recherche : la réponse part avant les nettoyages de la base (lot 8.2)", () => {
  it("permis : un nettoyage qui dure 2 s n'allonge pas la réponse ; les sept partent après l'envoi, dans l'ordre d'avant", async () => {
    let cacheDone = false;
    cleanups.cache.mockImplementation(async () => {
      events.push("cache");
      await sleep(2000);
      cacheDone = true;
    });
    const target = await searchesApp();

    const startedAt = performance.now();
    const response = await prepare(target);
    const elapsed = performance.now() - startedAt;

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "pending", sourcePlatform: "photo", sourceUrl: null, matches: [] });
    expect(elapsed).toBeLessThan(1000);
    // La réponse est partie avant tout nettoyage, et le nettoyage lent n'était pas fini.
    expect(events[0]).toBe("réponse");
    expect(cacheDone).toBe(false);

    await waitForPrepareCleanups();
    expect(cacheDone).toBe(true);
    // Les cinq d'abord, en même temps (le lent n'empêche pas les quatre autres de partir),
    // puis les deux qui peuvent échouer, l'un après l'autre, une fois le lent fini.
    expect(events).toEqual(["réponse", "cache", "images", "alertes", "essayage", "formules", "historique", "effacees"]);
    expect(cleanups.historique).toHaveBeenCalledWith(expect.anything(), USER);
    expect(cleanups.effacees).toHaveBeenCalledWith(expect.anything(), USER);
  });

  it("refusé : un nettoyage qui échoue ne change ni le statut ni le corps de la réponse, et n'interrompt pas les autres", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => void unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const target = await searchesApp();
      const normal = await prepare(target);
      await waitForPrepareCleanups();
      expect(normal.statusCode).toBe(200);

      // Un des cinq « sans erreur » échoue quand même, et les deux qui peuvent échouer échouent.
      events = [];
      cleanups.cache.mockImplementation(async () => {
        events.push("cache");
        throw new Error("base injoignable");
      });
      cleanups.historique.mockImplementation(async () => {
        events.push("historique");
        throw new Error("délai dépassé");
      });
      cleanups.effacees.mockImplementation(async () => {
        events.push("effacees");
        throw new Error("délai dépassé");
      });
      const failing = await prepare(target);
      await waitForPrepareCleanups();
      await nextTurn();

      expect(failing.statusCode).toBe(normal.statusCode);
      expect(failing.headers["content-type"]).toBe(normal.headers["content-type"]);
      expect(stableBody(failing.json())).toEqual(stableBody(normal.json()));
      // Tous les autres sont allés au bout, une fois chacun.
      expect(events).toEqual(["réponse", "cache", "images", "alertes", "essayage", "formules", "historique", "effacees"]);
      // Le même journal qu'avant pour les deux qui peuvent échouer ; une ligne pour l'imprévu.
      const messages = logLines.map((line) => line.msg);
      expect(messages).toContain("Échec de la suppression des recherches de plus de 12 mois");
      expect(messages).toContain("Échec de la suppression des recherches effacées des mois précédents");
      expect(messages).toContain("Échec d'un nettoyage de la base après la préparation");
      // Le processus ne tombe jamais : aucune promesse rejetée laissée sans réponse.
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("permis : une passe par préparation ; refusé : jamais deux pour la même (« finish » puis « close »)", async () => {
    const target = await searchesApp();
    await prepare(target);
    await prepare(target);
    await waitForPrepareCleanups();
    await nextTurn();
    await waitForPrepareCleanups();
    for (const name of ALL_SEVEN) expect(cleanups[name]).toHaveBeenCalledTimes(2);
  });

  it("permis : le membre annule pendant la création de la recherche → les sept partent quand même, une fois", async () => {
    let cut: () => void = () => {};
    const target = await searchesApp({}, () => cut());
    await target.listen({ port: 0, host: "127.0.0.1" });
    const { port } = target.server.address() as AddressInfo;
    // Un vrai client sur cette machine (127.0.0.1) : il coupe dès que le serveur a sa demande.
    await new Promise<void>((resolve) => {
      const client = httpRequest({ host: "127.0.0.1", port, path: "/api/searches/prepare", method: "POST", headers: { "content-type": "application/json" } });
      client.on("error", () => resolve());
      client.on("close", () => resolve());
      cut = () => client.destroy();
      client.end("{}");
    });
    await vi.waitFor(() => expect(cleanups.effacees).toHaveBeenCalled());
    await waitForPrepareCleanups();
    await nextTurn();
    for (const name of ALL_SEVEN) expect(cleanups[name]).toHaveBeenCalledTimes(1);
  });

  it("refusé : la recherche n'a pas pu être créée → la même erreur 500 qu'avant, et aucun nettoyage", async () => {
    const target = await searchesApp({ failWrite: (table, action) => (table === "product_searches" && action === "insert" ? { code: "57014", message: "délai dépassé" } : null) });
    const response = await prepare(target);
    await waitForPrepareCleanups();
    await nextTurn();
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: "internal_error", message: "Une erreur est survenue." });
    for (const name of ALL_SEVEN) expect(cleanups[name]).not.toHaveBeenCalled();
  });
});
