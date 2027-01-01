import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  historyFieldPinned,
  historyContentMinHeight,
  historyFieldShown,
  historyHoldsField,
  historyPinnedAtEdit,
  historyRowKey,
  historyRows,
  historyStickyIndices,
} from "../src/lib/history-rows";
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
    // Analyse « fluidité » du 16 décembre 2026 : l'Activité est une liste qui ne monte que les lignes à l'écran.
    expect(code(tabs.activite)).toMatch(/<Pinned\.FlatList\s+ref=\{list\}/);
    // Le Fil : deux listes montées, l'aiguillage choisit celle qui est affichée.
    const feed = code(tabs.fil);
    expect(feed).toContain('useTabScrollToTop(() => (withForYou && segment === "forYou" ? forYouList.current : followingList.current));');
    expect(feed).toContain("ref={forYouList}");
    expect(feed).toContain("ref={followingList}");
    // Le Profil : une référence par cas (Envies, Vault, Lifestyle). Retours du build 11 (point 9) : plus de liste à part
    // pendant le chargement, chaque onglet a la sienne dès le début.
    const profile = code(tabs.profil);
    expect(profile).toContain('const shownList = () => (segment === "wishlist" ? wishlistList.current : segment === "vault" ? vaultList.current : lifestyleList.current);');
    expect(profile).toContain("useTabScrollToTop(shownList);");
    for (const ref of ["vaultList", "lifestyleList"]) expect(profile).toContain(`ref={${ref}}`);
    expect(profile).not.toContain("loadingList");
    expect(profile).toContain("scrollRef={wishlistList}");
    // Croquis 40 (16 décembre 2026) : les Envies n'ont plus qu'une liste (« Reçues » est l'onglet d'Enregistrements).
    const wishlist = code("components/wishlist-panel.tsx");
    expect(wishlist.match(/ref=\{attachScroll\}/g)).toHaveLength(1);
  });

  it("le mécanisme : useScrollToTop d'expo-router (aucune dépendance) ; « Réduire les animations » : remontée sans animation", () => {
    const hook = code("lib/use-tab-scroll-to-top.ts");
    expect(hook).toMatch(/import \{[^}]*\buseScrollToTop\b[^}]*\} from "expo-router";/);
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
  // Version 6 : le panneau des Envies n'a plus de rangée à lui ; celles qu'il montre sont « Mes collections » et les onglets
  // communs (au-dessus de lui, dans Enregistrements).
  const lotFiles = ["components/wishlist-collections-row.tsx", "components/text-tabs.tsx", "components/post-carousel.tsx", "components/account-suggestions.tsx", "components/friend-collections.tsx"];

  it("refusé : une rangée horizontale sans scrollsToTop={false} ; permis : chaque rangée des fichiers du lot l'a", () => {
    expect(horizontalTags('<ScrollView horizontal showsHorizontalScrollIndicator={false}>').every((tag) => tag.includes("scrollsToTop={false}"))).toBe(false);
    for (const path of lotFiles) {
      const tags = horizontalTags(code(path));
      expect(tags.length, path).toBeGreaterThan(0);
      for (const tag of tags) expect(tag, path).toContain("scrollsToTop={false}");
    }
    expect(horizontalTags(code("components/wishlist-panel.tsx"))).toEqual([]);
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

describe("taper dans le champ accroché : il reste en haut", () => {
  // Relecture du lot : taper deux lettres (ou toucher la croix) vidait la liste le
  // temps de la recherche ; plus courte que l'endroit atteint, elle revenait tout
  // en haut et le champ retombait sous l'en-tête de Spotter.
  it("refusé : liste au-dessus du champ, ou position du champ inconnue ; permis : liste sur le champ ou plus bas", () => {
    expect(historyFieldPinned(0, 760)).toBe(false);
    expect(historyFieldPinned(700, 760)).toBe(false);
    expect(historyFieldPinned(2000, null)).toBe(false);
    expect(historyFieldPinned(2000, 0)).toBe(false);
    expect(historyFieldPinned(760, 760)).toBe(true);
    expect(historyFieldPinned(759.5, 760)).toBe(true);
    expect(historyFieldPinned(2000, 760)).toBe(true);
  });

  it("refusé : se mettre à garder un champ qui n'est pas accroché ; permis : garder un champ déjà gardé, même la liste un peu remontée dans le vide", () => {
    // Champ pas encore gardé : décidé par la position, comme avant.
    expect(historyPinnedAtEdit(false, 700, 760)).toBe(false);
    expect(historyPinnedAtEdit(false, 2000, null)).toBe(false);
    expect(historyPinnedAtEdit(false, 760, 760)).toBe(true);
    // Déjà gardé (frappe précédente) : la liste remontée de 60 dans le vide, ou tout en haut, ne le relâche pas.
    expect(historyPinnedAtEdit(true, 700, 760)).toBe(true);
    expect(historyPinnedAtEdit(true, 0, 760)).toBe(true);
  });

  it("refusé : garder le champ quand il n'était pas accroché, ou une fois tout l'historique revenu ; permis : mots tapés, recherche en cours, croix touchée", () => {
    expect(historyHoldsField(false, { text: "sw", query: "sw", status: "loading" })).toBe(false);
    expect(historyHoldsField(true, { text: "", query: null, status: "idle" })).toBe(false);
    // Frappe en attente (350 ms), puis recherche en cours, puis résultats (même sans correspondance).
    expect(historyHoldsField(true, { text: "s", query: null, status: "idle" })).toBe(true);
    expect(historyHoldsField(true, { text: "sw", query: "sw", status: "loading" })).toBe(true);
    expect(historyHoldsField(true, { text: "sw", query: "sw", status: "idle" })).toBe(true);
    // La croix : tout l'historique se recharge, le champ reste en haut jusqu'à son retour.
    expect(historyHoldsField(true, { text: "", query: null, status: "loading" })).toBe(true);
  });

  // La mise en page fait le reste : hauteur du contenu = la plus grande de sa hauteur naturelle et du minimum.
  const laidOut = (natural: number, minHeight: number) => Math.max(natural, minHeight);

  it("refusé : un minimum hors frappe dans le champ accroché, ou position du champ / hauteur de la liste inconnues ; permis : champ + hauteur de la liste", () => {
    // Champ à 760 dans la liste, liste de 700 de haut.
    expect(historyContentMinHeight(false, 760, 700)).toBe(0);
    expect(historyContentMinHeight(true, null, 700)).toBe(0);
    expect(historyContentMinHeight(true, 0, 700)).toBe(0);
    expect(historyContentMinHeight(true, 760, 0)).toBe(0);
    expect(historyContentMinHeight(true, 760, 700)).toBe(1460);
    // Arrondi vers le haut : jamais un demi-point qui ferait glisser le champ.
    expect(historyContentMinHeight(true, 760.4, 700.2)).toBe(1461);
  });

  it("refusé : du vide sous des résultats qui remplissent déjà l'écran ; permis : juste ce qui manque sous une liste vide ou courte", () => {
    const min = historyContentMinHeight(true, 760, 700);
    // Trente résultats (3400) : rien d'ajouté, la page suivante part comme avant.
    expect(laidOut(3400, min)).toBe(3400);
    expect(laidOut(1460, min)).toBe(1460);
    // Liste vide le temps de la recherche (900) ou deux rangées (1260) : le contenu va juste jusqu'au champ + un écran.
    expect(laidOut(900, min)).toBe(1460);
    expect(laidOut(1260, min)).toBe(1460);
    expect(laidOut(1260, min) - 760).toBe(700);
  });

  it("refusé : un champ qui retombe quand le pied raccourcit (roue → « Aucune pièce pour… » ou « Fin de votre historique », mêmes lignes) ; permis : il reste atteignable sans nouvelle mesure", () => {
    // Le minimum ne dépend que du champ et de la liste : rien à remesurer quand le contenu change sous le champ.
    const min = historyContentMinHeight(true, 760, 700);
    for (const natural of [900, 900 - 26, 1260, 1260 - 26, 2 * 760, 0]) {
      // Défilement maximal = contenu − hauteur de la liste : jamais au-dessus du champ.
      expect(laidOut(natural, min) - 700).toBeGreaterThanOrEqual(760);
    }
    // Sans le minimum (champ non gardé), le même pied plus court laisserait remonter la liste.
    expect(laidOut(900 - 26, historyContentMinHeight(false, 760, 700)) - 700).toBeLessThan(760);
  });

  it("refusé : une mesure du contenu (onContentSizeChange) qui redessine l'accueil en faisant défiler l'historique ; permis : le minimum posé sur le conteneur de la liste", () => {
    const home = code("app/(app)/(tabs)/index.tsx");
    expect(home).not.toContain("onContentSizeChange");
    expect(home).not.toContain("footerExtra");
    expect(home).not.toContain("setMeasure");
    expect(home).toContain("const contentMinHeight = historyContentMinHeight(holdingField, fieldTop, listHeight);");
    expect(home).toContain("contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace, minHeight: contentMinHeight }]}");
    // Le pied redevient celui d'avant le lot.
    expect(home).toContain("ListFooterComponent={<HistoryFooter history={history} />}");
  });

  it("site : refusé, l'ancrage du navigateur qui fait passer les premiers résultats sous le champ pendant la frappe ; permis : l'ancrage d'avant hors frappe, et rien sur l'iPhone", () => {
    const home = code("app/(app)/(tabs)/index.tsx");
    expect(home).toContain('const WEB_NO_SCROLL_ANCHOR: ViewStyle | null = Platform.OS === "web" ? ({ overflowAnchor: "none" } as unknown as ViewStyle) : null;');
    expect(home).toContain("style={[holdingField ? WEB_NO_SCROLL_ANCHOR : null, hiddenForShare ? HIDDEN_FOR_SHARE : null]}");
    expect(home.match(/WEB_NO_SCROLL_ANCHOR/g)).toHaveLength(2);
  });

  it("l'accueil : position du champ mesurée, défilement suivi, frappe et croix notées, liste ramenée sur le champ", () => {
    const home = code("app/(app)/(tabs)/index.tsx");
    // Version 6 : plus de vide au-dessus du titre (il est à la hauteur de la barre des autres onglets) : le champ commence
    // juste sous l'en-tête, en haut de la liste.
    expect(home).toContain("const top = event.nativeEvent.layout.height;");
    expect(home).toContain("fieldY.current = top;");
    // Redessiné seulement si l'en-tête change de hauteur (au point près).
    expect(home).toContain("setFieldTop((previous) => (previous !== null && Math.abs(previous - top) < 1 ? previous : top));");
    expect(home).toContain('content: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },');
    // Suivi par la liste elle-même (components/pinned-title.tsx), sans rien redessiner ; et la toute fin de l'élan
    // (lib/glide-tail.ts, tests/fin-de-l-elan.test.ts).
    expect(home).toMatch(/usePinnedTitle\(\s*\(\) => list\.current,\s*\(event\) => \{\s*scrollY\.current = event\.nativeEvent\.contentOffset\.y;\s*glideTail\.sample\(event\);\s*\}\s*\)/);
    expect(home).toContain("{...pinned.scrollProps}");
    expect(home).toContain("const markEdit = () => setPinnedAtEdit(historyPinnedAtEdit(holdingRef.current, scrollY.current, fieldY.current));");
    expect(home.match(/markEdit\(\);/g)).toHaveLength(2);
    expect(home).toContain("history.onChangeText(value);");
    expect(home).toContain("history.clear();");
    expect(home).toContain("onLayout={(event) => setListHeight(event.nativeEvent.layout.height)}");
    expect(home).not.toContain("historyFooterMinHeight");
    expect(home).toContain("list.current?.scrollToOffset({ offset, animated: false })");
    expect(home).toContain("}, [history.query]);");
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
    // Build 9 (lot 7a) : une capture entière ne part toujours jamais seule, mais s'ouvre désormais toute l'image choisie,
    // avec la phrase « iOS a envoyé tout l'écran… » (sent) — quel que soit le compteur.
    // La silhouette 215 × 657 est une capture LARGE (capture-ios-large.test.ts) : les règles du build 4 sont rejouées
    // interrupteur de la capture large à faux (wideCheck: false, sa valeur par défaut au build 7) ; allumé (build 6), elle était montrée d'abord.
    const circled = { width: 215, height: 657 };
    const build4 = { wideCheck: false } as const;
    expect(visualCaptureOpening({ image: circled, screen, blocked: false, autoSearch: false, ...build4 })).toEqual({ zone: "whole", auto: false });
    // Relecture du lot 7a : compteur épuisé → jamais de lancement, mais toute l'image reste choisie (jamais à réentourer).
    expect(visualCaptureOpening({ image: circled, screen, blocked: true, autoSearch: true })).toEqual({ zone: "whole", auto: false });
    expect(visualCaptureOpening({ image: { width: 1170, height: 2532 }, screen, blocked: false, autoSearch: true })).toEqual({ zone: "whole", auto: false, wide: true, sent: "full_screen" });
    expect(visualCaptureOpening({ image: { width: 1170, height: 2532 }, screen, blocked: true, autoSearch: true })).toEqual({ zone: "whole", auto: false, wide: true, sent: "full_screen" });
    // Taille illisible : l'écran d'aujourd'hui, rien de choisi, jamais de lancement.
    expect(visualCaptureOpening({ image: {}, screen, blocked: false, autoSearch: true })).toEqual({ zone: "none", auto: false });
    expect(visualCaptureOpening({ image: circled, screen, blocked: false, autoSearch: true, ...build4 })).toEqual({ zone: "whole", auto: true });
    expect(VISUAL_CAPTURE_AUTO_SEARCH).toBe(true);
    expect(visualCaptureOpening({ image: circled, screen, blocked: false, ...build4 })).toEqual({ zone: "whole", auto: VISUAL_CAPTURE_AUTO_SEARCH });
    // Build 7 (retours du build 6) : par défaut, la silhouette part aussitôt, comme une capture serrée (jamais un second tracé).
    expect(visualCaptureOpening({ image: circled, screen, blocked: false })).toEqual({ zone: "whole", auto: true });
    // La variante du build 6 (interrupteur allumé) : montrée d'abord, jamais seule.
    expect(visualCaptureOpening({ image: circled, screen, blocked: false, wideCheck: true })).toEqual({ zone: "whole", auto: false, wide: true });
    expect(visualCaptureOpening({ image: { width: 500, height: 420 }, screen, blocked: false })).toEqual({ zone: "whole", auto: true });
    expect(visualCaptureOpening({ image: { width: 500, height: 420 }, screen, blocked: false, wideCheck: true })).toEqual({ zone: "whole", auto: true });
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
    // Build 9 (lot 7a) : ce qu'iOS a envoyé décide de l'ouverture, et part avec le brouillon.
    expect(home).toContain("const capture = visual ? await visualCaptureStartOptions(ready, item.capture ?? null) : null;");
    expect(home).toContain("wholeImage: capture?.start,");
    expect(home).toContain("visualCapture: capture?.facts,");
    const decide = home.slice(home.indexOf("async function decideVisualCapture("), home.indexOf("// Site : le navigateur « ancre » la liste"));
    expect(decide.length).toBeGreaterThan(0);
    // Taille illisible ou tout l'écran : décidé AVANT le compteur (rien ne part tout seul).
    expect(decide.indexOf('if (shape === "unknown") return { outcome: "circle_unknown" };')).toBeGreaterThan(-1);
    expect(decide.indexOf('if (shape === "unknown") return { outcome: "circle_unknown" };')).toBeLessThan(decide.indexOf("fetchSearchCapacity()"));
    expect(decide.indexOf('if (shape === "full_screen") return { start: { auto: false, wide: true }, outcome: "circle_screen" };')).toBeGreaterThan(-1);
    expect(decide.indexOf('if (shape === "full_screen") return { start: { auto: false, wide: true }, outcome: "circle_screen" };')).toBeLessThan(decide.indexOf("fetchSearchCapacity()"));
    expect(decide).toContain("const status = await settleWithin(fetchSearchCapacity(), CAPACITY_WAIT_MS, null);");
    expect(decide).toContain("const blocked = blocksLaunch(limitsNotice(status, Date.now()));");
    expect(decide).toContain('return { start: { auto: opening.auto }, outcome: blocked ? "blocked" : opening.auto ? "searched" : "circle_whole" };');
    // La forme vient de la taille d'origine notée par le Swift, sinon de l'image.
    expect(home).toContain("const shape = visualCaptureShape(capture ?? picked, screen, { original: capture, screenPixels });");
    const open = home.slice(home.indexOf("async function openPhoto("), home.indexOf("async function visualCaptureStartOptions("));
    expect(open).toContain('if (!options.wholeImage) return router.push({ pathname: "/spot/lancer", params: { source: "photo" } });');
    // Retours du build 5 : une capture large (interrupteur allumé) garde aussi toute l'image, marquée zoneByCapture.
    expect(open.indexOf("updateDraft(options.wholeImage.wide ? { crop: WHOLE_IMAGE, zoneByCapture: true } : { crop: WHOLE_IMAGE });")).toBeGreaterThan(
      open.indexOf("await beginPhotoSearch(picked, origin, options);")
    );
    expect(open).toContain('options.wholeImage.auto ? { source: "photo", auto: "1" } : { source: "photo" }');
    // Les autres entrées ne changent pas.
    expect(home).toContain('void openPhoto(picked, t.common.photoUnavailable, "web", { entry: "photo_drop" });');
    // L'image reste effacée après la recherche (un autre lot décide de la garder pour « Recadrer »).
    expect(home).toContain("discardImageAfterSearch: visual,");
    // L'écran d'entourage accepte déjà `auto` et ne lance pas si le compteur bloque.
    // Lot « socle » du build 7 : le lancement est dans le bloc partagé ; l'écran lui passe ses paramètres.
    expect(code("lib/use-spot-question.ts")).toContain('auto: params.auto === "1" && !blocked');
    // Décision du fondateur du 16 décembre 2026 (au soir) : plus de vidéo sur cet écran (ni aperçu, ni cadre de l'IA).
    // Version 8 : `largePhoto`, la photo en grand tant que rien n'est entouré.
    expect(code("app/(app)/spot/lancer.tsx")).toContain("useSpotQuestion({ media, params, zone, imageSize, largePhoto: true })");
  });
});
