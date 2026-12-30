import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus } from "@monapp/shared-types";
import { createKnownMembershipStore, KNOWN_MEMBERSHIP_KEY } from "../src/lib/known-membership";
import type { KnownProfileStorage } from "../src/lib/known-profile";

// Le compteur des recherches arrivait avec la réponse du serveur : la page de Spotter descendait d'une ligne à chaque ouverture.
// La dernière formule lue est gardée sur le téléphone, pour ce compte seulement, et donne au compteur sa place dès le premier écran.
const { authorizedFetch } = vi.hoisted(() => ({ authorizedFetch: vi.fn() }));
vi.mock("../src/lib/api", () => ({ authorizedFetch }));

const FREE: MembershipStatus = {
  formula: "gratuit",
  periodEnd: "2027-01-13T23:00:00.000Z",
  resetsOn: "2027-01-14",
  willRenew: null,
  nextFormula: null,
  paidWithApple: false,
  fairUseSearches: null,
  searches: { limit: 250, remaining: 212 },
  photos: { limit: 5, remaining: 3 },
  videos: null,
  live: null,
  purchaseBonus: null,
  offers: [{ formula: "video", productId: "essai.video", photos: 100, videos: 30, liveMinutes: 0, fairUseSearches: 500 }],
};
const spent = { ...FREE, searches: { limit: 250, remaining: 211 } };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const NOW = Date.parse("2026-12-30T12:00:00Z");

function phone(initial: Record<string, string> = {}): KnownProfileStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => void (data[key] = value),
    removeItem: async (key) => void delete data[key],
  };
}

async function opened() {
  vi.resetModules();
  return { ...(await import("../src/lib/membership")), ...(await import("../src/lib/month-searches")), ...(await import("../src/lib/api-error")) };
}

beforeEach(() => {
  authorizedFetch.mockReset();
});

describe("la formule gardée (lib/known-membership.ts)", () => {
  it("relue pour le même compte ; jamais pour un autre, ni abîmée, ni d'un autre format", async () => {
    const storage = phone();
    const store = createKnownMembershipStore(storage);
    await store.keep("u1", FREE);
    expect(await store.read("u1")).toEqual(FREE);
    expect(await store.read("u2")).toBeNull();
    for (const raw of ["{pas du json", "null", JSON.stringify({ v: 2, owner: "u1", status: FREE }), JSON.stringify({ v: 1, owner: "u1", status: { ...FREE, searches: { limit: 1, remaining: 9 } } })]) {
      storage.data[KNOWN_MEMBERSHIP_KEY] = raw;
      expect(await store.read("u1")).toBeNull();
    }
  });

  it("effacée à la déconnexion, pour un autre compte, et quand le serveur n'a plus les formules", async () => {
    const storage = phone();
    const store = createKnownMembershipStore(storage);
    const kept = () => KNOWN_MEMBERSHIP_KEY in storage.data;
    await store.keep("u1", FREE);
    await store.keepOnly("u1");
    expect(kept()).toBe(true);
    for (const leave of [() => store.keepOnly("u2"), () => store.keepOnly(null), () => store.clear(), () => store.keep("u1", null)]) {
      await store.keep("u1", FREE);
      await leave();
      expect(kept()).toBe(false);
    }
  });

  it("le site : rien n'est lu ni gardé ; un stockage en panne ne bloque rien", async () => {
    const storage = phone();
    const site = createKnownMembershipStore(storage, false);
    await site.keep("u1", FREE);
    expect(storage.data).toEqual({});
    expect(source("lib/known-membership-store.ts")).toContain('createKnownMembershipStore(AsyncStorage, Platform.OS !== "web")');
    const broken = createKnownMembershipStore({ ...storage, getItem: async () => Promise.reject(new Error("illisible")) });
    expect(await broken.read("u1")).toBeNull();
  });
});

describe("à l'ouverture", () => {
  it("le compteur est là avant la réponse du serveur, et ne fait ensuite que changer de nombre", async () => {
    const app = await opened();
    let answer = (_response: Response) => {};
    authorizedFetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const counter = () => {
      const month = app.monthSearches(app.membership(), null, NOW, true);
      return month && app.counterNotice(month);
    };
    app.recallMembership("u1", FREE);
    expect(counter()).toMatchObject({ kind: "counter", remaining: 212 });
    // La question est posée quand même, et la première demande n'efface pas ce qui est montré.
    const asked = app.ensureMembership("u1");
    expect(authorizedFetch).toHaveBeenCalledTimes(1);
    expect(counter()).toMatchObject({ kind: "counter", remaining: 212 });
    answer(json(spent));
    await asked;
    expect(counter()).toMatchObject({ kind: "counter", remaining: 211 });
    // Gardée trop tard (le serveur a déjà répondu) : la réponse l'emporte.
    app.recallMembership("u1", FREE);
    expect(app.membership()).toEqual(spent);
    // Compte changé : plus rien du précédent.
    await app.ensureMembership(null);
    expect(app.membership()).toBeNull();
  });

  // Session refermée (ou autre compte) avant la toute première demande : la réponse gardée restait à l'écran du suivant.
  it("gardée pour un compte, elle ne se montre jamais au suivant, même si rien n'a encore été demandé pour lui", async () => {
    for (const next of [null, "u2"]) {
      const app = await opened();
      app.recallMembership("u1", FREE);
      authorizedFetch.mockRejectedValue(new TypeError("Network request failed"));
      await app.ensureMembership(next);
      expect(app.membership()).toBeNull();
      expect(app.membershipRecalled()).toBe(false);
      // Une lecture lente du téléphone, finie après le changement de compte, ne la ramène pas.
      if (next !== null) app.recallMembership("u1", FREE);
      expect(app.membership()).toBeNull();
    }
  });

  it("elle informe sans rien arrêter tant que le serveur n'a pas répondu, même après une lecture échouée", async () => {
    const app = await opened();
    app.recallMembership("u1", { ...FREE, searches: { limit: 250, remaining: 0 } });
    authorizedFetch.mockRejectedValueOnce(new TypeError("Network request failed"));
    await app.ensureMembership("u1");
    // Avant : la première lecture finie (`membershipReading`) suffisait, et la feuille « utilisées » s'ouvrait hors ligne.
    expect(app.membershipReading()).toBe(false);
    expect(app.membershipRecalled()).toBe(true);
    authorizedFetch.mockResolvedValueOnce(json(spent));
    await app.refreshMembership();
    expect(app.membershipRecalled()).toBe(false);
    expect(source("lib/use-search-limits.ts")).toContain("reached: !recalled && monthReached(month)");
  });

  it("hors ligne, le dernier nombre connu reste ; serveur sans formules : tout s'en va, sur l'écran et sur le téléphone", async () => {
    const app = await opened();
    const kept = vi.fn();
    app.onMembershipAnswer(kept);
    app.recallMembership("u1", FREE);
    authorizedFetch.mockRejectedValueOnce(new TypeError("Network request failed"));
    await app.ensureMembership("u1");
    expect(app.membership()).toEqual(FREE);
    expect(kept).not.toHaveBeenCalled();
    authorizedFetch.mockResolvedValueOnce(json(spent));
    await app.refreshMembership();
    expect(kept).toHaveBeenLastCalledWith("u1", spent);
    authorizedFetch.mockRejectedValueOnce(new app.ApiError(404, { error: "not_found", message: "Non" }));
    await app.refreshMembership();
    expect(app.membership()).toBeNull();
    expect(kept).toHaveBeenLastCalledWith("u1", null);
  });

  it("déconnecté pendant la demande : la réponse n'est ni montrée, ni gardée", async () => {
    const app = await opened();
    const kept = vi.fn();
    app.onMembershipAnswer(kept);
    let answer = (_response: Response) => {};
    authorizedFetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    void app.ensureMembership("u1");
    await app.ensureMembership(null);
    answer(json(FREE));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(kept).not.toHaveBeenCalled();
    expect(app.membership()).toBeNull();
  });

  it("la session : lue en même temps que le profil gardé (aucune attente de plus), effacée avec lui", () => {
    const auth = source("lib/auth-context.tsx");
    expect(auth).toContain("await Promise.all([knownProfile.read(owner), knownMembership.read(owner)])");
    // Avant que l'app s'ouvre : le premier écran a déjà son compteur.
    expect(auth.indexOf("recallMembership(owner, formula);")).toBeLessThan(auth.indexOf("setProfile(known);"));
    expect(auth).toContain("void knownMembership.keepOnly(current).catch(() => {});");
    expect(auth).toContain("if (current === null) void ensureMembership(null);");
    const close = auth.slice(auth.indexOf("const closeSession = useCallback("), auth.indexOf("const signOut = useCallback("));
    expect(close).toContain("await knownMembership.clear().catch(() => {});");
    expect(close.indexOf("await knownMembership.clear()")).toBeLessThan(close.indexOf("supabase.auth.signOut("));
  });
});

/** Un fichier de l'app, sans ses commentaires. */
function source(path: string): string {
  return readFileSync(join(__dirname, "../src", path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}
