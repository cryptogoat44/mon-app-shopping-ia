import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Build 7, voie B : le relais vers le lecteur de l'app, POST
// /api/video-links/media et GET /api/video-links/media/:mediaId
// (routes/videoLinkMedia.ts, lib/mediaTickets.ts, lib/videoWorker.ts), et
// les champs `media` / `mediaInstagram` du statut. Sans base ni réseau : faux
// service vidéo (fonction fetch injectée). L'IA, ses compteurs et le
// consentement ÉCHOUENT s'ils sont appelés : le relais n'en a pas besoin.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { ...original, env: { ...original.env, ANTHROPIC_API_KEY: undefined } };
});
vi.mock("../src/lib/aiQuota.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/aiQuota.js")>();
  return {
    ...original,
    aiQuotaFor: vi.fn(async () => {
      throw new Error("compteur de l'IA lu : interdit pour le relais");
    }),
  };
});
vi.mock("../src/lib/consents.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/consents.js")>();
  return {
    ...original,
    hasCurrentConsent: vi.fn(async () => {
      throw new Error("consentement lu : interdit pour le relais");
    }),
  };
});

import type { VideoLinkMediaResponse } from "@monapp/shared-types";
import { env } from "../src/env.js";
import { aiQuotaFor } from "../src/lib/aiQuota.js";
import { resetAlertsForTests } from "../src/lib/alerts.js";
import { hasCurrentConsent } from "../src/lib/consents.js";
import { MEDIA_TICKET_TTL_MS, mediaTicketCount, resetMediaTicketsForTests } from "../src/lib/mediaTickets.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { resetShortLinkCache } from "../src/lib/videoLinks.js";
import { forwardableRange, readVideoWorkerConfig, type VideoWorkerConfigState, type VideoWorkerFetch } from "../src/lib/videoWorker.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import videoLinkAnalysisRoutes from "../src/routes/videoLinkAnalysis.js";
import videoLinkMediaRoutes, { INSTAGRAM_BREAKER_FAILURES, MAX_MEMBER_READS, mediaFailureReply, resetMediaBreakerForTests, type VideoLinkMediaOptions } from "../src/routes/videoLinkMedia.js";
import { requestLogFields } from "../src/lib/logPrivacy.js";
import { fakeSupabase } from "./fakeSupabase.js";

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const ID = "7412345678901234567";
const TIKTOK = `https://www.tiktok.com/@scout2015/video/${ID}`;
const TIKTOK_PHOTO = `https://www.tiktok.com/@scout2015/photo/${ID}`;
const REEL = "https://www.instagram.com/reel/C8abcDEF123/";
const INSTAGRAM_POST = "https://www.instagram.com/p/C8abcDEF123/";
const WORKER = "http://spotto-video:10000";
const SECRET = "secret-partage-des-tests-0123456789abcdef";
const READY: VideoWorkerConfigState = { state: "ready", config: { baseUrl: WORKER, secret: SECRET } };
const TOKEN_A = "a".repeat(32);
const TOKEN_B = "b".repeat(32);
const TOKEN_C = "c".repeat(32);

/** Un faux MP4 de 4 096 octets, et deux photos. */
const VIDEO_BYTES = Buffer.alloc(4096, 0x2e);
VIDEO_BYTES.write("ftypisom", 4, "latin1");
const FILES: Record<string, { type: string; data: Buffer }> = {
  [TOKEN_A]: { type: "video/mp4", data: VIDEO_BYTES },
  [TOKEN_B]: { type: "image/jpeg", data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(997, 1)]) },
  [TOKEN_C]: { type: "image/png", data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(496, 2)]) },
};
const VIDEO_BODY = { kind: "video", token: TOKEN_A, contentType: "video/mp4", bytes: 4096, durationSeconds: 12.7, width: 1080, height: 1920, creatorHandle: "scout2015" };
const PHOTOS_BODY = {
  kind: "photos",
  photos: [
    { token: TOKEN_B, contentType: "image/jpeg", bytes: 1000, width: 1080, height: 1440 },
    { token: TOKEN_C, contentType: "image/png", bytes: 500, width: 1080, height: null },
  ],
  creatorHandle: "scout2015",
};

let app: FastifyInstance | null = null;
let posts: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
let reads: { url: string; method: string; range: string | null; auth: string | null }[] = [];
let postReply: () => Response | Promise<Response>;
let readOverride: ((token: string) => Response) | null = null;
let logs: string[] = [];
const askMoments = vi.fn(async () => {
  throw new Error("IA appelée : interdit pour le relais");
});

const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Le faux service vidéo : POST /media, et GET/HEAD /media/:token avec « Range » (comme rangeServe.js). */
const workerFetch: VideoWorkerFetch = async (url, init) => {
  const headers = new Headers(init.headers);
  if (init.method === "POST") {
    posts.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown>, auth: headers.get("authorization") });
    return postReply();
  }
  const token = url.split("/").pop()!;
  reads.push({ url, method: String(init.method), range: headers.get("range"), auth: headers.get("authorization") });
  if (readOverride) return readOverride(token);
  const file = FILES[token];
  if (!file) return jsonResponse(404, { error: "not_found" });
  const size = file.data.length;
  const range = headers.get("range");
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)!;
    if (match[1] === "") start = size - Number(match[2]);
    else {
      start = Number(match[1]);
      if (match[2] !== "") end = Math.min(Number(match[2]), size - 1);
    }
    if (start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    status = 206;
  }
  const part = file.data.subarray(start, end + 1);
  const responseHeaders: Record<string, string> = { "content-type": file.type, "content-length": String(part.length), "accept-ranges": "bytes", "cache-control": "no-store" };
  if (status === 206) responseHeaders["content-range"] = `bytes ${start}-${end}/${size}`;
  return new Response(init.method === "HEAD" ? null : part, { status, headers: responseHeaders });
};

async function buildApp(options: Partial<VideoLinkMediaOptions> = {}): Promise<FastifyInstance> {
  const fake = fakeSupabase({});
  // Mêmes champs de requête que le vrai serveur (app.ts) : la route déclarée, jamais l'adresse réelle.
  app = Fastify({ logger: { level: "info", serializers: { req: requestLogFields }, stream: { write: (line: string) => logs.push(line) } } });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const id = request.headers["x-test-user"];
    if (typeof id !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton d'authentification manquant." });
    request.user = { id, email: null };
  });
  app.decorate("requireActiveAccount", async () => undefined);
  await app.register(rateLimitPlugin);
  await app.register(videoLinkAnalysisRoutes, { workerConfig: options.workerConfig ?? READY, workerFetch, askMoments });
  await app.register(videoLinkMediaRoutes, { workerConfig: READY, workerFetch, ...options });
  await app.ready();
  return app;
}

const headersOf = (user: string | null) => (user ? { "x-test-user": user } : {});
const status = (target: FastifyInstance) => target.inject({ method: "GET", url: "/api/video-links/analyze/status", headers: headersOf(ALICE) });
const mediaOf = (target: FastifyInstance, payload: unknown, user: string | null = ALICE) =>
  target.inject({ method: "POST", url: "/api/video-links/media", headers: headersOf(user), payload: payload as Record<string, unknown> });
const readOf = (target: FastifyInstance, mediaId: string, init: { user?: string | null; range?: string; method?: "GET" | "HEAD" } = {}) =>
  target.inject({ method: init.method ?? "GET", url: `/api/video-links/media/${mediaId}`, headers: { ...headersOf(init.user === undefined ? ALICE : init.user), ...(init.range ? { range: init.range } : {}) } });

beforeEach(() => {
  posts = [];
  reads = [];
  postReply = () => jsonResponse(200, VIDEO_BODY);
  readOverride = null;
  logs = [];
  env.VIDEO_LINK_ANALYSIS_ENABLED = false;
  env.VIDEO_LINK_FRAME_ENABLED = false;
  env.VIDEO_LINK_FILMSTRIP_ENABLED = false;
  env.VIDEO_LINK_MEDIA_ENABLED = true;
  env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = true;
  askMoments.mockClear();
  vi.mocked(aiQuotaFor).mockClear();
  vi.mocked(hasCurrentConsent).mockClear();
  resetShortLinkCache();
  resetAlertsForTests();
  resetMediaTicketsForTests();
  resetMediaBreakerForTests();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("aucun appel sortant attendu");
    })
  );
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await app?.close();
  app = null;
  env.VIDEO_LINK_MEDIA_ENABLED = false;
  env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = false;
});

describe("statut : les champs media et mediaInstagram", () => {
  it("permis : chaque interrupteur allumé, service réglé → son champ à true, et lui seul", async () => {
    expect((await status(await buildApp())).json()).toEqual({ enabled: false, media: true, mediaInstagram: true });
    await app!.close();
    env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = false;
    expect((await status(await buildApp())).json()).toEqual({ enabled: false, media: true });
    await app!.close();
    env.VIDEO_LINK_MEDIA_ENABLED = false;
    env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = true;
    expect((await status(await buildApp())).json()).toEqual({ enabled: false, mediaInstagram: true });
  });

  it("refusé : interrupteurs coupés ou service mal réglé → champs absents (une app plus ancienne ne voit aucune différence)", async () => {
    env.VIDEO_LINK_MEDIA_ENABLED = false;
    env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = false;
    expect((await status(await buildApp())).json()).toEqual({ enabled: false });
    await app!.close();
    env.VIDEO_LINK_MEDIA_ENABLED = true;
    expect((await status(await buildApp({ workerConfig: { state: "off" } }))).json()).toEqual({ enabled: false });
    await app!.close();
    expect((await status(await buildApp({ workerConfig: { state: "invalid", problems: ["x"] } }))).json()).toEqual({ enabled: false });
  });

  it("les deux interrupteurs ne s'allument qu'avec la valeur exacte « true » (src/env.ts), et le service vidéo est lu dès que l'un d'eux l'est", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../src/env.ts", import.meta.url), "utf8");
    for (const name of ["VIDEO_LINK_MEDIA_ENABLED", "VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED"]) {
      expect(source).toMatch(new RegExp(`${name}: z\\s*\\.string\\(\\)\\s*\\.optional\\(\\)\\s*\\.transform\\(\\(value\\) => value === "true"\\)`));
    }
    const base = { VIDEO_LINK_ANALYSIS_ENABLED: false, VIDEO_WORKER_URL: WORKER, VIDEO_WORKER_SECRET: SECRET };
    expect(readVideoWorkerConfig(base).state).toBe("off");
    expect(readVideoWorkerConfig({ ...base, VIDEO_LINK_MEDIA_ENABLED: true }).state).toBe("ready");
    expect(readVideoWorkerConfig({ ...base, VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED: true }).state).toBe("ready");
    expect(readVideoWorkerConfig({ ...base, VIDEO_LINK_MEDIA_ENABLED: true, VIDEO_WORKER_SECRET: undefined }).state).toBe("invalid");
  });
});

describe("POST /api/video-links/media : interrupteurs et liens", () => {
  it("coupé pour les deux plateformes : 503 « media_disabled », aucun appel ; sans compte : 401", async () => {
    env.VIDEO_LINK_MEDIA_ENABLED = false;
    env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = false;
    const target = await buildApp();
    for (const url of [TIKTOK, REEL]) {
      const res = await mediaOf(target, { url });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ error: "media_disabled" });
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    expect((await mediaOf(target, { url: TIKTOK }, null)).statusCode).toBe(401);
    expect(posts).toEqual([]);
  });

  it("coupé pour une seule plateforme : l'autre marche, celle-ci répond 503 « media_disabled » sans appel", async () => {
    env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = false;
    const target = await buildApp();
    expect((await mediaOf(target, { url: REEL })).json()).toMatchObject({ error: "media_disabled" });
    expect(posts).toEqual([]);
    expect((await mediaOf(target, { url: TIKTOK })).statusCode).toBe(200);
    env.VIDEO_LINK_MEDIA_ENABLED = false;
    env.VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED = true;
    expect((await mediaOf(target, { url: TIKTOK })).json()).toMatchObject({ error: "media_disabled" });
    expect(posts).toHaveLength(1);
  });

  it("liens refusés : autre site, profil, publication Instagram /p/, corps invalide → 400 « invalid_link », aucun appel", async () => {
    const target = await buildApp();
    for (const payload of [{ url: "https://example.com/v/1" }, { url: "https://www.tiktok.com/@scout2015" }, { url: INSTAGRAM_POST }, { url: 42 }, {}, { url: "" }]) {
      const res = await mediaOf(target, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json()).toMatchObject({ error: "invalid_link" });
    }
    expect(posts).toEqual([]);
  });

  it("le service vidéo reçoit l'adresse CANONIQUE (jamais le texte reçu), la plateforme et le secret", async () => {
    const target = await buildApp();
    await mediaOf(target, { url: `${TIKTOK}?is_from_webapp=1&sender=x` });
    await mediaOf(target, { url: `  ${REEL}?igsh=abc  ` });
    expect(posts.map((post) => [post.url, post.body, post.auth])).toEqual([
      [`${WORKER}/media`, { url: TIKTOK, platform: "tiktok" }, `Bearer ${SECRET}`],
      [`${WORKER}/media`, { url: REEL, platform: "instagram" }, `Bearer ${SECRET}`],
    ]);
  });
});

describe("POST /api/video-links/media : réponses", () => {
  it("vidéo : un ticket (jamais le jeton du service), type, taille, durée, dimensions, nom du compte ; rien d'autre", async () => {
    const res = await mediaOf(await buildApp(), { url: TIKTOK });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json() as Extract<VideoLinkMediaResponse, { kind: "video" }>;
    expect(body.mediaId).toMatch(/^[0-9a-f]{32}$/);
    expect(body.mediaId).not.toBe(TOKEN_A);
    expect(res.body).not.toContain(TOKEN_A);
    expect(body).toEqual({ kind: "video", mediaId: body.mediaId, contentType: "video/mp4", bytes: 4096, durationSeconds: 12.7, width: 1080, height: 1920, creatorHandle: "scout2015", canonicalUrl: TIKTOK });
  });

  it("relecture finale : l'adresse canonique du lien admis — un lien court TikTok résolu (permis), jamais le texte reçu (refusé)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "https://vm.tiktok.com/ZMabcdEFG/") return new Response(null, { status: 301, headers: { location: `${TIKTOK_PHOTO}?_r=1&_t=8abc` } });
        throw new Error("aucun autre appel sortant attendu");
      })
    );
    postReply = () => jsonResponse(200, PHOTOS_BODY);
    const target = await buildApp();
    const short = (await mediaOf(target, { url: "https://vm.tiktok.com/ZMabcdEFG/" })).json() as Extract<VideoLinkMediaResponse, { kind: "photos" }>;
    expect(short.canonicalUrl).toBe(TIKTOK_PHOTO);
    postReply = () => jsonResponse(200, VIDEO_BODY);
    const tracked = (await mediaOf(target, { url: `${TIKTOK}?is_from_webapp=1&sender=x` })).json() as VideoLinkMediaResponse;
    expect(tracked.canonicalUrl).toBe(TIKTOK);
  });

  it("photos : une entrée par photo, dans l'ordre, chacune son ticket ; dimension inconnue → null", async () => {
    postReply = () => jsonResponse(200, PHOTOS_BODY);
    const res = await mediaOf(await buildApp(), { url: TIKTOK_PHOTO });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Extract<VideoLinkMediaResponse, { kind: "photos" }>;
    expect(body.kind).toBe("photos");
    expect(body.creatorHandle).toBe("scout2015");
    expect(body.photos.map(({ contentType, bytes, width, height }) => [contentType, bytes, width, height])).toEqual([
      ["image/jpeg", 1000, 1080, 1440],
      ["image/png", 500, 1080, null],
    ]);
    expect(new Set(body.photos.map((photo) => photo.mediaId)).size).toBe(2);
  });

  it("nom du compte de forme douteuse : absent ; réponse hors contrat (jeton, type, taille, trop de photos) : 502 « video_unavailable »", async () => {
    const target = await buildApp();
    postReply = () => jsonResponse(200, { ...VIDEO_BODY, creatorHandle: "https://evil.example/x" });
    const odd = await mediaOf(target, { url: TIKTOK });
    expect(odd.statusCode).toBe(200);
    expect("creatorHandle" in odd.json()).toBe(false);
    for (const bad of [
      { ...VIDEO_BODY, token: "../../admin" },
      { ...VIDEO_BODY, contentType: "text/html" },
      { ...VIDEO_BODY, bytes: 41 * 1024 * 1024 },
      { ...PHOTOS_BODY, photos: Array.from({ length: 36 }, () => PHOTOS_BODY.photos[0]) },
      { ...PHOTOS_BODY, photos: [{ ...PHOTOS_BODY.photos[0], contentType: "image/gif" }] },
      { kind: "audio" },
    ]) {
      postReply = () => jsonResponse(200, bad);
      const res = await mediaOf(target, { url: TIKTOK });
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ error: "video_unavailable" });
    }
  });

  it("erreurs TikTok : privée → video_private, supprimée → video_not_found, occupé → video_busy, tout le reste → video_unavailable", async () => {
    const target = await buildApp();
    const cases: [number, string, number, string][] = [
      [404, "private", 422, "video_private"],
      [404, "not_found", 422, "video_not_found"],
      [503, "busy", 503, "video_busy"],
      [451, "blocked", 502, "video_unavailable"],
      [422, "unsupported", 502, "video_unavailable"],
      [413, "too_long", 502, "video_unavailable"],
      [504, "timeout", 502, "video_unavailable"],
      [502, "unavailable", 502, "video_unavailable"],
    ];
    for (const [workerStatus, code, expectedStatus, expected] of cases) {
      postReply = () => jsonResponse(workerStatus, { error: code });
      const res = await mediaOf(target, { url: TIKTOK });
      expect([res.statusCode, res.json().error], code).toEqual([expectedStatus, expected]);
    }
  });

  it("ancien service vidéo, sans /media (404 « bad_request ») : 502 « video_unavailable », jamais « video_not_found »", async () => {
    postReply = () => jsonResponse(404, { error: "bad_request" });
    const res = await mediaOf(await buildApp(), { url: TIKTOK });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: "video_unavailable" });
    // Même un 404 sans corps lisible.
    postReply = () => new Response("Not Found", { status: 404 });
    expect((await mediaOf(app!, { url: TIKTOK })).json()).toMatchObject({ error: "video_unavailable" });
  });

  it("deux demandes simultanées du même membre pour la même publication : un seul appel, deux tickets", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    postReply = async () => {
      await gate;
      return jsonResponse(200, VIDEO_BODY);
    };
    const target = await buildApp();
    const first = mediaOf(target, { url: TIKTOK });
    const second = mediaOf(target, { url: `${TIKTOK}?x=1` });
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(posts).toHaveLength(1);
    expect(a.json().mediaId).not.toBe(b.json().mediaId);
  });

  it("plafond par membre : 30 par heure (videoLinkMedia), refus compris ; plafond commun des vidéos (videoLinkFetchGlobal) consommé", () => {
    expect(RATE_LIMITS.videoLinkMedia).toMatchObject({ max: 30, windowMs: 60 * 60 * 1000 });
    expect(RATE_LIMITS.videoLinkFetchGlobal).toMatchObject({ scope: "global" });
  });
});

describe("Instagram : reels seulement, toujours « video_unavailable », disjoncteur", () => {
  it("chaque échec (même privé ou supprimé) donne 502 « video_unavailable »", async () => {
    const target = await buildApp();
    for (const code of ["private", "not_found", "unsupported", "too_long"]) {
      postReply = () => jsonResponse(404, { error: code });
      const res = await mediaOf(target, { url: REEL });
      expect([res.statusCode, res.json().error], code).toEqual([502, "video_unavailable"]);
    }
    expect(mediaFailureReply("instagram", "private").body.error).toBe("video_unavailable");
  });

  it(`après ${INSTAGRAM_BREAKER_FAILURES} échecs du service de suite : plus aucun appel pour Instagram pendant 5 minutes ; TikTok continue`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    postReply = () => jsonResponse(451, { error: "blocked" });
    const target = await buildApp();
    for (let i = 0; i < INSTAGRAM_BREAKER_FAILURES; i += 1) expect((await mediaOf(target, { url: REEL })).statusCode).toBe(502);
    expect(posts).toHaveLength(INSTAGRAM_BREAKER_FAILURES);
    const paused = await mediaOf(target, { url: REEL });
    expect([paused.statusCode, paused.json().error]).toEqual([503, "video_unavailable"]);
    expect(posts).toHaveLength(INSTAGRAM_BREAKER_FAILURES);
    postReply = () => jsonResponse(200, VIDEO_BODY);
    expect((await mediaOf(target, { url: TIKTOK })).statusCode).toBe(200);
    vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
    expect((await mediaOf(target, { url: REEL })).statusCode).toBe(200);
    expect(logs.join("\n")).toContain("Instagram mis en pause");
  });

  it("une réussite remet le compte à zéro ; une publication privée ne compte pas", async () => {
    const target = await buildApp();
    for (let round = 0; round < 3; round += 1) {
      postReply = () => jsonResponse(451, { error: "blocked" });
      for (let i = 0; i < INSTAGRAM_BREAKER_FAILURES - 1; i += 1) await mediaOf(target, { url: REEL });
      postReply = () => jsonResponse(404, { error: "private" });
      await mediaOf(target, { url: REEL });
      postReply = () => jsonResponse(200, VIDEO_BODY);
      expect((await mediaOf(target, { url: REEL })).statusCode).toBe(200);
    }
  });
});

describe("GET /api/video-links/media/:mediaId", () => {
  async function ticket(target: FastifyInstance, user = ALICE): Promise<string> {
    const res = await mediaOf(target, { url: TIKTOK }, user);
    return res.json().mediaId as string;
  }

  it("le fichier entier, relayé en flux : type, taille, no-store, nosniff ; le service reçoit le jeton et le secret, jamais le ticket", async () => {
    const target = await buildApp();
    const id = await ticket(target);
    const res = await readOf(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("video/mp4");
    expect(res.headers["content-length"]).toBe("4096");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["accept-ranges"]).toBe("bytes");
    expect(res.rawPayload.equals(VIDEO_BYTES)).toBe(true);
    expect(reads).toEqual([{ url: `${WORKER}/media/${TOKEN_A}`, method: "GET", range: null, auth: `Bearer ${SECRET}` }]);
    expect(reads[0]!.url).not.toContain(id);
  });

  it("requêtes partielles relayées : 206 et Content-Range, « -N », au-delà de la fin 416 ; plusieurs lectures du même ticket", async () => {
    const target = await buildApp();
    const id = await ticket(target);
    const part = await readOf(target, id, { range: "bytes=0-99" });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe("bytes 0-99/4096");
    expect(part.rawPayload.length).toBe(100);
    const tail = await readOf(target, id, { range: "bytes=-96" });
    expect(tail.headers["content-range"]).toBe("bytes 4000-4095/4096");
    const past = await readOf(target, id, { range: "bytes=5000-" });
    expect(past.statusCode).toBe(416);
    expect(past.headers["content-range"]).toBe("bytes */4096");
    expect(reads.map((read) => read.range)).toEqual(["bytes=0-99", "bytes=-96", "bytes=5000-"]);
  });

  it("une requête partielle d'une autre forme (plusieurs plages, autre unité) n'est pas transmise : le fichier entier", async () => {
    const target = await buildApp();
    const id = await ticket(target);
    for (const range of ["bytes=0-1,5-6", "items=0-1", "bytes=abc"]) expect((await readOf(target, id, { range })).statusCode).toBe(200);
    expect(reads.map((read) => read.range)).toEqual([null, null, null]);
    expect(forwardableRange("bytes=10-")).toBe("bytes=10-");
  });

  it("HEAD : la taille et le type, sans corps", async () => {
    const target = await buildApp();
    const id = await ticket(target);
    const res = await readOf(target, id, { method: "HEAD" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-length"]).toBe("4096");
    expect(res.headers["content-type"]).toBe("video/mp4");
    expect(res.rawPayload.length).toBe(0);
    expect(reads[0]!.method).toBe("HEAD");
  });

  it("ticket d'un autre membre, inconnu, mal formé ou expiré (2 minutes) : 404 « video_not_found », aucun appel ; sans compte : 401", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const target = await buildApp();
    const id = await ticket(target, ALICE);
    for (const [mediaId, user] of [
      [id, BOB],
      ["0".repeat(32), ALICE],
      ["abc", ALICE],
      [TOKEN_A, ALICE],
    ] as const) {
      const res = await readOf(target, mediaId, { user });
      expect(res.statusCode, mediaId).toBe(404);
      expect(res.json()).toMatchObject({ error: "video_not_found" });
    }
    expect((await readOf(target, id, { user: null })).statusCode).toBe(401);
    vi.setSystemTime(Date.now() + MEDIA_TICKET_TTL_MS + 1);
    expect((await readOf(target, id)).statusCode).toBe(404);
    expect(reads).toEqual([]);
  });

  it("fichier déjà effacé chez le service (404) : 404 « video_not_found » ; réponse hors contrat (type, taille, redirection) : 502", async () => {
    const target = await buildApp();
    const id = await ticket(target);
    readOverride = () => jsonResponse(404, { error: "not_found" });
    expect((await readOf(target, id)).json()).toMatchObject({ error: "video_not_found" });
    for (const response of [
      () => new Response("<html>", { status: 200, headers: { "content-type": "text/html", "content-length": "6" } }),
      () => new Response(VIDEO_BYTES, { status: 200, headers: { "content-type": "video/mp4", "content-length": "9999" } }),
      () => new Response(null, { status: 302, headers: { location: "https://example.com/" } }),
      () => new Response(VIDEO_BYTES.subarray(0, 10), { status: 206, headers: { "content-type": "video/mp4", "content-range": "bytes 0-9/99999" } }),
    ]) {
      readOverride = response;
      const res = await readOf(target, id);
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ error: "video_unavailable" });
    }
  });

  it(`au plus ${MAX_MEMBER_READS} lectures ouvertes à la fois par membre : la suivante 503 « video_busy » sans appel ; un autre membre lit ; les places sont rendues à la fin`, async () => {
    const target = await buildApp();
    const id = await ticket(target, ALICE);
    const bobId = await ticket(target, BOB);
    // Lectures lentes : le service vidéo envoie le fichier goutte à goutte, tant qu'on ne les libère pas.
    const pending: ReadableStreamDefaultController<Uint8Array>[] = [];
    readOverride = () =>
      new Response(new ReadableStream<Uint8Array>({ start: (controller) => void pending.push(controller) }), {
        status: 200,
        headers: { "content-type": "video/mp4", "content-length": "4096", "accept-ranges": "bytes" },
      });
    const slow = Array.from({ length: MAX_MEMBER_READS }, () => readOf(target, id, { range: "bytes=0-" }));
    while (pending.length < MAX_MEMBER_READS) await new Promise((resolve) => setTimeout(resolve, 5));
    // Refusé : une lecture de plus du même membre, même ticket ou non.
    const refused = await readOf(target, id);
    expect(refused.statusCode).toBe(503);
    expect(refused.json()).toMatchObject({ error: "video_busy" });
    expect(reads).toHaveLength(MAX_MEMBER_READS);
    // Permis : un autre membre n'est pas gêné.
    readOverride = null;
    expect((await readOf(target, bobId, { user: BOB })).statusCode).toBe(200);
    for (const controller of pending) {
      controller.enqueue(VIDEO_BYTES);
      controller.close();
    }
    for (const res of await Promise.all(slow)) expect(res.statusCode).toBe(200);
    // Les lectures finies rendent leurs places.
    expect((await readOf(target, id)).statusCode).toBe(200);
  });

  it("une photo se lit avec son propre type", async () => {
    postReply = () => jsonResponse(200, PHOTOS_BODY);
    const target = await buildApp();
    const body = (await mediaOf(target, { url: TIKTOK_PHOTO })).json() as Extract<VideoLinkMediaResponse, { kind: "photos" }>;
    const second = await readOf(target, body.photos[1]!.mediaId);
    expect(second.headers["content-type"]).toBe("image/png");
    expect(second.rawPayload.equals(FILES[TOKEN_C]!.data)).toBe(true);
  });
});

describe("journal et garde-fous", () => {
  it("journal : des nombres et des codes ; jamais le lien, l'identifiant, un ticket, un jeton du service ni le nom du compte", async () => {
    const target = await buildApp();
    const res = await mediaOf(target, { url: TIKTOK });
    await readOf(target, res.json().mediaId, { range: "bytes=0-9" });
    postReply = () => jsonResponse(451, { error: "blocked" });
    await mediaOf(target, { url: REEL });
    const text = logs.join("\n");
    expect(text).toContain("Média d'une publication prêt");
    expect(text).toContain("Média d'une publication lu");
    for (const secret of [ID, "tiktok.com", "instagram.com", "C8abcDEF123", res.json().mediaId, TOKEN_A, "scout2015", SECRET]) expect(text).not.toContain(secret);
  });

  it("aucune IA, aucun consentement, aucun compteur de l'IA ; tickets en mémoire seulement", async () => {
    const target = await buildApp();
    await mediaOf(target, { url: TIKTOK });
    expect(askMoments).not.toHaveBeenCalled();
    expect(vi.mocked(aiQuotaFor)).not.toHaveBeenCalled();
    expect(vi.mocked(hasCurrentConsent)).not.toHaveBeenCalled();
    expect(mediaTicketCount()).toBe(1);
  });
});
