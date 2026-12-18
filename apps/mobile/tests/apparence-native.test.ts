import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nativeAppearance, resolveScheme, THEME_PREFERENCES, type ThemePreference } from "../src/lib/preferences";

// Build 11 (décision du fondateur du 14 décembre 2026, « un mode sombre qui passe quand on écrit ») : le clavier,
// les alertes, les menus et le verre d'iOS suivaient le thème du TÉLÉPHONE, l'app le sien. Un clavier sombre glissait
// sur l'app claire (téléphone sombre, app « Clair »), et l'inverse. Le choix fait dans l'app est imposé à iOS
// (lib/preferences-context.tsx) ; « Automatique » n'impose rien.

type Scheme = "light" | "dark";
type Native = Scheme | "unspecified";

/** Modèle de l'apparence de React Native 0.86 sur iPhone (Libraries/Utilities/Appearance.js, RCTAppearance.mm), lu
 * dans node_modules : `setColorScheme` impose l'apparence à toutes les fenêtres (clavier compris). Ce que rend
 * useColorScheme() vaut aussitôt le choix imposé ; pour « unspecified », la dernière valeur connue du côté natif
 * (encore l'ancien choix), jusqu'à ce qu'iOS signale le nouveau thème des fenêtres (`signal`). */
function iPhone(initialPhone: Scheme) {
  let phone: Scheme = initialPhone;
  let imposed: Native = "unspecified";
  let nativeKnown: Scheme = initialPhone;
  let read: string = initialPhone;
  const windows = (): Scheme => (imposed === "unspecified" ? phone : imposed);
  return {
    setColorScheme(next: Native) {
      imposed = next;
      read = next === "unspecified" ? nativeKnown : next;
    },
    /** iOS signale le thème des fenêtres s'il a changé (événement « appearanceChanged »). */
    signal() {
      if (windows() !== nativeKnown) {
        nativeKnown = windows();
        read = nativeKnown;
      }
    },
    setPhone(next: Scheme) {
      phone = next;
    },
    useColorScheme: () => read,
    /** Thème du clavier, des alertes et du verre : celui des fenêtres. */
    keyboard: windows,
  };
}

/** Le thème de l'app comme le calcule le fournisseur, après l'effet qui impose le choix à iOS. */
function choose(device: ReturnType<typeof iPhone>, preference: ThemePreference) {
  device.setColorScheme(nativeAppearance(preference));
  const before = resolveScheme(preference, device.useColorScheme());
  device.signal();
  return { before, after: resolveScheme(preference, device.useColorScheme()) };
}

describe("apparence imposée à iOS (calcul pur)", () => {
  it("« Clair » et « Sombre » sont imposés ; « Automatique » n'impose rien", () => {
    expect(nativeAppearance("light")).toBe("light");
    expect(nativeAppearance("dark")).toBe("dark");
    expect(nativeAppearance("system")).toBe("unspecified");
    // Refusé : laisser iOS suivre le téléphone quand l'app a un thème choisi.
    for (const preference of ["light", "dark"] as const) expect(nativeAppearance(preference)).not.toBe("unspecified");
  });

  it("le clavier prend toujours le thème de l'app, quel que soit le téléphone", () => {
    for (const phone of ["light", "dark"] as const) {
      for (const preference of THEME_PREFERENCES) {
        const device = iPhone(phone);
        const { after } = choose(device, preference);
        expect(after, `${phone} / ${preference}`).toBe(preference === "system" ? phone : preference);
        expect(device.keyboard(), `${phone} / ${preference}`).toBe(after);
      }
    }
  });

  it("useColorScheme() rend ensuite le choix imposé : le thème de l'app n'en dépend pas (« Clair », « Sombre »)", () => {
    for (const phone of ["light", "dark"] as const) {
      for (const preference of ["light", "dark"] as const) {
        const device = iPhone(phone);
        const { before, after } = choose(device, preference);
        expect(device.useColorScheme()).toBe(preference);
        expect(before).toBe(preference);
        expect(after).toBe(preference);
      }
    }
  });

  it("retour à « Automatique » : l'ancien choix un instant, puis le thème du téléphone", () => {
    const device = iPhone("light");
    expect(choose(device, "dark").after).toBe("dark");
    const back = choose(device, "system");
    // Le temps qu'iOS signale le thème du téléphone, useColorScheme() rend encore « dark » (sans saut de thème).
    expect(back.before).toBe("dark");
    expect(back.after).toBe("light");
    expect(device.keyboard()).toBe("light");
  });

  it("en « Automatique », le thème suit le téléphone ; avec un thème choisi, il ne bouge pas", () => {
    const automatic = iPhone("light");
    choose(automatic, "system");
    automatic.setPhone("dark");
    automatic.signal();
    expect(resolveScheme("system", automatic.useColorScheme())).toBe("dark");
    expect(automatic.keyboard()).toBe("dark");

    const chosen = iPhone("dark");
    choose(chosen, "light");
    chosen.setPhone("light");
    chosen.signal();
    chosen.setPhone("dark");
    chosen.signal();
    expect(resolveScheme("light", chosen.useColorScheme())).toBe("light");
    expect(chosen.keyboard()).toBe("light");
  });

  it("une valeur inattendue de useColorScheme() donne le thème clair en « Automatique »", () => {
    for (const value of ["unspecified", null, undefined]) expect(resolveScheme("system", value)).toBe("light");
  });
});

describe("branchement (lecture du code)", () => {
  const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  const provider = read("src/lib/preferences-context.tsx");

  it("le choix est imposé à iOS par un effet du fournisseur, iPhone seulement, à chaque changement de choix", () => {
    expect(provider).toMatch(
      /const themeChoice = stored\?\.theme \?\? null;\s+useEffect\(\(\) => \{\s+if \(Platform\.OS !== "ios" \|\| !themeChoice\) return;\s+Appearance\.setColorScheme\(nativeAppearance\(themeChoice\)\);\s+\}, \[themeChoice\]\);/
    );
    expect(provider.match(/Appearance\.setColorScheme\(/g)).toHaveLength(1);
    // Dans le composant, avant le « return null » (ordre des crochets stable) ; jamais au chargement du fichier.
    expect(provider.indexOf("Appearance.setColorScheme(")).toBeGreaterThan(provider.indexOf("export function PreferencesProvider"));
    expect(provider.indexOf("Appearance.setColorScheme(")).toBeLessThan(provider.indexOf("if (!stored || !locale) return null;"));
  });

  it("le style de la barre d'état et la remontée de l'arbre au changement de thème restent tels quels", () => {
    const status = provider.slice(provider.indexOf("export function reaffirmStatusBar"), provider.indexOf("interface Stored"));
    expect(status).not.toContain("Appearance");
    expect(provider).toContain('const scheme = resolveScheme(stored?.theme ?? "system", system);');
    // Point 62 (recette du build 12) : la taille du texte posée remonte l'arbre elle aussi ; le thème et la langue toujours.
    expect(provider).toContain("<Fragment key={`${scheme}-${locale}-${textSize}`}>{children}</Fragment>");
  });

  it("chaque import « @/ » du fournisseur est remplacé dans tests/barre-d-etat.test.ts (vitest n'a pas l'alias)", () => {
    const statusBarTest = read("tests/barre-d-etat.test.ts");
    const aliases = [...provider.matchAll(/from "(@\/[^"]+)"/g)].map((match) => match[1]!);
    expect(aliases.length).toBeGreaterThan(0);
    for (const alias of aliases) expect(statusBarTest, alias).toContain(`vi.mock("${alias}"`);
  });
});
