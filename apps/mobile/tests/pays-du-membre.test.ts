// Lot « États-Unis » (30 décembre 2026) : ce que l'app dit au serveur du pays du membre. Le serveur décide seul (essayage,
// statistiques, âge minimum : backend, tests/essayagePays.test.ts) ; l'app transmet la région réglée et le pays de l'App Store.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setActiveLocale, setDeviceRegion, t } from "../src/i18n";
import { __setAnalyticsTestHooks, isAnalyticsActive, setAnalyticsUser, track } from "../src/lib/analytics";
import { countryHeaders, countryRules, readCountryRules, setCountryRules, setStoreCountry } from "../src/lib/app-country";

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
    expect(source("lib/use-app-country.ts")).toContain("setStoreCountry(await readStoreCountry());");
  });

  it("sans boutique (site, ancien build) ou sans réponse d'Apple : null, jamais une erreur", () => {
    const store = source("lib/store-purchase.ts");
    const read = store.slice(store.indexOf("export async function readStoreCountry"));
    expect(read).toMatch(/if \(!storeAvailable\(\)\) return null;[\s\S]{0,160}catch \{\s+return null;/);
    expect(source("lib/store-purchase.web.ts")).toContain("readStoreCountry = async (): Promise<string | null> => null;");
  });
});

// Demande du fondateur du 30 décembre 2026 : statistiques d'usage éteintes aux États-Unis, PostHog compris.
describe("les règles du pays : la réponse du serveur, sinon ce que dit l'appareil", () => {
  afterEach(() => {
    setCountryRules(null);
    setActiveLocale("fr");
  });

  it("sans réponse : un seul signe américain suffit ; ailleurs, 15 ans et les statistiques proposées", () => {
    expect(countryRules()).toEqual({ minimumAge: 15, usageStats: true });
    setDeviceRegion("US");
    expect(countryRules()).toEqual({ minimumAge: 18, usageStats: false });
    setDeviceRegion("FR");
    setStoreCountry("USA");
    expect(countryRules()).toEqual({ minimumAge: 18, usageStats: false });
    setStoreCountry(null);
    setDeviceRegion(null);
    setActiveLocale("en");
    expect(countryRules()).toEqual({ minimumAge: 18, usageStats: false });
    // Toujours le même objet : un écran ne se redessine pas pour rien.
    expect(countryRules()).toBe(countryRules());
  });

  it("la réponse du serveur l'emporte ; illisible, elle est ignorée ; jamais moins de 15 ans", () => {
    setCountryRules(readCountryRules({ minimumAge: 18, usageStats: false }));
    expect(countryRules()).toEqual({ minimumAge: 18, usageStats: false });
    expect(readCountryRules({ minimumAge: 13, usageStats: true })).toEqual({ minimumAge: 15, usageStats: true });
    for (const bad of [null, "x", {}, { minimumAge: "18", usageStats: false }, { minimumAge: 18 }]) expect(readCountryRules(bad)).toBeNull();
  });

  it("PostHog : rien ne part aux États-Unis, même avec un accord ; ailleurs, comme avant", () => {
    const sender = vi.fn();
    __setAnalyticsTestHooks({ apiKey: "cle-de-test", sender });
    setAnalyticsUser("compte", true);
    setDeviceRegion("US");
    track("app_opened", {});
    expect([isAnalyticsActive(), sender.mock.calls.length]).toEqual([false, 0]);
    setDeviceRegion("FR");
    track("app_opened", {});
    expect([isAnalyticsActive(), sender.mock.calls.length]).toEqual([true, 1]);
    setAnalyticsUser(null, false);
    __setAnalyticsTestHooks({ apiKey: null });
  });

  it("aucun écran ne demande l'accord là où elles sont éteintes : inscription, dernière étape, message discret, Réglages", () => {
    for (const screen of ["app/sign-up.tsx", "app/complete-profile.tsx"]) {
      expect(source(screen), screen).toMatch(/\{rules\.usageStats \? \(\s+<CheckboxRow style=\{CONSENT_ROW\} label=\{t\.auth\.signUp\.analyticsConsent\}/);
    }
    expect(source("app/complete-profile.tsx")).toContain("const analytics = rules.usageStats && (await recordAnalyticsChoice(analyticsChecked)");
    expect(source("components/app-notices.tsx")).toContain("if (shouldAskAnalytics(statuses) && countryRules().usageStats)");
    expect(source("app/(app)/settings.tsx")).toMatch(/\{usageStats \? \(\s+<SettingsRow\s+title=\{t\.settings\.analyticsTitle\}/);
  });
});

// « 18 ans et plus aux États-Unis au départ, la France reste à 15 ans » : le serveur le vérifie (backend, tests/ageParPays.test.ts).
describe("l'âge demandé à l'inscription", () => {
  afterEach(() => setActiveLocale("fr"));

  it("le texte porte l'âge du pays ; à 15 ans, mot pour mot celui d'avant", () => {
    const spaces = (text: string) => text.replace(/\u00a0/g, " ");
    expect(spaces(t.auth.signUp.ageDeclaration(15))).toBe("Je certifie avoir au moins 15 ans.");
    expect(spaces(t.legal.ageDeclaration(15))).toBe("Je certifie avoir au moins 15 ans.");
    expect(spaces(t.auth.signUp.ageRequired(18))).toContain("au moins 18 ans : merci");
    setActiveLocale("en");
    expect(t.auth.signUp.ageDeclaration(18)).toBe("I confirm that I am at least 18 years old.");
  });

  it("une case cochée ne vaut que pour l'âge affiché : si le pays change l'âge, elle est à cocher de nouveau", () => {
    for (const screen of ["app/sign-up.tsx", "app/complete-profile.tsx", "components/legal-document-view.tsx"]) {
      expect(source(screen), screen).toContain("const ageChecked = certified === rules.minimumAge;");
      expect(source(screen), screen).toContain("ageDeclaration(rules.minimumAge)}");
    }
    expect(source("app/complete-profile.tsx")).toContain("const needsConsents = signedUpAt < rules.minimumAge;");
    expect(source("lib/api.ts")).toContain('type === "age_declaration" ? ageDeclarationVersion(countryRules().minimumAge)');
  });
});
