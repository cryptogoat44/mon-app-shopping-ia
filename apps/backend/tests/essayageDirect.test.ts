import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { downloadPublicImage } from "../src/lib/publicImage.js";
import { LiveProviderError } from "../src/lib/tryon/live.js";
import { MockLiveProvider, type MockLiveOptions } from "../src/lib/tryon/providers/liveMock.js";
import { TRYON_LIVE_CONSENT_VERSION } from "../src/lib/tryon/liveConfig.js";
import {
  BIKINI,
  BODY,
  BOTH_CONSENTS,
  clock,
  database,
  DRESS,
  GRATUIT,
  JEANS,
  LIVE_CONFIG,
  MIROIR,
  NOT_MINE,
  OTHER,
  SHOES,
  tryonBench,
  USER,
  VIDEO,
  type AppSetup,
  type BenchSetup,
} from "./essayageApp.js";

// Essayage en direct, le « miroir » (migration 0063) : les routes de bout en
// bout, avec le faux fournisseur, une fausse base et une horloge que le test
// avance. Aucun appel à Decart, à une boutique ni à une vraie base.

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
  download.mockImplementation(async () => Buffer.from(GARMENT));
});
afterEach(async () => {
  await app?.close();
  app = null;
  download.mockReset();
});

async function bench(setup: BenchSetup & AppSetup & { mock?: MockLiveOptions } = {}) {
  const time = clock();
  const provider = new MockLiveProvider(setup.mock);
  const fake = database({ formula: MIROIR, now: time.now, ...setup });
  app = await tryonBench(fake, { provider, now: time.now, ...setup, lines });
  return { fake, provider, advance: time.advance };
}

const post = (url: string, payload?: object, headers: Record<string, string> = {}) => app!.inject({ method: "POST", url: `/api/tryon/live${url}`, ...(payload ? { payload } : {}), headers });
const start = (fields: object = {}, headers: Record<string, string> = {}) => post("", { itemId: DRESS, attestSelf: true, ...fields }, headers);
const begin = async () => ((await start()).json() as { eventId: string }).eventId;
const beat = (eventId: string, headers?: Record<string, string>) => post(`/${eventId}/beat`, undefined, headers);
const end = (eventId: string, headers?: Record<string, string>) => post(`/${eventId}/end`, undefined, headers);

describe("commencer un direct", () => {
  it("réserve la durée d'une session et donne un jeton limité à cette durée, l'image de la pièce et la consigne", async () => {
    const { fake, provider } = await bench();
    const response = await start();
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = response.json();
    expect(Object.keys(body).sort()).toEqual(["eventId", "expiresAt", "garmentImage", "maxSeconds", "prompt", "token"]);
    expect(body).toMatchObject({ maxSeconds: 180, token: expect.stringMatching(/^mock_/), garmentImage: expect.stringMatching(/^data:image\/jpeg;base64,/), prompt: expect.stringContaining("dress") });
    expect(provider.tokens).toEqual([180]);
    expect(fake.events()).toEqual([expect.objectContaining({ id: body.eventId, mode: "direct", status: "pending", max_seconds: 180, reserved_cost_usd: 3.6, live_started_at: null })]);
    expect(fake.calls.find(({ fn }) => fn === "tryon_reserve_v2")!.args).toMatchObject({ p_mode: "direct", p_seconds: 180, p_price_usd: 0.02, p_budget_usd: 100, p_hold_seconds: 120 });
  });

  it("moins de temps restant qu'une session : le jeton ne dépasse pas ce qui reste", async () => {
    const { provider } = await bench({ formula: { ...MIROIR, liveSeconds: 45 } });
    expect((await start()).json().maxSeconds).toBe(45);
    expect(provider.tokens).toEqual([45]);
  });

  // Avant, une adresse que le serveur venait de refuser (interne, pas une image)
  // était quand même donnée au téléphone et à Decart. Seule une boutique trop
  // lente donne son adresse : celle qui est en train d'être lue.
  it("boutique trop lente : l'adresse de l'image à la place de ses octets", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      download.mockRejectedValueOnce(new Error("refusée")).mockImplementationOnce(() => new Promise(() => {}));
      await bench();
      const answer = start();
      await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(2));
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await answer).json().garmentImage).toBe("https://encrypted-tbn0.gstatic.com/images?q=tbn:piece");
    } finally {
      vi.useRealTimers();
    }
  });

  it("image de la pièce refusée partout : 422, rien de réservé, aucune adresse donnée", async () => {
    download.mockRejectedValue(new Error("interdite"));
    const { fake, provider } = await bench();
    const refused = await start();
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error).toBe("tryon_image_unreadable");
    expect(refused.body).not.toContain("https://");
    expect(fake.events()).toEqual([]);
    expect(provider.tokens).toEqual([]);
  });

  it("jeton refusé par le fournisseur : aucun décompte, aucun coût, et le membre peut réessayer sans limite de faux départs", async () => {
    const { fake } = await bench({ mock: { tokenFailure: new LiveProviderError("unavailable", 503) } });
    for (let index = 0; index < 5; index += 1) {
      const response = await start();
      expect(response.statusCode).toBe(503);
      expect(response.json().error).toBe("tryon_provider_unavailable");
    }
    expect(fake.events()).toHaveLength(5);
    for (const event of fake.events()) expect(event).toMatchObject({ status: "failed", error_code: "token_failed", cost_usd: 0, seconds: 0, quota_source: null });
    // L'échec passe par la même fin que les autres : la ligne du mois existe, sans dépense.
    expect(fake.table("tryon_usage_months")[0]).toMatchObject({ live_cost_usd: 0, live_seconds: 0 });
    expect((await app!.inject({ method: "GET", url: "/api/tryon/status" })).json().live).toMatchObject({ limit: 1800, remaining: 1800 });
  });

  it("clé refusée : le journal le dit", async () => {
    await bench({ mock: { tokenFailure: new LiveProviderError("unauthorized", 401) } });
    expect((await start()).statusCode).toBe(503);
    expect(lines.join("\n")).toContain("clé du fournisseur refusée");
  });

  it("refusé avant toute réservation : attestation, pièce, demande illisible", async () => {
    const { fake, provider } = await bench();
    const cases: [string, object, number, string][] = [
      ["sans attestation", { attestSelf: false }, 400, "tryon_attest_required"],
      ["attestation absente", { attestSelf: undefined }, 400, "tryon_attest_required"],
      ["champ en trop", { maxSeconds: 1800 }, 400, "invalid_request"],
      ["identifiant illisible", { itemId: "robe" }, 400, "invalid_request"],
      ["pièce d'un autre membre", { itemId: NOT_MINE }, 404, "tryon_item_not_found"],
      ["chaussures", { itemId: SHOES }, 422, "tryon_item_not_wearable"],
      ["maillot de bain", { itemId: BIKINI }, 422, "tryon_moderation_blocked"],
      ["dans le doute (body)", { itemId: BODY }, 422, "tryon_moderation_blocked"],
    ];
    for (const [label, fields, status, error] of cases) {
      const response = await start(fields);
      expect(response.statusCode, label).toBe(status);
      expect(response.json().error, label).toBe(error);
    }
    expect(fake.events()).toEqual([]);
    expect(provider.tokens).toEqual([]);
  });

  it("formule sans direct : 403 ; déjà en cours : 409 ; budget atteint : 503 et l'alerte une fois", async () => {
    await bench({ formula: VIDEO });
    const refused = await start();
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("tryon_not_included");
    await app!.close();
    await bench();
    await start();
    expect((await start()).statusCode).toBe(409);
    await app!.close();
    const { fake } = await bench({ live: { state: "ready", config: { ...LIVE_CONFIG, monthlyBudgetUsd: 3 } } });
    for (let index = 0; index < 2; index += 1) expect((await start()).json().error).toBe("tryon_budget_reached");
    expect(fake.table("tryon_alerts").map(({ kind }) => kind)).toEqual(["live_budget_100"]);
  });
});

describe("compter le temps, à la seconde, par l'horloge de la base", () => {
  it("le premier signe de vie lance le compteur ; la fin compte la durée réelle", async () => {
    const { fake, advance } = await bench();
    const eventId = await begin();
    advance(8);
    expect((await beat(eventId)).json()).toEqual({ elapsedSeconds: 0, maxSeconds: 180 });
    advance(42);
    expect((await beat(eventId)).json()).toEqual({ elapsedSeconds: 42, maxSeconds: 180 });
    advance(5);
    const finished = await end(eventId);
    expect(finished.statusCode).toBe(200);
    expect(finished.json()).toEqual({ seconds: 47, remainingSeconds: 1753 });
    // Le membre : 47 secondes. La dépense : le jeton entier (180 s), que rien ne
    // permet de reprendre ; une app modifiée a pu annoncer une fin et continuer.
    expect(fake.events()[0]).toMatchObject({ status: "succeeded", quota_source: "free", seconds: 47, cost_usd: 3.6 });
    // La refermer encore : la même réponse, rien de plus décompté.
    expect((await end(eventId)).json()).toEqual({ seconds: 47, remainingSeconds: 1753 });
    expect(fake.table("tryon_usage_months")[0]).toMatchObject({ live_cost_usd: 3.6, live_seconds: 47 });
    // Et plus de signe de vie ni de changement de pièce après la fin.
    expect((await beat(eventId)).json()).toEqual({ error: "tryon_live_ended", message: "Cet essai en direct est terminé." });
    expect((await post(`/${eventId}/piece`, { itemId: JEANS })).statusCode).toBe(409);
  });

  it("jamais plus que la durée accordée", async () => {
    const { advance } = await bench();
    const eventId = await begin();
    await beat(eventId);
    advance(185);
    await beat(eventId);
    advance(5);
    expect((await end(eventId)).json()).toEqual({ seconds: 180, remainingSeconds: 1620 });
  });

  it("fin arrivée bien après le dernier signe de vie (app coupée, puis rouverte) : compté jusque-là, plus 10 secondes", async () => {
    const { advance } = await bench();
    const eventId = await begin();
    await beat(eventId);
    advance(20);
    await beat(eventId);
    advance(120);
    expect((await end(eventId)).json()).toEqual({ seconds: 30, remainingSeconds: 1770 });
  });

  it("app disparue : le direct suivant referme l'ancien, compté jusqu'à son dernier signe de vie", async () => {
    const { fake, advance } = await bench();
    const eventId = await begin();
    await beat(eventId);
    advance(20);
    await beat(eventId);
    advance(400);
    expect((await start()).statusCode).toBe(200);
    expect(fake.events()[0]).toMatchObject({ status: "succeeded", seconds: 30 });
    expect((await end(eventId)).json()).toEqual({ seconds: 30, remainingSeconds: 1770 });
  });

  it("accordé trois fois sans jamais commencer : 429 pour la journée", async () => {
    const { advance } = await bench();
    for (let index = 0; index < 3; index += 1) {
      expect((await start()).statusCode).toBe(200);
      advance(130);
    }
    const refused = await start();
    expect(refused.statusCode).toBe(429);
    expect(refused.json().error).toBe("tryon_live_unreported");
  });

  it("arrêté avant d'avoir commencé : rien n'est décompté au membre", async () => {
    await bench();
    const eventId = await begin();
    expect((await end(eventId)).json()).toEqual({ seconds: 0, remainingSeconds: 1800 });
  });

  it("arrêtés sans avoir commencé, encore et encore : trois pannes ne coûtent rien, la suivante compte en entier", async () => {
    const { fake, advance } = await bench();
    for (let index = 0; index < 3; index += 1) {
      expect((await end(await begin())).json()).toEqual({ seconds: 0, remainingSeconds: 1800 });
      // Trois directs jamais commencés dans la journée : le suivant attend le lendemain.
      advance(9 * 3600);
    }
    expect((await end(await begin())).json()).toEqual({ seconds: 180, remainingSeconds: 1620 });
    expect(fake.table("tryon_usage_months").reduce((sum, row) => sum + Number(row.live_cost_usd), 0)).toBeCloseTo(4 * 3.6);
  });

  it("drapeau éteint pendant un direct : il se suit et se termine quand même, mais rien de nouveau", async () => {
    const { fake, advance } = await bench();
    const eventId = await begin();
    await beat(eventId);
    fake.table("feature_flags")[0]!.enabled = false;
    // Le drapeau est relu au plus toutes les quelques secondes : une autre app le lit tout de suite.
    await app!.close();
    app = await tryonBench(fake, { lines, now: () => new Date(Date.parse("2026-12-30T12:00:10.000Z")) });
    expect((await beat(eventId)).statusCode).toBe(200);
    expect((await start()).statusCode).toBe(503);
    expect((await post(`/${eventId}/piece`, { itemId: JEANS })).statusCode).toBe(503);
    advance(10);
    expect((await end(eventId)).statusCode).toBe(200);
  });
});

describe("changer de pièce pendant un direct", () => {
  it("rien de plus n'est décompté ; la nouvelle pièce est vérifiée comme la première", async () => {
    const { fake, provider, advance } = await bench();
    const eventId = await begin();
    await beat(eventId);
    const change = await post(`/${eventId}/piece`, { itemId: JEANS });
    expect(change.statusCode).toBe(200);
    expect(change.json()).toEqual({ garmentImage: expect.stringMatching(/^data:image\/jpeg/), prompt: expect.stringContaining("pants") });
    expect(fake.events()).toHaveLength(1);
    expect(fake.events()[0]!.item_id).toBe(JEANS);
    expect(provider.tokens).toHaveLength(1);
    for (const [itemId, status] of [[BIKINI, 422], [BODY, 422], [SHOES, 422], [NOT_MINE, 404]] as const) {
      expect((await post(`/${eventId}/piece`, { itemId })).statusCode).toBe(status);
    }
    expect(fake.events()[0]!.item_id).toBe(JEANS);
    advance(12);
    expect((await end(eventId)).json()).toEqual({ seconds: 12, remainingSeconds: 1788 });
  });

  it("consentement retiré pendant le direct : plus de changement de pièce", async () => {
    const { fake } = await bench();
    const eventId = await begin();
    fake.table("tryon_profiles")[0]!.live_consent_withdrawn_at = "2026-12-30T12:00:01.000Z";
    expect((await post(`/${eventId}/piece`, { itemId: JEANS })).statusCode).toBe(403);
  });

  it("image refusée partout : 422, la pièce portée ne change pas", async () => {
    const { fake } = await bench();
    const eventId = await begin();
    download.mockRejectedValue(new Error("interdite"));
    expect((await post(`/${eventId}/piece`, { itemId: JEANS })).statusCode).toBe(422);
    expect(fake.events()[0]!.item_id).toBe(DRESS);
  });
});

describe("accès", () => {
  it("le direct d'un autre membre, ou une vidéo : 404 partout", async () => {
    const { fake } = await bench();
    const eventId = await begin();
    const other = { "x-membre": OTHER };
    for (const response of [await beat(eventId, other), await end(eventId, other), await post(`/${eventId}/piece`, { itemId: JEANS }, other), await beat("rien")]) {
      expect(response.statusCode).toBe(404);
      expect(response.json().error).toBe("tryon_not_found");
    }
    expect((await app!.inject({ method: "GET", url: `/api/tryon/video/${eventId}` })).statusCode).toBe(404);
    expect(fake.events()[0]).toMatchObject({ status: "pending", live_started_at: null });
  });

  it("consentement propre à Decart, et porte d'âge selon l'âge minimum", async () => {
    await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: null, live_consent_accepted_at: null } });
    expect((await start()).json().error).toBe("tryon_consent_required");
    await app!.close();
    // L'accord de la vidéo ne vaut pas pour le miroir : le texte n'est pas le même (30 décembre 2026).
    await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+video` } });
    expect((await start()).json().error).toBe("tryon_consent_required");
    await app!.close();
    await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+live` } });
    expect((await start()).statusCode).toBe(200);
    await app!.close();
    await bench({ profile: { ...BOTH_CONSENTS, live_consent_version: "2025-01-v1" } });
    expect((await start()).json().error).toBe("tryon_consent_outdated");
    await app!.close();
    await bench({ profile: { ...BOTH_CONSENTS, age_status: "minor" } });
    expect((await start()).json().error).toBe("tryon_minor");
    await app!.close();
    await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: null, age_checked_at: null } });
    expect((await start()).statusCode).toBe(200);
    await app!.close();
    // À 15 ans : trop jeune reste trop jeune ; refusé pour moins de 18 ans, à redemander.
    await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: "minor", age_minimum: 15 } });
    expect((await start()).json()).toEqual({ error: "tryon_minor", message: "L'essayage virtuel est réservé aux personnes de 15 ans et plus." });
    await app!.close();
    await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: "minor" } });
    expect((await start()).json().error).toBe("tryon_age_required");
  });

  it("éteint (interrupteurs, réglages, essayage, drapeau, vidéo seule) : 503, rien de réservé ni demandé", async () => {
    const cases: (BenchSetup & AppSetup)[] = [
      { live: { state: "off" } },
      { live: { state: "invalid", problems: ["DECART_API_KEY : forme invalide"] } },
      { live: { state: "ready", config: { ...LIVE_CONFIG, live: false } } },
      { config: { state: "off" } },
      { flag: false },
    ];
    for (const setup of cases) {
      const { fake, provider } = await bench({ formula: GRATUIT, ...setup });
      const response = await start();
      expect(response.statusCode).toBe(503);
      expect(response.json().error).toBe("feature_disabled");
      expect(fake.events()).toEqual([]);
      expect(provider.tokens).toEqual([]);
      await app!.close();
    }
  });

  it("le journal ne porte ni membre, ni pièce, ni jeton", async () => {
    const { advance } = await bench();
    const response = await start();
    const { eventId, token } = response.json() as { eventId: string; token: string };
    await beat(eventId);
    advance(3);
    await end(eventId);
    const journal = lines.join("\n");
    for (const secret of [USER, DRESS, token, "boutique.example"]) expect(journal).not.toContain(secret);
  });
});
