import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import type { TryonStatus } from "@monapp/shared-types";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { downloadPublicImage } from "../src/lib/publicImage.js";
import { resultRefusal } from "../src/lib/tryon/access.js";
import { TRYON_CONSENT_VERSION } from "../src/lib/tryon/config.js";
import { TRYON_LIVE_CONSENT_VERSION } from "../src/lib/tryon/liveConfig.js";
import { FakeProvider } from "../src/lib/tryon/providers/fake.js";
import {
  BIKINI,
  BODY,
  BOTH_CONSENTS,
  CONFIG,
  database,
  DRESS,
  form,
  GRATUIT,
  JEANS,
  LIVE_CONFIG,
  MIROIR,
  NOW,
  PERIOD_END,
  tryonBench,
  USER,
  VIDEO,
  type AppSetup,
  type Bench,
  type BenchSetup,
} from "./essayageApp.js";

// Essayage photo avec les trois formules (migration 0063) : quotas de la
// formule sur le mois glissant du membre, réponses lisibles par l'app déjà
// installée, âge minimum réglable, consentement à part pour la vidéo et le
// direct. Sans 0063, tout reste celui de 0042 : tests/essayageRoutes.test.ts.

vi.mock("../src/lib/publicImage.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/publicImage.js")>();
  return { ...original, downloadPublicImage: vi.fn() };
});
const download = vi.mocked(downloadPublicImage);
const PHOTO = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a08060" } }).jpeg().toBuffer();

let app: FastifyInstance | null = null;
let lines: string[] = [];

beforeEach(() => {
  resetFormulasProbe();
  lines = [];
  download.mockImplementation(async () => Buffer.from(PHOTO));
});
afterEach(async () => {
  await app?.close();
  app = null;
  download.mockReset();
});

async function bench(setup: BenchSetup & AppSetup = {}): Promise<Bench> {
  const fake = database({ formula: GRATUIT, ...setup });
  app = await tryonBench(fake, { live: { state: "off" }, ...setup, lines });
  return fake;
}

const run = (fields: Record<string, string> = {}) => {
  const { payload, headers } = form({ itemId: DRESS, attestSelf: "true", ...fields }, { name: "photo", type: "image/jpeg", bytes: PHOTO });
  return app!.inject({ method: "POST", url: "/api/tryon", payload, headers });
};
const call = (method: "GET" | "POST" | "DELETE", url: string, payload?: object) => app!.inject({ method, url: `/api/tryon/${url}`, ...(payload ? { payload } : {}) });
const status = async () => (await call("GET", "status")).json() as TryonStatus;
const called = (fake: Bench) => fake.calls.map(({ fn }) => fn);
const NO_AGE = { ...BOTH_CONSENTS, age_status: null, age_checked_at: null };

describe("photo : les quotas de la formule", () => {
  it("le statut garde la forme que l'app installée connaît, sans rien de la vidéo ni du direct quand ils sont éteints", async () => {
    const fake = await bench();
    expect(await status()).toEqual({
      enabled: true,
      ageGate: "adult",
      consent: { required: false, version: TRYON_CONSENT_VERSION },
      remaining: { free: 5, bonus: 0, nextReset: PERIOD_END, monthlyLimit: 5 },
      // « Avis » (0064), venu à part : la fausse base l'a.
      sharing: true,
    });
    expect(called(fake)).not.toContain("tryon_remaining");
  });

  it("un essai réussi : réservé et terminé par 0063, décompté, le reste relu ; jamais les fonctions de 0042", async () => {
    const fake = await bench();
    const response = await run();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ image: expect.stringMatching(/^data:image\/jpeg;base64,/), remaining: { free: 4, bonus: 0, nextReset: PERIOD_END, monthlyLimit: 5 } });
    expect(fake.events()).toEqual([expect.objectContaining({ user_id: USER, mode: "photo", formula: "gratuit", status: "succeeded", quota_source: "free", credits_used: 1, cost_usd: 0.075, seconds: null })]);
    expect(called(fake).filter((fn) => /^tryon_(reserve|complete|fail|remaining|finish)/.test(fn))).toEqual(["tryon_reserve_v2", "tryon_finish", "tryon_remaining_v2"]);
    expect(fake.calls.find(({ fn }) => fn === "tryon_reserve_v2")!.args).toMatchObject({ p_mode: "photo", p_seconds: null, p_price_usd: 0.075, p_budget_usd: 100, p_require_adult: true, p_hold_seconds: 180 });
  });

  it("le reste illisible après l'essai : l'image part quand même, avec une estimation", async () => {
    await bench({ rpc: { failing: ["tryon_remaining_v2"] } });
    const response = await run();
    expect(response.statusCode).toBe(200);
    expect(response.json().remaining).toEqual({ free: 4, bonus: 0, nextReset: "2026-12-31T23:00:00.000Z" });
  });

  it("quota de la formule épuisé, ou réglé à 0 : 429 ; l'abonné a le sien", async () => {
    await bench({ formula: { ...GRATUIT, photos: 1 } });
    expect((await run()).statusCode).toBe(200);
    expect((await run()).json().error).toBe("tryon_quota_exhausted");
    await app!.close();
    await bench({ formula: { ...GRATUIT, photos: 0 } });
    expect((await run()).statusCode).toBe(429);
    await app!.close();
    await bench({ formula: MIROIR });
    expect((await status())).toMatchObject({ remaining: { free: 200, monthlyLimit: 200 } });
  });

  it("essais offerts (0042) : montrés, pris une fois le quota épuisé, du premier qui expire au dernier", async () => {
    const fake = await bench({ formula: { ...GRATUIT, photos: 1 } });
    const grant = (id: string, remaining: number, expires_at: string) => ({ id, user_id: USER, remaining, expires_at, created_at: NOW.toISOString() });
    fake.table("tryon_bonus_grants").push(grant("tard", 5, "2027-06-01T00:00:00.000Z"), grant("tot", 1, "2027-02-01T00:00:00.000Z"), grant("expire", 5, "2026-12-01T00:00:00.000Z"));
    expect((await status())).toMatchObject({ remaining: { free: 1, bonus: 6 } });
    expect((await run()).json().remaining).toMatchObject({ free: 0, bonus: 6 });
    expect((await run()).json().remaining).toMatchObject({ free: 0, bonus: 5 });
    expect((await run()).json().remaining).toMatchObject({ free: 0, bonus: 4 });
    expect(fake.events().map(({ quota_source, bonus_grant_id }) => [quota_source, bonus_grant_id])).toEqual([["free", null], ["bonus", "tot"], ["bonus", "tard"]]);
  });

  it("échec du fournisseur : jamais décompté", async () => {
    const fake = await bench({ photoProvider: new FakeProvider({ failure: "pose_not_detected" }) });
    expect((await run()).statusCode).toBe(422);
    expect(fake.events()[0]).toMatchObject({ status: "failed", error_code: "pose_not_detected", quota_source: null });
    expect(await status()).toMatchObject({ remaining: { free: 5 } });
  });

  it("maillot : refusé avant toute réservation ; un body ou un jean « body fit » passent (FASHN modère)", async () => {
    const fake = await bench();
    const refused = await run({ itemId: BIKINI });
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ error: "tryon_moderation_blocked", message: "Les maillots de bain et la lingerie ne peuvent pas être essayés." });
    expect(fake.events()).toEqual([]);
    expect((await run({ itemId: BODY })).statusCode).toBe(200);
    expect((await run({ itemId: JEANS })).statusCode).toBe(200);
  });

  it("alertes et budget de la photo : à part de ceux de la vidéo et du direct", async () => {
    const fake = await bench({ config: { state: "ready", config: { ...CONFIG, monthlyBudgetUsd: 0.09 } } });
    expect((await run()).statusCode).toBe(200);
    expect(fake.table("tryon_alerts").map(({ kind }) => kind)).toEqual(["budget_80", "budget_100"]);
    expect((await run()).json().error).toBe("tryon_budget_reached");
  });
});

describe("sans 0063 : exactement comme avant", () => {
  it("statut, essai et consentement par les fonctions de 0042 ; ni filtre, ni âge à 15 ans, ni vidéo", async () => {
    const fake = database({ profile: { ...BOTH_CONSENTS, age_status: "adult" } });
    const withFormulas = fake.db.rpc;
    const asked: string[] = [];
    fake.db.rpc = async (fn, args) => {
      asked.push(fn);
      return /_v2$|^tryon_finish$|^tryon_live_beat$|^member_formulas_version$/.test(fn) ? { data: null, error: { code: "PGRST202", message: "fonction absente" } } : withFormulas(fn, args);
    };
    app = await tryonBench(fake, { minimumAge: 15, lines });
    expect(await status()).toEqual({
      enabled: true,
      ageGate: "adult",
      consent: { required: false, version: TRYON_CONSENT_VERSION },
      remaining: { free: 5, bonus: 0, nextReset: "2026-12-31T23:00:00.000Z", monthlyLimit: 5 },
      sharing: true,
    });
    expect((await run({ itemId: BIKINI })).statusCode).toBe(200);
    expect(asked).toEqual(expect.arrayContaining(["tryon_remaining", "tryon_reserve", "tryon_complete"]));
    expect(asked.filter((fn) => /_v2$/.test(fn))).toEqual([]);
    expect((await call("GET", "consent")).json()).toEqual({ consent: { given: true, version: TRYON_CONSENT_VERSION } });
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "live" })).statusCode).toBe(503);
    fake.table("tryon_profiles")[0]!.age_status = null;
    expect(await status()).toMatchObject({ ageGate: "unknown" });
    expect((await call("POST", "age-gate", { birthDate: "2010-01-01" })).json()).toEqual({ ageGate: "minor" });
  });
});

describe("âge minimum", () => {
  it("15 ans : aucune date demandée ; une date de 15 ans ou plus, reçue quand même, n'est pas enregistrée ; le consentement suffit, même sans profil", async () => {
    const fake = await bench({ minimumAge: 15, profile: null });
    expect(await status()).toMatchObject({ ageGate: "adult", consent: { required: true } });
    // 15 ans et demi (le test disait 2010, donc 16 ans : même règle).
    expect((await call("POST", "age-gate", { birthDate: "2011-06-01" })).json()).toEqual({ ageGate: "adult" });
    expect(fake.table("tryon_profiles")).toEqual([]);
    expect((await call("POST", "consent", { version: TRYON_CONSENT_VERSION })).statusCode).toBe(200);
    expect(fake.table("tryon_profiles")).toEqual([expect.objectContaining({ user_id: USER, consent_version: TRYON_CONSENT_VERSION, consent_accepted_at: NOW.toISOString() })]);
    expect((await run()).statusCode).toBe(200);
    expect(fake.calls.find(({ fn }) => fn === "tryon_reserve_v2")!.args.p_require_adult).toBe(false);
  });

  it("15 ans : une date de moins de 15 ans refuse pour de bon, la photo comme le consentement", async () => {
    const fake = await bench({ minimumAge: 15, profile: NO_AGE });
    // La veille de ses 15 ans, à Paris.
    expect((await call("POST", "age-gate", { birthDate: "2011-12-31" })).json()).toEqual({ ageGate: "minor" });
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ age_status: "minor", age_minimum: 15 });
    expect(await status()).toMatchObject({ ageGate: "minor" });
    const refused = await run();
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: "tryon_minor", message: "L'essayage virtuel est réservé aux personnes de 15 ans et plus." });
    expect((await call("POST", "consent", { version: TRYON_CONSENT_VERSION })).json().error).toBe("tryon_minor");
    // Une autre date ensuite ne change rien ; une date illisible non plus.
    expect((await call("POST", "age-gate", { birthDate: "1990-01-01" })).statusCode).toBe(409);
    expect((await call("POST", "age-gate", { birthDate: "hier" })).statusCode).toBe(400);
    expect(fake.events()).toEqual([]);
  });

  it("refusé pour moins de 18 ans, puis l'âge passe à 15 : interrogé une fois de plus, jamais admis d'office", async () => {
    const fake = await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: "minor" } });
    expect(await status()).toMatchObject({ ageGate: "unknown" });
    expect((await run()).json().error).toBe("tryon_age_required");
    expect((await call("POST", "age-gate", { birthDate: "2010-06-01" })).json()).toEqual({ ageGate: "adult" });
    // L'ancien refus est effacé, rien d'autre n'est gardé.
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ age_status: null, age_checked_at: null, age_minimum: null });
    expect((await run()).statusCode).toBe(200);
  });

  it("envoyer à un ami ou publier l'image d'un essai suit la même règle d'âge que l'essai", async () => {
    await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: null, age_checked_at: null } });
    expect(await resultRefusal(app!, USER, 15)).toBeNull();
    expect((await resultRefusal(app!, USER, 18))?.error).toBe("tryon_age_required");
    await app!.close();
    await bench({ minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: "minor", age_minimum: 15 } });
    expect(await resultRefusal(app!, USER, 15)).toEqual({ error: "tryon_minor", message: "L'essayage virtuel est réservé aux personnes de 15 ans et plus." });
    await app!.close();
    // L'accord d'abord, à tout âge.
    await bench({ minimumAge: 15, profile: null });
    expect((await resultRefusal(app!, USER, 15))?.error).toBe("tryon_consent_required");
  });

  it("photo à 15 ans : la vidéo et le miroir ne se montrent et ne s'acceptent que si le membre est connu majeur", async () => {
    const both = { live: { state: "ready", config: LIVE_CONFIG } } as const;
    await bench({ ...both, minimumAge: 15, profile: { ...BOTH_CONSENTS, age_status: null, age_checked_at: null } });
    expect(await status()).not.toHaveProperty("live");
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "live" })).json().error).toBe("tryon_age_required");
    await app!.close();
    await bench({ ...both, minimumAge: 15 });
    expect(await status()).toHaveProperty("live");
  });

  it("18 ans (par défaut) : la porte d'âge reste, avec ou sans 0063", async () => {
    await bench({ profile: NO_AGE });
    expect(await status()).toMatchObject({ ageGate: "unknown" });
    expect((await call("POST", "consent", { version: TRYON_CONSENT_VERSION })).json().error).toBe("tryon_age_required");
    expect((await run()).json().error).toBe("tryon_age_required");
    expect((await call("POST", "age-gate", { birthDate: "2010-01-01" })).json()).toEqual({ ageGate: "minor" });
  });
});

describe("vidéo et direct dans le statut, et leur consentement à part", () => {
  const live = (video: boolean, direct: boolean): AppSetup => ({ live: { state: "ready", config: { ...LIVE_CONFIG, video, live: direct } } });
  const consent = { required: false, version: TRYON_LIVE_CONSENT_VERSION };

  it("ajoutés seulement s'ils sont allumés ; formule sans : available faux", async () => {
    await bench({ formula: MIROIR, ...live(true, true) });
    expect(await status()).toMatchObject({ video: { available: true, limit: 50, remaining: 50, consent }, live: { available: true, limit: 1800, remaining: 1800, consent } });
    await app!.close();
    await bench({ formula: VIDEO, ...live(true, false) });
    const videoOnly = await status();
    expect(videoOnly).toMatchObject({ video: { limit: 30 } });
    expect(videoOnly).not.toHaveProperty("live");
    await app!.close();
    await bench({ formula: GRATUIT, ...live(true, true) });
    expect(await status()).toMatchObject({ video: { available: false, limit: 0, remaining: 0 }, live: { available: false, limit: 0 } });
  });

  // Adapté le 30 décembre 2026 : la vidéo et le miroir ont chacun leur accord (textes de l'avocat différents) ; la lecture les
  // donne séparément, et la base garde ce que chacun couvre.
  it("donner l'un ne donne pas l'autre ; retirer l'un laisse l'autre", async () => {
    const fake = await bench({ ...live(true, true), profile: { ...BOTH_CONSENTS, live_consent_version: null, live_consent_accepted_at: null } });
    const none = { given: false, version: TRYON_LIVE_CONSENT_VERSION };
    expect((await call("GET", "consent")).json()).toEqual({ consent: { given: true, version: TRYON_CONSENT_VERSION }, video: none, live: none });
    expect((await call("POST", "consent", { version: "2020-01-v1", mode: "live" })).json().error).toBe("tryon_consent_outdated");
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "live" })).json()).toEqual({ consent });
    // `imagesLeft` : l'accord photo seul (tests/effacerEssais.test.ts).
    expect((await call("DELETE", "consent")).json()).toEqual({ consent: { required: true, version: TRYON_CONSENT_VERSION }, imagesLeft: false });
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ age_status: "adult", consent_withdrawn_at: NOW.toISOString(), live_consent_withdrawn_at: null, live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+live` });
    // Le miroir accepté n'ouvre pas la vidéo.
    expect((await call("GET", "consent")).json()).toMatchObject({ video: { given: false }, live: { given: true } });
    expect(await status()).toMatchObject({ video: { consent: { required: true } }, live: { consent } });
    expect((await call("DELETE", "consent?mode=live")).json()).toEqual({ consent: { required: true, version: TRYON_LIVE_CONSENT_VERSION } });
    expect(fake.table("tryon_profiles")[0]!.live_consent_withdrawn_at).toBe(NOW.toISOString());
    expect((await call("DELETE", "consent?mode=autre")).statusCode).toBe(400);
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "autre" })).statusCode).toBe(400);
  });

  it("éteints : rien à accepter, mais un consentement donné se lit et se retire toujours", async () => {
    const fake = await bench();
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "live" })).statusCode).toBe(503);
    expect((await call("GET", "consent")).json().live).toEqual({ given: true, version: TRYON_LIVE_CONSENT_VERSION });
    expect((await call("DELETE", "consent", { mode: "live" })).statusCode).toBe(200);
    // Le retrait du miroir laisse la vidéo, et l'inverse ; le dernier retiré date le retrait.
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+video`, live_consent_withdrawn_at: null });
    expect((await call("GET", "consent")).json()).toMatchObject({ video: { given: true } });
    expect((await call("DELETE", "consent?mode=video")).statusCode).toBe(200);
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ live_consent_withdrawn_at: NOW.toISOString(), consent_withdrawn_at: null });
    expect((await call("GET", "consent")).json()).toEqual({ consent: { given: true, version: TRYON_CONSENT_VERSION } });
  });

  it("les deux acceptés l'un après l'autre se cumulent ; un accord d'un ancien texte ne vaut plus et ne se cumule pas", async () => {
    const fake = await bench({ ...live(true, true), profile: { ...BOTH_CONSENTS, live_consent_version: null, live_consent_accepted_at: null } });
    for (const mode of ["video", "live"]) expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode })).json()).toEqual({ consent });
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+video+live` });
    expect(await status()).toMatchObject({ video: { consent }, live: { consent } });
    // L'ancien texte (« 2026-12-v1 ») valait pour les deux modes : il se lit comme donné, mais tout est à redemander.
    fake.table("tryon_profiles")[0]!.live_consent_version = "2026-12-v1";
    expect((await call("GET", "consent")).json()).toMatchObject({ video: { given: true }, live: { given: true } });
    expect(await status()).toMatchObject({ video: { consent: { required: true } }, live: { consent: { required: true } } });
    await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "live" });
    expect(fake.table("tryon_profiles")[0]).toMatchObject({ live_consent_version: `${TRYON_LIVE_CONSENT_VERSION}+live` });
  });

  it("un mode éteint ne s'accepte pas, même si l'autre est allumé", async () => {
    await bench({ ...live(true, false), profile: { ...BOTH_CONSENTS, live_consent_version: null, live_consent_accepted_at: null } });
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "live" })).statusCode).toBe(503);
    expect((await call("POST", "consent", { version: TRYON_LIVE_CONSENT_VERSION, mode: "video" })).statusCode).toBe(200);
  });

  it("base sans les colonnes de 0063 : le retrait répond sans erreur", async () => {
    await bench({ db: { missingColumns: { tryon_profiles: ["live_consent_version", "live_consent_accepted_at", "live_consent_withdrawn_at"] } } });
    expect((await call("DELETE", "consent?mode=live")).statusCode).toBe(200);
  });
});
