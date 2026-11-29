import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveScheme } from "../src/lib/preferences";

// Retours du build 4 (29 novembre 2026), point 15 : « lorsque l'application
// est en mode clair, on ne voit pas l'heure, puisque l'heure reste totalement
// blanc […] ni la batterie […] il faudrait que ce soit noir lorsque
// l'application est claire. » Le style de la barre d'état suit le thème
// CHOISI DANS L'APP ; il est renvoyé à iOS au retour au premier plan ; les
// deux écrans sombres (plein écran d'une image, attente) le rendent en se
// fermant ou en perdant le focus.

const setBarStyle = vi.fn();
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  StatusBar: { setBarStyle: (...args: unknown[]) => setBarStyle(...args) },
  useColorScheme: () => "light",
}));
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("expo-localization", () => ({ getLocales: () => [] }));
vi.mock("@/i18n", () => ({ setActiveLocale() {}, setDeviceRegion() {} }));
vi.mock("@/theme/tokens", () => ({ color: {}, setActiveScheme() {} }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({}) }));
vi.mock("@/lib/api", () => ({}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/analytics", () => ({ track() {} }));
vi.mock("@/lib/result-sort", () => ({}));
vi.mock("@/lib/wishlist-view", () => ({}));
vi.mock("@/lib/preferences", () => ({}));
vi.mock("@/lib/use-foreground-return", () => ({ useForegroundReturn() {} }));

const { expectedBarStyle, holdLightStatusBar, reaffirmStatusBar } = await import("../src/lib/preferences-context");

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

describe("style attendu de la barre d'état (calcul pur)", () => {
  it("thème clair choisi dans l'app : heure sombre, même si le téléphone est en sombre", () => {
    expect(resolveScheme("light", "dark")).toBe("light");
    expect(expectedBarStyle(resolveScheme("light", "dark"), 0)).toBe("dark-content");
    // Refusé : suivre le téléphone (sombre) au lieu du choix de l'app.
    expect(expectedBarStyle(resolveScheme("light", "dark"), 0)).not.toBe("light-content");
  });

  it("thème sombre choisi dans l'app : heure claire, même si le téléphone est en clair", () => {
    expect(expectedBarStyle(resolveScheme("dark", "light"), 0)).toBe("light-content");
    expect(expectedBarStyle(resolveScheme("dark", "light"), 0)).not.toBe("dark-content");
  });

  it("« Automatique » : le thème du téléphone", () => {
    expect(expectedBarStyle(resolveScheme("system", "light"), 0)).toBe("dark-content");
    expect(expectedBarStyle(resolveScheme("system", "dark"), 0)).toBe("light-content");
  });

  it("un écran sombre ouvert : heure claire tant qu'il l'est, dans les deux thèmes", () => {
    expect(expectedBarStyle("light", 1)).toBe("light-content");
    expect(expectedBarStyle("dark", 2)).toBe("light-content");
    // Refusé : heure sombre sur le plein écran noir.
    expect(expectedBarStyle("light", 1)).not.toBe("dark-content");
  });
});

describe("réaffirmer le style auprès d'iOS", () => {
  beforeEach(() => setBarStyle.mockClear());

  it("renvoie directement le style attendu (sans passer par le cache de <StatusBar>)", () => {
    reaffirmStatusBar();
    expect(setBarStyle).toHaveBeenCalledWith("dark-content", false);
  });

  it("un écran sombre s'ouvre (heure claire), puis se ferme et rend le style du thème", () => {
    const release = holdLightStatusBar();
    expect(setBarStyle).toHaveBeenLastCalledWith("light-content", false);
    // Retour au premier plan pendant le plein écran : l'heure reste claire.
    reaffirmStatusBar();
    expect(setBarStyle).toHaveBeenLastCalledWith("light-content", false);
    release();
    expect(setBarStyle).toHaveBeenLastCalledWith("dark-content", false);
    // Refusé : fermer deux fois ne fait pas passer le compte sous zéro (l'écran suivant resterait sombre).
    release();
    const other = holdLightStatusBar();
    expect(setBarStyle).toHaveBeenLastCalledWith("light-content", false);
    other();
    expect(setBarStyle).toHaveBeenLastCalledWith("dark-content", false);
  });

  it("deux écrans sombres : la barre reste claire jusqu'à la fermeture du dernier", () => {
    const first = holdLightStatusBar();
    const second = holdLightStatusBar();
    first();
    expect(setBarStyle).toHaveBeenLastCalledWith("light-content", false);
    second();
    expect(setBarStyle).toHaveBeenLastCalledWith("dark-content", false);
  });
});

describe("branchements (lecture du code)", () => {
  const provider = read("src/lib/preferences-context.tsx");

  it("le style suit le thème de l'app, réaffirmé au changement de thème et au retour au premier plan", () => {
    expect(provider).toContain('const scheme = resolveScheme(stored?.theme ?? "system", system);');
    expect(provider).toContain("barScheme = scheme;");
    expect(provider).toContain('<StatusBar style={scheme === "dark" ? "light" : "dark"} />');
    expect(provider).toMatch(/useEffect\(\(\) => \{\s+reaffirmStatusBar\(\);\s+\}, \[scheme\]\);/);
    expect(provider).toContain("useForegroundReturn(reaffirmStatusBar);");
    // Refusé : le style « auto » (celui du téléphone) ou un style figé.
    expect(provider).not.toMatch(/<StatusBar style="(auto|light|dark)"/);
    // Sans effet sur le site.
    expect(provider).toMatch(/export function reaffirmStatusBar\(\): void \{\s+if \(Platform\.OS === "web"\) return;/);
  });

  it("les crochets passent avant le « return null » (ordre des crochets stable)", () => {
    expect(provider.indexOf("useForegroundReturn(reaffirmStatusBar);")).toBeLessThan(provider.indexOf("if (!stored || !locale) return null;"));
  });

  it("plein écran d'une image : heure claire tant qu'il est ouvert, style du thème rendu à sa fermeture", () => {
    const viewer = read("src/components/image-viewer.tsx");
    const full = viewer.slice(viewer.indexOf("export function ImageViewer"));
    expect(full).toContain("useEffect(() => holdLightStatusBar(), []);");
    expect(full).toContain('<StatusBar style="light" />');
    // Refusé : la vignette (zoom sur place) ne touche pas à la barre d'état.
    const inPlace = viewer.slice(viewer.indexOf("export function EnlargeableImage"), viewer.indexOf("export function ImageViewer"));
    expect(inPlace).not.toContain("StatusBar");
  });

  it("attente d'une recherche : heure claire seulement tant que l'écran a le focus, puis style du thème", () => {
    const waiting = read("src/components/spot-waiting.tsx");
    expect(waiting).toMatch(/setFocused\(true\);\s+const release = holdLightStatusBar\(\);\s+return \(\) => \{\s+setFocused\(false\);\s+release\(\);/);
    expect(waiting).toContain('{focused ? <StatusBar style="light" /> : null}');
    // Refusé : une barre claire posée sans condition de focus.
    expect(waiting).not.toMatch(/^\s*<StatusBar style="light" \/>/m);
  });
});
