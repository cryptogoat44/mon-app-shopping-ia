import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { BAND_HEIGHT, bandTop, freshCount, refreshOutcome, refreshResult, type RefreshOutcome } from "../src/lib/refresh-band";
import { refreshBand } from "../src/theme/motion";
import { appSources } from "./charte-sources";

// La bande de rechargement (idée validée par le fondateur le 26 décembre 2026, « Garde les 4 »). Sa plainte : « comment est-ce
// qu'on sait quand le chargement est bien réalisé ? […] on a juste l'impression d'aller au bout et on n'a pas l'impression de
// recharger du tout ». On doit voir que ça travaille, puis lire le résultat ; et le résultat doit être vrai.

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, "src", path), "utf8");
const posts = (...ids: string[]) => ids.map((id) => ({ id }));

describe("ce que la bande dit à la fin", () => {
  it("le nombre de nouveautés, au singulier et au pluriel ; rien de neuf : « Vous êtes à jour »", () => {
    expect(refreshResult({ fresh: 1 }, fr.refresh)).toBe("1 nouvelle publication");
    expect(refreshResult({ fresh: 12 }, fr.refresh)).toBe("12 nouvelles publications");
    expect(refreshResult({ fresh: 0 }, fr.refresh)).toBe("Vous êtes à jour");
    expect(refreshResult("done", fr.refresh)).toBe("Vous êtes à jour");
    expect(refreshResult({ fresh: 1 }, en.refresh)).toBe("1 new post");
    expect(refreshResult({ fresh: 3 }, en.refresh)).toBe("3 new posts");
    expect(refreshResult("done", en.refresh)).toBe("You're up to date");
  });

  it("refusé : dire « à jour » quand rien n'a pu être relu", () => {
    expect(refreshResult("failed", fr.refresh)).toBeNull();
    expect(refreshOutcome(false)).toBe("failed");
    expect(refreshOutcome(true)).toBe("done");
  });

  it("nouvelles : celles qui n'étaient pas affichées, mêlées aux autres comprises", () => {
    expect(freshCount(posts("a", "b", "c"), posts("n", "a", "b", "c"))).toBe(1);
    expect(freshCount(posts("a", "b", "c"), posts("n", "a", "o", "b", "c"))).toBe(2);
    expect(freshCount(posts("a", "b"), posts("a", "b"))).toBe(0);
    // Plusieurs pages affichées, la première seulement relue.
    expect(freshCount(posts("a", "b", "c", "d", "e"), posts("n", "a", "b"))).toBe(1);
    // Tout a changé, ou le fil était vide.
    expect(freshCount(posts("a", "b"), posts("n", "o", "p"))).toBe(3);
    expect(freshCount([], posts("n", "o"))).toBe(2);
    expect(freshCount(posts("a"), [])).toBe(0);
  });

  it("refusé : compter une publication d'avant, remontée en bas de page parce qu'une autre est partie ; ou un fil jamais affiché", () => {
    expect(freshCount(posts("a", "b", "c"), posts("a", "c", "ancienne"))).toBe(0);
    expect(freshCount(posts("a", "b", "c"), posts("n", "a", "c", "ancienne"))).toBe(1);
    expect(freshCount(null, posts("a", "b"))).toBe(0);
  });
});

describe("le temps de la bande", () => {
  it("le travail se voit, le résultat se lit ; la soie a fini de s'étendre avant la fin du travail", () => {
    expect(refreshBand.busy).toBeGreaterThanOrEqual(600);
    expect(refreshBand.result).toBeGreaterThanOrEqual(1000);
    expect(refreshBand.extend).toBeLessThan(refreshBand.busy);
    expect(refreshBand.check).toBeLessThan(refreshBand.result);
  });

  it("l'ordre : travail (au moins `busy`), résultat annoncé et lisible (`result`), bande refermée, roue d'iOS relâchée en dernier", () => {
    const control = read("components/refresh-control.tsx");
    const steps = [
      "setRefreshing(true);",
      'setPhase({ name: "busy" });',
      'await Promise.all([onRefresh().catch((): RefreshOutcome => "failed"), pause(refreshBand.busy)]);',
      "if (text !== null) {",
      'setPhase({ name: "done", text });',
      "AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });",
      "await pause(refreshBand.result);",
      "await pinned?.pin.close();",
      "setRefreshing(false);",
      "pinned?.pin.settle();",
      'setPhase({ name: "pull" });',
    ].map((step) => control.indexOf(step));
    expect(steps).not.toContain(-1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    // Un écran quitté, ou un nouveau geste, laisse tomber la fin du précédent : vérifié après chaque attente.
    expect(control.match(/if \(run\.current !== mine\) return;/g)).toHaveLength(4);
  });
});

describe("où elle est", () => {
  it("au-dessus de la liste, dans la place qu'iOS tient ouverte ; sous un titre d'onglet, contre son bas (il la cache au repos)", () => {
    expect(BAND_HEIGHT).toBe(60);
    expect(bandTop(0)).toBe(-60);
    expect(bandTop(52)).toBe(-8);
    expect(bandTop(90)).toBe(30);
  });

  it("à côté du contrôle natif, sans hauteur (le contenu ne grandit pas), jamais touchable ; sur le site et Android, le contrôle seul", () => {
    const control = read("components/refresh-control.tsx");
    expect(control).toContain("host: { position: \"absolute\", top: 0, left: 0, right: 0, height: 0 },");
    expect(control).toContain('<View style={styles.host} pointerEvents="none" collapsable={false}>');
    expect(control).toContain('if (Platform.OS !== "ios") return <RefreshControl {...props}');
  });

  it("le titre retenu : fond plein, il ne bouge que quand on tire (jamais en défilant) ; sur le site, une simple vue", () => {
    const title = read("components/pinned-title.tsx");
    expect(title).toContain('inputRange: [-1, 0], outputRange: [-1, 0], extrapolateLeft: "extend", extrapolateRight: "clamp"');
    expect(title).toContain("title: { backgroundColor: color.porcelaine, zIndex: 1 },");
    expect(title).toContain("if (WEB) return <View style={style}>{children}</View>;");
    // Un écran à 120 images par seconde : le titre suit chaque image.
    expect(title).toContain("scrollEventThrottle: WEB ? 16 : 1,");
  });

  it("Spotter, Fil (ses deux listes), Activité et Profil (ses trois listes) : la bande s'ouvre sous leur titre", () => {
    const pinnedLists: Record<string, number> = {
      "app/(app)/(tabs)/index.tsx": 1,
      "app/(app)/(tabs)/feed/index.tsx": 2,
      "app/(app)/(tabs)/activite.tsx": 1,
      "app/(app)/(tabs)/profile/index.tsx": 2,
      "components/wishlist-panel.tsx": 1,
    };
    for (const [name, count] of Object.entries(pinnedLists)) {
      const code = read(name);
      expect(code.match(/<AppRefreshControl pinned=\{\w+\} /g), name).toHaveLength(count);
      expect(code.match(/<Pinned\.(FlatList|ScrollView)\b/g), name).toHaveLength(count);
    }
    expect(read("components/wishlist-panel.tsx")).toContain("{...(pinned?.scrollProps ?? scrollProps)}");
    // Messages : son titre est déjà fixe au-dessus de la liste.
    expect(read("app/(app)/(tabs)/messages.tsx")).toContain("<AppRefreshControl onRefresh={handleRefresh} />");
  });
});

describe("partout la même, et vraie", () => {
  const sources = appSources();

  it("aucun écran n'a son propre RefreshControl, ni ne dit lui-même que la liste recharge", () => {
    const others = sources.filter((source) => source.name !== "components/refresh-control.tsx" && /<RefreshControl\b/.test(source.code));
    expect(others.map((source) => source.name)).toEqual([]);
    for (const source of sources) {
      for (const [tag] of source.code.matchAll(/<AppRefreshControl\b[^>]*/g)) expect(tag, source.name).not.toMatch(/\b(refreshing|loading|tintColor)=/);
    }
    expect(sources.filter((source) => /<AppRefreshControl\b/.test(source.code)).length).toBeGreaterThanOrEqual(15);
  });

  it("le Fil dit combien ; un échec rend « failed » (jamais avalé)", () => {
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain('return read ? { fresh: freshCount(posts, read) } : "failed";');
    expect(feed).toContain('return read ? { fresh: freshCount(forYouPosts, read) } : "failed";');
    // Le contrat, vérifié par TypeScript : un écran qui ne dirait rien ne compile pas.
    const outcomes: RefreshOutcome[] = ["failed", "done", { fresh: 2 }];
    expect(outcomes).toHaveLength(3);
    // @ts-expect-error une promesse vide n'est pas une réponse
    const silent: () => Promise<RefreshOutcome> = async () => {};
    expect(silent).toBeTypeOf("function");
  });

  it("chez un ami, tirer relit aussi l'étagère ouverte (sinon « à jour » serait faux), sans la vider", () => {
    expect(read("app/(app)/profil.tsx")).toContain('Promise.all([load(true), shelf ? shelf.refresh() : "done"])');
    const shelf = read("components/friend-shelf-grid.tsx");
    const refresh = shelf.slice(shelf.indexOf("const refresh = useCallback("), shelf.indexOf("  useEffect(() => {\n    if (!active)"));
    expect(refresh).not.toMatch(/setStatus\("(loading|error)"\)|setItems\(\[\]\)/);
  });
});

describe("la soie de la bande", () => {
  const files = ["bande-jour", "bande-nuit", "bande-fixe-jour", "bande-fixe-nuit"].map((name) => join(root, "assets/marque/eau", `${name}.webp`));

  it("jour et nuit, en mouvement et immobile ; assez légère", () => {
    const sizes = files.map((file) => statSync(file).size);
    expect(sizes.reduce((total, one) => total + one, 0)).toBeLessThan(1_350_000);
    // Animées : le bloc ANIM d'un webp étendu ; les fixes n'en ont pas.
    expect(files.map((file) => readFileSync(file).subarray(0, 64).includes("ANIM"))).toEqual([true, true, false, false]);
    // Fond transparent : l'indicateur alpha de l'en-tête VP8X.
    for (const file of files) expect((readFileSync(file)[20]! & 0x10) !== 0, file).toBe(true);
  });

  it("elle ne joue que pendant le travail ; « Réduire les animations » : immobile, et rien ne glisse", () => {
    const band = read("components/refresh-band.tsx");
    expect(band).toContain("<ReachingSilk working={phase.name === \"busy\"} />");
    expect(band).toContain("const moves = playing && !reduceMotion;");
    expect(band).toContain("autoplay={moves}");
    expect(band).toContain('[reduceMotion ? "still" : "moving"]');
    expect(band).toContain("const extended = working && !reduceMotion;");
    // Muette pour VoiceOver : le résultat est annoncé par le geste, le chargement par son repère.
    expect(band).toContain('pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
  });
});
