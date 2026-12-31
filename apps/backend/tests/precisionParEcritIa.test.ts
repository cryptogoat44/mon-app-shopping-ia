import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import {
  ACCEPTED_CONSENT_VERSIONS,
  CONSENT_VERSIONS,
  LEGACY_RECORDABLE_CONSENT_VERSIONS,
  NAMED_PIECE_AI,
  NAMED_PIECE_CONSENT_VERSION,
  NAMED_PIECE_CONSENT_VERSIONS,
  VIDEO_LINK_CONSENT_VERSIONS,
  parseSearchCapacity,
  type CropRect,
} from "@monapp/shared-types";
import { composeCrop, zoneForNamedPiece, type NamedPieceDeps } from "../src/lib/namedPieceAi.js";
import { parseMomentsResponse, buildMomentsRequest, VIDEO_AI_SETTINGS, type FrameForAi, type VideoMomentsResult } from "../src/services/videoMoments.js";
import { prepareImageForAnalysis } from "../src/lib/imageProcessing.js";
import { optimizePhotoWithSize } from "../src/lib/photos.js";
import { hasCurrentConsent } from "../src/lib/consents.js";
import { aiQuota, type AiQuotaRpc } from "../src/lib/aiQuota.js";
import { EDITABLE_VARIABLES } from "../scripts/lib/render-guard.js";

// Retours du build 4, lot 7B : la précision par écrit avec l'IA. Aucun appel
// réel : le fournisseur d'IA est un faux, qui ÉCHOUE s'il est appelé quand il
// ne doit pas l'être. Le cas du fondateur est rejoué sur une vraie image
// (sharp) : capture 1260 × 2736, personne entière entourée, « pantalon rose ».

const src = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

const noCall = () => {
  throw new Error("appel interdit");
};

function deps(overrides: Partial<NamedPieceDeps> = {}): NamedPieceDeps {
  return {
    enabled: () => true,
    hasConsent: async () => true,
    reserve: async () => true,
    zoneImage: async () => ({ data: Buffer.alloc(4), width: 200, height: 500 }),
    ask: async () => ({ moments: [{ frame: 0, box: { x: 0.1, y: 0.5, width: 0.8, height: 0.45 } }], candidates: [], usage: { inputTokens: 0, outputTokens: 0 } }),
    ...overrides,
  };
}

const ZONE: CropRect = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
const ASKED = { zone: ZONE, words: "pantalon rose", requested: true };

describe("les garde-fous, dans l'ordre : la zone du membre dès qu'un manque", () => {
  it("refusé : interrupteurs éteints → la zone du membre, et rien d'autre n'est consulté (ni accord, ni plafond, ni IA)", async () => {
    const outcome = await zoneForNamedPiece(ASKED, deps({ enabled: () => false, hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }));
    expect(outcome).toEqual({ crop: ZONE, byAi: false, skip: "off" });
  });

  it("refusé : l'app ne l'a pas demandé (build 4, « Entourer une autre pièce », lien analysé) — même avec « pantalon rose »", async () => {
    const outcome = await zoneForNamedPiece({ ...ASKED, requested: false }, deps({ hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }));
    expect(outcome).toEqual({ crop: ZONE, byAi: false, skip: "not_requested" });
  });

  it("refusé : « rose » seul, une marque faite de mots de pièce (build 11 : une marque inconnue part à l'IA, voir plus bas), des espaces, rien → aucun appel ; permis : « pantalon rose »", async () => {
    for (const words of ["rose", "Jean Paul Gaultier", "   ", "", null]) {
      const outcome = await zoneForNamedPiece({ ...ASKED, words }, deps({ hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }));
      expect(outcome).toEqual({ crop: ZONE, byAi: false, skip: "no_piece_word" });
    }
    expect((await zoneForNamedPiece(ASKED, deps())).byAi).toBe(true);
  });

  // Build 11 (décision du fondateur du 15 décembre 2026, « talons ») : un mot inconnu du vocabulaire ne coupe plus l'IA.
  it("build 11 — permis : « talons » (ajouté au vocabulaire), un nom de modèle ou un mot inconnu, une tournure libre → l'IA, avec les mots tels quels", async () => {
    for (const words of ["talons", "les talons noirs", "Birkin", "kitten", "celles de gauche"]) {
      const seen: string[] = [];
      const outcome = await zoneForNamedPiece({ ...ASKED, words }, deps({ ask: async (_frame, given) => (seen.push(given), { moments: [{ frame: 0, box: { x: 0.1, y: 0.5, width: 0.8, height: 0.45 } }], candidates: [], usage: { inputTokens: 0, outputTokens: 0 } }) }));
      expect(outcome.byAi, words).toBe(true);
      expect(seen).toEqual([words]);
    }
  });

  it("build 11 — refusé : seulement des mots qui précisent (couleur, nuance, matière, motif, taille, pour qui, coupe) → aucun appel, comme avant", async () => {
    for (const words of ["noir", "noir et blanc", "rose poudré", "en cuir verni", "rayé", "taille 38", "XL femme", "oversize", "la"]) {
      const outcome = await zoneForNamedPiece({ ...ASKED, words }, deps({ hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }));
      expect(outcome, words).toEqual({ crop: ZONE, byAi: false, skip: "no_piece_word" });
    }
  });

  it("build 11 — un mot inconnu garde TOUS les autres garde-fous : demande de l'app, interrupteurs, accord, plafond, délai", async () => {
    const unknown = { ...ASKED, words: "Birkin" };
    expect(await zoneForNamedPiece({ ...unknown, requested: false }, deps({ hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }))).toEqual({ crop: ZONE, byAi: false, skip: "not_requested" });
    expect(await zoneForNamedPiece(unknown, deps({ enabled: () => false, hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }))).toEqual({ crop: ZONE, byAi: false, skip: "off" });
    expect(await zoneForNamedPiece(unknown, deps({ hasConsent: async () => false, reserve: noCall, zoneImage: noCall, ask: noCall }))).toEqual({ crop: ZONE, byAi: false, skip: "no_consent" });
    expect(await zoneForNamedPiece(unknown, deps({ reserve: async () => false, zoneImage: noCall, ask: noCall }))).toEqual({ crop: ZONE, byAi: false, skip: "quota" });
    expect(await zoneForNamedPiece(unknown, deps({ ask: () => new Promise<never>(() => undefined) }), 60)).toEqual({ crop: ZONE, byAi: false, skip: "timeout" });
    const empty: VideoMomentsResult = { moments: [], candidates: [], usage: { inputTokens: 0, outputTokens: 0 } };
    expect(await zoneForNamedPiece(unknown, deps({ ask: async () => empty }))).toEqual({ crop: ZONE, byAi: false, skip: "not_found" });
  });

  it("refusé : sans l'accord sur le nouveau texte → ni plafond, ni IA", async () => {
    const outcome = await zoneForNamedPiece(ASKED, deps({ hasConsent: async () => false, reserve: noCall, zoneImage: noCall, ask: noCall }));
    expect(outcome).toEqual({ crop: ZONE, byAi: false, skip: "no_consent" });
  });

  it("refusé : plafond atteint → la zone du membre, en silence, sans IA", async () => {
    const outcome = await zoneForNamedPiece(ASKED, deps({ reserve: async () => false, zoneImage: noCall, ask: noCall }));
    expect(outcome).toEqual({ crop: ZONE, byAi: false, skip: "quota" });
  });

  it("panne, refus de l'IA, lecture de l'accord impossible : la zone du membre, jamais une erreur", async () => {
    expect(await zoneForNamedPiece(ASKED, deps({ ask: async () => Promise.reject(new Error("panne")) }))).toEqual({ crop: ZONE, byAi: false, skip: "failed" });
    expect(await zoneForNamedPiece(ASKED, deps({ hasConsent: async () => Promise.reject(new Error("base")) }))).toEqual({ crop: ZONE, byAi: false, skip: "failed" });
  });

  it("IA peu sûre ou sans réponse : la zone du membre", async () => {
    const empty: VideoMomentsResult = { moments: [], candidates: [], usage: { inputTokens: 0, outputTokens: 0 } };
    expect(await zoneForNamedPiece(ASKED, deps({ ask: async () => empty }))).toEqual({ crop: ZONE, byAi: false, skip: "not_found" });
  });

  it("délai : refusé, une recherche qui attendrait l'IA au-delà du délai ; permis, la zone du membre aussitôt le délai passé", async () => {
    const started = Date.now();
    const outcome = await zoneForNamedPiece(ASKED, deps({ ask: () => new Promise<never>(() => undefined) }), 60);
    expect(outcome).toEqual({ crop: ZONE, byAi: false, skip: "timeout" });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(NAMED_PIECE_AI.timeoutMs).toBe(8_000);
  });

  it("l'appel reçoit le temps qui reste, jamais plus que le délai", async () => {
    let given = 0;
    await zoneForNamedPiece(ASKED, deps({ ask: async (_frame, _words, left) => ((given = left), { moments: [], candidates: [], usage: { inputTokens: 0, outputTokens: 0 } }) }));
    expect(given).toBeGreaterThan(0);
    expect(given).toBeLessThanOrEqual(NAMED_PIECE_AI.timeoutMs);
  });
});

describe("composeCrop : le cadre de l'IA reste dans la zone du membre", () => {
  it("cadre de la zone → proportions de l'image entière, borné à la zone", () => {
    expect(composeCrop(ZONE, { x: 0.25, y: 0.5, width: 0.5, height: 0.5 })).toEqual({ x: 0.4, y: 0.5, width: 0.2, height: 0.2 });
    const outside = composeCrop(ZONE, { x: -0.5, y: 0.6, width: 2, height: 0.6 })!;
    expect(outside.x).toBeGreaterThanOrEqual(ZONE.x);
    expect(outside.x + outside.width).toBeLessThanOrEqual(ZONE.x + ZONE.width + 1e-9);
    expect(outside.y + outside.height).toBeLessThanOrEqual(ZONE.y + ZONE.height + 1e-9);
  });

  it("refusé : un côté de moins de 5 % de l'image (la recherche le refuserait) → null, la zone du membre est gardée", () => {
    expect(composeCrop({ x: 0, y: 0, width: 0.06, height: 0.5 }, { x: 0, y: 0, width: 0.5, height: 0.5 })).toBeNull();
  });
});

// ---- Le cas du fondateur, rejoué ----

const W = 1260;
const H = 2736;
const PINK = { r: 236, g: 120, b: 170 };
const BLACK = { r: 15, g: 15, b: 15 };

/** Une capture plein écran : fond clair, une personne debout — tête, blouson noir, pantalon rose. */
async function founderScreenshot(): Promise<Buffer> {
  const block = (width: number, height: number, colour: { r: number; g: number; b: number }) =>
    sharp({ create: { width, height, channels: 3, background: colour } }).png().toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: 240, g: 238, b: 232 } } })
    .composite([
      { input: await block(90, 90, { r: 200, g: 160, b: 130 }), left: 575, top: 1000 }, // tête
      { input: await block(294, 270, BLACK), left: 472, top: 1090 }, // blouson
      { input: await block(260, 420, PINK), left: 489, top: 1360 }, // pantalon
    ])
    .png()
    .toBuffer();
}

/** Toute la personne entourée : ≈ 25 % de la largeur, 29 % de la hauteur. */
const PERSON: CropRect = { x: 460 / W, y: 990 / H, width: 320 / W, height: 800 / H };

async function share(image: Buffer, colour: { r: number; g: number; b: number }): Promise<number> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  let hits = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (Math.abs(data[i]! - colour.r) < 40 && Math.abs(data[i + 1]! - colour.g) < 40 && Math.abs(data[i + 2]! - colour.b) < 40) hits += 1;
  }
  return hits / (info.width * info.height);
}

/** Le faux fournisseur : une vraie réponse de l'API, lue par le vrai parseMomentsResponse — le cadre du pantalon
 * dans l'image reçue (en pixels), menton situé. Il note ce qu'il a reçu. */
function fakeAnthropic(seen: { frame?: FrameForAi; words?: string }) {
  return async (frame: FrameForAi, words: string): Promise<VideoMomentsResult> => {
    seen.frame = frame;
    seen.words = words;
    const sx = frame.width / 320;
    const sy = frame.height / 800;
    const moment = { image: 1, x1: 29 * sx, y1: 370 * sy, x2: 289 * sx, y2: 790 * sy, confidence: 0.92, face_bottom: 100 * sy };
    const api = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ moments: [moment] }) }], usage: { input_tokens: 800, output_tokens: 70 } };
    return parseMomentsResponse(api, [frame]);
  };
}

describe("le cas du fondateur rejoué : capture 1260 × 2736, toute la personne entourée, « pantalon rose »", () => {
  it("allumé et accepté : l'IA reçoit la zone entourée réduite, et la recherche visuelle reçoit la zone RESSERRÉE sur le pantalon", async () => {
    const file = await founderScreenshot();
    const seen: { frame?: FrameForAi; words?: string } = {};
    const zoneImage = async (zone: CropRect | null) => optimizePhotoWithSize(await prepareImageForAnalysis(file, zone), NAMED_PIECE_AI.imageEdge);
    const outcome = await zoneForNamedPiece({ zone: PERSON, words: "pantalon rose", requested: true }, deps({ zoneImage, ask: fakeAnthropic(seen) }));

    // Ce qui part à l'IA : la zone entourée seule, réduite (512 px de grand côté), et les mots.
    expect(seen.words).toBe("pantalon rose");
    expect(Math.max(seen.frame!.width, seen.frame!.height)).toBe(512);
    expect(seen.frame!.width / seen.frame!.height).toBeCloseTo(320 / 800, 1);

    expect(outcome.byAi).toBe(true);
    const tightened = outcome.crop!;
    // Dans la zone du membre, plus petite qu'elle, et sous le visage.
    expect(tightened.x).toBeGreaterThanOrEqual(PERSON.x);
    expect(tightened.y).toBeGreaterThan(PERSON.y + 0.03);
    expect(tightened.x + tightened.width).toBeLessThanOrEqual(PERSON.x + PERSON.width + 1e-4);
    expect(tightened.y + tightened.height).toBeLessThanOrEqual(PERSON.y + PERSON.height + 1e-4);
    expect(tightened.height).toBeLessThan(PERSON.height * 0.7);

    // L'image que reçoit la recherche visuelle (même préparation que le lancement) : le pantalon, presque plus de blouson.
    const searched = await prepareImageForAnalysis(file, tightened);
    expect(await share(searched, PINK)).toBeGreaterThan(0.6);
    // La marge de 8 % autour du cadre garde un liseré du blouson, rien de plus.
    expect(await share(searched, BLACK)).toBeLessThan(0.15);
  });

  it("éteint : la zone d'origine (toute la personne, blouson compris), couche 1, et l'IA jamais appelée", async () => {
    const file = await founderScreenshot();
    const outcome = await zoneForNamedPiece({ zone: PERSON, words: "pantalon rose", requested: true }, deps({ enabled: () => false, hasConsent: noCall, reserve: noCall, zoneImage: noCall, ask: noCall }));
    expect(outcome).toEqual({ crop: PERSON, byAi: false, skip: "off" });
    const searched = await prepareImageForAnalysis(file, outcome.crop);
    expect(await share(searched, BLACK)).toBeGreaterThan(0.25);
  });
});

describe("l'accord : seulement le NOUVEAU texte", () => {
  function fakeFastify(version: string | null, granted = true): FastifyInstance {
    const row = version === null ? null : { granted_at: granted ? "2026-12-01T10:00:00Z" : null, document_version: version };
    const chain = { select: () => chain, eq: () => chain, in: () => chain, not: () => chain, order: () => chain, limit: () => chain, maybeSingle: async () => ({ data: row, error: null }) };
    return { supabaseAdmin: { from: () => chain } } as unknown as FastifyInstance;
  }

  it("refusé : un accord donné pour l'analyse des vidéos (ancien ou en vigueur), un refus, aucun choix ; permis : le nouveau texte", async () => {
    const check = (fastify: FastifyInstance) => hasCurrentConsent(fastify, "u", "analyse_video_ia", NAMED_PIECE_CONSENT_VERSIONS);
    expect(await check(fakeFastify("analyse-video-ia-2026-11-15"))).toBe(false);
    expect(await check(fakeFastify("analyse-video-ia-2026-10-06"))).toBe(false);
    expect(await check(fakeFastify(NAMED_PIECE_CONSENT_VERSION, false))).toBe(false);
    expect(await check(fakeFastify(null))).toBe(false);
    expect(await check(fakeFastify(NAMED_PIECE_CONSENT_VERSION))).toBe(true);
  });

  it("la nouvelle version s'enregistre (POST /api/consents), mais ne vaut ni pour les vidéos ni pour les liens ; la version des vidéos ne change pas", () => {
    expect(LEGACY_RECORDABLE_CONSENT_VERSIONS.analyse_video_ia).toContain(NAMED_PIECE_CONSENT_VERSION);
    expect(ACCEPTED_CONSENT_VERSIONS.analyse_video_ia).not.toContain(NAMED_PIECE_CONSENT_VERSION);
    expect(VIDEO_LINK_CONSENT_VERSIONS).not.toContain(NAMED_PIECE_CONSENT_VERSION);
    expect(CONSENT_VERSIONS.analyse_video_ia).toBe("analyse-video-ia-2026-11-15");
  });
});

describe("plafonds à part : 10 par membre, 300 en tout, par jour", () => {
  it("refusé à la 11ᵉ du jour pour un membre (un autre membre passe) ; jamais la base (sorte inconnue de 0029)", async () => {
    const db: AiQuotaRpc = { rpc: noCall };
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      const user = `membre-${Date.now()}`;
      for (let i = 0; i < 10; i += 1) expect(await aiQuota(db, log, { kind: "named_piece", userId: user, reserve: true })).toEqual({ allowed: true });
      expect(await aiQuota(db, log, { kind: "named_piece", userId: user, reserve: true })).toEqual({ allowed: false, refusedBy: "user" });
      expect(await aiQuota(db, log, { kind: "named_piece", userId: `${user}-autre`, reserve: true })).toEqual({ allowed: true });
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});

describe("le serveur, lu dans le source", () => {
  const searches = src("src/routes/searches.ts");

  it("la zone resserrée est décidée APRÈS le verrou (un seul appel par lancement), et c'est elle que reçoit la recherche visuelle", () => {
    const run = searches.slice(searches.indexOf('"/api/searches/:id/run"'));
    expect(run.indexOf("prepareRunImage(form)")).toBeGreaterThan(0);
    expect(run.indexOf("prepareRunImage(form)")).toBeLessThan(run.indexOf("lockForRun("));
    expect(run.indexOf("lockForRun(")).toBeLessThan(run.indexOf("zoneForRun("));
    expect(run.indexOf("zoneForRun(")).toBeLessThan(run.indexOf("imageForRun(zoned"));
    expect(run).toContain("input: prepared.form.input");
    // Le même chemin rejoué sur la vraie route : precisionParEcritIaRoute.test.ts.
  });

  it("résultat rouvert depuis l'historique : l'IA n'est rappelée qu'au lancement, ou juste avant, pour montrer la pièce", () => {
    // 30 décembre 2026 : POST /api/searches/named-piece la montre avant la recherche, qui ne rappelle alors pas l'IA.
    expect(searches.match(/zoneForRun\(fastify, request/g)).toHaveLength(2);
    expect(searches.match(/locateNamedPiece\(fastify, request/g)).toHaveLength(1);
    expect(searches).toContain("if (form.pieceShown) return { form, cropByAi: form.input.crop ?? null };");
    expect(searches.match(/zoneForNamedPiece\(/g)).toHaveLength(1);
  });

  it("rien n'est gardé : ni les mots, ni le cadre, ni l'image dans les journaux ; cropByAi n'est jamais écrit en base", () => {
    const helper = searches.slice(searches.indexOf("async function zoneForRun"), searches.indexOf("function aiCropReply"));
    for (const line of helper.split("\n").filter((l) => l.includes("log."))) {
      expect(line).toMatch(/\{ namedPiece: (named\.skip|"tightened") \}/);
    }
    expect(searches).not.toMatch(/crop_by_ai/);
    expect(src("src/lib/namedPieceAi.ts")).not.toMatch(/log\.|console\./);
  });

  it("la capacité annonce namedPieceAi seulement interrupteurs allumés ; l'app le lit seulement en vrai true", () => {
    expect(src("src/routes/searchCapacity.ts")).toContain("namedPieceAiEnabled() ? { ...withWords, namedPieceAi: true } : withWords");
    const base = { user: { used: 0, limit: 10, remaining: 10, resetsAt: "2026-12-02T00:00:00Z" }, service: { status: "open" }, remainingToday: 10 };
    expect(parseSearchCapacity({ ...base, namedPieceAi: true })?.namedPieceAi).toBe(true);
    expect(parseSearchCapacity({ ...base, namedPieceAi: "true" })?.namedPieceAi).toBeUndefined();
  });

  it("interrupteur hors de la liste des réglages modifiables par les scripts", () => {
    for (const service of Object.values(EDITABLE_VARIABLES)) expect(Object.keys(service)).not.toContain("NAMED_PIECE_AI_ENABLED");
    expect(src(".env.example")).toContain("# NAMED_PIECE_AI_ENABLED=false");
  });
});

describe("videoMoments : l'analyse des vidéos inchangée", () => {
  it("la consigne des vidéos reste celle d'avant ; la variante « une image » ne change que sa première ligne", () => {
    const frame: FrameForAi = { data: Buffer.alloc(1), width: 10, height: 10 };
    const video = buildMomentsRequest([frame], "pantalon rose", VIDEO_AI_SETTINGS);
    const single = buildMomentsRequest([frame], "pantalon rose", { ...VIDEO_AI_SETTINGS, singleImage: true });
    expect(video.system.split("\n")[0]).toContain("frames taken from a user's video");
    expect(single.system.split("\n")[0]).toContain("the area a user circled");
    expect(single.system.split("\n").slice(1)).toEqual(video.system.split("\n").slice(1));
    expect(single.model).toBe(video.model);
    expect(src("src/services/videoMoments.ts")).toContain("timeoutMs: number = REQUEST_TIMEOUT_MS");
  });
});
