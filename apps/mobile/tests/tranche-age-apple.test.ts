// La tranche d'âge d'Apple (lib/age-signal.ts, lot « États-Unis »). Protège : rien demandé hors des pays où l'âge est relevé
// ni là où la loi ne l'exige pas, aucune panne d'Apple qui bloque, aucune réponse gardée ou envoyée.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { readAgeSignal, supportsAgeSignal, type AgeRangeModule } from "../src/lib/age-signal";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");

function apple(overrides: Partial<AgeRangeModule> = {}) {
  const module: AgeRangeModule = {
    getRequiredRegulatoryFeaturesAsync: vi.fn(async () => ["declaredAgeRangeRequired"]),
    isEligibleForAgeFeaturesAsync: vi.fn(async () => true),
    requestAgeRangeAsync: vi.fn(async () => ({ lowerBound: 18 })),
    showSignificantUpdateAcknowledgmentAsync: vi.fn(async () => {}),
    ...overrides,
  };
  return module;
}
const seen = (id: string | null = null) => ({ get: async () => id, set: vi.fn(async () => {}) });
const read = (module: AgeRangeModule, minimumAge = 18, change: { id: string; description: string } | null = null, memory = seen()) => readAgeSignal({ load: async () => module, minimumAge, change, seen: memory });

describe("quand on demande", () => {
  it("France : le module n'est même pas chargé", async () => {
    const load = vi.fn(async () => apple());
    expect(await readAgeSignal({ load, minimumAge: 15, change: null, seen: seen() })).toBe("unknown");
    expect(load).not.toHaveBeenCalled();
  });

  it("États-Unis, mais un État où la loi ne l'exige pas : aucune fenêtre", async () => {
    const module = apple({ getRequiredRegulatoryFeaturesAsync: async () => [] });
    expect(await read(module)).toBe("unknown");
    expect(module.requestAgeRangeAsync).not.toHaveBeenCalled();
  });

  it("iOS 26.2 et 26.3 : la liste n'existe pas, le oui ou non d'Apple suffit", async () => {
    const none = { getRequiredRegulatoryFeaturesAsync: async () => null };
    expect(await read(apple({ ...none, requestAgeRangeAsync: async () => ({ lowerBound: null }) }))).toBe("under");
    expect(await read(apple({ ...none, isEligibleForAgeFeaturesAsync: async () => false, requestAgeRangeAsync: async () => ({ lowerBound: null }) }))).toBe("unknown");
    expect(await read(apple({ ...none, isEligibleForAgeFeaturesAsync: async () => null, requestAgeRangeAsync: async () => ({ lowerBound: null }) }))).toBe("unknown");
  });

  it("l'iPhone d'avant iOS 26.2 et le site ne sont jamais concernés", () => {
    expect([supportsAgeSignal("ios", "26.2"), supportsAgeSignal("ios", "26.10"), supportsAgeSignal("ios", "27.0")]).toEqual([true, true, true]);
    expect([supportsAgeSignal("ios", "26.1"), supportsAgeSignal("ios", "18.7"), supportsAgeSignal("web", "27"), supportsAgeSignal("android", 36), supportsAgeSignal("ios", "?")]).toEqual([false, false, false, false, false]);
  });
});

describe("la réponse", () => {
  it("sous 18 ans, ou sans limite basse (la règle d'Apple) : l'app s'arrête ; 18 ans et plus : rien", async () => {
    expect(await read(apple({ requestAgeRangeAsync: async () => ({ lowerBound: 16 }) }))).toBe("under");
    expect(await read(apple({ requestAgeRangeAsync: async () => ({ lowerBound: null }) }))).toBe("under");
    expect(await read(apple())).toBe("old-enough");
  });

  it("refus, compte Apple absent, module absent d'un ancien build : rien ne bloque", async () => {
    const fail = async () => Promise.reject(new Error("ERR_AGE_RANGE_USER_DECLINED"));
    expect(await read(apple({ requestAgeRangeAsync: fail }))).toBe("unknown");
    expect(await read(apple({ getRequiredRegulatoryFeaturesAsync: fail, isEligibleForAgeFeaturesAsync: fail }))).toBe("unknown");
    expect(await readAgeSignal({ load: fail, minimumAge: 18, change: null, seen: seen() })).toBe("unknown");
  });
});

describe("un changement important", () => {
  const change = { id: "essai-1", description: "Vous pouvez maintenant…" };
  const both = { getRequiredRegulatoryFeaturesAsync: async () => ["declaredAgeRangeRequired", "significantAppChangeRequiresAdultNotification"] };

  it("montré une fois, là où la loi l'exige", async () => {
    const memory = seen();
    const module = apple(both);
    expect(await read(module, 18, change, memory)).toBe("old-enough");
    expect(module.showSignificantUpdateAcknowledgmentAsync).toHaveBeenCalledWith(change.description);
    expect(memory.set).toHaveBeenCalledWith("essai-1");
    const again = apple(both);
    await read(again, 18, change, seen("essai-1"));
    expect(again.showSignificantUpdateAcknowledgmentAsync).not.toHaveBeenCalled();
  });

  it("pas montré ailleurs, ni sans changement, ni à une personne trop jeune ; non reconnu, il reviendra", async () => {
    const elsewhere = apple();
    await read(elsewhere, 18, change);
    const nothing = apple(both);
    await read(nothing, 18, null);
    const young = apple({ ...both, requestAgeRangeAsync: async () => ({ lowerBound: null }) });
    await read(young, 18, change);
    for (const module of [elsewhere, nothing, young]) expect(module.showSignificantUpdateAcknowledgmentAsync).not.toHaveBeenCalled();
    const memory = seen();
    expect(await read(apple({ ...both, showSignificantUpdateAcknowledgmentAsync: async () => Promise.reject(new Error("non")) }), 18, change, memory)).toBe("old-enough");
    expect(memory.set).not.toHaveBeenCalled();
  });
});

describe("dans l'app", () => {
  it("la réponse ne quitte pas l'appareil : ni serveur, ni statistiques, ni rapport d'erreur, ni rangement", () => {
    for (const file of ["../src/lib/age-signal.ts", "../src/lib/use-age-signal.ts", "../src/components/under-minimum-age.tsx"]) {
      expect(lire(file)).not.toMatch(/from "[^"]*(\/api|analytics|error-tracking|supabase)"|fetch\(|console\./);
    }
    // Un seul rangement : le changement important déjà reconnu, jamais l'âge.
    expect(lire("../src/lib/use-age-signal.ts").match(/setItem\(/g)).toHaveLength(1);
  });

  it("le module n'est chargé que là, à la demande ; le droit d'Apple est demandé au build", () => {
    expect(lire("../src/lib/use-age-signal.ts")).toContain('load: () => import("expo-age-range")');
    expect(JSON.parse(lire("../app.json")).expo.ios.entitlements).toEqual({ "com.apple.developer.declared-age-range": true });
  });
});
