import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { downloadPublicImage, PublicImageError } from "../src/lib/publicImage.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { CLIP_MAX_BYTES, prepareClip, readClip } from "../src/lib/tryon/clip.js";
import { LiveProviderError, type VideoJobInput } from "../src/lib/tryon/live.js";
import { MOCK_VIDEO, MockLiveProvider, type MockLiveOptions } from "../src/lib/tryon/providers/liveMock.js";
import { UploadSlots } from "../src/lib/tryon/uploadSlots.js";
import { TRYON_LIVE_CONSENT_VERSION } from "../src/lib/tryon/liveConfig.js";
import {
  BIKINI,
  BODY,
  BOTH_CONSENTS,
  box,
  clip,
  clock,
  database,
  DRESS,
  form,
  GRATUIT,
  IPHONE_TRACES,
  JEANS,
  LIVE_CONFIG,
  NAMELESS,
  NO_IMAGE,
  NOT_MINE,
  OTHER,
  SHOES,
  timeBox,
  tryonBench,
  USER,
  VIDEO,
  type AppSetup,
  type Bench,
  type BenchSetup,
} from "./essayageApp.js";

// Essayage vidéo (migration 0063) : la durée lue dans l'en-tête du fichier,
// puis les routes de bout en bout avec le faux fournisseur et une fausse base.
// Aucun appel à Decart, à une boutique ni à une vraie base.

vi.mock("../src/lib/publicImage.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/publicImage.js")>();
  return { ...original, downloadPublicImage: vi.fn() };
});
const download = vi.mocked(downloadPublicImage);
const GARMENT = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#203040" } }).jpeg().toBuffer();

let app: FastifyInstance | null = null;
let lines: string[] = [];

beforeEach(() => {
  resetFormulasProbe();
  lines = [];
  // Une copie à chaque fois : le serveur efface les octets reçus.
  download.mockImplementation(async () => Buffer.from(GARMENT));
});
afterEach(async () => {
  await app?.close();
  app = null;
  download.mockReset();
});

async function bench(setup: BenchSetup & AppSetup & { mock?: MockLiveOptions } = {}) {
  const fake = database({ formula: VIDEO, ...setup });
  const provider = setup.provider ?? new MockLiveProvider(setup.mock);
  app = await tryonBench(fake, { ...setup, provider, lines });
  return { fake, provider: provider as MockLiveProvider, app };
}

const send = (fields: Record<string, string> = {}, bytes = clip(), headers: Record<string, string> = {}, name = "video") => {
  const { payload, headers: own } = form({ itemId: DRESS, attestSelf: "true", ...fields }, { name, type: "video/mp4", bytes });
  return app!.inject({ method: "POST", url: "/api/tryon/video", payload, headers: { ...own, ...headers } });
};
const state = (eventId: string, headers: Record<string, string> = {}) => app!.inject({ method: "GET", url: `/api/tryon/video/${eventId}`, headers });
const content = (eventId: string, headers: Record<string, string> = {}) => app!.inject({ method: "GET", url: `/api/tryon/video/${eventId}/content`, headers });
const started = async () => ((await send()).json() as { eventId: string }).eventId;
const reserved = (fake: Bench) => fake.calls.filter(({ fn }) => fn === "tryon_reserve_v2");

describe("la durée lue dans l'en-tête du fichier", () => {
  it("MP4 et MOV, moov au début ou à la fin, durées sur 32 ou 64 bits", () => {
    expect(readClip(clip({ seconds: 8 }))).toEqual({ ok: true, type: "video/mp4", seconds: 8, billedSeconds: 8 });
    expect(readClip(clip({ seconds: 6.2, moovFirst: true, wide: true }))).toEqual({ ok: true, type: "video/mp4", seconds: 6.2, billedSeconds: 7 });
    expect(readClip(clip({ seconds: 3, brand: "qt  " }))).toMatchObject({ ok: true, type: "video/quicktime", billedSeconds: 3 });
  });

  it("1 à 11 secondes ; la seconde commencée compte, 10 au plus", () => {
    expect(readClip(clip({ seconds: 1 }))).toMatchObject({ billedSeconds: 1 });
    expect(readClip(clip({ seconds: 10.6 }))).toMatchObject({ billedSeconds: 10 });
    expect(readClip(clip({ seconds: 11 }))).toMatchObject({ billedSeconds: 10 });
    for (const seconds of [0.9, 11.1, 3600]) expect(readClip(clip({ seconds })), String(seconds)).toEqual({ ok: false, problem: "duration" });
  });

  it("en-tête retouché : la piste ou ses images disent plus long que la durée annoncée", () => {
    expect(readClip(clip({ seconds: 2, trackSeconds: 60 }))).toEqual({ ok: false, problem: "duration" });
    expect(readClip(clip({ seconds: 2, frames: 100_000 }))).toEqual({ ok: false, problem: "duration" });
    // Une vidéo recoupée garde un peu de ce qui précède son début : elle passe,
    // comptée à sa plus longue durée (avant : 5 s, alors que le fournisseur peut
    // facturer toute la piste). Un ralenti a 240 images par seconde.
    expect(readClip(clip({ seconds: 5, trackSeconds: 8 }))).toMatchObject({ ok: true, billedSeconds: 8 });
    expect(readClip(clip({ seconds: 10, trackSeconds: 14.5 }))).toMatchObject({ ok: true, billedSeconds: 15 });
    expect(readClip(clip({ seconds: 5, frames: 1200 }))).toMatchObject({ ok: true });
  });

  it("liste de montage : dix secondes rejouées soixante fois, ou ralenties, ne passent pas", () => {
    expect(readClip(clip({ seconds: 10, edits: Array.from({ length: 60 }, () => ({ seconds: 10 })) }))).toEqual({ ok: false, problem: "duration" });
    expect(readClip(clip({ seconds: 10, edits: [{ seconds: 10, rate: 0.1 }] }))).toEqual({ ok: false, problem: "unreadable" });
    // Le montage ordinaire d'un iPhone : un petit vide, puis toute la piste.
    expect(readClip(clip({ seconds: 8, edits: [{ seconds: 0.04 }, { seconds: 7.96 }] }))).toMatchObject({ ok: true, billedSeconds: 8 });
  });

  it("vidéo en morceaux : la suite n'est pas dans l'en-tête, refusée", () => {
    for (const type of ["moof", "sidx", "mfra"]) expect(readClip(Buffer.concat([clip(), box(type, Buffer.alloc(16))])), type).toEqual({ ok: false, problem: "unreadable" });
    const good = clip();
    const inside = Buffer.concat([good, box("mvex", Buffer.alloc(8))]);
    const moov = inside.indexOf("moov") - 4;
    inside.writeUInt32BE(inside.length - moov, moov);
    expect(readClip(inside)).toEqual({ ok: false, problem: "unreadable" });
  });

  it("illisible : jamais une exception", () => {
    const good = clip();
    const ftyp = good.subarray(0, 24);
    const huge = Buffer.from(good);
    huge.writeUInt32BE(0xfffffff0, 24);
    const wide = Buffer.concat([ftyp, Buffer.from("00000001", "hex"), Buffer.from("mdat"), Buffer.alloc(8, 0xff)]);
    const cases: [string, Buffer][] = [
      ["vide", Buffer.alloc(0)],
      ["trois octets", Buffer.from("abc")],
      ["du texte", Buffer.from("ceci n'est pas une vidéo, vraiment pas du tout")],
      ["un JPEG", GARMENT],
      ["une photo HEIC", clip({ brand: "heic" })],
      ["un son", clip({ handler: "soun" })],
      ["coupée", good.subarray(0, good.length - 10)],
      ["taille démesurée", huge],
      ["taille sur 64 bits démesurée", wide],
      ["taille plus petite que l'en-tête", Buffer.concat([ftyp, Buffer.from("00000004", "hex"), Buffer.from("moov")])],
      ["sans moov", Buffer.concat([ftyp, box("mdat", Buffer.alloc(9))])],
      ["deux moov", Buffer.concat([good, good.subarray(24 + 72)])],
      ["durée inconnue", Buffer.concat([ftyp, box("moov", timeBox("mvhd", 1000, 0xffffffff))])],
      ["durée nulle (vidéo en morceaux)", clip({ seconds: 0 })],
      ["échelle nulle", Buffer.concat([ftyp, box("moov", timeBox("mvhd", 0, 5000))])],
      ["mvhd coupé", Buffer.concat([ftyp, box("moov", box("mvhd", Buffer.alloc(6)))])],
      ["des milliers de boîtes", Buffer.concat([ftyp, ...Array.from({ length: 5000 }, () => box("free"))])],
      ["sans image", clip({ frames: 0 })],
    ];
    for (const [label, bytes] of cases) expect(readClip(bytes), label).toEqual({ ok: false, problem: "unreadable" });
  });

  it("n'importe quels octets abîmés : une réponse, jamais une exception", () => {
    const good = clip();
    let seed = 42;
    const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648);
    for (let round = 0; round < 3000; round += 1) {
      const bytes = Buffer.from(good);
      for (let change = 0; change < 4; change += 1) bytes[next() % bytes.length] = next() % 256;
      expect(() => readClip(bytes)).not.toThrow();
      expect(() => prepareClip(bytes)).not.toThrow();
    }
  });
});

describe("la vidéo préparée pour le fournisseur", () => {
  it("lieu, modèle, date et son effacés ; les images, leur place et le poids du fichier inchangés", () => {
    for (const options of [{}, { moovFirst: true }, { brand: "qt  ", wide: true }]) {
      const bytes = clip({ ...options, iphone: true });
      const before = Buffer.from(bytes);
      for (const trace of IPHONE_TRACES) expect(before.includes(trace, 0, "latin1")).toBe(true);
      expect(prepareClip(bytes)).toEqual(readClip(before));
      expect(bytes.length).toBe(before.length);
      for (const trace of [...IPHONE_TRACES, "soun", "udta", "meta"]) expect(bytes.includes(trace, 0, "latin1"), trace).toBe(false);
      expect(bytes.includes(Buffer.from("e5d0a1b2", "hex"))).toBe(false);
      expect(bytes.indexOf(Buffer.alloc(64, 7))).toBe(before.indexOf(Buffer.alloc(64, 7)));
      // Toujours une vidéo lisible, de la même durée.
      expect(readClip(bytes)).toEqual(readClip(before));
    }
  });

  it("images rangées hors du fichier : refusée, jamais envoyée telle quelle", () => {
    const bytes = clip();
    bytes.writeUInt32BE(0x7fffffff, bytes.indexOf("stco") + 12);
    expect(prepareClip(bytes)).toEqual({ ok: false, problem: "unreadable" });
  });
});

describe("envoyer une vidéo", () => {
  it("réservée, envoyée avec la pièce et la consigne, rangée par son seul numéro ; rien d'autre n'est gardé", async () => {
    const { fake, provider } = await bench();
    const response = await send({}, clip({ seconds: 7.4 }));
    expect(response.statusCode).toBe(202);
    const { eventId } = response.json() as { eventId: string };
    expect(response.json()).toEqual({ eventId });
    expect(provider.submitted).toEqual([{ prompt: expect.stringMatching(/^Substitute the current outfit with the dress/), clipType: "video/mp4", clipBytes: expect.any(Number) }]);
    expect(fake.events()).toEqual([expect.objectContaining({ id: eventId, user_id: USER, item_id: DRESS, mode: "video", status: "pending", max_seconds: 8, reserved_cost_usd: 0.32, provider_job: expect.stringMatching(/^mock-/) })]);
    expect(reserved(fake)[0]!.args).toMatchObject({ p_mode: "video", p_seconds: 8, p_price_usd: 0.04, p_budget_usd: 100, p_require_adult: true, p_subscriptions: false, p_hold_seconds: 3600 });
    expect(fake.uploads).toEqual([]);
  });

  it("le clip et l'image de la pièce sont effacés de la mémoire après l'envoi", async () => {
    let seen: VideoJobInput | null = null;
    const provider = new MockLiveProvider();
    provider.submitVideo = async (input) => {
      expect(input.clip.some((byte) => byte !== 0)).toBe(true);
      seen = input;
      return "job-1";
    };
    await bench({ provider });
    expect((await send()).statusCode).toBe(202);
    expect(seen!.clip.every((byte) => byte === 0)).toBe(true);
    expect(seen!.garment.every((byte) => byte === 0)).toBe(true);
  });

  it("ni le lieu, ni l'appareil, ni la date, ni le son du membre ne partent chez le fournisseur", async () => {
    let sent = Buffer.alloc(0);
    const provider = new MockLiveProvider();
    provider.submitVideo = async ({ clip: bytes }) => {
      sent = Buffer.from(bytes);
      return "job-1";
    };
    await bench({ provider });
    expect((await send({}, clip({ iphone: true }))).statusCode).toBe(202);
    expect(sent.includes(Buffer.alloc(64, 7))).toBe(true);
    for (const trace of IPHONE_TRACES) expect(sent.includes(trace, 0, "latin1"), trace).toBe(false);
  });

  it("une vidéo de 12 Mo passe (la limite générale des envois est de 10 Mo) ; au-delà de 25 Mo : 413", async () => {
    await bench();
    expect((await send({}, clip({ padding: 12 * 1024 * 1024 }))).statusCode).toBe(202);
    await app!.close();
    const { fake } = await bench();
    const heavy = await send({}, clip({ padding: CLIP_MAX_BYTES }));
    expect(heavy.statusCode).toBe(413);
    expect(heavy.json()).toEqual({ error: "file_too_large", message: "La vidéo est trop volumineuse (25 Mo maximum)." });
    expect(reserved(fake)).toEqual([]);
  });

  it("refusée avant toute réservation : fichier, durée, attestation, pièce", async () => {
    const { fake, provider } = await bench();
    const cases: [string, Awaited<ReturnType<typeof send>>, number, string][] = [
      ["pas une vidéo", await send({}, GARMENT), 415, "tryon_video_invalid"],
      ["trop longue", await send({}, clip({ seconds: 30 })), 422, "tryon_video_duration"],
      ["sans attestation", await send({ attestSelf: "false" }), 400, "tryon_attest_required"],
      ["identifiant illisible", await send({ itemId: "robe" }), 400, "invalid_request"],
      ["champ en trop", await send({ prix: "1" }), 400, "invalid_request"],
      ["fichier mal nommé", await send({}, clip(), {}, "photo"), 400, "invalid_request"],
      ["pièce d'un autre membre", await send({ itemId: NOT_MINE }), 404, "tryon_item_not_found"],
      ["pièce sans image https", await send({ itemId: NO_IMAGE }), 422, "tryon_item_not_eligible"],
      ["chaussures", await send({ itemId: SHOES }), 422, "tryon_item_not_wearable"],
      ["maillot de bain", await send({ itemId: BIKINI }), 422, "tryon_moderation_blocked"],
      ["dans le doute (body)", await send({ itemId: BODY }), 422, "tryon_moderation_blocked"],
      ["nom qui ne dit rien", await send({ itemId: NAMELESS }), 422, "tryon_item_not_eligible"],
    ];
    for (const [label, response, status, error] of cases) {
      expect(response.statusCode, label).toBe(status);
      expect(response.json().error, label).toBe(error);
    }
    const intimate = await send({ itemId: BIKINI }, clip(), { "accept-language": "en-FR" });
    expect(intimate.json().message).toBe("Swimwear and lingerie can't be tried on.");
    expect(reserved(fake)).toEqual([]);
    expect(provider.submitted).toEqual([]);
    expect(fake.events()).toEqual([]);
    // Et un jean « body fit » passe.
    expect((await send({ itemId: JEANS })).statusCode).toBe(202);
  });

  it("image de la pièce introuvable : 422, rien de réservé", async () => {
    download.mockRejectedValue(new PublicImageError("Image injoignable"));
    const { fake } = await bench();
    const response = await send();
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("tryon_image_unreadable");
    expect(reserved(fake)).toEqual([]);
  });

  it("formule sans vidéo : 403 « pas compris » ; quota épuisé : 429 ; sans même recevoir la vidéo", async () => {
    const free = await bench({ formula: GRATUIT });
    const refused = await send();
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: "tryon_not_included", message: "Cet essai n'est pas compris dans votre formule." });
    // Refusé avant la réservation, donc avant de prendre une des deux places d'envoi.
    expect(reserved(free.fake)).toEqual([]);
    await app!.close();
    const { fake, provider } = await bench({ formula: { ...VIDEO, videos: 1 }, mock: { readyAfter: 0 } });
    const first = await started();
    expect((await state(first)).json()).toEqual({ status: "done" });
    const second = await send();
    expect(second.statusCode).toBe(429);
    expect(second.json().error).toBe("tryon_quota_exhausted");
    expect(provider.submitted).toHaveLength(1);
    expect(reserved(fake)).toHaveLength(1);
  });

  it("la limite commune à tous ne compte que les vidéos réservées, jamais les demandes refusées", async () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      // Des membres sans vidéo dans leur formule, bien plus que la limite commune.
      await bench({ formula: GRATUIT });
      const refused = new Set<number>();
      // Des comptes neufs : leur téléphone dit la France, seule ouverte à la vidéo (30 décembre 2026).
      for (let index = 0; index < RATE_LIMITS.tryonLiveGlobal.max + 5; index += 1) refused.add((await send({}, clip(), { "x-membre": randomUUID(), "x-app-region": "FR" })).statusCode);
      expect([...refused]).toEqual([403]);
      await app!.close();
      await bench();
      expect((await send()).statusCode).toBe(202);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("une vidéo à la fois par membre : 409 tant qu'elle se prépare ; prête sans avoir été lue, elle laisse la place", async () => {
    const { fake } = await bench({ mock: { readyAfter: 1 } });
    await started();
    expect((await send()).statusCode).toBe(409);
    // Deuxième lecture de son état : prête, donc terminée et décomptée ; la suivante part.
    expect((await send()).statusCode).toBe(202);
    expect(fake.events().map(({ status }) => status)).toEqual(["succeeded", "pending"]);
  });

  it("envoi en mémoire : un par membre, deux en tout, et la place est rendue", () => {
    const slots = new UploadSlots(2);
    const first = slots.take(USER);
    expect(slots.take(USER)).toBe("member");
    const second = slots.take(OTHER);
    expect(slots.take("c")).toBe("full");
    (first as () => void)();
    (second as () => void)();
    expect(slots.take("c")).toBeTypeOf("function");
  });

  it("deux envois en même temps du même membre : le second est refusé sans être lu", async () => {
    let finish!: (job: string) => void;
    const provider = new MockLiveProvider();
    provider.submitVideo = () => new Promise((resolve) => (finish = resolve));
    await bench({ provider });
    const first = send();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    expect((await send()).statusCode).toBe(409);
    finish("job-1");
    expect((await first).statusCode).toBe(202);
  });
});

describe("échec de l'envoi : jamais décompté", () => {
  const failing = async (failure: LiveProviderError) => {
    const { fake } = await bench({ mock: { submitFailure: failure } });
    const response = await send();
    return { fake, response, event: fake.events()[0]! };
  };

  it("refusé par le fournisseur : aucun coût ; il peut réessayer tout de suite", async () => {
    const { fake, response, event } = await failing(new LiveProviderError("rate_limited", 429));
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe("tryon_busy");
    expect(event).toMatchObject({ status: "failed", error_code: "rate_limited", cost_usd: 0, quota_source: null });
    expect((await send()).statusCode).toBe(503);
    expect(fake.events()).toHaveLength(2);
  });

  it("vidéo refusée : un message qui parle de vidéo", async () => {
    const { response } = await failing(new LiveProviderError("invalid_input", 422));
    expect(response.statusCode).toBe(422);
    expect(response.json().message).toContain("Votre vidéo");
  });

  it("réponse perdue en route : présumée facturée, dans la dépense seulement", async () => {
    const { fake, response, event } = await failing(new LiveProviderError("timeout", undefined, true));
    expect(response.statusCode).toBe(504);
    expect(event).toMatchObject({ status: "failed", error_code: "timeout", cost_usd: 0.32, quota_source: null });
    expect(fake.table("tryon_usage_months")[0]).toMatchObject({ live_cost_usd: 0.32, videos_succeeded: 0 });
    const status = (await app!.inject({ method: "GET", url: "/api/tryon/status" })).json();
    expect(status.video).toMatchObject({ limit: 30, remaining: 30 });
  });

  it("clé refusée : 503, et le journal le dit sans jamais la montrer", async () => {
    const { response } = await failing(new LiveProviderError("unauthorized", 401));
    expect(response.statusCode).toBe(503);
    expect(lines.join("\n")).toContain("clé du fournisseur refusée");
  });

  it("numéro impossible à ranger : échec, prix compté, jamais une vidéo perdue de vue", async () => {
    const { fake } = await bench({ db: { failWrite: (table, action, values) => (table === "tryon_events" && action === "update" && "provider_job" in (values as object) ? { message: "panne" } : null) } });
    expect((await send()).statusCode).toBe(500);
    expect(fake.events()[0]).toMatchObject({ status: "failed", error_code: "internal", cost_usd: 0.32 });
  });
});

describe("suivre et recevoir sa vidéo", () => {
  it("en cours, puis prête : décomptée une seule fois, au moment où elle est vue prête", async () => {
    const { fake } = await bench();
    const eventId = await started();
    expect((await state(eventId)).json()).toEqual({ status: "pending" });
    expect((await content(eventId)).statusCode).toBe(409);
    const ready = await state(eventId);
    expect(ready.json()).toEqual({ status: "done" });
    expect(ready.headers["cache-control"]).toBe("no-store");
    expect((await state(eventId)).json()).toEqual({ status: "done" });
    expect(fake.calls.filter(({ fn }) => fn === "tryon_finish")).toHaveLength(1);
    expect(fake.events()[0]).toMatchObject({ status: "succeeded", quota_source: "free", seconds: 8, cost_usd: 0.32 });
    expect((await app!.inject({ method: "GET", url: "/api/tryon/status" })).json().video).toMatchObject({ available: true, limit: 30, remaining: 29 });

    const film = await content(eventId);
    expect(film.statusCode).toBe(200);
    expect(film.headers).toMatchObject({ "content-type": "video/mp4", "cache-control": "no-store", "content-length": String(MOCK_VIDEO.length) });
    expect(film.rawPayload.equals(MOCK_VIDEO)).toBe(true);
  });

  it("vidéo perdue chez le fournisseur avant d'avoir été reçue : plus décomptée, et le membre le sait", async () => {
    const { fake, provider } = await bench({ mock: { readyAfter: 0 } });
    const eventId = await started();
    expect((await state(eventId)).json()).toEqual({ status: "done" });
    const videoContent = provider.videoContent.bind(provider);
    provider.videoContent = async () => Promise.reject(new LiveProviderError("not_found", 404));
    const lost = await content(eventId);
    expect(lost.statusCode).toBe(404);
    expect(lost.json()).toEqual({ error: "tryon_video_failed", message: "La vidéo n'a pas pu être créée. Cet essai n'est pas décompté." });
    expect((await app!.inject({ method: "GET", url: "/api/tryon/status" })).json().video.remaining).toBe(30);
    // Son prix, lui, reste dans la dépense.
    expect(fake.events()[0]).toMatchObject({ status: "succeeded", quota_source: null, cost_usd: 0.32 });

    // Une vidéo déjà reçue une fois reste décomptée, même effacée ensuite.
    provider.videoContent = videoContent;
    const second = await started();
    await state(second);
    expect((await content(second)).statusCode).toBe(200);
    provider.videoContent = async () => Promise.reject(new LiveProviderError("not_found", 404));
    expect((await content(second)).json().error).toBe("tryon_not_found");
    expect((await app!.inject({ method: "GET", url: "/api/tryon/status" })).json().video.remaining).toBe(29);
  });

  it("deux lectures au même instant : une seule fin, la même réponse", async () => {
    const { fake } = await bench({ mock: { readyAfter: 0 } });
    const eventId = await started();
    const answers = await Promise.all([state(eventId), state(eventId), state(eventId)]);
    expect(answers.map((answer) => answer.json())).toEqual(Array(3).fill({ status: "done" }));
    expect(fake.table("tryon_usage_months")[0]).toMatchObject({ videos_succeeded: 1, live_cost_usd: 0.32 });
  });

  it("à quelqu'un d'autre, inconnue ou mal écrite : la même réponse 404", async () => {
    await bench({ mock: { readyAfter: 0 } });
    const eventId = await started();
    for (const read of [state, content]) {
      for (const response of [await read(eventId, { "x-membre": OTHER }), await read("11000000-0000-4000-8000-0000000000ff"), await read("..")]) {
        expect(response.statusCode).toBe(404);
      }
      expect((await read(eventId, { "x-membre": OTHER })).json()).toEqual({ error: "tryon_not_found", message: "Essai introuvable." });
    }
  });

  it("échec chez le fournisseur : « failed » avec un message traduit, rien de décompté", async () => {
    const { fake } = await bench({ mock: { readyAfter: 0, jobFails: true } });
    const eventId = await started();
    expect((await state(eventId)).json()).toEqual({ status: "failed", error: "tryon_video_failed", message: "La vidéo n'a pas pu être créée. Cet essai n'est pas décompté." });
    expect((await state(eventId, { "accept-language": "en-GB" })).json().message).toBe("The video couldn't be created. This try-on doesn't count towards your limit.");
    expect(fake.events()[0]).toMatchObject({ status: "failed", error_code: "job_failed", quota_source: null, cost_usd: 0 });
    expect((await content(eventId)).statusCode).toBe(404);
  });

  it("fournisseur ou base muets : « en cours », rien n'est changé", async () => {
    const time = clock();
    const { fake } = await bench({ now: time.now, mock: { stateFailure: new LiveProviderError("unavailable", 502) } });
    const eventId = await started();
    time.advance(300);
    expect((await state(eventId)).json()).toEqual({ status: "pending" });
    expect(fake.events()[0]!.status).toBe("pending");
    // Une demi-heure plus tard, elle est perdue : échec, prix présumé facturé.
    time.advance(1800);
    expect((await state(eventId)).json().status).toBe("failed");
    expect(fake.events()[0]).toMatchObject({ error_code: "job_lost", cost_usd: 0.32, quota_source: null });
  });

  it("numéro inconnu du fournisseur : un instant de patience, puis échec", async () => {
    const time = clock();
    await bench({ now: time.now, mock: { stateFailure: new LiveProviderError("not_found", 404) } });
    const eventId = await started();
    expect((await state(eventId)).json()).toEqual({ status: "pending" });
    time.advance(90);
    expect((await state(eventId)).json().status).toBe("failed");
  });

  it("redémarrage du serveur : la vidéo se retrouve par la base, même drapeau éteint entre-temps", async () => {
    const provider = new MockLiveProvider();
    const { fake } = await bench({ provider });
    const eventId = await started();
    await app!.close();
    resetFormulasProbe();
    fake.table("feature_flags")[0]!.enabled = false;
    app = await tryonBench(fake, { provider, lines });
    expect((await send()).statusCode).toBe(503);
    expect((await state(eventId)).json()).toEqual({ status: "pending" });
    expect((await state(eventId)).json()).toEqual({ status: "done" });
    expect((await content(eventId)).statusCode).toBe(200);
  });

  it("envoi coupé par un redémarrage, sans numéro : fermé au bout de 5 minutes, le membre peut reprendre", async () => {
    const time = clock();
    const { fake } = await bench({ now: time.now });
    await started();
    fake.events()[0]!.provider_job = null;
    expect((await send()).statusCode).toBe(409);
    time.advance(301);
    expect((await send()).statusCode).toBe(202);
    expect(fake.events()[0]).toMatchObject({ status: "failed", error_code: "job_lost" });
  });

  it("app fermée avant la fin : le passage régulier termine la vidéo sans que personne ne la lise", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const time = clock();
      const { fake } = await bench({ now: time.now, mock: { readyAfter: 0 } });
      await started();
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(fake.events()[0]!.status).toBe("pending");
      time.advance(12 * 60);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await vi.waitFor(() => expect(fake.events()[0]!.status).toBe("succeeded"));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("budget du mois", () => {
  it("alertes à 80 % puis à 100 %, une seule fois chacune ; budget atteint : 503 pour tout le monde", async () => {
    // Des vidéos d'une seconde (0,04 $) sur 0,25 $ : seuil à la cinquième, budget à la sixième.
    const { fake } = await bench({ live: { state: "ready", config: { ...LIVE_CONFIG, monthlyBudgetUsd: 0.25 } }, mock: { readyAfter: 0 } });
    const alerts = () => fake.table("tryon_alerts").map(({ kind }) => kind);
    const seen: unknown[][] = [];
    for (let index = 0; index < 6; index += 1) {
      const { eventId } = (await send({}, clip({ seconds: 1 }))).json() as { eventId: string };
      expect((await state(eventId)).json()).toEqual({ status: "done" });
      seen.push(alerts());
    }
    expect(seen).toEqual([[], [], [], [], ["live_budget_80"], ["live_budget_80", "live_budget_100"]]);
    const refused = await send({}, clip({ seconds: 1 }));
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error).toBe("tryon_budget_reached");
    expect(alerts()).toHaveLength(2);
    for (const kind of ["live_budget_80", "live_budget_100"]) expect(lines.filter((line) => line.includes(kind))).toHaveLength(1);
  });

  it("budget trop petit dès la première demande : l'alerte part quand même", async () => {
    const { fake } = await bench({ live: { state: "ready", config: { ...LIVE_CONFIG, monthlyBudgetUsd: 0.1 } } });
    expect((await send()).statusCode).toBe(503);
    expect(fake.table("tryon_alerts")).toEqual([expect.objectContaining({ kind: "live_budget_100", period: "2026-12", details: { budget_usd: 0.1 } })]);
  });

  it("retenu par une vidéo prête que personne n'a lue : terminée d'abord, puis la réservation est redemandée", async () => {
    const { fake } = await bench({ live: { state: "ready", config: { ...LIVE_CONFIG, monthlyBudgetUsd: 0.6 } }, mock: { readyAfter: 0, jobFails: true } });
    await started();
    fake.table("tryon_profiles").push({ user_id: OTHER, ...BOTH_CONSENTS });
    fake.table("product_searches").push({ id: "5e000000-0000-4000-8000-000000000003", user_id: OTHER });
    expect((await send({ itemId: NOT_MINE }, clip(), { "x-membre": OTHER })).statusCode).toBe(202);
    expect(fake.events().map(({ status }) => status)).toEqual(["failed", "pending"]);
  });
});

describe("accès et interrupteurs", () => {
  it("consentement propre à Decart : celui de la photo ne suffit pas", async () => {
    const { fake } = await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: null, live_consent_accepted_at: null } });
    const response = await send();
    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("tryon_consent_required");
    expect(reserved(fake)).toEqual([]);
    await app!.close();
    // Ni celui du miroir : le texte n'est pas le même (30 décembre 2026).
    await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+live` } });
    expect((await send()).json().error).toBe("tryon_consent_required");
    await app!.close();
    await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+video` } });
    expect((await send()).statusCode).toBe(202);
  });

  // Adapté le 30 décembre 2026 (avocat) : la vidéo reste réservée aux majeurs, même si la photo ouvre un jour à 15 ans.
  it("mineur ou âge inconnu : 403, même si l'essayage photo est ouvert à 15 ans", async () => {
    await bench({ profile: { ...BOTH_CONSENTS, age_status: null, age_checked_at: null } });
    expect((await send()).json().error).toBe("tryon_age_required");
    await app!.close();
    await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: null, age_checked_at: null } });
    expect((await send()).json().error).toBe("tryon_age_required");
    await app!.close();
    const { fake } = await bench({ minimumAge: 15 });
    expect((await send()).statusCode).toBe(202);
    expect(reserved(fake)[0]!.args.p_require_adult).toBe(true);
  });

  const off: [string, BenchSetup & AppSetup][] = [
    ["interrupteurs coupés", { live: { state: "off" } }],
    ["réglages invalides", { live: { state: "invalid", problems: ["TRYON_LIVE_PROVIDER : fournisseur absent ou inconnu (mock ou decart)"] } }],
    ["vidéo coupée, direct allumé", { live: { state: "ready", config: { ...LIVE_CONFIG, video: false } } }],
    ["essayage coupé", { config: { state: "off" } }],
    ["drapeau de la base éteint", { flag: false }],
    ["base sans 0063", { rpc: { missing: true } }],
  ];
  for (const [label, setup] of off) {
    it(`éteint (${label}) : 503, rien n'est lu ni réservé`, async () => {
      const { fake, provider } = await bench(setup);
      if (label === "base sans 0063") {
        const original = fake.db.rpc;
        fake.db.rpc = async (fn, args) => (/v2|formulas|finish|live/.test(fn) ? { data: null, error: { code: "PGRST202", message: "absente" } } : original(fn, args));
        resetFormulasProbe();
      }
      const response = await send();
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ error: "feature_disabled", message: "L'essayage virtuel n'est pas disponible." });
      expect(provider.submitted).toEqual([]);
      expect(fake.events()).toEqual([]);
    });
  }

  it("réglages invalides : une seule ligne au journal, sans valeur", async () => {
    await bench({ live: { state: "invalid", problems: ["DECART_API_KEY : forme invalide"] } });
    expect(lines.filter((line) => line.includes("Essayage vidéo et direct éteints"))).toHaveLength(1);
  });

  it("le journal ne porte ni membre, ni pièce, ni numéro d'essai, ni adresse", async () => {
    const { fake } = await bench({ mock: { readyAfter: 0 } });
    const eventId = await started();
    await state(eventId);
    await content(eventId);
    const journal = lines.join("\n");
    for (const secret of [USER, DRESS, String(fake.events()[0]!.provider_job), "boutique.example", "Robe longue"]) expect(journal).not.toContain(secret);
  });
});
