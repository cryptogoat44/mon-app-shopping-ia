// Croquis 33 « Transitions comme Instagram » (validé par le fondateur le 16 décembre 2026) et analyse « expérience » du
// 16 décembre 2026 (n° 9) : la case touchée d'une grille grandit jusqu'à la grande image de la page qu'elle ouvre (effet
// natif d'iOS 18, expo-router 57 déjà installé : Link.AppleZoom, Link.AppleZoomTarget) ; ailleurs, le glissement habituel.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const zoom = read("src/components/zoom-transition.tsx");

describe("l'effet vient d'expo-router, déjà installé (aucune dépendance de plus)", () => {
  it("Link.AppleZoom et Link.AppleZoomTarget existent dans la version installée ; refusé : un nouveau paquet", () => {
    const link = readFileSync(join(__dirname, "../../../node_modules/expo-router/build/link/Link.d.ts"), "utf8");
    expect(link).toContain("AppleZoom: typeof LinkAppleZoom;");
    expect(link).toContain("AppleZoomTarget: typeof LinkAppleZoomTarget;");
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies["expo-router"]).toBeDefined();
    expect(zoom).toMatch(/from "expo-router";/);
    expect(zoom).not.toMatch(/react-native-reanimated|react-native-gesture-handler|shared-element/);
  });
});

describe("point 6 des retours sur le build 11 : l'effet est coupé partout, par une seule constante", () => {
  // Retours du fondateur sur le build 11 (16 décembre 2026, point 6) : « énormément de bugs, de latence » après
  // l'agrandissement d'une case. La cause de la lenteur n'est pas prouvée hors de l'iPhone : l'effet est coupé (le code
  // reste), la case s'ouvre par son toucher et le glissement habituel, la grande image reste telle quelle.
  it("ZOOM_TRANSITION_ENABLED est faux, et la case comme la grande image le lisent avant tout effet", () => {
    expect(zoom).toContain("export const ZOOM_TRANSITION_ENABLED: boolean = false;");
    expect(zoom).toContain('if (!ZOOM_TRANSITION_ENABLED || Platform.OS !== "ios" || reduceMotion) return children;');
    expect(zoom).toMatch(/export function ZoomTarget\(\{ children \}: \{ children: ReactElement \}\) \{\s+if \(!ZOOM_TRANSITION_ENABLED \|\| Platform\.OS !== "ios"\) return children;/);
  });

  it("aucun autre endroit ne pose l'effet lui-même : la constante gouverne tout", () => {
    const files = (dir: string): string[] =>
      readdirSync(join(__dirname, "..", dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
      );
    const direct = files("src").filter((file) => file !== "src/components/zoom-transition.tsx" && /AppleZoom/.test(read(file)));
    expect(direct).toEqual([]);
  });
});

describe("ZoomLink : la case grandit sur l'iPhone, inchangée ailleurs", () => {
  it("seulement sur l'iPhone et sans « Réduire les animations » ; sinon la case telle quelle (son toucher, le glissement habituel)", () => {
    expect(zoom).toContain('if (!ZOOM_TRANSITION_ENABLED || Platform.OS !== "ios" || reduceMotion) return children;');
    expect(zoom).toContain("<Link href={href} asChild onPress={onBeforeOpen}>");
    expect(zoom).toMatch(/<Link\.AppleZoom>\s+<LinkPressable \{\.\.\.tile\} role="button" style=\{StyleSheet\.flatten\(rest\) \?\? \{\}\}>/);
  });

  it("Link ouvre la page (le toucher propre de la case est retiré) ; la zone commune des liens, style aplati, appui visible (R23), rôle « bouton »", () => {
    expect(zoom).toContain("const { style, children: content, onPress: _opensItself, ...tile } = children.props;");
    expect(zoom).toContain('const rest: StyleProp<ViewStyle> = typeof style === "function" ? style({ pressed: false, hovered: false }) : style;');
    expect(zoom).toContain('import { LinkPressable } from "@/components/link-pressable";');
  });

  it("la cible : un iPhone seulement, un seul enfant", () => {
    expect(zoom).toMatch(/export function ZoomTarget\(\{ children \}: \{ children: ReactElement \}\) \{\s+if \(!ZOOM_TRANSITION_ENABLED \|\| Platform\.OS !== "ios"\) return children;\s+return <Link\.AppleZoomTarget>\{children\}<\/Link\.AppleZoomTarget>;/);
  });
});

describe("les grilles et les grandes images", () => {
  it("Récemment spottées → la grande image des résultats (et sa place pendant le chargement) ; « Rouvrir » du menu garde son chemin", () => {
    const tile = read("src/components/recent-searches.tsx");
    // Croquis 45 (validé par le fondateur le 16 décembre 2026) : ouvrir la case lui retire aussi « Nouveau ».
    expect(tile).toMatch(/<ZoomLink\s+href=\{zoom\.href\}\s+onBeforeOpen=\{\(\) => \{\s+markSearchOpened\(entry\.searchId\);\s+zoom\.onBeforeOpen\?\.\(\);/);
    // La photo s'ouvre par notre propre copie (26 décembre 2026, tests/photo-qui-s-ouvre.test.ts).
    expect(tile).toContain("onPress={press}");
    // Lot 7 (fluidité, 18 décembre 2026) : la case mémorisée appelle la fonction de l'accueil avec son entrée.
    expect(tile).toMatch(/const open = \(flying: boolean\) => \{\s+markSearchOpened\(entry\.searchId\);\s+onOpen\(entry, flying\);\s+\};/);
    const home = read("src/app/(app)/(tabs)/index.tsx");
    // La même page qu'openEntry : la copie du dernier lancement oubliée avant d'ouvrir.
    expect(home).toContain('const reopenZoom = (entry: HistoryEntry) => ({ href: { pathname: "/spot/result" as const, params: reopenParams(entry) }, onBeforeOpen: clearLastSpotResult });');
    const result = read("src/app/(app)/spot/result.tsx");
    expect(result).toMatch(/<ZoomTarget>\s+<ResultsSkeleton shapesOnly [^\n]*\/>\s+<\/ZoomTarget>/);
    // Retours du fondateur sur le build 11 (point 21) : une vraie vue, jamais aplatie (la cible n'accepte qu'UN enfant natif).
    expect(result).toMatch(/<ZoomTarget>\s+\{\/\*[^]*?\*\/\}\s+<Animated\.View ref=\{landing\.hero\} collapsable=\{false\} style=\{\[zoomState !== "idle" \? styles\.heroLifted : null, \{ opacity: photoSwap\.heroShown \}\]\} onLayout=\{heroReveal\.onHeroLayout\}>/);
    // La page rouverte par l'effet « zoom » ne se referme plus que depuis le bord gauche (le pincement revient à l'image).
    expect(result).toContain("usePreventZoomTransitionDismissal({ unstable_dismissalBoundsRect: ZOOM_DISMISS_EDGE });");
    expect(result).toContain("const ZOOM_DISMISS_EDGE = { maxX: 32 } as const;");
  });

  it("Envies → la grande image de l'envie ; Mes achats → la grande image de la pièce ; le toucher d'avant gardé ailleurs", () => {
    const panel = read("src/components/wishlist-panel.tsx");
    expect(panel).toMatch(/<ZoomLink href=\{\{ pathname: "\/envie", params: \{ id: item\.id \} \}\}>\s+<Pressable\s+\{\.\.\.listRowPress\}\s+onPress=\{\(\) => gestures\.open\(item\)\}\s+\{\.\.\.menu\}/);
    // Vitesse (31 décembre 2026) : la case mémorisée ouvre par un geste stable ; c'est toujours openWish.
    expect(panel).toContain("open: openWish,");
    // Fluidité (30 décembre 2026) : ce que la grille montre est gardé avant, pour que la fiche s'ouvre avec (lib/known-content.ts).
    expect(panel).toMatch(/function openWish\(item: WishlistItem\) \{[^}]*router\.push\(\{ pathname: "\/envie", params: \{ id: item\.id \} \}\);/);
    expect(read("src/app/(app)/envie.tsx")).toMatch(/<ZoomTarget>\s+<ProductFrame /);
    const profile = read("src/app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toMatch(/<ZoomLink href=\{\{ pathname: "\/vault-item\/\[id\]", params: \{ id: item\.id \} \}\}>\s+<Pressable/);
    expect(profile).toContain("onPress={() => openVaultItem(item)}");
    // Nouveau look (version 6) : la même grande photo que l'envie (components/product-frame.tsx).
    // Fluidité (30 décembre 2026) : `shown`, la pièce lue ou, en attendant, ce que la grille en montrait.
    expect(read("src/app/(app)/vault-item/[id].tsx")).toMatch(/<ZoomTarget>\s+<ProductFrame\s+enlargeable\s+hdUri=\{shown\.imageHdUrl\}/);
  });
});
