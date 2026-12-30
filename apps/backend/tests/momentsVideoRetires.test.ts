import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// Décision du fondateur du 16 décembre 2026 (au soir) : « entourer va beaucoup plus vite » — l'analyse automatique
// d'une vidéo du téléphone (l'IA d'Anthropic qui trouve le moment de la pièce) est retirée de l'app. La route reste
// pour les apps déjà installées, derrière VIDEO_MOMENTS_ENABLED, COUPÉ par défaut. Ici, sans base ni réseau :
// l'interrupteur (seul « true » exact l'allume, jamais un arrêt du serveur), sa place hors des outils, sa
// documentation, et la VRAIE route coupée : l'état dit « enabled: false » et l'envoi est refusé avant toute lecture,
// tout compteur et tout appel à Anthropic. La précision par écrit avec l'IA (même service) n'en dépend pas.
vi.mock("dotenv/config", () => ({}));
vi.mock("../src/services/videoMoments.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/videoMoments.js")>();
  return { ...original, askVideoMoments: vi.fn() };
});
vi.mock("../src/lib/searchCapacity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCapacity.js")>();
  return { ...original, searchCapacityForVideoAi: vi.fn() };
});
vi.mock("../src/lib/aiQuota.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/aiQuota.js")>();
  return { ...original, aiQuotaFor: vi.fn() };
});

import { env } from "../src/env.js";
import videoMomentsRoutes from "../src/routes/videoMoments.js";
import { askVideoMoments } from "../src/services/videoMoments.js";
import { searchCapacityForVideoAi } from "../src/lib/searchCapacity.js";
import { aiQuotaFor } from "../src/lib/aiQuota.js";
import { EDITABLE_VARIABLES } from "../scripts/lib/render-guard.js";

const askMock = vi.mocked(askVideoMoments);
const capacityMock = vi.mocked(searchCapacityForVideoAi);
const aiQuotaMock = vi.mocked(aiQuotaFor);
const read = (path: string) => readFileSync(join(__dirname, path), "utf8");

describe("l'interrupteur VIDEO_MOMENTS_ENABLED", () => {
  const REQUIRED = { SUPABASE_URL: "https://exemple.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "faux", SERPAPI_KEY: "faux" };
  const SWITCHES = ["VIDEO_MOMENTS_ENABLED", "ANTHROPIC_API_KEY", "NAMED_PIECE_AI_ENABLED", "ANTHROPIC_PHOTO_ENABLED"] as const;
  const saved: Record<string, string | undefined> = {};
  let exit: MockInstance<typeof process.exit> | null = null;

  async function load(vars: Partial<Record<(typeof SWITCHES)[number], string>>) {
    for (const name of [...SWITCHES, ...Object.keys(REQUIRED)]) if (!(name in saved)) saved[name] = process.env[name];
    for (const name of SWITCHES) delete process.env[name];
    Object.assign(process.env, REQUIRED, vars);
    vi.resetModules();
    return import("../src/lib/aiSwitches.js");
  }

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    exit?.mockRestore();
    vi.resetModules();
  });

  it("COUPÉ par défaut, même avec la clé d'Anthropic ; « true » exact ET la clé : allumé ; toute autre valeur : coupé, sans arrêter le serveur", async () => {
    exit = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process.exit appelé");
    }) as never);
    expect((await load({ ANTHROPIC_API_KEY: "faux" })).videoMomentsEnabled()).toBe(false);
    expect((await load({ VIDEO_MOMENTS_ENABLED: "true", ANTHROPIC_API_KEY: "faux" })).videoMomentsEnabled()).toBe(true);
    expect((await load({ VIDEO_MOMENTS_ENABLED: "true" })).videoMomentsEnabled()).toBe(false);
    for (const value of ["false", "TRUE", "1", " true", "true ", "yes", ""]) {
      expect((await load({ VIDEO_MOMENTS_ENABLED: value, ANTHROPIC_API_KEY: "faux" })).videoMomentsEnabled(), JSON.stringify(value)).toBe(false);
    }
    expect(exit).not.toHaveBeenCalled();
  });

  it("la précision par écrit avec l'IA n'en dépend pas : ses deux interrupteurs et la clé suffisent, analyse des vidéos coupée", async () => {
    const withNamedPiece = await load({ NAMED_PIECE_AI_ENABLED: "true", ANTHROPIC_PHOTO_ENABLED: "true", ANTHROPIC_API_KEY: "faux" });
    expect(withNamedPiece.namedPieceAiEnabled()).toBe(true);
    expect(withNamedPiece.videoMomentsEnabled()).toBe(false);
    // Allumer l'analyse des vidéos ne touche pas non plus la précision par écrit.
    const videoOnly = await load({ VIDEO_MOMENTS_ENABLED: "true", ANTHROPIC_API_KEY: "faux" });
    expect(videoOnly.videoMomentsEnabled()).toBe(true);
    expect(videoOnly.namedPieceAiEnabled()).toBe(false);
    for (const file of ["../src/lib/namedPieceAi.ts", "../src/routes/searches.ts", "../src/routes/searchCapacity.ts"]) expect(read(file), file).not.toContain("videoMomentsEnabled");
  });

  it("même écriture que les autres interrupteurs ; hors de la liste des variables modifiables par les outils ; expliqué dans .env.example et SETUP.md", async () => {
    const envSource = read("../src/env.ts");
    const start = envSource.indexOf("  VIDEO_MOMENTS_ENABLED: z");
    expect(start).toBeGreaterThan(0);
    expect(envSource.slice(start, start + 140)).toContain('.transform((value) => value === "true")');
    for (const service of Object.values(EDITABLE_VARIABLES)) expect(Object.keys(service)).not.toContain("VIDEO_MOMENTS_ENABLED");
    const { assertEditableVariable } = await import("../scripts/lib/render-guard.js");
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "VIDEO_MOMENTS_ENABLED", value)).toThrow(/refusée/);
    }
    expect(read("../.env.example")).toContain("# VIDEO_MOMENTS_ENABLED=false");
    expect(read("../../../SETUP.md")).toMatch(/\| `VIDEO_MOMENTS_ENABLED` \| non \(`false`\) \|/);
    // Lu seulement par lib/aiSwitches.ts.
    expect(read("../src/routes/videoMoments.ts")).not.toContain("env.VIDEO_MOMENTS_ENABLED");
  });
});

describe("la vraie route, interrupteur coupé (sans base)", () => {
  let app: FastifyInstance;
  const savedKey = env.ANTHROPIC_API_KEY;
  const savedSwitch = env.VIDEO_MOMENTS_ENABLED;

  /** Une vraie demande d'une app déjà installée : trois images et quelques mots. */
  function send() {
    const boundary = "limiteDeTest";
    const parts: Buffer[] = [Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="query"\r\n\r\nveste en daim marron\r\n`)];
    for (const index of [0, 1, 2]) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="frame"; filename="image-${index}.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), Buffer.alloc(64, index), Buffer.from("\r\n"));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`));
    return app.inject({ method: "POST", url: "/api/video-moments", payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } });
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    env.ANTHROPIC_API_KEY = "faux-anthropic";
    env.VIDEO_MOMENTS_ENABLED = false;
    app = Fastify({ logger: false });
    await app.register(multipart);
    app.decorateRequest("user", null);
    app.decorate("requireActiveAccount", async () => {});
    app.decorate("requireAuth", async (request: FastifyRequest) => {
      request.user = { id: "11111111-1111-4111-8111-111111111111", email: null };
    });
    await app.register(videoMomentsRoutes);
    await app.ready();
  });

  afterEach(async () => {
    env.ANTHROPIC_API_KEY = savedKey;
    env.VIDEO_MOMENTS_ENABLED = savedSwitch;
    await app.close();
  });

  it("coupé (par défaut), clé présente : l'état dit « enabled: false » — les apps installées n'envoient alors aucune image", async () => {
    const response = await app.inject({ method: "GET", url: "/api/video-moments/status" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ enabled: false });
  });

  it("coupé : l'envoi est refusé (503 « video_ai_disabled », la réponse que les apps installées savent lire), rien n'est lu, compté ni envoyé à Anthropic", async () => {
    const response = await send();
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe("video_ai_disabled");
    expect(askMock).not.toHaveBeenCalled();
    expect(aiQuotaMock).not.toHaveBeenCalled();
    expect(capacityMock).not.toHaveBeenCalled();
  });

  it("allumé à la main (« true ») avec la clé : la route d'avant, à l'identique ; allumé sans la clé : toujours coupée", async () => {
    env.VIDEO_MOMENTS_ENABLED = true;
    expect((await app.inject({ method: "GET", url: "/api/video-moments/status" })).json()).toEqual({ enabled: true });
    env.ANTHROPIC_API_KEY = undefined;
    expect((await app.inject({ method: "GET", url: "/api/video-moments/status" })).json()).toEqual({ enabled: false });
    expect((await send()).json().error).toBe("video_ai_disabled");
    expect(askMock).not.toHaveBeenCalled();
  });
});
