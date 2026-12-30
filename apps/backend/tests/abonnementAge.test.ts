import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SUBSCRIPTION_MINIMUM_AGE, type MembershipStatus } from "@monapp/shared-types";
import { resetAlertsForTests } from "../src/lib/alerts.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { signed, transaction } from "./fakeApple.js";
import { ALICE, membershipApp, restoreSwitches, switches, type MembershipSetup } from "./fakeMembership.js";

// Les abonnements à 18 ans partout (décision du fondateur, 30 décembre 2026) : la date de naissance demandée avant l'achat, et un
// paiement déjà fait chez Apple jamais perdu. Sans base ni réseau.

type World = Awaited<ReturnType<typeof membershipApp>>;
const read = async (world: World) => (await world.app.inject({ method: "GET", url: "/api/membership" })).json<MembershipStatus>();
const tell = (world: World, payload: unknown) => world.app.inject({ method: "POST", url: "/api/membership/age", payload: payload as object });
const buy = (world: World) => world.app.inject({ method: "POST", url: "/api/membership/apple", payload: { transaction: signed(transaction({})) } });
const alerts = (world: World) => world.lines.filter((line) => line.includes("abonnement_age"));
/** Une date de naissance, `years` ans avant aujourd'hui, décalée de `days` jours. */
function born(years: number, days = 0): string {
  const day = new Date(Date.now() + days * 86_400_000);
  day.setUTCFullYear(day.getUTCFullYear() - years);
  return day.toISOString().slice(0, 10);
}
const world = (setup: MembershipSetup = {}) => membershipApp(setup);

beforeEach(() => {
  resetAlertsForTests();
  switches({ SUBSCRIPTIONS_ENABLED: true, SUBSCRIPTIONS_SANDBOX_ENABLED: true });
});
afterEach(restoreSwitches);

describe("l'âge d'un abonnement", () => {
  it("18 ans, jamais moins ; abonnements éteints : ni question, ni réponse", async () => {
    expect(SUBSCRIPTION_MINIMUM_AGE).toBe(18);
    switches();
    const off = await world();
    expect(await read(off)).not.toHaveProperty("subscriptionAge");
    expect((await tell(off, { birthDate: born(30) })).statusCode).toBe(404);
  });

  it("majeur : noté une seule fois, sans la date, dans la base comme au journal", async () => {
    const one = await world();
    expect((await read(one)).subscriptionAge).toBe("unknown");
    const birthDate = born(18, -2);
    const answer = await tell(one, { birthDate });
    expect([answer.statusCode, answer.json()]).toEqual([200, { subscriptionAge: "adult" }]);
    expect((await read(one)).subscriptionAge).toBe("adult");
    expect(one.fake.table("tryon_profiles")).toEqual([expect.objectContaining({ user_id: ALICE, age_status: "adult" })]);
    expect(JSON.stringify([one.fake.table("tryon_profiles"), one.lines])).not.toContain(birthDate);
    expect((await tell(one, { birthDate: born(12) })).statusCode).toBe(409);
    expect((await read(one)).subscriptionAge).toBe("adult");
  });

  it("la veille des 18 ans : mineur, et une seconde date ne le corrige pas", async () => {
    const one = await world();
    expect((await tell(one, { birthDate: born(18, 2) })).json()).toEqual({ subscriptionAge: "minor" });
    expect((await tell(one, { birthDate: born(40) })).statusCode).toBe(409);
    expect((await read(one)).subscriptionAge).toBe("minor");
  });

  it("date impossible, corps inconnu, base en panne : refusé sans rien noter", async () => {
    const one = await world();
    for (const payload of [{ birthDate: "2001-02-30" }, { birthDate: born(-3) }, {}, { birthDate: born(30), age: 40 }]) expect((await tell(one, payload)).statusCode, JSON.stringify(payload)).toBe(400);
    expect(one.fake.table("tryon_profiles")).toEqual([]);
    const down = await world({ down: new Set(["tryon_set_age"]) });
    expect((await tell(down, { birthDate: born(30) })).statusCode).toBe(503);
  });

  it("cinq essais par heure", async () => {
    const one = await world();
    vi.stubEnv("NODE_ENV", "development");
    try {
      for (let index = 0; index < RATE_LIMITS.subscriptionAge.max; index += 1) expect((await tell(one, {})).statusCode).toBe(400);
      expect((await tell(one, { birthDate: born(30) })).statusCode).toBe(429);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("un paiement déjà fait chez Apple n'est jamais perdu", () => {
  it("âge inconnu ou mineur : l'achat est inscrit, la formule ouverte, et une alerte part, sans dire qui", async () => {
    for (const [birthDate, age] of [[null, "inconnu"], [born(16), "mineur"]] as const) {
      resetAlertsForTests();
      const one = await world();
      if (birthDate) await tell(one, { birthDate });
      const answer = await buy(one);
      expect([answer.statusCode, answer.json().result, answer.json().formula]).toEqual([200, "applied", "video"]);
      expect(one.applied()).toHaveLength(1);
      expect(alerts(one)).toHaveLength(1);
      expect(JSON.parse(alerts(one)[0]!)).toMatchObject({ alerte: "abonnement_age", age });
      expect(alerts(one)[0]).not.toContain(ALICE);
    }
  });

  it("majeur : aucune alerte ; âge illisible : l'achat est inscrit quand même", async () => {
    const one = await world();
    await tell(one, { birthDate: born(30) });
    expect((await buy(one)).json().result).toBe("applied");
    expect(alerts(one)).toEqual([]);
    const down = await world({ down: new Set(["tryon_profiles"]) });
    expect((await buy(down)).json().result).toBe("applied");
    expect(down.applied()).toHaveLength(1);
  });
});
