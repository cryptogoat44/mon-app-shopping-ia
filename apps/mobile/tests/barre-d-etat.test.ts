import { beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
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
vi.mock("@/lib/use-font-scale", () => ({ useTextSizeEpoch: () => 0 }));

const { expectedBarStyle, holdLightStatusBar, reaffirmStatusBar, refreshStatusBar, settleStatusBar, STATUS_BAR_SETTLE_MS } = await import("../src/lib/preferences-context");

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

// Recette du build 12 dans le simulateur (point 52, 17 décembre 2026) : passé en sombre app ouverte, l'heure restait
// noire sur le fond sombre. Après chaque changement d'apparence, une fois la bascule finie, la barre est redessinée de
// force (le style inverse puis le bon : iOS redessine même s'il croit déjà l'avoir).
describe("la barre d'état suit le thème en direct (point 52)", () => {
  beforeEach(() => setBarStyle.mockClear());

  it("redessiner : le style inverse puis le style attendu, sans animation ; le dernier est toujours le bon", () => {
    refreshStatusBar();
    expect(setBarStyle.mock.calls).toEqual([
      ["light-content", false],
      ["dark-content", false],
    ]);
    // Un écran sombre ouvert : le dernier style reste le clair (jamais l'heure sombre sur le plein écran noir).
    const release = holdLightStatusBar();
    setBarStyle.mockClear();
    refreshStatusBar();
    expect(setBarStyle).toHaveBeenLastCalledWith("light-content", false);
    expect(setBarStyle).toHaveBeenCalledTimes(2);
    release();
  });

  it("deux passes : la bascule finie, puis plus tard, quand une feuille qui se ferme a rendu sa fenêtre ; tout s'annule", () => {
    vi.useFakeTimers();
    try {
      settleStatusBar();
      vi.advanceTimersByTime(STATUS_BAR_SETTLE_MS);
      expect(setBarStyle).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(2 * STATUS_BAR_SETTLE_MS);
      expect(setBarStyle).toHaveBeenCalledTimes(4);
      expect(setBarStyle).toHaveBeenLastCalledWith("dark-content", false);
      setBarStyle.mockClear();
      settleStatusBar()();
      vi.runAllTimers();
      expect(setBarStyle).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("le fournisseur redessine la barre une fois la bascule finie : au changement de thème ET à chaque changement d'apparence d'iOS", () => {
    const provider = read("src/lib/preferences-context.tsx");
    expect(STATUS_BAR_SETTLE_MS).toBeGreaterThan(0);
    expect(STATUS_BAR_SETTLE_MS).toBeLessThanOrEqual(600);
    expect(provider).toMatch(/useEffect\(\(\) => \{\s+if \(Platform\.OS !== "ios"\) return;\s+return settleStatusBar\(\);\s+\}, \[scheme\]\);/);
    const live = provider.slice(provider.indexOf("const subscription = Appearance.addChangeListener("));
    expect(live).toContain("cancel = settleStatusBar();");
    expect(live).toContain("subscription.remove();");
    // Les crochets passent avant le « return null » (ordre des crochets stable) ; jamais au chargement du fichier.
    expect(provider.indexOf("Appearance.addChangeListener(")).toBeGreaterThan(provider.indexOf("export function PreferencesProvider"));
    expect(provider.indexOf("Appearance.addChangeListener(")).toBeLessThan(provider.indexOf("if (!stored || !locale) return null;"));
    // Refusé : la réaffirmation directe retirée (elle reste au changement de thème et au retour au premier plan).
    expect(provider).toMatch(/useEffect\(\(\) => \{\s+reaffirmStatusBar\(\);\s+\}, \[scheme\]\);/);
    // Sur le site, rien (pas de barre d'état).
    expect(provider).toMatch(/export function refreshStatusBar\(\): void \{\s+if \(Platform\.OS !== "ios"\) return;/);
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

  it("attente d'une recherche (build 7) : la page de résultats sur la porcelaine du thème ; la barre d'état suit le thème", () => {
    const waiting = read("src/components/spot-waiting.tsx");
    // Refusé : la barre forcée en clair, l'écran toujours sombre.
    expect(waiting).not.toContain("holdLightStatusBar");
    expect(waiting).not.toContain("StatusBar");
    expect(waiting).not.toContain("color.nuit");
    // Permis : le fond de l'app, dans le thème du membre.
    expect(waiting).toContain("screen: { flex: 1, backgroundColor: color.porcelaine }");
  });
});

// Assemblage 5 (reste du lot « zoom », étude defauts-d-affichage.md section 7) : un écran qui n'est pas à nous
// (navigateur d'une boutique, feuille de partage, sélecteur de photos, appareil photo) ne fait pas toujours passer
// l'app en arrière-plan ; à sa fermeture, la barre d'état est réaffirmée.
const FOREIGN_CALL = /(WebBrowser\.openBrowserAsync|WebBrowser\.openAuthSessionAsync|Share\.share|Sharing\.shareAsync|ImagePicker\.launch\w+Async|DocumentPicker\.getDocumentAsync)\(/g;

/** Les appels d'écran étranger d'un source qui ne sont PAS enveloppés par afterForeignScreen(…). */
function unwrappedForeignCalls(source: string): string[] {
  const missing: string[] = [];
  for (const match of source.matchAll(FOREIGN_CALL)) {
    const before = source.slice(0, match.index).replace(/\s+$/, "");
    if (!before.endsWith("afterForeignScreen(")) missing.push(match[1]!);
  }
  return missing;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(__dirname, "..", dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe("retour d'un écran étranger : la barre d'état est réaffirmée", () => {
  it("refusé : un appel au navigateur, au partage ou au sélecteur sans la réaffirmation", () => {
    expect(unwrappedForeignCalls("await WebBrowser.openBrowserAsync(url);")).toEqual(["WebBrowser.openBrowserAsync"]);
    expect(unwrappedForeignCalls("const { action } = await Share.share({ message });")).toEqual(["Share.share"]);
    expect(unwrappedForeignCalls("const p = await ImagePicker.launchImageLibraryAsync({ quality: 1 });")).toEqual(["ImagePicker.launchImageLibraryAsync"]);
    // Réaffirmée avant l'ouverture seulement : refusé aussi.
    expect(unwrappedForeignCalls("afterForeignScreen(Promise.resolve()); await Sharing.shareAsync(uri);")).toEqual(["Sharing.shareAsync"]);
  });

  it("permis : tous les appels de l'app sont suivis de la réaffirmation (navigateur, partage, sélecteur, appareil photo)", () => {
    const files = sourceFiles("src");
    const found: string[] = [];
    for (const path of files) {
      const source = read(path);
      if ([...source.matchAll(FOREIGN_CALL)].length > 0) found.push(path);
      expect(unwrappedForeignCalls(source), path).toEqual([]);
    }
    // Les endroits listés par le rapport du lot « zoom » et l'étude (section 7) : tous là.
    for (const path of [
      "src/lib/merchant-links.ts",
      "src/components/merchant-link-button.tsx",
      "src/components/proposal-card.tsx",
      "src/app/(app)/spot/result.tsx",
      "src/lib/share-wish.ts",
      "src/lib/look-pages.ts",
      "src/lib/share-post.ts",
      "src/app/(app)/settings.tsx",
      "src/lib/image-import.ts",
      "src/lib/avatar-source.ts",
      "src/lib/spot-video.ts",
      "src/app/(app)/post-item/new.tsx",
    ]) {
      expect(found, path).toContain(path);
    }
  });

  it("afterForeignScreen rend la même valeur ou la même erreur, et réaffirme une fois l'écran refermé", async () => {
    const { afterForeignScreen, setForeignScreenReturn } = await import("../src/lib/foreign-screen");
    // preferences-context.tsx (importé plus haut) l'a branché sur reaffirmStatusBar.
    setBarStyle.mockClear();
    await expect(afterForeignScreen(Promise.resolve({ action: "dismissedAction" }))).resolves.toEqual({ action: "dismissedAction" });
    expect(setBarStyle).toHaveBeenCalledTimes(1);
    await expect(afterForeignScreen(Promise.reject(new Error("annulé")))).rejects.toThrow("annulé");
    expect(setBarStyle).toHaveBeenCalledTimes(2);
    // Une réaffirmation qui échoue ne casse jamais le parcours.
    setForeignScreenReturn(() => {
      throw new Error("barre");
    });
    await expect(afterForeignScreen(Promise.resolve(1))).resolves.toBe(1);
    setForeignScreenReturn(reaffirmStatusBar);
    expect(read("src/lib/preferences-context.tsx")).toContain("setForeignScreenReturn(reaffirmStatusBar);");
  });
});
