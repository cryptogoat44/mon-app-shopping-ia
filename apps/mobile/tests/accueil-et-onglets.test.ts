import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { historyFieldShown, historyRowKey, historyRows, historyStickyIndices } from "../src/lib/history-rows";
import {
  CAPACITY_WAIT_MS,
  SCREEN_RATIO_TOLERANCE,
  VISUAL_CAPTURE_AUTO_SEARCH,
  settleWithin,
  visualCaptureOpening,
  visualCaptureStart,
} from "../src/lib/visual-search-link";

// Retours du build 4 (29 novembre), points 2, 3 et 8 : remonter en un geste
// (toucher l'onglet ouvert, toucher l'heure), le champ de l'historique
// toujours visible, et la capture entourée dans iOS qui part sans réentourer.
// Chaque règle : un cas refusé, un cas permis.
const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) =>
  source(path)
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

describe("toucher l'icône de l'onglet ouvert remonte tout en haut", () => {
  const tabs = {
    accueil: "app/(app)/(tabs)/index.tsx",
    fil: "app/(app)/(tabs)/feed/index.tsx",
    activite: "app/(app)/(tabs)/activite.tsx",
    profil: "app/(app)/(tabs)/profile/index.tsx",
  };

  it("refusé : un onglet à liste sans branchement ; permis : les quatre branchés sur la liste affichée", () => {
    // Le cas refusé : un écran qui ne l'appelle pas est repéré.
    expect(/useTabScrollToTop\(/.test("export default function X() { return null; }")).toBe(false);
    expect(code(tabs.accueil)).toContain("useTabScrollToTop(() => list.current);");
    expect(code(tabs.accueil)).toContain("ref={list}");
    expect(code(tabs.activite)).toContain("useTabScrollToTop(() => list.current);");
    expect(code(tabs.activite)).toMatch(/<ScrollView\s+ref=\{list\}/);
    // Le Fil : deux listes montées, l'aiguillage choisit celle qui est affichée.
    const feed = code(tabs.fil);
    expect(feed).toContain('useTabScrollToTop(() => (withForYou && segment === "forYou" ? forYouList.current : followingList.current));');
    expect(feed).toContain("ref={forYouList}");
    expect(feed).toContain("ref={followingList}");
    // Le Profil : une référence par cas (chargement, Envies, Vault, Lifestyle).
    const profile = code(tabs.profil);
    expect(profile).toContain('loading ? loadingList.current : segment === "wishlist" ? wishlistList.current : segment === "vault" ? vaultList.current : lifestyleList.current');
    for (const ref of ["loadingList", "vaultList", "lifestyleList"]) expect(profile).toContain(`ref={${ref}}`);
    expect(profile).toContain("scrollRef={wishlistList}");
    const wishlist = code("components/wishlist-panel.tsx");
    expect(wishlist.match(/ref=\{attachScroll\}/g)).toHaveLength(2);
  });

  it("le mécanisme : useScrollToTop d'expo-router (aucune dépendance) ; « Réduire les animations » : remontée sans animation", () => {
    const hook = code("lib/use-tab-scroll-to-top.ts");
    expect(hook).toContain('import { useScrollToTop } from "expo-router";');
    expect(hook).toContain("scrollTargetToTop(latest.current.target(), !latest.current.reduceMotion);");
    expect(hook).toContain("useScrollToTop(proxy);");
    // La barre maison annonce toujours `tabPress` avant de changer d'onglet (venir d'ailleurs ne remonte pas).
    const bar = code("components/tab-bar.tsx");
    expect(bar.indexOf('nav.emit({ type: "tabPress"')).toBeGreaterThan(-1);
    expect(bar).toContain("if (!focused && !event.defaultPrevented)");
  });
});

describe("toucher l'heure : une seule liste candidate par écran", () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : path.endsWith(".tsx") ? [path] : [];
    });
  }
  const horizontalTags = (text: string) => [...text.matchAll(/<(ScrollView|FlatList)\b[^>]*?\bhorizontal\b[^>]*>/g)].map((match) => match[0]);
  // Rangées de ce lot ; celle des pastilles de l'écran des résultats appartient au lot 2.
  const lotFiles = ["components/wishlist-panel.tsx", "components/post-carousel.tsx", "components/account-suggestions.tsx", "components/friend-collections.tsx"];

  it("refusé : une rangée horizontale sans scrollsToTop={false} ; permis : chaque rangée des fichiers du lot l'a", () => {
    expect(horizontalTags('<ScrollView horizontal showsHorizontalScrollIndicator={false}>').every((tag) => tag.includes("scrollsToTop={false}"))).toBe(false);
    for (const path of lotFiles) {
      const tags = horizontalTags(code(path));
      expect(tags.length, path).toBeGreaterThan(0);
      for (const tag of tags) expect(tag, path).toContain("scrollsToTop={false}");
    }
  });

  it("les écrans des onglets n'ont pas d'autre rangée horizontale", () => {
    for (const path of files(join(SRC, "app/(app)/(tabs)"))) expect(horizontalTags(readFileSync(path, "utf8")), path).toEqual([]);
  });
});

describe("le champ de l'historique reste accroché en haut", () => {
  const entries = ["a", "b", "c"];

  it("l'indice collant désigne la ligne du champ, en comptant l'en-tête ; aucun quand le champ est caché", () => {
    const rows = historyRows(entries, true);
    expect(rows[0]).toEqual({ kind: "field" });
    expect(rows[1]).toEqual({ kind: "lead" });
    expect(historyStickyIndices(rows, true)).toEqual([1]);
    expect(historyStickyIndices(rows, false)).toEqual([0]);
    expect(historyStickyIndices(historyRows(entries, false), true)).toEqual([]);
    expect(historyStickyIndices(historyRows([], false), true)).toEqual([]);
  });

  it("refusé : le champ quand l'historique est vide, pas encore lu ou en échec à sa première lecture ; permis : lu et non vide, même sans résultat pour les mots tapés", () => {
    expect(historyFieldShown({ loaded: true, empty: true, status: "idle" })).toBe(false);
    expect(historyFieldShown({ loaded: false, empty: false, status: "loading" })).toBe(false);
    expect(historyFieldShown({ loaded: false, empty: false, status: "failed" })).toBe(false);
    expect(historyFieldShown({ loaded: true, empty: false, status: "idle" })).toBe(true);
    expect(historyFieldShown({ loaded: true, empty: false, status: "failed" })).toBe(true);
    expect(historyFieldShown({ loaded: true, empty: false, status: "unavailable" })).toBe(true);
  });

  it("nombre impair : la dernière ligne a une case vide à droite, pas de tuile étirée ; pair : deux cases", () => {
    const odd = historyRows(entries, true).filter((row) => row.kind === "pair");
    expect(odd).toEqual([
      { kind: "pair", left: "a", right: "b" },
      { kind: "pair", left: "c", right: null },
    ]);
    const even = historyRows(["a", "b"], false);
    expect(even).toEqual([{ kind: "pair", left: "a", right: "b" }]);
  });

  it("le champ ne change jamais de clé (il garde son texte et le clavier) ; une clé par paire", () => {
    const id = (entry: string) => entry;
    const keys = historyRows(entries, true).map((row) => historyRowKey(row, id));
    expect(keys).toEqual(["champ", "regle", "paire-a", "paire-c"]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("l'accueil : la liste reçoit les indices calculés, la ligne du champ a le fond de l'écran", () => {
    const home = code("app/(app)/(tabs)/index.tsx");
    expect(home).toContain("stickyHeaderIndices={historyStickyIndices(rows, true)}");
    expect(home).toContain("ListHeaderComponent={header}");
    expect(home).toContain("fieldRow: { backgroundColor: color.porcelaine,");
    expect(home).toContain("<View style={styles.fieldRow}>");
    expect(home).toContain("screen: { flex: 1, backgroundColor: color.porcelaine }");
  });
});

describe("capture d'écran entourée dans iOS : on n'entoure qu'une fois", () => {
  const screen = { width: 390, height: 844 };

  it("« chercher » pour une zone entourée (capture 10 : 215 × 657) ; « entourer » pour les proportions de l'écran et pour une taille inconnue", () => {
    expect(visualCaptureStart({ width: 215, height: 657 }, screen)).toBe("search");
    expect(visualCaptureStart({ width: 800, height: 800 }, screen)).toBe("search");
    // Capture entière (1 260 × 2 736 sur un écran de 420 × 912) : mêmes proportions.
    expect(visualCaptureStart({ width: 1260, height: 2736 }, { width: 420, height: 912 })).toBe("circle");
    expect(visualCaptureStart({ width: 1170, height: 2532 }, screen)).toBe("circle");
    // Tenue en large : compte comme en haut.
    expect(visualCaptureStart({ width: 2532, height: 1170 }, screen)).toBe("circle");
    expect(visualCaptureStart({}, screen)).toBe("circle");
    expect(visualCaptureStart({ width: 0, height: 657 }, screen)).toBe("circle");
    expect(visualCaptureStart({ width: Number.NaN, height: 657 }, screen)).toBe("circle");
    expect(visualCaptureStart({ width: 215, height: 657 }, {})).toBe("circle");
  });

  it("2 % près, dans les deux sens : juste dedans → entourer ; juste dehors → chercher", () => {
    expect(SCREEN_RATIO_TOLERANCE).toBe(0.02);
    const ratio = 390 / 844;
    const height = 1000;
    expect(visualCaptureStart({ width: height * ratio * 1.019, height }, screen)).toBe("circle");
    expect(visualCaptureStart({ width: height * ratio * 0.981, height }, screen)).toBe("circle");
    expect(visualCaptureStart({ width: height * ratio * 1.025, height }, screen)).toBe("search");
    expect(visualCaptureStart({ width: height * ratio * 0.975, height }, screen)).toBe("search");
  });

  it("refusé : un lancement automatique avec la constante à faux, le compteur épuisé ou une capture entière ; permis : zone entourée, compteur libre ou inconnu", () => {
    const circled = { width: 215, height: 657 };
    expect(visualCaptureOpening({ image: circled, screen, blocked: false, autoSearch: false })).toEqual({ zone: "whole", auto: false });
    expect(visualCaptureOpening({ image: circled, screen, blocked: true, autoSearch: true })).toEqual({ zone: "none", auto: false });
    expect(visualCaptureOpening({ image: { width: 1170, height: 2532 }, screen, blocked: false, autoSearch: true })).toEqual({ zone: "none", auto: false });
    expect(visualCaptureOpening({ image: circled, screen, blocked: false, autoSearch: true })).toEqual({ zone: "whole", auto: true });
    expect(VISUAL_CAPTURE_AUTO_SEARCH).toBe(true);
    expect(visualCaptureOpening({ image: circled, screen, blocked: false })).toEqual({ zone: "whole", auto: VISUAL_CAPTURE_AUTO_SEARCH });
  });

  describe("lecture du compteur : jamais bloquante", () => {
    afterEach(() => vi.useRealTimers());
    it("en échec ou trop lente : la valeur de repli (on lance) ; à temps : sa valeur", async () => {
      vi.useFakeTimers();
      const slow = settleWithin(new Promise<string>(() => {}), CAPACITY_WAIT_MS, null);
      vi.advanceTimersByTime(CAPACITY_WAIT_MS);
      await expect(slow).resolves.toBeNull();
      await expect(settleWithin(Promise.reject(new Error("réseau")), CAPACITY_WAIT_MS, null)).resolves.toBeNull();
      await expect(settleWithin(Promise.resolve("lu"), CAPACITY_WAIT_MS, null)).resolves.toBe("lu");
    });
  });

  it("l'accueil : seulement la recherche d'image d'iOS ; le compteur relu avant de décider ; toute l'image comme zone, puis /spot/lancer avec auto=1", () => {
    const home = code("app/(app)/(tabs)/index.tsx");
    expect(home).toContain("wholeImage: visual ? await visualCaptureStartOptions(ready) : undefined,");
    const decide = home.slice(home.indexOf("async function visualCaptureStartOptions("), home.indexOf("const photoOrigin"));
    expect(decide.indexOf('if (visualCaptureStart(picked, screen) === "circle") return undefined;')).toBeLessThan(decide.indexOf("fetchSearchCapacity()"));
    expect(decide).toContain("const status = await settleWithin(fetchSearchCapacity(), CAPACITY_WAIT_MS, null);");
    expect(decide).toContain("blocked: blocksLaunch(limitsNotice(status, Date.now()))");
    const open = home.slice(home.indexOf("async function openPhoto("), home.indexOf("async function visualCaptureStartOptions("));
    expect(open).toContain('if (!options.wholeImage) return router.push({ pathname: "/spot/lancer", params: { source: "photo" } });');
    expect(open.indexOf("updateDraft({ crop: WHOLE_IMAGE });")).toBeGreaterThan(open.indexOf("await beginPhotoSearch(picked, origin, options);"));
    expect(open).toContain('options.wholeImage.auto ? { source: "photo", auto: "1" } : { source: "photo" }');
    // Les autres entrées ne changent pas.
    expect(home).toContain('void openPhoto(picked, t.common.photoUnavailable, "web", { entry: "photo_drop" });');
    // L'image reste effacée après la recherche (un autre lot décide de la garder pour « Recadrer »).
    expect(home).toContain("discardImageAfterSearch: visual,");
    // L'écran d'entourage accepte déjà `auto` et ne lance pas si le compteur bloque.
    expect(code("app/(app)/spot/lancer.tsx")).toContain('auto: params.auto === "1" && !blocked');
  });
});
