import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPLE_PURCHASE_INVALID_ERROR, APPLE_PURCHASE_OTHER_MEMBER_ERROR, type MembershipOffer, type MembershipStatus } from "@monapp/shared-types";

// Les formules vues de l'app (GET /api/membership) et l'achat donné par
// l'iPhone (POST /api/membership/apple), sans base ni réseau. Les achats sont
// signés par une fausse autorité (fakeApple.ts), les fonctions de la base sont
// imitées (fakeMembership.ts).

import { buildApp } from "../src/app.js";
import { AUTH_UNAVAILABLE_MESSAGE } from "../src/plugins/auth.js";
import { localizeMessage } from "../src/lib/messages.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { DEFAULT_FASHN_API_BASE_URL, type TryonConfigState } from "../src/lib/tryon/config.js";
import { certificate, DAY, FAKE, HOUR, notification, signed, STORE_SIGNER_MARK, transaction } from "./fakeApple.js";
import { ALICE, BOB, liveSwitches, membershipApp, restoreSwitches, switches, type MembershipSetup } from "./fakeMembership.js";

const NOW = Date.now();
const TRYON_ON: TryonConfigState = {
  state: "ready",
  config: {
    provider: "fake",
    apiKey: null,
    apiBaseUrl: DEFAULT_FASHN_API_BASE_URL,
    freePerMonth: 5,
    bonusPerPurchase: 5,
    bonusValidityDays: 365,
    requireBuyLink: true,
    monthlyBudgetUsd: 100,
    alertThreshold: 0.8,
    pricePerCreditUsd: 0.075,
    minProviderCredits: 20,
    timeZone: "Europe/Paris",
  },
};

type World = Awaited<ReturnType<typeof membershipApp>>;
const read = (world: World) => world.app.inject({ method: "GET", url: "/api/membership" });
const present = (world: World, changes: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  world.app.inject({ method: "POST", url: "/api/membership/apple", payload: { transaction: signed(transaction(changes)) }, headers });
/** L'essayage est allumé dans la base et dans les réglages. */
async function withTryon(setup: MembershipSetup = {}, flag = true): Promise<World> {
  const world = await membershipApp({ tryonConfig: TRYON_ON, ...setup });
  world.fake.table("feature_flags").push({ key: "tryon", enabled: flag });
  return world;
}

beforeEach(() => switches());
afterEach(restoreSwitches);

describe("tout éteint, ou sans la migration 0063 : le serveur d'avant", () => {
  it("abonnements coupés : les deux adresses des achats n'existent pas, même sans compte, et la base n'est pas lue", async () => {
    const app = await buildApp({ logger: false });
    const unknown = await app.inject({ method: "POST", url: "/api/adresse-inconnue", payload: {} });
    for (const [url, payload] of [
      ["/api/membership/apple", { transaction: signed(transaction()) }],
      ["/api/membership/apple", {}],
      ["/api/apple/notifications", { signedPayload: "bonjour" }],
    ] as const) {
      const answer = await app.inject({ method: "POST", url, payload });
      expect(answer.statusCode, url).toBe(404);
      expect(answer.json(), url).toEqual(unknown.json());
    }
    await app.close();
    const world = await membershipApp();
    expect((await present(world)).statusCode).toBe(404);
    expect(world.calls).toEqual([]);
  });

  it("sans 0063 : 404 partout, même abonnements allumés ; aucune autre lecture que la sonde", async () => {
    switches({ SUBSCRIPTIONS_ENABLED: true, AFFILIATE_ENABLED: true });
    const world = await withTryon({ without0063: true });
    expect((await read(world)).statusCode).toBe(404);
    expect((await present(world)).statusCode).toBe(404);
    expect((await world.app.inject({ method: "POST", url: "/api/apple/notifications", payload: { signedPayload: "x" } })).statusCode).toBe(404);
    expect(world.calls.map((call) => call.fn)).toEqual(["member_formulas_version"]);
    // Sans compte aussi : 404, pas 401, comme une adresse qui n'existe pas.
    expect((await read(await membershipApp({ without0063: true, userId: null }))).statusCode).toBe(404);
  });

  it("base injoignable : 503, jamais « cette adresse n'existe pas » (l'app et Apple réessaient)", async () => {
    switches({ SUBSCRIPTIONS_ENABLED: true });
    const world = await membershipApp({ down: new Set(["member_formulas_version"]) });
    for (const answer of [await read(world), await present(world), await world.app.inject({ method: "POST", url: "/api/apple/notifications", payload: { signedPayload: "x" } })]) {
      expect(answer.statusCode).toBe(503);
      expect(answer.json()).toEqual({ error: "membership_unreadable", message: AUTH_UNAVAILABLE_MESSAGE });
    }
  });
});

describe("GET /api/membership", () => {
  it("compte gratuit, tout le reste éteint : le compteur des recherches et le jour où il repart, à Paris", async () => {
    const world = await membershipApp();
    const answer = await read(world);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.json()).toEqual({
      formula: "gratuit",
      // Minuit à Paris le 1er mai : encore le 30 avril en temps universel.
      periodEnd: "2031-04-30T22:00:00.000Z",
      resetsOn: "2031-05-01",
      willRenew: null,
      nextFormula: null,
      paidWithApple: false,
      fairUseSearches: null,
      searches: { limit: 250, remaining: 247 },
      photos: null,
      videos: null,
      live: null,
      purchaseBonus: null,
      offers: [],
    } satisfies MembershipStatus);
    expect(world.calls.find((call) => call.fn === "serpapi_quota_v3")?.args).toMatchObject({ p_reserve: false });
    expect(world.calls.some((call) => call.fn === "tryon_remaining_v2")).toBe(false);
  });

  it("sans compte : 401", async () => {
    expect((await read(await membershipApp({ userId: null }))).statusCode).toBe(401);
  });

  it("essais : seulement si les deux interrupteurs de l'essayage sont allumés ; rien pour ce qui n'est pas dans la formule", async () => {
    expect((await read(await withTryon())).json()).toMatchObject({ photos: { limit: 5, remaining: 3 }, videos: null, live: null });
    expect((await read(await withTryon({}, false))).json()).toMatchObject({ photos: null, videos: null, live: null });
    expect((await read(await withTryon({ tryonConfig: { state: "off" } }))).json()).toMatchObject({ photos: null, videos: null, live: null });
  });

  it("abonnée au miroir : aucun compteur de recherches ; la vidéo et le direct ont chacun leur interrupteur", async () => {
    const videos = { limit: 50, remaining: 50 };
    const live = { limit: 1800, remaining: 1800 };
    for (const [liveConfig, expected] of [
      [liveSwitches(false, false), { videos: null, live: null }],
      [liveSwitches(true, false), { videos, live: null }],
      [liveSwitches(false, true), { videos: null, live }],
      [liveSwitches(true, true), { videos, live }],
      // Allumés mais mal réglés (fournisseur inconnu) : le serveur les refuse, donc aucun compteur.
      [liveSwitches(true, true, "inconnu"), { videos: null, live: null }],
    ] as const) {
      switches({ SUBSCRIPTIONS_ENABLED: true });
      const world = await withTryon({ liveConfig });
      await present(world, { productId: "spotto.miroir.mensuel" });
      expect((await read(world)).json()).toMatchObject({ formula: "miroir", searches: null, photos: { limit: 200, remaining: 198 }, ...expected });
      // Abonnements recoupés : tout le monde est gratuit, et rien n'est en vente.
      switches();
      expect((await read(world)).json()).toMatchObject({ formula: "gratuit", searches: { limit: 250 }, videos: null, live: null, offers: [] });
    }
  });

  it("abonnée : payée chez Apple, renouvellement pas encore connu ; le vrai plafond de recherches, bonus reçus compris", async () => {
    switches({ SUBSCRIPTIONS_ENABLED: true });
    const world = await membershipApp();
    await present(world, { productId: "spotto.miroir.mensuel" });
    expect((await read(world)).json()).toMatchObject({ willRenew: null, paidWithApple: true, nextFormula: null, searches: null, fairUseSearches: 500 });
    world.fake.table("purchase_bonuses").push({ user_id: ALICE, searches: 100 });
    expect((await read(world)).json()).toMatchObject({ searches: null, fairUseSearches: 600 });
    // Compte gratuit : son compteur le dit déjà.
    switches();
    expect((await read(world)).json()).toMatchObject({ searches: { limit: 350 }, fairUseSearches: null, paidWithApple: false });
  });

  describe("un quota qui baisse (migration 0074) : dit avant le renouvellement", () => {
    const change = { starts_at: "2031-04-30T22:00:00+00:00", searches: 500, next_searches: 400, photos: 200, next_photos: 150, videos: 50, next_videos: 50, live_minutes: 30, next_live_minutes: 45 };
    const subscribed = async (setup: MembershipSetup) => {
      switches({ SUBSCRIPTIONS_ENABLED: true });
      const world = await withTryon({ liveConfig: liveSwitches(true, true), ...setup });
      await present(world, { productId: "spotto.miroir.mensuel" });
      return world;
    };

    it("ce qui baisse, jamais ce qui reste pareil ou monte", async () => {
      const world = await subscribed({ quotaChange: [change] });
      expect((await read(world)).json()).toMatchObject({ quotaDrops: [{ kind: "photos", from: 200, to: 150 }, { kind: "searches", from: 500, to: 400 }] });
      expect(world.calls.filter((call) => call.fn === "member_quota_change").map((call) => call.args)).toEqual([{ p_user_id: ALICE, p_subscriptions: true }]);
    });

    it("essayage éteint : seulement les recherches", async () => {
      const world = await subscribed({ quotaChange: [change], tryonConfig: { state: "off" } });
      expect((await read(world)).json().quotaDrops).toEqual([{ kind: "searches", from: 500, to: 400 }]);
    });

    it("rien ne baisse, base sans 0074, ou lecture en panne : aucune annonce, et la formule se lit quand même", async () => {
      for (const setup of [{ quotaChange: [] }, {}, { down: new Set(["member_quota_change"]) }]) {
        const answer = await read(await subscribed(setup));
        expect(answer.statusCode).toBe(200);
        expect(answer.json()).toMatchObject({ formula: "miroir" });
        expect(answer.json()).not.toHaveProperty("quotaDrops");
      }
    });

    it("compte gratuit : la base n'est même pas interrogée (une baisse y compte tout de suite)", async () => {
      const world = await membershipApp({ quotaChange: [change] });
      expect((await read(world)).json()).not.toHaveProperty("quotaDrops");
      expect(world.calls.some((call) => call.fn === "member_quota_change")).toBe(false);
    });
  });

  it("les champs ajoutés sont facultatifs : la réponse d'un serveur plus ancien reste valable", () => {
    const older: MembershipStatus = { formula: "video", periodEnd: "", resetsOn: "", willRenew: true, searches: null, photos: null, videos: null, live: null, purchaseBonus: null, offers: [] };
    expect(older).not.toHaveProperty("nextFormula");
  });

  it("bonus d'achat : montré seulement quand l'affiliation ET la récompense sont allumées", async () => {
    switches({ AFFILIATE_ENABLED: true, PURCHASE_REWARDS_ENABLED: true });
    expect((await read(await membershipApp())).json()).toMatchObject({ purchaseBonus: { searches: 100, photos: 5 } });
    for (const one of [{ AFFILIATE_ENABLED: true }, { PURCHASE_REWARDS_ENABLED: true }]) {
      switches({ AFFILIATE_ENABLED: false, PURCHASE_REWARDS_ENABLED: false, ...one });
      expect((await read(await membershipApp())).json().purchaseBonus, JSON.stringify(one)).toBeNull();
    }
  });

  it("abonnements en vente : les nombres de la base, à jour sans mise en ligne", async () => {
    switches({ SUBSCRIPTIONS_ENABLED: true });
    const world = await membershipApp();
    expect((await read(world)).json().offers).toEqual([
      { formula: "video", productId: "spotto.video.mensuel", photos: 100, videos: 30, liveMinutes: 0, fairUseSearches: 500 },
      { formula: "miroir", productId: "spotto.miroir.mensuel", photos: 200, videos: 50, liveMinutes: 30, fairUseSearches: 500 },
    ]);
    // Miroir éteint : pas de durée de séance. Allumé : dite pour la seule formule qui l'ouvre (règle de l'avocat, avant l'achat).
    const live = await membershipApp({ liveConfig: liveSwitches(true, true) });
    expect((await read(live)).json().offers.map((offer: MembershipOffer) => offer.liveSessionSeconds)).toEqual([undefined, 180]);
    world.fake.table("formula_settings").find((row) => row.formula === "video")!.photos = 80;
    expect((await read(world)).json().offers[0]).toMatchObject({ photos: 80 });
  });

  it("une seule lecture en panne : 503, jamais un compteur manquant pris pour « sans limite »", async () => {
    switches({ SUBSCRIPTIONS_ENABLED: true });
    for (const broken of ["member_formula", "serpapi_quota_v3", "tryon_remaining_v2", "formula_settings"]) {
      const world = await withTryon({ down: new Set([broken]) });
      const answer = await read(world);
      expect(answer.statusCode, broken).toBe(503);
      expect(answer.json().error, broken).toBe("membership_unreadable");
    }
  });
});

describe("POST /api/membership/apple", () => {
  beforeEach(() => switches({ SUBSCRIPTIONS_ENABLED: true }));

  it("achat en cours : la formule est ouverte ; le présenter encore ne change rien", async () => {
    const world = await membershipApp();
    const purchase = { productId: "spotto.miroir.mensuel", appAccountToken: ALICE.toUpperCase() };
    for (let i = 0; i < 2; i += 1) {
      const answer = await present(world, purchase);
      expect(answer.statusCode).toBe(200);
      expect(answer.json()).toEqual({ result: "applied", formula: "miroir" });
    }
    // Une ligne par transaction d'Apple (avant : une par abonnement, dans member_entitlements).
    expect(world.fake.table("apple_transactions")).toHaveLength(1);
    expect(world.applied()[0]).toEqual({
      p_user_id: ALICE,
      p_original_transaction_id: "3000",
      p_transaction_id: "3001",
      p_product_id: "spotto.miroir.mensuel",
      p_entitlement: "miroir",
      p_period_started_at: expect.stringMatching(/Z$/),
      p_expires_at: expect.stringMatching(/Z$/),
      p_revoked_at: null,
      p_will_renew: null,
      p_renews_as: null,
      p_environment: "Production",
      p_signed_at: expect.stringMatching(/Z$/),
      p_from_deleted: false,
    });
    // Les mêmes noms que la fonction de la base : elle se retrouve par eux.
    const sql = readFileSync(join(__dirname, "../supabase/migrations/0063_formules.sql"), "utf8");
    const signature = sql.split("create or replace function subscription_apply(")[1]!.split(")")[0]!;
    expect(Object.keys(world.applied()[0]!)).toEqual([...signature.matchAll(/^\s+(p_\w+) /gm)].map((match) => match[1]));
  });

  it("terminé, remboursé ou remplacé : « not_active », sans rien écrire, avec la formule du moment", async () => {
    const world = await membershipApp();
    for (const changes of [{ purchaseDate: NOW - 31 * DAY, expiresDate: NOW - DAY }, { revocationDate: NOW - HOUR }, { isUpgraded: true }]) {
      const answer = await present(world, changes);
      expect(answer.statusCode).toBe(200);
      expect(answer.json()).toEqual({ result: "not_active", formula: "gratuit" });
    }
    expect(world.applied()).toEqual([]);
  });

  it("achat remboursé depuis, présenté avec son ancienne signature : la formule ne revient pas", async () => {
    const world = await membershipApp();
    const old = { signedDate: NOW - 2 * HOUR };
    await present(world, old);
    Object.assign(world.fake.table("apple_transactions")[0]!, { revoked_at: new Date(NOW - HOUR).toISOString(), signed_at: new Date(NOW - HOUR).toISOString() });
    expect((await present(world, old)).json()).toEqual({ result: "not_active", formula: "gratuit" });
  });

  it("abonnement d'un autre compte (écrit dans l'achat, ou déjà lié) : 409, dans la langue de l'app", async () => {
    const world = await membershipApp({ userId: BOB });
    const first = await present(world, { appAccountToken: ALICE });
    expect(first.statusCode).toBe(409);
    expect(world.applied()).toEqual([]);
    // La période d'avant est déjà au compte d'Alice, et rien ne s'est arrêté entre les deux.
    const start = new Date(NOW - 31 * DAY).toISOString();
    world.fake.table("apple_transactions").push({ transaction_id: "2999", original_transaction_id: "3000", user_id: ALICE, entitlement: "video", started_at: start, ends_at: new Date(NOW).toISOString(), revoked_at: null, signed_at: start });
    const second = await present(world);
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual(first.json());
    expect(second.json().error).toBe(APPLE_PURCHASE_OTHER_MEMBER_ERROR);
    expect(localizeMessage(second.json().message, 409, "en")).toBe("This subscription is already linked to another account. Sign in with that account to use it.");
    expect(world.subscription()).toMatchObject({ user_id: ALICE });
  });

  it("compte de l'achat supprimé depuis : le nouveau compte reprend l'abonnement ; jamais tant que l'ancien existe", async () => {
    const world = await membershipApp({ userId: BOB });
    expect((await present(world, { appAccountToken: ALICE })).statusCode).toBe(409);
    world.deleteAccount(ALICE);
    expect((await present(world, { appAccountToken: ALICE })).json()).toEqual({ result: "applied", formula: "video" });
    expect(world.subscription()).toMatchObject({ user_id: BOB });
    expect(world.applied().at(-1)).toMatchObject({ p_from_deleted: true });
    // Repris par un compte vivant : un troisième ne l'aura pas, même si l'achat nomme toujours le compte supprimé.
    const third = "c0000000-0000-4000-8000-000000000003";
    world.fake.table("profiles").push({ id: third });
    world.fake.table("apple_transactions")[0]!.user_id = third;
    expect((await present(world, { appAccountToken: ALICE })).statusCode).toBe(409);
    expect(world.subscription()).toMatchObject({ user_id: third });
  });

  it("paiement en retard, le compte de l'achat supprimé : l'abonnement reste au compte vivant qui l'a repris", async () => {
    const world = await membershipApp({ userId: BOB });
    world.deleteAccount(ALICE);
    const third = "c0000000-0000-4000-8000-000000000003";
    world.fake.table("profiles").push({ id: third });
    // Repris par un autre compte vivant, puis arrêté dix jours : le paiement d'après nomme toujours Alice.
    const day = (n: number) => new Date(NOW + n * DAY).toISOString();
    world.fake.table("apple_transactions").push({ transaction_id: "2999", original_transaction_id: "3000", user_id: third, entitlement: "video", started_at: day(-41), ends_at: day(-11), revoked_at: null, signed_at: day(-41) });
    expect((await present(world, { appAccountToken: ALICE })).statusCode).toBe(409);
    // Le même paiement, fait par le compte connecté lui-même : il suit qui paie.
    expect((await present(world, { appAccountToken: BOB })).json()).toEqual({ result: "applied", formula: "video" });
  });

  it("remboursé puis compte supprimé : l'ancienne signature n'ouvre rien au compte suivant", async () => {
    const world = await membershipApp({ userId: BOB });
    const old = { appAccountToken: ALICE, signedDate: NOW - 2 * HOUR };
    world.fake.table("apple_transactions").push({ transaction_id: "3001", original_transaction_id: "3000", user_id: ALICE, entitlement: "video", started_at: new Date(NOW - 5 * DAY).toISOString(), ends_at: new Date(NOW + 20 * DAY).toISOString(), revoked_at: new Date(NOW - HOUR).toISOString(), signed_at: new Date(NOW - HOUR).toISOString() });
    world.deleteAccount(ALICE);
    expect((await present(world, old)).json()).toEqual({ result: "not_active", formula: "gratuit" });
  });

  it("base en panne au moment de chercher ce compte : 503, jamais « il n'existe plus »", async () => {
    const world = await membershipApp({ userId: BOB, down: new Set(["profiles"]) });
    expect((await present(world, { appAccountToken: ALICE })).statusCode).toBe(503);
    expect(world.applied()).toEqual([]);
    world.down.clear();
    expect((await present(world, { appAccountToken: ALICE })).statusCode).toBe(409);
    expect(world.lines.join("\n")).not.toMatch(/a0000000|b0000000/);
  });

  it("achat d'essai (TestFlight, examen d'Apple) : refusé, sauf si son interrupteur est allumé", async () => {
    const world = await membershipApp();
    expect((await present(world, { environment: "Sandbox" })).statusCode).toBe(422);
    switches({ SUBSCRIPTIONS_ENABLED: true, SUBSCRIPTIONS_SANDBOX_ENABLED: true });
    expect((await present(world, { environment: "Sandbox" })).json()).toEqual({ result: "applied", formula: "video" });
  });

  it("achat qui n'est pas d'Apple ou pas à nous : 422 ; demande mal faite : 400 ; sans compte : 401", async () => {
    const world = await membershipApp();
    const forger = certificate({ subject: "Faux signataire", issuer: FAKE.authority, marks: [STORE_SIGNER_MARK] });
    const post = (payload: object) => world.app.inject({ method: "POST", url: "/api/membership/apple", payload });
    for (const text of ["bonjour", signed(transaction(), { key: forger.privateKey }), signed(transaction({ bundleId: "com.exemple.autre" })), signed(transaction({ productId: "spotto.autre" }))]) {
      const answer = await post({ transaction: text });
      expect(answer.statusCode).toBe(422);
      expect(answer.json().error).toBe(APPLE_PURCHASE_INVALID_ERROR);
      expect(localizeMessage(answer.json().message, 422, "en")).toBe("This purchase couldn't be verified.");
    }
    for (const payload of [{}, { transaction: 12 }, { transaction: "" }]) expect((await post(payload)).statusCode).toBe(400);
    expect(world.applied()).toEqual([]);
    expect((await present(await membershipApp({ userId: null }))).statusCode).toBe(401);
  });

  it("base en panne : 503, pour que l'app garde l'achat et le présente à nouveau", async () => {
    for (const broken of ["subscription_apply", "member_formula"]) {
      const world = await membershipApp({ down: new Set([broken]) });
      expect((await present(world)).statusCode, broken).toBe(503);
      world.down.clear();
      expect((await present(world)).json(), broken).toEqual({ result: "applied", formula: "video" });
    }
  });

  it("limites : par membre pour les achats, large pour les messages d'Apple", async () => {
    expect(RATE_LIMITS.applePurchase).toEqual({ max: 30, windowMs: HOUR });
    expect(RATE_LIMITS.appleNotification).toEqual({ max: 600, windowMs: 60_000 });
    const world = await membershipApp();
    const post = () => world.app.inject({ method: "POST", url: "/api/membership/apple", payload: { transaction: "bonjour" } });
    const mode = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      for (let i = 0; i < RATE_LIMITS.applePurchase.max; i += 1) expect((await post()).statusCode).toBe(422);
      expect((await post()).statusCode).toBe(429);
    } finally {
      process.env.NODE_ENV = mode;
    }
  });

  it("des centaines de faux messages ne font jamais refuser ceux d'Apple", async () => {
    const world = await membershipApp();
    const post = (signedPayload: string) => world.app.inject({ method: "POST", url: "/api/apple/notifications", payload: { signedPayload } });
    vi.stubEnv("NODE_ENV", "development");
    try {
      for (let index = 0; index < RATE_LIMITS.appleNotification.max; index += 1) expect((await post("bonjour")).statusCode).toBe(400);
      const refused = await post("bonjour");
      expect(refused.statusCode).toBe(429);
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
      expect((await post(notification("SUBSCRIBED", { transaction: { appAccountToken: ALICE } }))).statusCode).toBe(200);
      expect(world.subscription()).toMatchObject({ user_id: ALICE });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
