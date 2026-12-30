// Lot « États-Unis » (30 décembre 2026) : ce que l'app dit au serveur du pays du membre. Le serveur décide seul (essayage,
// statistiques, âge minimum : backend, tests/essayagePays.test.ts) ; l'app transmet la région réglée et le pays de l'App Store.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setDeviceRegion } from "../src/i18n";
import { countryHeaders, setStoreCountry } from "../src/lib/app-country";

const source = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

afterEach(() => {
  setDeviceRegion(null);
  setStoreCountry(null);
});

describe("les deux signes envoyés au serveur", () => {
  it("rien tant que rien n'est connu", () => {
    expect(countryHeaders()).toEqual({});
  });

  it("la région de l'appareil, dans les deux langues, puis le pays de l'App Store", () => {
    setDeviceRegion("us");
    expect(countryHeaders()).toEqual({ "x-app-region": "US" });
    setStoreCountry("usa");
    expect(countryHeaders()).toEqual({ "x-app-region": "US", "x-store-country": "USA" });
  });

  it("une réponse qui n'est pas un pays n'est pas envoyée", () => {
    setStoreCountry("États-Unis");
    expect(countryHeaders()).toEqual({});
  });
});

describe("où ils partent", () => {
  it("avec chaque appel d'un membre ; la boutique est lue une fois, à la racine, sans que rien ne l'attende", () => {
    expect(source("lib/api.ts")).toMatch(/\.\.\.countryHeaders\(\),\s+"Accept-Language": acceptLanguage\(\),\s+Authorization:/);
    expect(source("app/_layout.tsx")).toContain("useAppCountry();");
    expect(source("lib/use-app-country.ts")).toContain("void readStoreCountry().then(setStoreCountry);");
  });

  it("sans boutique (site, ancien build) ou sans réponse d'Apple : null, jamais une erreur", () => {
    const store = source("lib/store-purchase.ts");
    const read = store.slice(store.indexOf("export async function readStoreCountry"));
    expect(read).toMatch(/if \(!storeAvailable\(\)\) return null;[\s\S]{0,160}catch \{\s+return null;/);
    expect(source("lib/store-purchase.web.ts")).toContain("readStoreCountry = async (): Promise<string | null> => null;");
  });
});
