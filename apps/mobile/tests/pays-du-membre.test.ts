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

  it("jamais demandées à l'inscription ; ni là où elles sont éteintes : message discret, Réglages", () => {
    for (const screen of ["app/sign-up.tsx", "app/complete-profile.tsx"]) {
      expect(source(screen), screen).not.toMatch(/usageStats|recordAnalyticsChoice/);
    }
    expect(source("components/app-notices.tsx")).toContain("if (settledIn && shouldAskAnalytics(statuses) && countryRules().usageStats)");
    expect(source("app/(app)/settings.tsx")).toMatch(/\{usageStats \? \(\s+<SettingsRow\s+title=\{t\.settings\.analyticsTitle\}/);
  });
});

// « 18 ans et plus aux États-Unis au départ, la France reste à 15 ans » : le serveur le vérifie (backend, tests/ageParPays.test.ts).
describe("l'âge demandé à l'inscription", () => {
  afterEach(() => setActiveLocale("fr"));

  it("la phrase porte l'âge du pays, et dit tout ce que le bouton accepte, dans les deux langues", () => {
    const spaces = (text: string) => text.replace(/\u00a0/g, " ");
    const accepted = "vous certifiez avoir au moins 15 ans et vous acceptez les conditions d'utilisation, la politique de confidentialité et l'envoi à Google des images de vos recherches.";
    expect(spaces(t.auth.signUp.agreement(15))).toBe(`En créant votre compte, ${accepted}`);
    expect(spaces(t.completeProfile.agreement(15))).toBe(`En continuant, ${accepted}`);
    expect(spaces(t.legal.acceptCertifies(18))).toBe("En acceptant, vous certifiez avoir au moins 18 ans.");
    setActiveLocale("en");
    expect(t.auth.signUp.agreement(18)).toBe("By creating your account, you confirm that you are at least 18 years old and you accept the terms of use, the privacy policy and the sending of your search images to Google.");
  });

  it("l'accord ne vaut que pour l'âge affiché : si le pays change l'âge après l'inscription, la phrase revient à la dernière étape", () => {
    for (const [screen, sentence] of [["app/sign-up.tsx", "t.auth.signUp.agreement"], ["app/complete-profile.tsx", "t.completeProfile.agreement"], ["components/legal-document-view.tsx", "t.legal.acceptCertifies"]] as const) {
      expect(source(screen), screen).toContain("const rules = useCountryRules();");
      expect(source(screen), screen).toContain(`${sentence}(rules.minimumAge)}`);
    }
    expect(source("app/complete-profile.tsx")).toContain("const needsConsents = signedUpAt < rules.minimumAge;");
    expect(source("lib/api.ts")).toContain('type === "age_declaration" ? ageDeclarationVersion(countryRules().minimumAge)');
  });
});
