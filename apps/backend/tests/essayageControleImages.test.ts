import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { safeFetch } from "../src/lib/safeFetch.js";
import { TRYON_CONSENT_NAMES_PICTURE_CHECK } from "../src/lib/tryon/config.js";
import { anthropicPictureCheck, pictureCheckRequest, readPictureCheck, type PictureCheckState, type PictureVerdict } from "../src/lib/tryon/pictureCheck.js";
import type { TryOnProvider, TryonRunInput } from "../src/lib/tryon/provider.js";
import { database, DRESS, form, GRATUIT, tryonBench, type Bench } from "./essayageApp.js";

// Contrôle des images de l'essayage photo (retour de l'avocat, 30 décembre
// 2026) : éteint par défaut ; allumé, la photo passe avant FASHN et l'image
// créée avant l'affichage, et tout ce qui n'est pas un oui net bloque. Aucun
// appel à Anthropic : l'envoi est remplacé par un faux.
vi.mock("../src/lib/safeFetch.js", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/lib/safeFetch.js")>()), safeFetch: vi.fn() }));
const sent = vi.mocked(safeFetch);

const PHOTO = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a08060" } }).jpeg().toBuffer();
const RESULT = await sharp({ create: { width: 864, height: 1296, channels: 3, background: "#405060" } }).jpeg().toBuffer();

let app: FastifyInstance | null = null;
let lines: string[] = [];
beforeEach(() => {
  resetFormulasProbe();
  lines = [];
});
afterEach(async () => {
  await app?.close();
  app = null;
  sent.mockReset();
});

describe("le contrôle d'une image", () => {
  const check = anthropicPictureCheck("faux");
  const answers = (body: unknown, status = 200) => sent.mockImplementation(async () => new Response(JSON.stringify(body), { status }));
  const says = (output: unknown, stop_reason = "end_turn") =>
    answers({ stop_reason, content: [{ type: "text", text: typeof output === "string" ? output : JSON.stringify(output) }], usage: { input_tokens: 1, output_tokens: 1 } });
  const YES = { people: "one", adult: "yes", dressed: "yes" };

  it("un seul adulte, habillé : accepté", async () => {
    says(YES);
    expect(await check(PHOTO)).toBe("ok");
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("le moindre doute bloque", async () => {
    for (const answer of [
      { ...YES, people: "several" },
      { ...YES, people: "none" },
      { ...YES, people: "unsure" },
      { ...YES, adult: "no" },
      { ...YES, adult: "unsure" },
      { ...YES, dressed: "no" },
      { ...YES, dressed: "unsure" },
      { ...YES, adult: "probably" },
    ]) {
      says(answer);
      expect(await check(PHOTO), JSON.stringify(answer)).toBe("refused");
    }
    says(YES, "refusal");
    expect(await check(PHOTO)).toBe("refused");
  });

  it("pas de réponse sûre : bloqué aussi, sans accuser la photo", async () => {
    for (const output of ["pas du JSON", {}, { ...YES, note: "de trop" }]) {
      says(output);
      expect(await check(PHOTO)).toBe("unavailable");
    }
    says(YES, "max_tokens");
    expect(await check(PHOTO)).toBe("unavailable");
    for (const status of [400, 429, 500]) {
      answers({}, status);
      expect(await check(PHOTO)).toBe("unavailable");
    }
    sent.mockRejectedValue(new DOMException("trop long", "TimeoutError"));
    expect(await check(PHOTO)).toBe("unavailable");
  });

  it("la demande : l'image seule, rien sur le membre, et une réponse fermée", () => {
    const body = pictureCheckRequest(PHOTO);
    expect(body.messages).toEqual([{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: PHOTO.toString("base64") } }] }]);
    expect(body.output_config.format.schema.properties.adult.enum).toEqual(["yes", "no", "unsure"]);
    expect(body.system).toContain("Never describe, name or identify the person.");
  });
});

describe("l'interrupteur", () => {
  const ON = { TRYON_PICTURE_CHECK_ENABLED: true, ANTHROPIC_PHOTO_ENABLED: true, ANTHROPIC_API_KEY: "faux" };
  const log = { warn: vi.fn() };

  it("éteint par défaut ; allumé, il lui faut les photos, la clé et un accord qui le dise", () => {
    expect(readPictureCheck({ ...ON, TRYON_PICTURE_CHECK_ENABLED: false }, true, log)).toEqual({ state: "off" });
    expect(log.warn).not.toHaveBeenCalled();
    expect(readPictureCheck(ON, true, log).state).toBe("ready");
    expect(readPictureCheck({ ...ON, ANTHROPIC_PHOTO_ENABLED: false }, true, log).state).toBe("incomplete");
    expect(readPictureCheck({ ...ON, ANTHROPIC_API_KEY: undefined }, true, log).state).toBe("incomplete");
    expect(readPictureCheck(ON, false, log).state).toBe("incomplete");
  });

  it("l'accord en vigueur ne parle pas d'Anthropic : le contrôle ne peut pas s'allumer", () => {
    const text = ["fr", "en"].map((language) => readFileSync(join(__dirname, `../../mobile/src/i18n/tryon-${language}.ts`), "utf8")).join("\n");
    expect(TRYON_CONSENT_NAMES_PICTURE_CHECK).toBe(text.includes("Anthropic"));
  });

  it("hors de portée des outils qui règlent Render", () => {
    expect(readFileSync(join(__dirname, "../scripts/lib/render-guard.ts"), "utf8")).not.toContain("TRYON_PICTURE_CHECK_ENABLED");
  });
});

describe("un essai, contrôle allumé", () => {
  /** Le contrôle répond dans l'ordre ; il note ce qu'on lui montre. */
  async function bench(verdicts: PictureVerdict[], state?: PictureCheckState) {
    const seen: Buffer[] = [];
    const runs: TryonRunInput[] = [];
    const provider: TryOnProvider = {
      name: "fake",
      run: async (input) => {
        runs.push(input);
        return { image: Buffer.from(RESULT), creditsUsed: 1 };
      },
      getCreditBalance: async () => 1000,
    };
    const check = async (jpeg: Buffer) => {
      seen.push(Buffer.from(jpeg));
      return verdicts[seen.length - 1]!;
    };
    const fake: Bench = database({ formula: GRATUIT });
    app = await tryonBench(fake, { live: { state: "off" }, photoProvider: provider, pictureCheck: state ?? { state: "ready", check }, lines });
    const { payload, headers } = form({ itemId: DRESS, attestSelf: "true" }, { name: "photo", type: "image/jpeg", bytes: PHOTO });
    const response = await app.inject({ method: "POST", url: "/api/tryon", payload, headers });
    return { response, seen, runs, fake };
  }

  it("les deux images acceptées : la photo d'abord, puis l'image exacte que le membre reçoit", async () => {
    const { response, seen, runs, fake } = await bench(["ok", "ok"]);
    expect(response.statusCode).toBe(200);
    expect(seen).toHaveLength(2);
    // Le même contenu que celui parti chez FASHN (effacé de la mémoire ensuite), puis l'image avec son bandeau.
    expect((await sharp(seen[0]!).metadata()).width).toBe(300);
    expect(response.json().image).toBe(`data:image/jpeg;base64,${seen[1]!.toString("base64")}`);
    // Le contrôle de l'image créée garde ses 10 secondes sur les 100 de l'essai.
    expect(runs[0]!.timeLeftMs).toBe(90_000);
    expect(fake.events()[0]).toMatchObject({ status: "succeeded" });
  });

  it("photo refusée : rien ne part chez FASHN, rien n'est décompté ni dépensé", async () => {
    const { response, runs, fake } = await bench(["refused"]);
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toBe("tryon_moderation_blocked");
    expect(runs).toEqual([]);
    expect(fake.events()[0]).toMatchObject({ status: "failed", error_code: "moderation_blocked" });
    expect(fake.calls.find(({ fn }) => fn === "tryon_finish")!.args).toMatchObject({ p_credits: 0, p_cost_usd: 0 });
  });

  it("image créée refusée : jamais remise, pas décomptée ; le crédit payé à FASHN reste dans la dépense du mois", async () => {
    const { response, seen, fake } = await bench(["ok", "refused"]);
    expect(response.statusCode).toBe(422);
    expect(response.body).not.toContain(seen[1]!.toString("base64").slice(0, 60));
    expect(fake.events()[0]).toMatchObject({ status: "failed", error_code: "moderation_blocked" });
    expect(fake.calls.find(({ fn }) => fn === "tryon_finish")!.args).toMatchObject({ p_credits: 1 });
    // Le journal dit l'étape et l'issue, rien de l'image.
    expect(lines.join("")).toContain('"step":"result","verdict":"refused"');
  });

  it("contrôle muet : essai arrêté, « indisponible »", async () => {
    const { response, runs } = await bench(["unavailable"]);
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe("tryon_provider_unavailable");
    expect(runs).toEqual([]);
  });

  it("demandé mais incomplet : l'essayage photo est fermé, l'app ne montre rien", async () => {
    const { response, runs } = await bench([], { state: "incomplete", missing: ["ANTHROPIC_API_KEY"] });
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe("feature_disabled");
    expect((await app!.inject({ method: "GET", url: "/api/tryon/status" })).json()).toEqual({ enabled: false });
    expect(runs).toEqual([]);
  });
});
