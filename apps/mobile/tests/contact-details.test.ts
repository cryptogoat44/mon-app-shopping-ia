import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setActiveLocale } from "../src/i18n";
import { ApiError } from "../src/lib/api-error";
import { contactMailto } from "../src/lib/contact";
import { contactBody, type ContactDetails } from "../src/lib/contact-details";
import { ERROR_KEPT_MS, lastShownError, noteScreen, noteShownError, recentScreens, resetContactTrail, screenName } from "../src/lib/contact-trail";
import { errorMessage } from "../src/lib/load-error";

// « Nous contacter » (30 décembre 2026) : l'e-mail s'ouvre avec la version, l'appareil, les derniers écrans et la
// dernière erreur, sous quelques lignes vides. Le membre les lit et peut les effacer ; rien ne part sans lui.
const N = "\u00a0";
const details = (values: Partial<ContactDetails> = {}): ContactDetails => ({
  version: "1.0.0",
  build: 16,
  device: "iPhone 15 Pro, iOS 18.5",
  web: false,
  screens: ["feed", "spot/result", "profile"],
  error: { text: "Une erreur est survenue.", code: "500 internal_error", at: new Date(2026, 11, 30, 14, 5).getTime() },
  ...values,
});

beforeEach(() => {
  resetContactTrail();
  setActiveLocale("fr");
});
afterEach(() => setActiveLocale("fr"));

describe("le bas de l'e-mail", () => {
  it("trois lignes vides pour écrire, puis tout ce qui aide à comprendre", () => {
    expect(contactBody(details(), "fr").split("\r\n")).toEqual([
      "",
      "",
      "",
      `Pour nous aider à comprendre (vous pouvez effacer ces lignes)${N}:`,
      `Version de l'app${N}: Spotto 1.0.0 (16)`,
      `Appareil${N}: iPhone 15 Pro, iOS 18.5`,
      `Derniers écrans${N}: feed > spot/result > profile`,
      `Dernière erreur${N}: 14 h 05, Une erreur est survenue. (500 internal_error)`,
    ]);
  });

  it("en anglais", () => {
    setActiveLocale("en");
    const lines = contactBody(details(), "en").split("\r\n");
    expect(lines[3]).toBe("To help us understand (you can delete these lines):");
    expect(lines[4]).toBe("App version: Spotto 1.0.0 (16)");
    expect(lines[7]).toBe("Latest error: 2:05 pm, Une erreur est survenue. (500 internal_error)");
  });

  it("le site : pas d'appareil ; rien d'inconnu ne laisse une ligne vide ou « null »", () => {
    const body = contactBody(details({ web: true, build: null, device: null, screens: [], error: null }), "fr");
    expect(body.split("\r\n").slice(4)).toEqual([`Version de l'app${N}: Spotto 1.0.0, site web`]);
    expect(contactBody(details({ version: null, build: null, device: null, screens: [], error: null }), "fr")).not.toMatch(/null|undefined|\(\)/);
  });

  it("une phrase sans fin est coupée ; le lien garde l'objet et encode le texte", () => {
    const body = contactBody(details({ error: { text: "x".repeat(5000), code: null, at: 0 } }), "fr");
    expect(body.length).toBeLessThan(600);
    const emoji = contactBody(details({ error: { text: "x".repeat(199) + "👗👗", code: null, at: 0 } }), "fr");
    expect(() => contactMailto("contact@exemple-factice.invalid", "Objet", emoji)).not.toThrow();
    const link = contactMailto("contact@exemple-factice.invalid", "Objet", "a & b ?\r\nc");
    expect(link).toBe("mailto:contact@exemple-factice.invalid?subject=Objet&body=a%20%26%20b%20%3F%0D%0Ac");
    expect(contactMailto("contact@exemple-factice.invalid", "Objet", "")).toBe("mailto:contact@exemple-factice.invalid?subject=Objet");
  });
});

describe("les derniers écrans", () => {
  it("le nom de l'écran, jamais un numéro ni ce qui suit « ? »", () => {
    expect(screenName("/")).toBe("spotter");
    expect(screenName("/spot/result")).toBe("spot/result");
    expect(screenName("/vault-item/3f2b8c1e-0000-4000-8000-000000000001")).toBe("vault-item/…");
    expect(screenName("/publication?id=3f2b8c1e")).toBe("publication");
    expect(screenName("/Prénom.Nom@exemple")).toBe("…");
  });

  it("les trois derniers, sans répétition, sans Réglages ni Aide (où se trouve le lien)", () => {
    for (const path of ["/", "/feed", "/feed", "/spot/result", "/profile", "/settings", "/aide", "/settings"]) noteScreen(path);
    expect(recentScreens()).toEqual(["feed", "spot/result", "profile"]);
  });
});

describe("la dernière erreur", () => {
  it("la phrase montrée et le code du serveur, notés là où toutes les phrases d'erreur se choisissent", () => {
    const error = new ApiError(503, { error: "search_unavailable", message: "La recherche est en pause." });
    expect(errorMessage(error, "Repli")).toBe("La recherche est en pause.");
    expect(lastShownError()).toMatchObject({ text: "La recherche est en pause.", code: "503 search_unavailable" });
    errorMessage(new Error("détail technique, jamais montré"), "Impossible de charger le fil.");
    expect(lastShownError()).toMatchObject({ text: "Impossible de charger le fil.", code: null });
  });

  it("un code qui n'en est pas un ne passe pas", () => {
    errorMessage(new ApiError(400, { error: "Texte Libre anna@exemple.com", message: "Non." }), "Repli");
    expect(lastShownError()?.code).toBe("400");
  });

  it("deux erreurs à l'écran : la plus récente, même si l'autre est redessinée après", () => {
    const [first, second] = [new Error("a"), new Error("b")];
    noteShownError(first, "La première.", null, 1_000);
    noteShownError(second, "La seconde.", null, 2_000);
    noteShownError(first, "La première.", null, 3_000);
    expect(lastShownError(4_000)).toEqual({ text: "La seconde.", code: null, at: 2_000 });
  });

  it("redessinée, elle garde son heure ; après une heure, elle n'est plus donnée", () => {
    const error = new Error("a");
    noteShownError(error, "Une phrase.", null, 1_000);
    noteShownError(error, "Une phrase.", null, 50_000);
    expect(lastShownError(60_000)?.at).toBe(1_000);
    expect(lastShownError(1_000 + ERROR_KEPT_MS + 1)).toBeNull();
  });
});

describe("branchement", () => {
  const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

  it("chaque changement d'écran est noté ; rien n'est enregistré ni envoyé", () => {
    expect(read("app/_layout.tsx")).toMatch(/useEffect\(\(\) => \{\s+noteScreen\(pathname\);\s+\}, \[pathname\]\);/);
    for (const file of ["lib/contact-trail.ts", "lib/contact-details.ts", "lib/device-label.ts"]) {
      expect(read(file), file).not.toMatch(/AsyncStorage|SecureStore|localStorage|fetch\(|track\(|Sentry/);
    }
  });

  it("le site ne charge pas la lecture de l'appareil", () => {
    expect(read("lib/device-label.web.ts")).not.toMatch(/from "expo-device"/);
  });
});
