import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Étape 0 avant la sortie : un compte suspendu ne lance plus de recherche ni
// aucun travail payant (403 « account_suspended », avant toute dépense). Il
// relit, exporte et efface toujours ses données. Vraies routes, vraie garde
// (plugins/moderation.ts), base en mémoire.
vi.mock("../src/services/serpapi.js", async (original) => ({ ...(await original<object>()), searchLensByImageUrl: vi.fn() }));
vi.mock("../src/lib/searchCapacity.js", async (original) => ({ ...(await original<object>()), reserveSearch: vi.fn(), searchCapacityFor: vi.fn() }));

import { ACCOUNT_SUSPENDED } from "../src/lib/moderation.js";
import { reserveSearch } from "../src/lib/searchCapacity.js";
import moderationPlugin from "../src/plugins/moderation.js";
import searchesRoutes from "../src/routes/searches.js";
import videoMomentsRoutes from "../src/routes/videoMoments.js";
import { fakeSupabase, type FakeDbOptions } from "./fakeSupabase.js";

const USER = "a0000000-0000-4000-8000-000000000001";
const reserveMock = vi.mocked(reserveSearch);

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;

beforeEach(() => reserveMock.mockReset());
afterEach(async () => {
  await app?.close();
  app = null;
});

async function build(options: FakeDbOptions = {}, suspended = true): Promise<FastifyInstance> {
  fake = fakeSupabase(options);
  if (suspended) fake.table("suspensions").push({ user_id: USER });
  app = Fastify({ logger: false });
  await app.register(multipart);
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: USER, email: null };
  });
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(moderationPlugin);
  await app.register(searchesRoutes);
  await app.register(videoMomentsRoutes);
  await app.ready();
  return app;
}

function prepared(): string {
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
  });
  return id;
}

function run(target: FastifyInstance, id: string) {
  const body = '--b\r\nContent-Disposition: form-data; name="query"\r\n\r\nsac\r\n--b--\r\n';
  return target.inject({ method: "POST", url: `/api/searches/${id}/run`, payload: body, headers: { "content-type": "multipart/form-data; boundary=b" } });
}

describe("compte suspendu : aucune recherche, aucun travail payant", () => {
  it("refusé : préparer, lancer, ajouter des mots, chercher dans d'autres boutiques, analyser une vidéo ; rien n'est réservé ni changé", async () => {
    const target = await build();
    const id = prepared();
    const answers = [
      await target.inject({ method: "POST", url: "/api/searches/prepare", payload: {} }),
      await run(target, id),
      await target.inject({ method: "POST", url: `/api/searches/${id}/text`, payload: { words: "sac" } }),
      await target.inject({ method: "POST", url: `/api/searches/${id}/complement`, payload: {} }),
      await target.inject({ method: "POST", url: "/api/video-moments" }),
      // La pièce écrite, repérée avant la recherche (build 16) : un appel à l'IA.
      await target.inject({ method: "POST", url: "/api/searches/named-piece" }),
    ];
    for (const answer of answers) {
      expect(answer.statusCode).toBe(403);
      expect(answer.json()).toEqual(ACCOUNT_SUSPENDED);
    }
    expect(reserveMock).not.toHaveBeenCalled();
    // La recherche préparée n'a pas été prise, et celle de la préparation refusée est retirée : ni verrou, ni nouvelle ligne.
    expect(fake.table("product_searches").map((row) => [row.id, row.status])).toEqual([[id, "pending"]]);
  });

  it("permis : relire ses recherches", async () => {
    const target = await build();
    prepared();
    expect((await target.inject({ method: "GET", url: "/api/searches" })).statusCode).toBe(200);
  });

  it("permis : un compte non suspendu passe la garde (il lui manque ici la photo)", async () => {
    const target = await build({}, false);
    const id = prepared();
    const answer = await run(target, id);
    expect(answer.statusCode).not.toBe(403);
    expect((await target.inject({ method: "POST", url: "/api/searches/prepare", payload: {} })).statusCode).not.toBe(403);
  });

  it("suspension illisible au lancement : une erreur, jamais une recherche payée sans savoir", async () => {
    const target = await build({ failRead: (table) => (table === "suspensions" ? { code: "57014", message: "délai" } : null) }, false);
    const id = prepared();
    const answer = await run(target, id);
    expect(answer.statusCode).toBe(500);
    expect(reserveMock).not.toHaveBeenCalled();
    expect(fake.table("product_searches")[0]!.status).toBe("pending");
    expect((await target.inject({ method: "POST", url: "/api/searches/prepare", payload: {} })).statusCode).toBe(500);
    expect(fake.table("product_searches")).toHaveLength(1);
  });
});

describe("chaque route qui dépense demande un compte actif", () => {
  // Une route payante ajoutée plus tard sans la garde fait échouer ce test.
  const PAID_FILES = ["searches", "videoMoments", "videoLinks", "videoLinkAnalysis", "videoLinkFilmstrip", "videoLinkMedia", "tryon", "tryonLive"];
  /** Rien de payant : la fin d'un direct déjà payé, un accord, un choix, un retrait par l'administrateur. */
  const FREE = [
    "POST /api/tryon/consent",
    "POST /api/tryon/live/:eventId/beat",
    "POST /api/tryon/live/:eventId/end",
    "POST /api/admin/moderation/video-memory/remove",
  ];

  function routes(): { name: string; guarded: boolean }[] {
    return PAID_FILES.flatMap((file) => {
      const source = readFileSync(new URL(`../src/routes/${file}.ts`, import.meta.url), "utf8");
      return [...source.matchAll(/fastify\.(post|put|patch)(?:<[^(]*>)?\(\s*(?:"([^"]+)"|([\w.]+))/g)].map((found) => {
        // Jusqu'au début du traitement de la demande : les gardes, puis les premières lignes de la route.
        const from = found.index!;
        const next = source.slice(from + 10).search(/\n  fastify\.(get|post|put|patch|delete)/);
        const text = source.slice(from, next === -1 ? undefined : from + 10 + next);
        // Une adresse écrite dans une constante compte aussi (la pièce écrite, build 16 : NAMED_PIECE_AI.locatePath).
        return { name: `${found[1]!.toUpperCase()} ${found[2] ?? found[3]!}`, guarded: /requireActiveAccount|isSuspended\(fastify/.test(text) };
      });
    });
  }

  it("aucune route payante sans garde", () => {
    const found = routes();
    expect(found.map((route) => route.name)).toEqual(expect.arrayContaining(["POST /api/searches/prepare", "POST NAMED_PIECE_AI.locatePath", "POST /api/searches/:id/run", "POST /api/tryon"]));
    expect(found.filter((route) => !route.guarded && !FREE.includes(route.name)).map((route) => route.name)).toEqual([]);
  });

  it("lire, exporter, effacer et supprimer son compte restent ouverts à un compte suspendu", () => {
    const account = readFileSync(new URL("../src/routes/account.ts", import.meta.url), "utf8");
    const erase = readFileSync(new URL("../src/routes/searchErase.ts", import.meta.url), "utf8");
    expect(account).toContain('fastify.delete("/api/me", { preHandler: fastify.requireAuth }');
    expect(account).toMatch(/"\/api\/me\/export",\s*\{ preHandler: \[fastify\.requireAuth, fastify\.rateLimit\("dataExport"\)\]/);
    expect(erase).not.toContain("requireActiveAccount");
  });
});
