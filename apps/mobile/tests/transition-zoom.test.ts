// Croquis 33 « Transitions comme Instagram » (validé par le fondateur le 16 décembre 2026) et analyse « expérience » du
// 16 décembre 2026 (n° 9) : la case touchée d'une grille grandit jusqu'à la grande image de la page qu'elle ouvre (effet
// natif d'iOS 18, expo-router 57 déjà installé : Link.AppleZoom, Link.AppleZoomTarget) ; ailleurs, le glissement habituel.
import { readFileSync } from "node:fs";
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

describe("ZoomLink : la case grandit sur l'iPhone, inchangée ailleurs", () => {
  it("seulement sur l'iPhone et sans « Réduire les animations » ; sinon la case telle quelle (son toucher, le glissement habituel)", () => {
    expect(zoom).toContain('if (Platform.OS !== "ios" || reduceMotion) return children;');
    expect(zoom).toContain("<Link href={href} asChild onPress={onBeforeOpen}>");
    expect(zoom).toMatch(/<Link\.AppleZoom>\s+<LinkPressable \{\.\.\.tile\} role="button" style=\{StyleSheet\.flatten\(rest\) \?\? \{\}\}>/);
  });

  it("Link ouvre la page (le toucher propre de la case est retiré) ; la zone commune des liens, style aplati, appui visible (R23), rôle « bouton »", () => {
    expect(zoom).toContain("const { style, children: content, onPress: _opensItself, ...tile } = children.props;");
    expect(zoom).toContain('const rest: StyleProp<ViewStyle> = typeof style === "function" ? style({ pressed: false, hovered: false }) : style;');
    expect(zoom).toContain('import { LinkPressable } from "@/components/link-pressable";');
  });

  it("la cible : un iPhone seulement, un seul enfant", () => {
    expect(zoom).toMatch(/export function ZoomTarget\(\{ children \}: \{ children: ReactElement \}\) \{\s+if \(Platform\.OS !== "ios"\) return children;\s+return <Link\.AppleZoomTarget>\{children\}<\/Link\.AppleZoomTarget>;/);
  });
});

describe("les grilles et les grandes images", () => {
  it("Récemment spottées → la grande image des résultats (et sa place pendant le chargement) ; « Rouvrir » du menu garde son chemin", () => {
    const tile = read("src/components/recent-searches.tsx");
    // Croquis 45 (validé par le fondateur le 16 décembre 2026) : ouvrir la case lui retire aussi « Nouveau ».
    expect(tile).toMatch(/<ZoomLink\s+href=\{zoom\.href\}\s+onBeforeOpen=\{\(\) => \{\s+markSearchOpened\(entry\.searchId\);\s+zoom\.onBeforeOpen\?\.\(\);/);
    expect(tile).toContain("onPress={open}");
    expect(tile).toMatch(/const open = \(\) => \{\s+markSearchOpened\(entry\.searchId\);\s+onOpen\(\);\s+\};/);
    const home = read("src/app/(app)/(tabs)/index.tsx");
    // La même page qu'openEntry : la copie du dernier lancement oubliée avant d'ouvrir.
    expect(home).toContain('const reopenZoom = (entry: HistoryEntry) => ({ href: { pathname: "/spot/result" as const, params: reopenParams(entry) }, onBeforeOpen: clearLastSpotResult });');
    const result = read("src/app/(app)/spot/result.tsx");
    expect(result).toMatch(/<ZoomTarget>\s+<ResultsSkeleton shapesOnly \/>\s+<\/ZoomTarget>/);
    expect(result).toMatch(/<ZoomTarget>\s+<View style=\{zoomState !== "idle" \? styles\.heroLifted : null\} onLayout=\{heroReveal\.onHeroLayout\}>/);
  });

  it("Envies → la grande image de l'envie ; Mes achats → la grande image de la pièce ; le toucher d'avant gardé ailleurs", () => {
    const panel = read("src/components/wishlist-panel.tsx");
    expect(panel).toMatch(/<ZoomLink href=\{\{ pathname: "\/envie", params: \{ id: item\.id \} \}\}>\s+<Pressable\s+\{\.\.\.listRowPress\}\s+onPress=\{\(\) => router\.push\(\{ pathname: "\/envie", params: \{ id: item\.id \} \}\)\}/);
    expect(read("src/app/(app)/envie.tsx")).toMatch(/<ZoomTarget>\s+<ProductFrame /);
    const profile = read("src/app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toMatch(/<ZoomLink href=\{\{ pathname: "\/vault-item\/\[id\]", params: \{ id: item\.id \} \}\}>\s+<Pressable/);
    expect(profile).toContain("onPress={() => openVaultItem(item)}");
    expect(read("src/app/(app)/vault-item/[id].tsx")).toMatch(/<ZoomTarget>\s+<PieceTile\s+variant="hero"/);
  });
});
