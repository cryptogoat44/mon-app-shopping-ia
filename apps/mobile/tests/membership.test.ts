import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus } from "@monapp/shared-types";
import { readAppleTransaction, readMembership } from "../src/lib/membership-read";

// Les formules : rien n'est cru sur parole, et rien ne s'affiche quand le serveur ne les a pas.
const { authorizedFetch } = vi.hoisted(() => ({ authorizedFetch: vi.fn() }));
vi.mock("../src/lib/api", () => ({ authorizedFetch }));

const FREE: MembershipStatus = {
  formula: "gratuit",
  periodEnd: "2027-01-13T23:00:00.000Z",
  resetsOn: "2027-01-14",
  willRenew: null,
  searches: { limit: 250, remaining: 212 },
  photos: { limit: 5, remaining: 3 },
  videos: null,
  live: null,
  purchaseBonus: { searches: 100, photos: 5 },
  offers: [
    { formula: "video", productId: "spotto.video.mensuel", photos: 100, videos: 30, liveMinutes: 0, fairUseSearches: 500 },
    { formula: "miroir", productId: "spotto.miroir.mensuel", photos: 200, videos: 50, liveMinutes: 30, fairUseSearches: 500 },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function modules() {
  vi.resetModules();
  const store = await import("../src/lib/membership");
  const api = await import("../src/lib/membership-api");
  const { ApiError } = await import("../src/lib/api-error");
  return { store, api, ApiError };
}

beforeEach(() => {
  authorizedFetch.mockReset();
});

describe("lecture stricte", () => {
  it("accepte la forme exacte, avec ou sans compteurs", () => {
    expect(readMembership(FREE)).toEqual(FREE);
    const member = { ...FREE, formula: "miroir", willRenew: true, searches: null, live: { limit: 1800, remaining: 1125 }, purchaseBonus: null, offers: [] };
    expect(readMembership(member)).toEqual(member);
  });

  it("les champs d'un serveur récent : lus ; absents ou illisibles (serveur plus ancien), le reste se lit quand même", () => {
    const recent = { ...FREE, formula: "miroir", willRenew: true, searches: null, nextFormula: "video", paidWithApple: true, fairUseSearches: 600, subscriptionAge: "adult" };
    expect(readMembership(recent)).toEqual(recent);
    expect(readMembership({ ...recent, nextFormula: null, paidWithApple: false, fairUseSearches: null })).toMatchObject({ nextFormula: null, paidWithApple: false, fairUseSearches: null });
    const { nextFormula: _next, paidWithApple: _paid, fairUseSearches: _cap, subscriptionAge: _age, ...older } = recent;
    expect(readMembership(older)).toEqual(older);
    expect(readMembership({ ...recent, nextFormula: "gratuit", paidWithApple: "oui", fairUseSearches: -1, subscriptionAge: 30 })).toEqual(older);
  });

  it("l'âge avant un abonnement : la date part une fois, « majeur » ou « mineur » revient", async () => {
    const { api } = await modules();
    authorizedFetch.mockResolvedValueOnce(json({ subscriptionAge: "adult" })).mockResolvedValueOnce(json({ subscriptionAge: "unknown" }));
    await expect(api.sendSubscriptionAge("1994-05-14")).resolves.toBe("adult");
    expect(authorizedFetch).toHaveBeenCalledWith("/api/membership/age", { method: "POST", body: '{"birthDate":"1994-05-14"}' });
    await expect(api.sendSubscriptionAge("1994-05-14")).rejects.toThrow("membership_response_unreadable");
  });

  it("les baisses à venir : lues une par une ; une ligne illisible, ou une hausse, ne se dit pas", () => {
    const drop = { kind: "photos", from: 100, to: 80 };
    expect(readMembership({ ...FREE, quotaDrops: [drop] })).toEqual({ ...FREE, quotaDrops: [drop] });
    expect(readMembership({ ...FREE, quotaDrops: [drop, { kind: "autre", from: 2, to: 1 }, { kind: "videos", from: 1, to: 2 }, null] })?.quotaDrops).toEqual([drop]);
    for (const quotaDrops of [[], "non", null, [{ kind: "photos", from: 100, to: -1 }]]) expect(readMembership({ ...FREE, quotaDrops })).toEqual(FREE);
  });

  it("refuse tout le reste", () => {
    for (const change of [
      { formula: "or" },
      { periodEnd: "demain" },
      { resetsOn: "14/01/2027" },
      { willRenew: "oui" },
      { searches: { limit: 5, remaining: 6 } },
      { searches: undefined },
      { photos: { limit: -1, remaining: -1 } },
      { purchaseBonus: { searches: 100 } },
      { offers: null },
      { offers: [{ ...FREE.offers[0], formula: "gratuit" }] },
      { offers: [{ ...FREE.offers[0], productId: "a b" }] },
    ])
      expect(readMembership({ ...FREE, ...change })).toBeNull();
    expect(readMembership(null)).toBeNull();
    expect(readAppleTransaction({ result: "applied", formula: "video" })).toEqual({ result: "applied", formula: "video" });
    expect(readAppleTransaction({ result: "ok", formula: "video" })).toBeNull();
  });
});

describe("état partagé", () => {
  it("une seule demande par compte ; remis à inconnu au changement de compte", async () => {
    const { store } = await modules();
    expect(store.membership()).toBeNull();
    authorizedFetch.mockImplementation(async () => json(FREE));
    await Promise.all([store.ensureMembership("a"), store.ensureMembership("a")]);
    expect(authorizedFetch).toHaveBeenCalledTimes(1);
    expect(store.membership()).toEqual(FREE);
    await store.ensureMembership(null);
    expect(store.membership()).toBeNull();
  });

  // Relecture : une réponse illisible, un 503 ou un 429 effaçaient l'état connu, et arrêtaient le suivi des achats pendant un
  // paiement. Seul un 404 dit « ce serveur n'a pas les formules ».
  it("serveur sans formules (404) : rien ; hors ligne, en panne, trop d'appels, session, réponse illisible : l'état connu reste", async () => {
    const { store, ApiError } = await modules();
    authorizedFetch.mockResolvedValueOnce(json(FREE));
    await store.ensureMembership("a");
    const refused = (status: number, error = "indisponible") => new ApiError(status, { error, message: "Non" });
    for (const failure of [new TypeError("Network request failed"), refused(503, "membership_unreadable"), refused(500), refused(429), refused(401)]) {
      authorizedFetch.mockRejectedValueOnce(failure);
      await expect(store.refreshMembership()).rejects.toThrow();
      expect(store.membership()).toEqual(FREE);
    }
    authorizedFetch.mockResolvedValueOnce(json({ formula: "gratuit" }));
    await expect(store.refreshMembership()).rejects.toThrow();
    expect(store.membership()).toEqual(FREE);
    authorizedFetch.mockRejectedValueOnce(refused(404, "not_found"));
    expect(await store.refreshMembership()).toBeNull();
    expect(store.membership()).toBeNull();
  });

  it("la réponse du compte d'avant, arrivée après le changement : jamais montrée au suivant", async () => {
    const { store } = await modules();
    let answer = (_response: Response) => {};
    authorizedFetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    void store.ensureMembership("a");
    await store.ensureMembership(null);
    answer(json(FREE));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.membership()).toBeNull();
  });

  it("app ouverte pendant une panne : rien d'inventé, et la question est reposée au prochain appel", async () => {
    const { store, ApiError } = await modules();
    authorizedFetch.mockRejectedValueOnce(new ApiError(503, { error: "membership_unreadable", message: "Non" }));
    await store.ensureMembership("a").catch(() => undefined);
    expect(store.membership()).toBeNull();
    authorizedFetch.mockResolvedValueOnce(json(FREE));
    await store.ensureMembership("a");
    expect(store.membership()).toEqual(FREE);
  });

  it("« on ne sait pas encore » : pendant la première lecture d'un compte seulement", async () => {
    const { store } = await modules();
    const seen: boolean[] = [];
    store.onMembership(() => seen.push(store.membershipReading()));
    expect(store.membershipReading()).toBe(false);
    authorizedFetch.mockImplementation(async () => json(FREE));
    const first = store.ensureMembership("a");
    expect(store.membershipReading()).toBe(true);
    await first;
    expect(store.membershipReading()).toBe(false);
    seen.length = 0;
    await store.refreshMembership();
    expect(seen).not.toContain(true);
    const other = store.ensureMembership("b");
    expect(store.membershipReading()).toBe(true);
    await other;
    expect(store.membershipReading()).toBe(false);
  });

  it("reprise après une résiliation : « Se termine le… » n'est plus annoncé, jusqu'à ce que le serveur en sache plus", async () => {
    const { store } = await modules();
    const ending = { ...FREE, formula: "video", willRenew: false } as MembershipStatus;
    authorizedFetch.mockImplementation(async () => json(ending));
    await store.ensureMembership("a");
    expect(store.membership()?.willRenew).toBe(false);
    store.renewalUnknownAfterPurchase();
    expect(store.membership()?.willRenew).toBeNull();
    await store.refreshMembership();
    expect(store.membership()?.willRenew).toBeNull();
    // Une formule moins chère choisie dans l'app : la suite connue d'avant l'achat n'est pas redite, la nouvelle l'est dès qu'elle arrive.
    authorizedFetch.mockImplementation(async () => json({ ...ending, formula: "miroir", willRenew: true, nextFormula: null }));
    await store.refreshMembership();
    store.renewalUnknownAfterPurchase();
    expect(store.membership()).toMatchObject({ willRenew: null, nextFormula: null });
    authorizedFetch.mockImplementation(async () => json({ ...ending, formula: "miroir", willRenew: true, nextFormula: "video" }));
    await store.refreshMembership();
    expect(store.membership()).toMatchObject({ willRenew: true, nextFormula: "video" });
    // Apple l'a dit au serveur ; puis une nouvelle résiliation se voit de nouveau.
    authorizedFetch.mockImplementation(async () => json({ ...ending, willRenew: true }));
    await store.refreshMembership();
    expect(store.membership()?.willRenew).toBe(true);
    authorizedFetch.mockImplementation(async () => json(ending));
    await store.refreshMembership();
    expect(store.membership()?.willRenew).toBe(false);
    // Un membre sans abonnement : rien à masquer.
    authorizedFetch.mockImplementation(async () => json(FREE));
    await store.ensureMembership("b");
    store.renewalUnknownAfterPurchase();
    expect(store.membership()).toEqual(FREE);
  });
});
