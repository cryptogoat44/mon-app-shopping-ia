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

  it("serveur sans formules, ou réponse illisible : rien ; hors ligne : l'état connu reste", async () => {
    const { store, ApiError } = await modules();
    authorizedFetch.mockResolvedValueOnce(json(FREE));
    await store.ensureMembership("a");
    authorizedFetch.mockRejectedValueOnce(new TypeError("Network request failed"));
    await expect(store.refreshMembership()).rejects.toThrow();
    expect(store.membership()).toEqual(FREE);
    authorizedFetch.mockRejectedValueOnce(new ApiError(404, { error: "not_found", message: "Absent" }));
    expect(await store.refreshMembership()).toBeNull();
    authorizedFetch.mockResolvedValueOnce(json({ formula: "gratuit" }));
    expect(await store.refreshMembership()).toBeNull();
    expect(store.membership()).toBeNull();
  });
});
