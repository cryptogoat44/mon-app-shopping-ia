import { afterEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { isProductionServer } from "../src/lib/tryon/config.js";
import { LiveProviderError, type VideoJobInput } from "../src/lib/tryon/live.js";
import { logLiveConfigState, readLiveConfig, type LiveConfig, type LiveEnvSource } from "../src/lib/tryon/liveConfig.js";
import { DecartProvider } from "../src/lib/tryon/providers/decart.js";
import { createLiveProvider } from "../src/lib/tryon/providers/live.js";
import { openPublicUrl } from "../src/lib/publicImage.js";
import { isPaidHost } from "./setup/noPaidCalls.js";

// Essayage vidéo et direct : les réglages (lib/tryon/liveConfig.ts) et le
// fournisseur Decart, toujours remplacé par un faux `fetch` (aucun appel réel :
// tests/setup/noPaidCalls.ts refuse decart.ai). Les réponses imitent celles
// que lisent ses SDK officiels. Clé factice.

vi.mock("../src/lib/publicImage.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/publicImage.js")>();
  return { ...original, openPublicUrl: vi.fn() };
});
const openElsewhere = vi.mocked(openPublicUrl);

const KEY = "dct_cle-factice-0123456789";
const BASE = "https://api.decart.ai";
const SECRET = "https://secret.example/clip-de-camille.mp4";

afterEach(() => {
  vi.unstubAllGlobals();
  openElsewhere.mockReset();
});

// ---- Réglages ----

function source(vars: Partial<LiveEnvSource> = {}): LiveEnvSource {
  return {
    TRYON_VIDEO_ENABLED: true,
    TRYON_LIVE_ENABLED: true,
    DECART_API_KEY: undefined,
    TRYON_LIVE_PROVIDER: "mock",
    TRYON_LIVE_MONTHLY_BUDGET_USD: undefined,
    TRYON_VIDEO_PRICE_PER_SECOND_USD: undefined,
    TRYON_LIVE_PRICE_PER_SECOND_USD: undefined,
    TRYON_LIVE_SESSION_MAX_SECONDS: undefined,
    ...vars,
  };
}
const configOf = (vars: Partial<LiveEnvSource>, production = false): LiveConfig => {
  const state = readLiveConfig(source(vars), production);
  if (state.state !== "ready") throw new Error(JSON.stringify(state));
  return state.config;
};
const problemsOf = (vars: Partial<LiveEnvSource>, production = false) => {
  const state = readLiveConfig(source(vars), production);
  return state.state === "invalid" ? state.problems : [];
};

describe("réglages : éteint par défaut, éteint au moindre doute", () => {
  it("les deux interrupteurs coupés : éteint, et la clé de Decart n'est même pas lue", () => {
    const read = vi.fn(() => KEY);
    const off = source({ TRYON_VIDEO_ENABLED: false, TRYON_LIVE_ENABLED: false, TRYON_LIVE_PROVIDER: "decart" });
    Object.defineProperty(off, "DECART_API_KEY", { get: read, enumerable: true });
    expect(readLiveConfig(off, true)).toEqual({ state: "off" });
    expect(read).not.toHaveBeenCalled();
  });

  it("valeurs par défaut de la mission ; l'un des deux peut être allumé sans l'autre", () => {
    expect(configOf({ TRYON_LIVE_PROVIDER: "decart", DECART_API_KEY: KEY, TRYON_LIVE_ENABLED: false }, true)).toEqual({
      provider: "decart",
      apiKey: KEY,
      video: true,
      live: false,
      monthlyBudgetUsd: 100,
      videoPricePerSecondUsd: 0.04,
      livePricePerSecondUsd: 0.02,
      sessionMaxSeconds: 180,
    });
    expect(configOf({ TRYON_LIVE_SESSION_MAX_SECONDS: "1800", TRYON_LIVE_MONTHLY_BUDGET_USD: "42.5" })).toMatchObject({ sessionMaxSeconds: 1800, monthlyBudgetUsd: 42.5 });
  });

  it("fournisseur absent, inconnu, ou faux en production ; clé absente ou mal formée ; nombres hors bornes : invalide", () => {
    expect(problemsOf({ TRYON_LIVE_PROVIDER: undefined })).toEqual([expect.stringContaining("TRYON_LIVE_PROVIDER")]);
    expect(problemsOf({ TRYON_LIVE_PROVIDER: "autre" })).toHaveLength(1);
    expect(problemsOf({}, true)).toEqual([expect.stringContaining("refusé en production")]);
    expect(problemsOf({ TRYON_LIVE_PROVIDER: "decart" })).toEqual([expect.stringContaining("DECART_API_KEY : absente")]);
    expect(problemsOf({ TRYON_LIVE_PROVIDER: "decart", DECART_API_KEY: "clé avec espaces" })).toEqual(["DECART_API_KEY : forme invalide"]);
    for (const value of ["29", "1801", "90.5", "trois minutes", "-60"]) expect(problemsOf({ TRYON_LIVE_SESSION_MAX_SECONDS: value }), value).toHaveLength(1);
    for (const value of ["0", "1e9", "gratuit"]) expect(problemsOf({ TRYON_VIDEO_PRICE_PER_SECOND_USD: value }), value).toHaveLength(1);
  });

  it("au journal : les variables à corriger, jamais leur valeur, rien si éteint ou prêt", () => {
    const warn = vi.fn();
    logLiveConfigState(readLiveConfig(source({ TRYON_LIVE_PROVIDER: "decart", DECART_API_KEY: "secret invalide" }), true), { warn });
    logLiveConfigState({ state: "off" }, { warn });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret invalide");
    expect(isProductionServer("production", undefined)).toBe(true);
  });
});

// ---- Decart ----

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Un faux Decart : chaque appel est noté, `answer` donne la réponse (ou l'erreur levée). */
function decart(answer: (call: Call) => Response | Error) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const call: Call = { method: init?.method ?? "GET", url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body };
      calls.push(call);
      const result = answer(call);
      if (result instanceof Error) throw result;
      return result;
    })
  );
  return { calls, provider: new DecartProvider({ apiKey: KEY }) };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const networkError = (code: string) => Object.assign(new TypeError(`fetch failed ${SECRET}`), { cause: Object.assign(new Error(code), { code }) });
const timeoutError = () => Object.assign(new Error("aborted"), { name: "TimeoutError" });
const failure = async (run: Promise<unknown>): Promise<LiveProviderError> => {
  const error = await run.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(LiveProviderError);
  return error as LiveProviderError;
};
const input = (over: Partial<VideoJobInput> = {}): VideoJobInput => ({ clip: Buffer.from("clip"), clipType: "video/quicktime", garment: Buffer.from("piece"), prompt: "Substitute…", timeLeftMs: 5000, ...over });

describe("Decart : vidéo", () => {
  it("le garde-fou des tests refuse tout appel réel à Decart", () => {
    expect(isPaidHost("api.decart.ai")).toBe(true);
    expect(isPaidHost("api3.decart.ai")).toBe(true);
  });

  it("l'envoi : adresse, clé dans l'en-tête, champs du formulaire", async () => {
    const { calls, provider } = decart(() => json(200, { job_id: "job_42", status: "pending" }));
    expect(await provider.submitVideo(input())).toBe("job_42");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", url: `${BASE}/v1/jobs/lucy-vton-3.6`, headers: { "x-api-key": KEY } });
    const form = calls[0]!.body as FormData;
    expect([...form.keys()].sort()).toEqual(["data", "enhance_prompt", "prompt", "reference_image", "resolution"]);
    expect(form.get("resolution")).toBe("720p");
    const clip = form.get("data") as File;
    expect([clip.name, clip.type, await clip.text()]).toEqual(["video.mov", "video/quicktime", "clip"]);
    const piece = form.get("reference_image") as File;
    expect([piece.type, await piece.text()]).toEqual(["image/jpeg", "piece"]);
  });

  it("jamais envoyé deux fois ; facturé présumé seulement quand Decart a pu le recevoir", async () => {
    const cases: [string, Response | Error, string, boolean][] = [
      ["clé refusée", json(401, {}), "unauthorized", false],
      ["plus de crédits", json(402, {}), "out_of_credits", false],
      ["vidéo refusée", json(422, { detail: SECRET }), "invalid_input", false],
      ["trop de demandes", json(429, {}), "rate_limited", false],
      ["erreur interne", json(500, {}), "unavailable", false],
      ["indisponible", json(503, {}), "unavailable", false],
      ["passerelle muette", json(504, {}), "unavailable", true],
      ["jamais connecté", networkError("ECONNREFUSED"), "unavailable", false],
      ["coupé en route", networkError("ECONNRESET"), "unavailable", true],
      ["délai", timeoutError(), "timeout", true],
      ["numéro illisible", json(200, { job_id: "../../autre" }), "invalid_response", true],
      ["réponse inattendue", new Response("<html>", { status: 200 }), "invalid_response", true],
    ];
    for (const [label, answer, kind, billed] of cases) {
      const { calls, provider } = decart(() => answer);
      const error = await failure(provider.submitVideo(input()));
      expect([error.kind, error.billed], label).toEqual([kind, billed]);
      expect(calls, label).toHaveLength(1);
      expect(`${error.message} ${error.stack}`, label).not.toContain(SECRET);
    }
    const { calls, provider } = decart(() => json(200, {}));
    expect((await failure(provider.submitVideo(input({ timeLeftMs: 0 })))).billed).toBe(false);
    expect(calls).toEqual([]);
  });

  it("l'état : en cours, prêt, échoué ; toute autre réponse est une erreur", async () => {
    for (const [status, expected] of [["pending", "pending"], ["processing", "pending"], ["completed", "done"], ["failed", "failed"]]) {
      const { calls, provider } = decart(() => json(200, { job_id: "j", status }));
      expect(await provider.videoState("job_42")).toBe(expected);
      expect(calls[0]).toMatchObject({ method: "GET", url: `${BASE}/v1/jobs/job_42`, headers: { "x-api-key": KEY } });
    }
    expect((await failure(decart(() => json(200, { status: "autre" })).provider.videoState("j"))).kind).toBe("invalid_response");
    expect((await failure(decart(() => json(404, {})).provider.videoState("j"))).kind).toBe("not_found");
    expect((await failure(decart(() => json(200, { status: "pending", bruit: "x".repeat(70_000) })).provider.videoState("j"))).kind).toBe("invalid_response");
  });

  it("la vidéo : relayée directement, ou suivie ailleurs SANS la clé", async () => {
    const direct = decart(() => new Response("film", { status: 200, headers: { "content-length": "4" } }));
    const film = await direct.provider.videoContent("job_42");
    expect(film.length).toBe(4);
    expect(Buffer.concat(await film.stream.toArray()).toString()).toBe("film");
    expect(direct.calls[0]!.url).toBe(`${BASE}/v1/jobs/job_42/content`);

    openElsewhere.mockResolvedValue({ response: Object.assign(Readable.from([Buffer.from("film")]), { headers: { "content-length": "4" } }), url: new URL("https://stockage.example/f") } as never);
    const moved = decart(() => new Response(null, { status: 302, headers: { location: "https://stockage.example/f?signature=1" } }));
    expect((await moved.provider.videoContent("job_42")).length).toBe(4);
    expect(moved.calls).toHaveLength(1);
    expect(openElsewhere.mock.calls[0]![0]).toBe("https://stockage.example/f?signature=1");
    expect(JSON.stringify(openElsewhere.mock.calls[0]![1])).not.toContain(KEY);

    expect((await failure(decart(() => json(404, {})).provider.videoContent("j"))).kind).toBe("not_found");
  });
});

describe("Decart : jeton du direct", () => {
  const answer = (over: object = {}) => ({ apiKey: "ek_factice_0123456789", expiresAt: "2026-12-30T12:01:00.000Z", permissions: { models: ["lucy-vton-3.6"] }, constraints: { realtime: { maxSessionDuration: 45 } }, ...over });

  it("une minute pour se connecter, ce seul modèle, la durée réservée", async () => {
    const { calls, provider } = decart(() => json(200, answer()));
    expect(await provider.createToken(45)).toEqual({ token: "ek_factice_0123456789", expiresAt: "2026-12-30T12:01:00.000Z" });
    expect(calls[0]).toMatchObject({ method: "POST", url: `${BASE}/v1/client/tokens`, headers: { "x-api-key": KEY } });
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ expiresIn: 60, allowedModels: ["lucy-vton-3.6"], constraints: { realtime: { maxSessionDuration: 45 } } });
  });

  it("jamais la clé permanente, jamais un jeton plus long que réservé, jamais une réponse douteuse", async () => {
    for (const bad of [answer({ apiKey: KEY }), answer({ constraints: { realtime: { maxSessionDuration: 3600 } } }), answer({ apiKey: "" }), answer({ expiresAt: "bientôt" }), {}]) {
      expect((await failure(decart(() => json(200, bad)).provider.createToken(45))).kind).toBe("invalid_response");
    }
    expect((await failure(decart(() => timeoutError()).provider.createToken(45))).kind).toBe("timeout");
  });

  it("le fournisseur vient des réglages", () => {
    expect(createLiveProvider(configOf({})).name).toBe("mock");
    expect(createLiveProvider(configOf({ TRYON_LIVE_PROVIDER: "decart", DECART_API_KEY: KEY })).name).toBe("decart");
  });
});
