import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT_VERSIONS, NAMED_PIECE_AI, NAMED_PIECE_CONSENT_VERSION, NAMED_PIECE_CONSENT_VERSIONS, VIDEO_LINK_CONSENT_VERSIONS, type ConsentStatus, type CropRect } from "@monapp/shared-types";

// Retours du build 4, lot 7B (corrections de la relecture) : la précision par
// écrit avec l'IA sur la VRAIE route POST /api/searches/:id/run, sur une
// fausse base en mémoire (tests/fakeSupabase.ts), et les deux accords séparés
// (vidéos / précision par écrit) sous le même type « analyse_video_ia ».
// Google Lens et l'IA sont des faux : l'IA ÉCHOUE si elle est appelée quand
// elle ne doit pas l'être. Aucun réseau.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, VOIE_C_ENABLED: false, NAMED_PIECE_AI_ENABLED: true, ANTHROPIC_PHOTO_ENABLED: true, ANTHROPIC_API_KEY: "faux-anthropic" } };
});
vi.mock("../src/services/visualSearch.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/visualSearch.js")>();
  return { ...original, searchProductsByImageUrl: vi.fn() };
});
vi.mock("../src/services/videoMoments.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/videoMoments.js")>();
  return { ...original, askVideoMoments: vi.fn() };
});
vi.mock("../src/lib/searchCapacity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCapacity.js")>();
  return { ...original, reserveSearch: vi.fn(), searchCapacityForVideoAi: vi.fn() };
});
vi.mock("../src/lib/aiQuota.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/aiQuota.js")>();
  return { ...original, aiQuotaFor: vi.fn() };
});
vi.mock("../src/lib/searchBreaker.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchBreaker.js")>();
  return { ...original, breakerPause: vi.fn(async () => null), observeBreakerAfter: vi.fn(async () => undefined) };
});

import { env } from "../src/env.js";
import searchesRoutes from "../src/routes/searches.js";
import accountRoutes from "../src/routes/account.js";
import { searchProductsByImageUrl } from "../src/services/visualSearch.js";
import { askVideoMoments, type VideoMomentsResult } from "../src/services/videoMoments.js";
import { reserveSearch, searchCapacityForVideoAi } from "../src/lib/searchCapacity.js";
import { aiQuotaFor } from "../src/lib/aiQuota.js";
import { hasCurrentConsent } from "../src/lib/consents.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

const lensMock = vi.mocked(searchProductsByImageUrl);
const aiMock = vi.mocked(askVideoMoments);
const reserveMock = vi.mocked(reserveSearch);
const capacityMock = vi.mocked(searchCapacityForVideoAi);
const aiQuotaMock = vi.mocked(aiQuotaFor);

const USER = "11111111-1111-4111-8111-111111111111";
const src = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

// ---- Le cas du fondateur : capture 1260 × 2736, toute la personne entourée, « pantalon rose » ----

const W = 1260;
const H = 2736;
const PINK = { r: 236, g: 120, b: 170 };
const BLACK = { r: 15, g: 15, b: 15 };
const PERSON: CropRect = { x: 460 / W, y: 990 / H, width: 320 / W, height: 800 / H };

async function founderScreenshot(): Promise<Buffer> {
  const block = (width: number, height: number, colour: { r: number; g: number; b: number }) =>
    sharp({ create: { width, height, channels: 3, background: colour } }).png().toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: 240, g: 238, b: 232 } } })
    .composite([
      { input: await block(90, 90, { r: 200, g: 160, b: 130 }), left: 575, top: 1000 },
      { input: await block(294, 270, BLACK), left: 472, top: 1090 },
      { input: await block(260, 420, PINK), left: 489, top: 1360 },
    ])
    .png()
    .toBuffer();
}

async function share(image: Buffer, colour: { r: number; g: number; b: number }): Promise<number> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  let hits = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (Math.abs(data[i]! - colour.r) < 40 && Math.abs(data[i + 1]! - colour.g) < 40 && Math.abs(data[i + 2]! - colour.b) < 40) hits += 1;
  }
  return hits / (info.width * info.height);
}

/** Le cadre du pantalon dans la zone entourée (proportions de la zone). */
const TROUSERS_IN_ZONE: CropRect = { x: 29 / 320, y: 370 / 800, width: 260 / 320, height: 420 / 800 };
const aiAnswer = (box: CropRect): VideoMomentsResult => ({ moments: [{ frame: 0, box }], candidates: [], usage: { inputTokens: 800, outputTokens: 70 } }) as unknown as VideoMomentsResult;

// ---- L'app réduite aux routes ----

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let sentToLens: Buffer[];
let failLock: boolean;

afterEach(async () => {
  await app?.close();
  app = null;
});

beforeEach(() => {
  Object.assign(env, { VOIE_C_ENABLED: false, NAMED_PIECE_AI_ENABLED: true, ANTHROPIC_PHOTO_ENABLED: true, ANTHROPIC_API_KEY: "faux-anthropic" });
  failLock = false;
  fake = fakeSupabase({
    // Un lancement concurrent a déjà pris la recherche : le verrou ne trouve plus de ligne « pending ».
    failWrite: (table, action, values) =>
      failLock && table === "product_searches" && action === "update" && (values as Row).status === "processing" ? { code: "PGRST116", message: "déjà lancée" } : null,
  });
  sentToLens = [];
  lensMock.mockReset();
  lensMock.mockResolvedValue({
    matches: [{ rank: 1, productName: "Pantalon rose Exemple", imageUrl: "https://images.lens.example/1.jpg", imageHdUrl: null, merchantName: "Boutique", merchantUrl: "https://boutique.example/a", priceValue: 59, currency: "€" }],
    measure: { removedIncomplete: 0, removedSocial: 0, removedProfessional: 0, removedDuplicates: 0, received: 1, kept: 1, keptWithPrice: 1, keptOtherCurrency: 0, distinctSites: 1, sections: ["visual_matches"], googleState: null },
    addedRanks: [],
    statusCode: 200,
  });
  aiMock.mockReset();
  aiMock.mockImplementation(async () => {
    throw new Error("IA appelée alors qu'elle ne devait pas l'être");
  });
  let reservation = 100;
  reserveMock.mockReset();
  reserveMock.mockImplementation(async () => ({ allowed: true, reservationId: (reservation += 1) }));
  capacityMock.mockReset();
  capacityMock.mockResolvedValue({ allowed: true });
  aiQuotaMock.mockReset();
  aiQuotaMock.mockResolvedValue({ allowed: true });
});

async function buildApp(): Promise<FastifyInstance> {
  const storage = {
    from: (bucket: string) => {
      const inner = fake.db.storage.from(bucket);
      return {
        ...inner,
        upload: async (path: string, body: Buffer, options?: { upsert?: boolean }) => {
          sentToLens.push(Buffer.from(body));
          return inner.upload(path, body, options);
        },
        createSignedUrl: async () => ({ data: { signedUrl: "https://stockage.example/analyse-signee.jpg" }, error: null }),
      };
    },
  };
  app = Fastify({ logger: false });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  // Les propositions et liens enregistrés reçoivent leur identifiant, comme dans la vraie base.
  const from = (table: string) => {
    const query = fake.db.from(table) as unknown as { insert: (value: Row | Row[]) => unknown };
    if (table !== "product_matches" && table !== "affiliate_links") return query;
    const insert = query.insert.bind(query);
    query.insert = (value) => insert((Array.isArray(value) ? value : [value]).map((row) => ({ id: randomUUID(), ...(table === "product_matches" ? { origin: "lens", brand: null, lens_rank: null } : {}), created_at: new Date().toISOString(), ...row })));
    return query;
  };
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
  await app.register(accountRoutes);
  await app.ready();
  return app;
}

let clock = Date.parse("2026-12-01T09:00:00Z");
/** Un choix enregistré (le plus récent en dernier). */
function consent(version: string, granted: boolean): void {
  clock += 60_000;
  const at = new Date(clock).toISOString();
  fake.table("consents").push({ id: randomUUID(), user_id: USER, type: "analyse_video_ia", document_version: version, granted_at: granted ? at : null, revoked_at: granted ? null : at, created_at: at });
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

function launch(target: FastifyInstance, id: string, file: Buffer, fields: Record<string, string>, url = `/api/searches/${id}/run`) {
  const boundary = "limiteDeTest";
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="capture.png"\r\nContent-Type: image/png\r\n\r\n`), file, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return target.inject({
    method: "POST",
    url,
    payload: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}`, "accept-language": "fr-FR" },
  });
}

/** Le même formulaire, à la route qui repère la pièce écrite avant la recherche. */
function locate(target: FastifyInstance, file: Buffer, fields: Record<string, string>) {
  return launch(target, "", file, fields, NAMED_PIECE_AI.locatePath);
}

const FOUNDER_FIELDS = { crop: JSON.stringify(PERSON), query: "pantalon rose", pieceAi: "1" };

describe("le cas du fondateur rejoué sur la vraie route /run", () => {
  it("permis : interrupteurs allumés, accord sur le nouveau texte, « pantalon rose », pieceAi=1 → Lens reçoit la zone RESSERRÉE (le pantalon), et la réponse a cropByAi", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockImplementation(async (_frames, words) => {
      expect(words).toBe("pantalon rose");
      return aiAnswer(TROUSERS_IN_ZONE);
    });
    const target = await buildApp();
    const res = await launch(target, preparedSearch(), await founderScreenshot(), FOUNDER_FIELDS);
    expect(res.statusCode).toBe(200);
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(aiQuotaMock.mock.calls[0]![2]).toMatchObject({ kind: "named_piece", userId: USER, reserve: true });
    expect(sentToLens).toHaveLength(1);
    expect(await share(sentToLens[0]!, PINK)).toBeGreaterThan(0.6);
    expect(await share(sentToLens[0]!, BLACK)).toBeLessThan(0.15);
    expect(res.json().cropByAi).toBeDefined();
  });

  for (const [label, setup, fields] of [
    ["interrupteur NAMED_PIECE_AI_ENABLED éteint", () => Object.assign(env, { NAMED_PIECE_AI_ENABLED: false }), FOUNDER_FIELDS],
    ["ANTHROPIC_PHOTO_ENABLED éteint", () => Object.assign(env, { ANTHROPIC_PHOTO_ENABLED: false }), FOUNDER_FIELDS],
    ["build 4 (aucun champ pieceAi)", () => undefined, { crop: FOUNDER_FIELDS.crop, query: "pantalon rose" }],
    ["un ancien accord vidéo seulement", () => fake.tables.get("consents")!.splice(0), FOUNDER_FIELDS],
  ] as const) {
    it(`refusé : ${label} → la zone d'origine (toute la personne), l'IA jamais appelée, pas de cropByAi`, async () => {
      consent(NAMED_PIECE_CONSENT_VERSION, true);
      setup();
      consent(CONSENT_VERSIONS.analyse_video_ia, true);
      const target = await buildApp();
      const res = await launch(target, preparedSearch(), await founderScreenshot(), fields);
      expect(res.statusCode).toBe(200);
      expect(aiMock).not.toHaveBeenCalled();
      expect(await share(sentToLens[0]!, BLACK)).toBeGreaterThan(0.25);
      expect(res.json().cropByAi).toBeUndefined();
    });
  }
});

describe("30 décembre 2026 : la pièce écrite, montrée AVANT la recherche (POST /api/searches/named-piece)", () => {
  it("repérée : son cadre, dans la zone du membre ; aucune recherche créée, rien envoyé à Lens, rien d'enregistré", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockResolvedValue(aiAnswer(TROUSERS_IN_ZONE));
    const target = await buildApp();
    const tables = () => JSON.stringify([...fake.tables.entries()].map(([name, rows]) => [name, rows]));
    const before = tables();
    const res = await locate(target, await founderScreenshot(), FOUNDER_FIELDS);
    expect(res.statusCode).toBe(200);
    const { crop } = res.json();
    expect(crop.x).toBeGreaterThanOrEqual(PERSON.x - 1e-3);
    expect(crop.y + crop.height).toBeLessThanOrEqual(PERSON.y + PERSON.height + 1e-3);
    expect(crop.y).toBeCloseTo(1360 / H, 2);
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(aiQuotaMock.mock.calls[0]![2]).toMatchObject({ kind: "named_piece", userId: USER, reserve: true });
    expect(sentToLens).toHaveLength(0);
    expect(lensMock).not.toHaveBeenCalled();
    expect(tables()).toBe(before);
  });

  it("puis la recherche sur cette zone : Lens reçoit le pantalon, l'IA n'est PAS rappelée, et le résultat dit que l'IA l'a repéré", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockResolvedValue(aiAnswer(TROUSERS_IN_ZONE));
    const target = await buildApp();
    const image = await founderScreenshot();
    const { crop } = (await locate(target, image, FOUNDER_FIELDS)).json();
    const res = await launch(target, preparedSearch(), image, { crop: JSON.stringify(crop), query: "pantalon rose", pieceAi: NAMED_PIECE_AI.shown });
    expect(res.statusCode).toBe(200);
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(aiQuotaMock).toHaveBeenCalledTimes(1);
    expect(sentToLens).toHaveLength(1);
    expect(await share(sentToLens[0]!, PINK)).toBeGreaterThan(0.6);
    expect(res.json().cropByAi).toEqual(crop);
  });

  it("le même cadre que celui que le lancement trouvait seul", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockResolvedValue(aiAnswer(TROUSERS_IN_ZONE));
    const target = await buildApp();
    const image = await founderScreenshot();
    const { crop } = (await locate(target, image, FOUNDER_FIELDS)).json();
    expect((await launch(target, preparedSearch(), image, FOUNDER_FIELDS)).json().cropByAi).toEqual(crop);
  });

  for (const [label, setup, fields] of [
    ["interrupteur éteint", () => Object.assign(env, { NAMED_PIECE_AI_ENABLED: false }), FOUNDER_FIELDS],
    ["aucun accord", () => fake.tables.get("consents")!.splice(0), FOUNDER_FIELDS],
    ["une couleur seule", () => undefined, { ...FOUNDER_FIELDS, query: "rose" }],
    ["aucun mot", () => undefined, { crop: FOUNDER_FIELDS.crop, pieceAi: "1" }],
    ["« shown » au lieu de « 1 »", () => undefined, { ...FOUNDER_FIELDS, pieceAi: NAMED_PIECE_AI.shown }],
    ["plafond de recherches atteint", () => capacityMock.mockResolvedValue({ allowed: false, limit: "day", resumesOn: null }), FOUNDER_FIELDS],
    ["plafond de l'IA atteint", () => aiQuotaMock.mockResolvedValue({ allowed: false } as never), FOUNDER_FIELDS],
  ] as const) {
    it(`refusé : ${label} → { crop: null }, l'IA jamais appelée`, async () => {
      consent(NAMED_PIECE_CONSENT_VERSION, true);
      setup();
      const target = await buildApp();
      const res = await locate(target, await founderScreenshot(), fields);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ crop: null });
      expect(aiMock).not.toHaveBeenCalled();
    });
  }

  it("dans le doute, ou en échec : { crop: null } ; image illisible : jamais l'IA", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    const target = await buildApp();
    aiMock.mockResolvedValue({ moments: [], candidates: [], usage: { inputTokens: 1, outputTokens: 1 } } as unknown as VideoMomentsResult);
    expect((await locate(target, await founderScreenshot(), FOUNDER_FIELDS)).json()).toEqual({ crop: null });
    aiMock.mockRejectedValue(new Error("panne"));
    expect((await locate(target, await founderScreenshot(), FOUNDER_FIELDS)).json()).toEqual({ crop: null });
    aiMock.mockClear();
    expect((await locate(target, Buffer.from("pas une image"), FOUNDER_FIELDS)).json()).toEqual({ crop: null });
    expect(aiMock).not.toHaveBeenCalled();
  });

  it("un cadre trop petit pour la recherche n'est pas montré : la lumière ne montre que ce qui sera cherché", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockResolvedValue(aiAnswer({ x: 0.45, y: 0.3, width: 0.1, height: 0.4 }));
    const target = await buildApp();
    const small = await sharp({ create: { width: 400, height: 800, channels: 3, background: { r: 120, g: 90, b: 60 } } }).png().toBuffer();
    const res = await locate(target, small, { crop: JSON.stringify({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }), query: "bague dorée", pieceAi: "1" });
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(res.json()).toEqual({ crop: null });
  });

  it("réservée aux membres connectés, et limitée", () => {
    const searches = src("src/routes/searches.ts");
    const route = searches.slice(searches.indexOf("    NAMED_PIECE_AI.locatePath,"));
    // Un appel à l'IA : refusé aussi à un compte suspendu (tests/compteSuspendu.test.ts).
    expect(route.slice(0, 300)).toContain('preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("namedPieceLocate")]');
  });
});

describe("l'IA seulement pour une recherche qui part", () => {
  it("refusé : un lancement concurrent a déjà pris la recherche → 409, et aucun appel à l'IA", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    failLock = true;
    const target = await buildApp();
    const res = await launch(target, preparedSearch(), await founderScreenshot(), FOUNDER_FIELDS);
    expect(res.statusCode).toBe(409);
    expect(aiMock).not.toHaveBeenCalled();
    expect(aiQuotaMock).not.toHaveBeenCalled();
  });

  it("refusé : plus aucune recherche possible (plafond) → aucun appel à l'IA, aucune place d'IA prise ; permis : place libre → l'IA", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    capacityMock.mockResolvedValue({ allowed: false, limit: "day", resumesOn: null });
    reserveMock.mockResolvedValue({ allowed: false, limit: "day", resumesOn: null });
    const target = await buildApp();
    const res = await launch(target, preparedSearch(), await founderScreenshot(), FOUNDER_FIELDS);
    expect(res.statusCode).toBe(429);
    expect(aiMock).not.toHaveBeenCalled();
    expect(aiQuotaMock).not.toHaveBeenCalled();
  });

  it("une image illisible est refusée AVANT le verrou et avant toute IA", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, Buffer.from("pas une image"), FOUNDER_FIELDS);
    expect(res.statusCode).toBe(400);
    expect(aiMock).not.toHaveBeenCalled();
    expect(fake.table("product_searches").find((row) => row.id === id)!.status).toBe("pending");
  });

  it("« Annuler » déjà touché (connexion coupée) : pas d'IA, lu dans le source", () => {
    const searches = src("src/routes/searches.ts");
    expect(searches).toContain("const requested = form.pieceAi && !request.raw.socket?.destroyed;");
    const run = searches.slice(searches.indexOf('"/api/searches/:id/run"'));
    expect(run.indexOf("lockForRun(")).toBeGreaterThan(0);
    expect(run.indexOf("lockForRun(")).toBeLessThan(run.indexOf("zoneForRun("));
  });
});

describe("petite image : un cadre de l'IA trop petit en pixels ne bloque jamais la recherche", () => {
  const SMALL_ZONE: CropRect = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
  const smallImage = () => sharp({ create: { width: 400, height: 800, channels: 3, background: { r: 120, g: 90, b: 60 } } }).png().toBuffer();

  it("refusé : cadre de 20 px (10 % d'une zone de 200 px) → la zone du membre, 200 OK, pas de cropByAi, aucun refus compté", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockResolvedValue(aiAnswer({ x: 0.45, y: 0.3, width: 0.1, height: 0.4 }));
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, await smallImage(), { crop: JSON.stringify(SMALL_ZONE), query: "bague dorée", pieceAi: "1" });
    expect(res.statusCode).toBe(200);
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(res.json().cropByAi).toBeUndefined();
    expect((await sharp(sentToLens[0]!).metadata()).width).toBe(200);
  });

  it("permis : un cadre assez grand sur la même image → la zone resserrée", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockResolvedValue(aiAnswer({ x: 0.2, y: 0.3, width: 0.5, height: 0.4 }));
    const target = await buildApp();
    const res = await launch(target, preparedSearch(), await smallImage(), { crop: JSON.stringify(SMALL_ZONE), query: "bague dorée", pieceAi: "1" });
    expect(res.statusCode).toBe(200);
    expect(res.json().cropByAi).toBeDefined();
    expect((await sharp(sentToLens[0]!).metadata()).width).toBe(100);
  });
});

describe("deux accords séparés sous « analyse_video_ia » : l'un ne change jamais l'autre", () => {
  const video = () => hasCurrentConsent(app!, USER, "analyse_video_ia");
  const videoLink = () => hasCurrentConsent(app!, USER, "analyse_video_ia", VIDEO_LINK_CONSENT_VERSIONS);
  const named = () => hasCurrentConsent(app!, USER, "analyse_video_ia", NAMED_PIECE_CONSENT_VERSIONS);
  async function statuses(): Promise<ConsentStatus> {
    const res = await app!.inject({ method: "GET", url: "/api/consents" });
    return (res.json() as ConsentStatus[]).find((status) => status.type === "analyse_video_ia")!;
  }

  it("vidéo acceptée, PUIS précision acceptée → la vidéo et les liens restent permis ; la précision aussi", async () => {
    await buildApp();
    consent(CONSENT_VERSIONS.analyse_video_ia, true);
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    expect(await video()).toBe(true);
    expect(await videoLink()).toBe(true);
    expect(await named()).toBe(true);
    const status = await statuses();
    expect(status).toMatchObject({ version: CONSENT_VERSIONS.analyse_video_ia, isCurrent: true });
    expect(status.namedPiece).toMatchObject({ version: NAMED_PIECE_CONSENT_VERSION });
    expect(status.namedPiece!.grantedAt).not.toBeNull();
  });

  it("refusé : précision refusée (« Non merci ») → la vidéo reste permise, la précision non", async () => {
    await buildApp();
    consent(CONSENT_VERSIONS.analyse_video_ia, true);
    consent(NAMED_PIECE_CONSENT_VERSION, false);
    expect(await video()).toBe(true);
    expect(await named()).toBe(false);
    const status = await statuses();
    expect(status.isCurrent).toBe(true);
    expect(status.namedPiece).toMatchObject({ grantedAt: null, version: NAMED_PIECE_CONSENT_VERSION });
    expect(status.namedPiece!.decidedAt).not.toBeNull();
  });

  it("vidéo refusée → la précision n'est pas refusée pour autant (jamais choisie : absente) ; précision acceptée seule → la vidéo pas permise", async () => {
    await buildApp();
    consent(CONSENT_VERSIONS.analyse_video_ia, false);
    expect(await named()).toBe(false);
    expect((await statuses()).namedPiece).toBeUndefined();
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    expect(await video()).toBe(false);
    expect(await named()).toBe(true);
    const status = await statuses();
    expect(status).toMatchObject({ grantedAt: null, isCurrent: false, version: CONSENT_VERSIONS.analyse_video_ia });
  });

  it("précision acceptée puis vidéo acceptée → la précision reste acceptée (rien n'est redemandé)", async () => {
    await buildApp();
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    consent(CONSENT_VERSIONS.analyse_video_ia, true);
    expect(await named()).toBe(true);
    expect(await video()).toBe(true);
  });
});

// Build 11 (décision du fondateur du 15 décembre 2026, « talons ») : sur la vraie route /run, l'IA aussi pour un mot
// inconnu du vocabulaire, jamais pour une couleur seule ; et des mots qui n'ont rien changé le disent (wordsIgnored).
describe("build 11 : « talons », mots inconnus et mots ignorés, sur la vraie route /run", () => {
  const withWords = (query: string, pieceAi = true) => ({ crop: FOUNDER_FIELDS.crop, query, ...(pieceAi ? { pieceAi: "1" } : {}) });
  const empty = { moments: [], candidates: [], usage: { inputTokens: 800, outputTokens: 20 } } as unknown as VideoMomentsResult;

  it("permis : « talons » (désormais une pièce) → l'IA, avec « talons » ; Lens sans talons → wordsUnmatched, pas wordsIgnored", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockImplementation(async (_frames, words) => {
      expect(words).toBe("talons");
      return empty;
    });
    const target = await buildApp();
    const body = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("talons"))).json();
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(body).toMatchObject({ sortedByWords: false, wordsUnmatched: true });
    expect(body.wordsIgnored).toBeUndefined();
  });

  it("permis : un mot inconnu (« Birkin ») → l'IA une fois, avec l'accord et une place du plafond ; sans cadre sûr → la zone du membre et wordsIgnored", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockImplementation(async () => empty);
    const target = await buildApp();
    const body = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("Birkin"))).json();
    expect(aiMock).toHaveBeenCalledTimes(1);
    expect(aiQuotaMock.mock.calls[0]![2]).toMatchObject({ kind: "named_piece", userId: USER, reserve: true });
    expect(await share(sentToLens[0]!, BLACK)).toBeGreaterThan(0.25);
    expect(body.cropByAi).toBeUndefined();
    expect(body).toMatchObject({ sortedByWords: false, wordsIgnored: true });
  });

  it("permis : le mot inconnu a servi à l'IA (zone resserrée) → cropByAi, jamais wordsIgnored", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    aiMock.mockImplementation(async () => aiAnswer(TROUSERS_IN_ZONE));
    const target = await buildApp();
    const body = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("Birkin"))).json();
    expect(body.cropByAi).toBeDefined();
    expect(body.wordsIgnored).toBeUndefined();
  });

  it("refusé : une couleur seule → jamais l'IA (accord donné) ; « noir », absent des noms → wordsIgnored ; « rose », trouvé → le tri d'avant", async () => {
    consent(NAMED_PIECE_CONSENT_VERSION, true);
    const target = await buildApp();
    const noir = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("noir"))).json();
    expect(noir).toMatchObject({ sortedByWords: false, wordsIgnored: true });
    const rose = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("rose"))).json();
    expect(rose.sortedByWords).toBe(true);
    expect(rose.wordsIgnored).toBeUndefined();
    expect(aiMock).not.toHaveBeenCalled();
  });

  it("refusé : sans le champ pieceAi (app installée, « Entourer une autre pièce ») ou sans l'accord → jamais l'IA pour un mot inconnu ; la ligne reste due", async () => {
    const target = await buildApp();
    const oldApp = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("Birkin", false))).json();
    expect(oldApp).toMatchObject({ sortedByWords: false, wordsIgnored: true });
    const noConsent = (await launch(target, preparedSearch(), await founderScreenshot(), withWords("Birkin"))).json();
    expect(noConsent.wordsIgnored).toBe(true);
    expect(aiMock).not.toHaveBeenCalled();
  });
});
