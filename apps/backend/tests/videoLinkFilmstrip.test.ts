import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 5, lot « lecteur Instagram » : la pellicule, POST
// /api/video-links/filmstrip (routes/videoLinkFilmstrip.ts), et le champ
// `filmstrip` du statut. Sans base ni réseau : faux service vidéo (fonction
// fetch injectée). L'IA, ses compteurs, le consentement et le plafond des
// recherches ÉCHOUENT s'ils sont appelés : la pellicule n'en a pas besoin.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { ...original, env: { ...original.env, ANTHROPIC_API_KEY: undefined } };
});
vi.mock("../src/lib/aiQuota.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/aiQuota.js")>();
  return {
    ...original,
    aiQuotaFor: vi.fn(async () => {
      throw new Error("compteur de l'IA lu : interdit pour la pellicule");
    }),
  };
});
vi.mock("../src/lib/consents.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/consents.js")>();
  return {
    ...original,
    hasCurrentConsent: vi.fn(async () => {
      throw new Error("consentement lu : interdit pour la pellicule");
    }),
  };
});
vi.mock("../src/lib/videoWorker.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/videoWorker.js")>();
  return { ...original, wipeFrames: vi.fn(original.wipeFrames) };
});

import type { VideoLinkFilmstripResponse } from "@monapp/shared-types";
import { env } from "../src/env.js";
import { aiQuotaFor } from "../src/lib/aiQuota.js";
import { hasCurrentConsent } from "../src/lib/consents.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { resetShortLinkCache } from "../src/lib/videoLinks.js";
import { wipeFrames, type VideoWorkerConfigState, type VideoWorkerFetch } from "../src/lib/videoWorker.js";
import { resetAlertsForTests } from "../src/lib/alerts.js";
import rateLimitPlugin, { registerHit } from "../src/plugins/rateLimit.js";
import videoLinkAnalysisRoutes from "../src/routes/videoLinkAnalysis.js";
import videoLinkFilmstripRoutes, { FILMSTRIP_MAX_FRAMES, checkFilmstripFrames, type VideoLinkFilmstripOptions } from "../src/routes/videoLinkFilmstrip.js";
import { fakeSupabase } from "./fakeSupabase.js";

const ALICE = "a0000000-0000-4000-8000-000000000001";
const ID = "7412345678901234567";
const TIKTOK = `https://www.tiktok.com/@scout2015/video/${ID}`;
const INSTAGRAM = "https://www.instagram.com/reel/C8abcDEF123/";
const WORKER = "http://spotto-video:10000";
const SECRET = "secret-partage-des-tests-0123456789abcdef";
const READY: VideoWorkerConfigState = { state: "ready", config: { baseUrl: WORKER, secret: SECRET } };

let jpeg: Buffer;
let app: FastifyInstance | null = null;
let workerCalls: { url: string; body: Record<string, unknown> }[] = [];
let workerReply: () => Response | Promise<Response>;
let suspended = false;
let logs: string[] = [];
const askMoments = vi.fn(async () => {
  throw new Error("IA appelée : interdit pour la pellicule");
});

const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const workerFrame = (timeSeconds: number) => ({ timeSeconds, width: 720, height: 1280, jpegBase64: jpeg.toString("base64") });
/** Réponse du service vidéo sans instant : images de toute la vidéo, dans l'ordre du temps (contrat du service). */
const stripBody = (times: number[] = [0.5, 3.2, 6.5], durationSeconds = 11) => ({ durationSeconds, frames: times.map(workerFrame) });

const workerFetch: VideoWorkerFetch = async (url, init) => {
  workerCalls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
  return workerReply();
};

async function buildApp(options: Partial<VideoLinkFilmstripOptions> = {}): Promise<FastifyInstance> {
  const fake = fakeSupabase({});
  app = Fastify({ logger: { level: "info", stream: { write: (line: string) => logs.push(line) } } });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: null };
  });
  app.decorate("requireActiveAccount", async (_request: FastifyRequest, reply: FastifyReply) => {
    if (suspended) return reply.code(403).send({ error: "account_suspended", message: "Votre compte est suspendu : cette action n'est plus possible." });
  });
  await app.register(rateLimitPlugin);
  await app.register(videoLinkAnalysisRoutes, { workerConfig: options.workerConfig ?? READY, workerFetch, askMoments });
  await app.register(videoLinkFilmstripRoutes, { workerConfig: READY, workerFetch, ...options });
  await app.ready();
  return app;
}

const headersOf = (user: string | null) => (user ? { "x-test-user": user } : {});
const status = (target: FastifyInstance) => target.inject({ method: "GET", url: "/api/video-links/analyze/status", headers: headersOf(ALICE) });
const stripOf = (target: FastifyInstance, payload: unknown, user: string | null = ALICE) =>
  target.inject({ method: "POST", url: "/api/video-links/filmstrip", headers: headersOf(user), payload: payload as Record<string, unknown> });

function expectNoAi(): void {
  expect(askMoments).not.toHaveBeenCalled();
  expect(vi.mocked(aiQuotaFor)).not.toHaveBeenCalled();
  expect(vi.mocked(hasCurrentConsent)).not.toHaveBeenCalled();
}

beforeAll(async () => {
  jpeg = await sharp({ create: { width: 720, height: 1280, channels: 3, background: "#5A4632" } }).jpeg({ quality: 82 }).toBuffer();
});

beforeEach(() => {
  workerCalls = [];
  workerReply = () => jsonResponse(200, stripBody());
  suspended = false;
  logs = [];
  env.VIDEO_LINK_ANALYSIS_ENABLED = false;
  env.VIDEO_LINK_FRAME_ENABLED = true;
  env.VIDEO_LINK_FRAME_INSTAGRAM_ENABLED = true;
  env.VIDEO_LINK_FILMSTRIP_ENABLED = true;
  askMoments.mockClear();
  vi.mocked(aiQuotaFor).mockClear();
  vi.mocked(hasCurrentConsent).mockClear();
  vi.mocked(wipeFrames).mockClear();
  resetShortLinkCache();
  resetAlertsForTests();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("aucun appel sortant attendu");
    })
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await app?.close();
  app = null;
});

describe("statut : le champ filmstrip", () => {
  it("permis : pellicule et image du moment allumées, service réglé → filmstrip: true", async () => {
    const target = await buildApp();
    expect((await status(target)).json()).toEqual({ enabled: false, frame: true, frameInstagram: true, filmstrip: true });
  });

  it("refusé : interrupteur coupé (ou autre valeur que true), image du moment coupée, service mal réglé → champ absent", async () => {
    env.VIDEO_LINK_FILMSTRIP_ENABLED = false;
    expect((await status(await buildApp())).json()).toEqual({ enabled: false, frame: true, frameInstagram: true });
    await app!.close();
    env.VIDEO_LINK_FILMSTRIP_ENABLED = true;
    env.VIDEO_LINK_FRAME_ENABLED = false;
    expect((await status(await buildApp())).json()).toEqual({ enabled: false });
    await app!.close();
    env.VIDEO_LINK_FRAME_ENABLED = true;
    expect((await status(await buildApp({ workerConfig: { state: "off" } }))).json()).toEqual({ enabled: false });
  });

  it("l'interrupteur ne s'allume qu'avec la valeur exacte « true » (src/env.ts)", async () => {
    // Le schéma n'est pas exporté : on relit la règle dans le source.
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../src/env.ts", import.meta.url), "utf8");
    expect(source).toMatch(/VIDEO_LINK_FILMSTRIP_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value === "true"\)/);
  });
});

describe("POST /api/video-links/filmstrip", () => {
  it("coupée : 503 « video_filmstrip_disabled », aucun appel au service vidéo ; image du moment coupée : pareil", async () => {
    env.VIDEO_LINK_FILMSTRIP_ENABLED = false;
    const target = await buildApp();
    const res = await stripOf(target, { url: INSTAGRAM });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("video_filmstrip_disabled");
    env.VIDEO_LINK_FILMSTRIP_ENABLED = true;
    env.VIDEO_LINK_FRAME_ENABLED = false;
    expect((await stripOf(target, { url: INSTAGRAM })).statusCode).toBe(503);
    expect(workerCalls).toEqual([]);
  });

  it("refusé : Instagram sans VIDEO_LINK_FRAME_INSTAGRAM_ENABLED → 400 sans appel ; un autre site, un profil, rien → 400", async () => {
    env.VIDEO_LINK_FRAME_INSTAGRAM_ENABLED = false;
    const target = await buildApp();
    expect((await stripOf(target, { url: INSTAGRAM })).statusCode).toBe(400);
    for (const url of ["https://example.com/reel/C8abcDEF123/", "https://www.instagram.com/exemple.compte/", "", 42]) expect((await stripOf(target, { url })).statusCode, String(url)).toBe(400);
    expect((await stripOf(target, {})).statusCode).toBe(400);
    expect(workerCalls).toEqual([]);
  });

  it("refusé : sans compte → 401 ; compte suspendu → 403 ; rien n'est demandé", async () => {
    const target = await buildApp();
    expect((await stripOf(target, { url: INSTAGRAM }, null)).statusCode).toBe(401);
    suspended = true;
    expect((await stripOf(target, { url: INSTAGRAM })).statusCode).toBe(403);
    expect(workerCalls).toEqual([]);
  });

  it("permis : Instagram (et TikTok) → la durée et les images dans l'ordre du temps, 1 280 px au plus ; sans instant demandé ; images effacées ; aucune IA", async () => {
    const target = await buildApp();
    const res = await stripOf(target, { url: INSTAGRAM });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json<VideoLinkFilmstripResponse>();
    expect(body.durationSeconds).toBe(11);
    expect(body.frames.map((frame) => frame.timeSeconds)).toEqual([0.5, 3.2, 6.5]);
    for (const frame of body.frames) {
      expect(frame.image.startsWith("data:image/jpeg;base64,")).toBe(true);
      expect(Math.max(frame.width, frame.height)).toBeLessThanOrEqual(1280);
    }
    expect(workerCalls).toHaveLength(1);
    expect(workerCalls[0]!.url).toBe(`${WORKER}/frames`);
    expect(workerCalls[0]!.body).toEqual({ url: INSTAGRAM, platform: "instagram" });
    expect(vi.mocked(wipeFrames)).toHaveBeenCalledTimes(1);
    expect((await stripOf(target, { url: TIKTOK })).statusCode).toBe(200);
    expectNoAi();
  });

  it("échecs du service vidéo → les mêmes codes que l'image du moment ; images effacées quand même", async () => {
    const target = await buildApp();
    const cases: [number, unknown, number, string][] = [
      [451, { error: "blocked" }, 502, "video_unavailable"],
      [422, { error: "private" }, 422, "video_private"],
      [422, { error: "too_long" }, 422, "video_too_long"],
      [503, { error: "busy" }, 503, "video_busy"],
    ];
    for (const [workerStatus, workerBody, expected, code] of cases) {
      workerReply = () => jsonResponse(workerStatus, workerBody);
      const res = await stripOf(target, { url: INSTAGRAM });
      expect(res.statusCode, code).toBe(expected);
      expect(res.json().error, code).toBe(code);
    }
    expect(logs.some((line) => line.includes("Pellicule d'une vidéo : service vidéo en échec"))).toBe(true);
    expectNoAi();
  });

  it("réponse hors contrat (aucune image, trop d'images, durée nulle, instant hors vidéo) → 502, rien n'est rendu", async () => {
    const target = await buildApp();
    const bad = [
      stripBody([]),
      stripBody(Array.from({ length: FILMSTRIP_MAX_FRAMES + 1 }, (_, index) => index * 0.5), 20),
      stripBody([1, 2], 0),
      stripBody([1, 30], 11),
    ];
    for (const body of bad) {
      workerReply = () => jsonResponse(200, body);
      const res = await stripOf(target, { url: INSTAGRAM });
      expect(res.statusCode, JSON.stringify(body).slice(0, 60)).toBe(502);
    }
  });

  it("checkFilmstripFrames : permis 1 à 16 images triées ; refusé : 0, 17, NaN, négatif", () => {
    const frame = (timeSeconds: number) => ({ timeSeconds, width: 1, height: 1, data: Buffer.alloc(1) });
    expect(checkFilmstripFrames(10, [frame(5), frame(1)])?.map((item) => item.timeSeconds)).toEqual([1, 5]);
    expect(checkFilmstripFrames(10, [frame(10.4)])).not.toBeNull();
    expect(checkFilmstripFrames(10, [])).toBeNull();
    expect(checkFilmstripFrames(10, Array.from({ length: 17 }, (_, index) => frame(index * 0.5)))).toBeNull();
    expect(checkFilmstripFrames(10, [frame(Number.NaN)])).toBeNull();
    expect(checkFilmstripFrames(10, [frame(-1)])).toBeNull();
    expect(checkFilmstripFrames(Number.NaN, [frame(1)])).toBeNull();
  });

  it("journal : « Pellicule d'une vidéo » avec des nombres seulement — jamais l'adresse, l'identifiant, le secret ni une image", async () => {
    const target = await buildApp();
    const res = await stripOf(target, { url: INSTAGRAM });
    const image = res.json<VideoLinkFilmstripResponse>().frames[0]!.image;
    const line = logs.find((entry) => entry.includes("Pellicule d'une vidéo\""));
    expect(line).toBeDefined();
    expect(Object.keys(JSON.parse(line!))).toEqual(expect.arrayContaining(["platform", "frames", "workerMs", "totalMs"]));
    const text = logs.join("\n");
    for (const forbidden of ["C8abcDEF123", "instagram.com/reel", SECRET, image.slice(30, 90)]) expect(text, forbidden).not.toContain(forbidden);
  });

  it("plafonds : 20 demandes par membre et par heure (puis 429) ; plafond commun atteint → 503 « video_busy » sans appel", async () => {
    expect(RATE_LIMITS.videoLinkFilmstrip).toMatchObject({ max: 20, windowMs: 60 * 60 * 1000 });
    expect("scope" in RATE_LIMITS.videoLinkFilmstrip).toBe(false);
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      env.VIDEO_LINK_FILMSTRIP_ENABLED = false;
      const off = await buildApp();
      const member = "e0000000-0000-4000-8000-000000000007";
      for (let index = 0; index < RATE_LIMITS.videoLinkFilmstrip.max; index++) expect((await stripOf(off, { url: INSTAGRAM }, member)).statusCode).toBe(503);
      expect((await stripOf(off, { url: INSTAGRAM }, member)).statusCode).toBe(429);
      await app!.close();

      env.VIDEO_LINK_FILMSTRIP_ENABLED = true;
      const target = await buildApp();
      for (let index = 0; index < RATE_LIMITS.videoLinkFetchGlobal.max; index++) registerHit("videoLinkFetchGlobal:global", RATE_LIMITS.videoLinkFetchGlobal);
      const busy = await stripOf(target, { url: INSTAGRAM });
      expect(busy.statusCode).toBe(503);
      expect(busy.json().error).toBe("video_busy");
      expect(workerCalls).toEqual([]);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });
});
