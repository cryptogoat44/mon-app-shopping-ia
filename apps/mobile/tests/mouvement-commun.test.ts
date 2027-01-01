import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { breath, DOUBLE_TAP_MS, duration, easing, FADE_LAYOUT, REDUCED_FADE_MS, SEARCH_LAYOUT, spring } from "../src/theme/motion";
import { LIST_PRESS_DELAY_MS, listRowPress } from "../src/theme/pressed";
import { DOUBLE_TAP_MS as VIEWER_DOUBLE_TAP_MS } from "../src/lib/image-viewer";
import { mergeFeedOnFocus } from "../src/lib/feed-focus-merge";

// Analyse « mouvement » et « fluidité » du 16 décembre 2026 (charte d'homogénéité R13, R23 ; décision du fondateur :
// « une application homogène, élégante… Je ne veux que tu rates aucun endroit ») : une seule grammaire du mouvement
// (theme/motion.ts), une seule lecture de « Réduire les animations », le cœur du double toucher qui la respecte, les
// lignes qui ne clignotent plus quand un défilement commence, et le Fil qui garde la place du membre. Les valeurs
// validées sur l'iPhone (tests/reglages-valides.test.ts) gardent leur ligne : ce vocabulaire en reprend les valeurs.

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
const sources = files(SRC).map((path) => ({ name: relative(SRC, path), text: readFileSync(path, "utf8") }));

describe("la grammaire du mouvement (theme/motion.ts)", () => {
  it("trois durées, à la façon d'iOS ; le fondu de « Réduire les animations » est le court", () => {
    expect(duration).toEqual({ quick: 180, standard: 240, large: 320 });
    expect(REDUCED_FADE_MS).toBe(duration.quick);
  });

  it("la courbe commune est celle validée du zoom et du cadre (« out cubic ») ; la respiration, « in-out sinus »", () => {
    // Les formules de React Native : Easing.out(Easing.cubic) et Easing.inOut(Easing.sin).
    const outCubic = (t: number) => 1 - (1 - t) ** 3;
    const sin = (t: number) => 1 - Math.cos((t * Math.PI) / 2);
    const inOutSin = (t: number) => (t < 0.5 ? sin(t * 2) / 2 : 1 - sin((1 - t) * 2) / 2);
    for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      expect(easing.standard(t)).toBeCloseTo(outCubic(t), 10);
      expect(easing.loop(t)).toBeCloseTo(inOutSin(t), 10);
    }
  });

  it("trois ressorts : les panneaux, le retour au repos (le zoom validé), le petit « pop » (le menu des messages)", () => {
    expect(spring.sheet).toMatchObject({ stiffness: 320, damping: 32, mass: 1, overshootClamping: true });
    expect(spring.settle).toEqual({ stiffness: 260, damping: 26, mass: 1 });
    expect(read("components/zoom-trace.tsx")).toContain("export const ZOOM_RETURN_SPRING = { stiffness: 260, damping: 26, mass: 1 } as const;");
    expect(spring.pop).toEqual({ stiffness: 340, damping: 28, mass: 1 });
    // 1er janvier 2027 (le fondateur, Instagram filmé : « Fais exactement comme Instagram […] au niveau des animations et du placement ») : l'émoji sous le doigt
    // garde ce « pop » ; l'ouverture du menu a ses propres ressorts, mesurés (messageMenu, tests/menu-message-mouvement.test.ts).
    expect(code("components/message-actions-sheet.tsx")).toContain("Animated.spring(lift, { toValue, useNativeDriver, ...spring.pop }).start();");
  });

  it("une respiration des squelettes et une fenêtre de double toucher pour toute l'app", () => {
    expect(breath).toEqual({ delay: 600, half: 1200, low: 0.6 });
    expect(DOUBLE_TAP_MS).toBe(300);
    expect(VIEWER_DOUBLE_TAP_MS).toBe(DOUBLE_TAP_MS);
    expect(code("components/post-card.tsx")).toContain("const DOUBLE_TAP_DELAY_MS = DOUBLE_TAP_MS;");
    expect(code("app/(app)/conversation.tsx")).toContain("const DOUBLE_TAP_DELAY_MS = DOUBLE_TAP_MS;");
  });

  it("la recherche qui monte en haut : la même durée et le même fondu sur Spotter, le Fil, les Envies et « Envoyer à… »", () => {
    expect(SEARCH_LAYOUT.duration).toBe(duration.large);
    expect(FADE_LAYOUT.duration).toBe(REDUCED_FADE_MS);
    expect(code("components/history-search-mode.tsx")).toContain("const MOVE_MS = duration.large;");
    expect(code("components/history-search-mode.tsx")).toContain("const FADE_MS = REDUCED_FADE_MS;");
    expect(code("components/profile-search.tsx")).toContain("export const EXPAND = SEARCH_LAYOUT;");
    for (const file of ["components/wishlist-tools.tsx", "app/(app)/choisir-conversation.tsx", "app/(app)/envoyer-envie.tsx"]) {
      expect(code(file), file).toContain("LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND)");
    }
  });
});

describe("« Réduire les animations » : une seule lecture, suivie en direct", () => {
  it("un seul endroit demande le réglage au téléphone et l'écoute (lib/use-reduce-motion.ts)", () => {
    const hook = code("lib/use-reduce-motion.ts");
    expect(hook).toContain("AccessibilityInfo.isReduceMotionEnabled()");
    expect(hook).toContain('AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);');
    expect(hook).toContain("return useSyncExternalStore(subscribe, reduceMotionNow, serverSnapshot);");
    // Les pages du site faites d'avance : faux (comme avant), jamais une lecture sans fenêtre.
    expect(hook).toMatch(/function serverSnapshot\(\): boolean \{\s+return false;\s+\}/);
    for (const { name, text } of sources) {
      if (name === "lib/use-reduce-motion.ts") continue;
      expect(text, name).not.toMatch(/isReduceMotionEnabled|reduceMotionChanged/);
      expect(text, name).not.toMatch(/export function useReduceMotion\(/);
    }
  });

  // 1er janvier 2027 (essai du build 16) : « un cœur plus sympa […] pas juste un cœur en 2D qui pope » : voir tests/coeur-en-volume.test.ts.
  it("le cœur du double toucher, en volume ; sous « Réduire les animations », un fondu sans changement de taille", () => {
    const heart = code("components/heart-burst.tsx");
    expect(heart).toContain("const reduceMotion = useReduceMotion();");
    expect(heart).toContain("? { opacity: clock }");
    expect(heart).toContain("source={reduceMotion ? STILL : TURNING}");
    expect(heart).not.toMatch(/friction|tension/);
  });

  it("les onglets passent en fondu ; les défilements faits par l'app sautent d'un coup", () => {
    expect(code("app/(app)/(tabs)/_layout.tsx")).toContain('animation: reduceMotion ? "fade" : "shift",');
    expect(code("lib/use-spot-question.ts").match(/animated: true/g)).toBeNull();
    expect(code("app/(app)/(tabs)/index.tsx")).toContain("scrollToOffset({ offset: 0, animated: !reduceMotionNow() })");
    expect(code("components/post-carousel.tsx")).toContain("animated: !reduceMotionNow() });");
  });

  it("les silhouettes : une seule respiration en phase, qui commence tard ; fixes sous « Réduire les animations »", () => {
    const skeleton = code("components/skeleton.tsx");
    expect(skeleton).toContain("const pulse = new Animated.Value(1);");
    expect(skeleton).toContain("}, breath.delay);");
    expect(skeleton).toContain("Animated.timing(pulse, { toValue: breath.low, duration: breath.half, easing: easing.loop, useNativeDriver }),");
    expect(skeleton).toContain("reduceMotion ? null : { opacity: pulse }");
    expect(skeleton).toMatch(/if \(reduceMotion\) return;\s+joinBreath\(\);\s+return leaveBreath;/);
  });
});

describe("les changements d'écran", () => {
  it("entrer dans l'app ou en sortir : un fondu court (jamais un glissement de côté) ; l'écran de démarrage fond aussi", () => {
    const root = code("app/_layout.tsx");
    expect(root).toContain('const CONTEXT_CHANGE = { animation: "fade", animationDuration: duration.quick } as const;');
    for (const name of ["(app)", "complete-profile", "connexion"]) {
      expect(root, name).toContain(`<Stack.Screen name="${name}" options={CONTEXT_CHANGE} />`);
    }
    // L'accueil a son propre fond (l'ivoire du logo, 25 décembre 2026) : aucun éclair d'une autre couleur pendant le fondu.
    expect(root).toContain('<Stack.Screen name="bienvenue" options={{ ...CONTEXT_CHANGE, contentStyle: styles.water }} />');
    expect(root).toContain("water: { backgroundColor: color.eau },");
    // Connexion, inscription, mot de passe oublié : poussés depuis l'accueil, ils glissent comme partout.
    for (const name of ["sign-in", "sign-up", "mot-de-passe-oublie"]) expect(root, name).toContain(`<Stack.Screen name="${name}" />`);
    expect(root).toContain("SplashScreen.setOptions({ fade: true, duration: duration.quick });");
  });

  it("le geste de retour partout, selon le classement de l'écran (R6 ; lot 6, point 66) ; un commentaire commencé n'est jamais perdu", () => {
    expect(code("app/(app)/_layout.tsx")).toContain("<Stack screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}>");
    expect(code("app/_layout.tsx")).toContain("<Stack screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}>");
    const comments = code("components/comments-section.tsx");
    expect(comments).toContain("const commentDrafts = new Map<string, string>();");
    expect(comments).toContain("const draftKey = viewerId ? `${viewerId}:${postId}` : null;");
    expect(comments).toMatch(/if \(text\) commentDrafts\.set\(draftKey, text\);\s+else commentDrafts\.delete\(draftKey\);/);
    expect(comments).not.toContain('const [draft, setDraft] = useState("");');
  });
});

describe("le fil de l'affichage (pilote natif) là où le fil JavaScript est occupé", () => {
  it("la barre du lecteur (position, rond, bulle) et la fine barre du moment", () => {
    const controls = code("components/player-controls.tsx");
    expect(controls).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(controls).not.toContain("useNativeDriver: false");
    expect(controls).toContain("Animated.timing(position, { toValue: fraction, duration: since, easing: Easing.linear, useNativeDriver });");
    expect(controls).toContain("transform: [{ scaleX: progress }]");
    expect(controls).toContain('momentWaitFill: { height: "100%", backgroundColor: color.acier, transformOrigin: "left" },');
  });

  it("la ligne « Préparation… » : opacité et remplissage sur le fil de l'affichage (une échelle depuis le bord gauche)", () => {
    const preparing = code("components/media-preparing.tsx");
    expect(preparing).not.toContain("useNativeDriver: false");
    expect(preparing).toContain("transform: [{ scaleX: fill }]");
    expect(preparing).not.toContain('outputRange: ["0%", "100%"]');
  });

  it("refusé : `useNativeDriver: true` écrit en dur (avertissement du site), hors des lignes validées ou tenues par leurs tests", () => {
    const allowed = new Set(["components/zoom-trace.tsx", "components/photo-strip.tsx", "components/official-spot.tsx"]);
    for (const { name, text } of sources) {
      if (allowed.has(name)) continue;
      expect(text, name).not.toContain("useNativeDriver: true");
    }
  });
});

describe("l'appui des lignes ne clignote plus quand un défilement commence", () => {
  it("un court délai avant d'allumer l'appui, posé sur les lignes et vignettes des listes ; les boutons restent immédiats", () => {
    expect(LIST_PRESS_DELAY_MS).toBe(100);
    expect(listRowPress).toEqual({ unstable_pressDelay: 100 });
    const rows = [
      "components/conversation-row.tsx",
      "components/history-search-mode.tsx",
      "components/recent-searches.tsx",
      "app/(app)/(tabs)/activite.tsx",
      "components/member-list.tsx",
      "components/settings-rows.tsx",
      "components/sheet.tsx",
      "components/profile-search.tsx",
      "components/wishlist-panel.tsx",
      "app/(app)/(tabs)/profile/index.tsx",
      "components/friend-shelf-grid.tsx",
    ];
    for (const file of rows) expect(code(file), file).toContain("{...listRowPress}");
    expect(code("components/button.tsx")).not.toContain("listRowPress");
  });
});

describe("le thème « Automatique » ne reconstruit plus l'app pendant qu'elle est en arrière-plan", () => {
  it("le thème du téléphone suivi au premier plan seulement ; changé pendant l'absence, appliqué au retour", () => {
    const prefs = code("lib/preferences-context.tsx");
    expect(prefs).toContain("const liveSystem = useColorScheme();");
    expect(prefs).toMatch(/useEffect\(\(\) => \{\s+if \(AppState\.currentState === "active"\) setSystem\(liveSystem\);\s+\}, \[liveSystem\]\);/);
    expect(prefs).toContain("useForegroundReturn(() => setSystem(liveSystem));");
    expect(prefs).toContain('const scheme = resolveScheme(stored?.theme ?? "system", system);');
  });
});

describe("le Fil garde la place du membre (lib/feed-focus-merge.ts)", () => {
  const post = (id: string, likes = 0) => ({ id, likes });
  const ids = (list: readonly { id: string }[]) => list.map((item) => item.id);
  const page1 = "abcdefghijklmno".split("").map((id) => post(id));
  const loaded = [...page1, ...["p", "q", "r"].map((id) => post(id))];

  it("rien d'affiché : la page relue, avec sa suite", () => {
    expect(mergeFeedOnFocus(null, page1, true)).toEqual({ posts: page1, resetCursor: true });
  });

  it("les pages chargées et la suite restent ; les publications déjà là prennent leur état frais", () => {
    const fresh = page1.map((item) => (item.id === "c" ? post("c", 9) : item));
    const merged = mergeFeedOnFocus(loaded, fresh, false);
    expect(ids(merged.posts)).toEqual(ids(loaded));
    expect(merged.posts[2]).toEqual(post("c", 9));
    expect(merged.resetCursor).toBe(false);
  });

  it("une publication disparue de la première page part ; une nouvelle n'arrive que liste tout en haut", () => {
    // « x » est nouvelle, « d » a été supprimée : la première page relue va de « x » à « o ».
    const fresh = [post("x"), ...page1.filter((item) => item.id !== "d")];
    expect(ids(mergeFeedOnFocus(loaded, fresh, true).posts)).toEqual("xabcefghijklmnopqr".split(""));
    expect(ids(mergeFeedOnFocus(loaded, fresh, false).posts)).toEqual("abcefghijklmnopqr".split(""));
    // « o » passée en deuxième page (deux nouvelles) : elle reste à sa place, suivie de la suite déjà chargée.
    const shifted = [post("x"), post("y"), ...page1.slice(0, 13)];
    expect(ids(mergeFeedOnFocus(loaded, shifted, true).posts)).toEqual("xyabcdefghijklmnopqr".split(""));
    expect(mergeFeedOnFocus(loaded, shifted, true).resetCursor).toBe(false);
  });

  it("beaucoup de nouveautés d'un coup : liste en haut et seule la première page, elle est remplacée ; sinon rien ne bouge", () => {
    const brandNew = "ABCDEFGHIJKLMNO".split("").map((id) => post(id));
    const onlyFirst = page1.slice(0, 5);
    expect(mergeFeedOnFocus(onlyFirst, brandNew, true)).toEqual({ posts: brandNew, resetCursor: true });
    expect(ids(mergeFeedOnFocus(onlyFirst, brandNew, false).posts)).toEqual(ids(onlyFirst));
    expect(mergeFeedOnFocus(onlyFirst, brandNew, false).resetCursor).toBe(false);
    // Jamais une liste vidée parce que le membre n'est pas en haut.
    expect(mergeFeedOnFocus(loaded, brandNew, false).posts).toHaveLength(loaded.length);
  });

  it("l'écran fusionne au retour (et ne remplace plus) ; « tirer pour relire » relit tout", () => {
    const feed = code("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain("const merged = mergeFeedOnFocus(postsRef.current, page.posts, followingAtTop.current);");
    expect(feed).toContain("if (merged.resetCursor) setNextCursor(page.nextCursor);");
    // Version 6 : noté par la liste des abonnements elle-même (jamais par « Pour vous »), sans rien redessiner.
    expect(feed).toMatch(/const followingTitle = usePinnedTitle\(\s*\(\) => followingList\.current,\s*\(event\) => \{\s*followingAtTop\.current = event\.nativeEvent\.contentOffset\.y <= 0;\s*\}\s*\)/);
    // La seconde écriture : un essai qu'on vient de publier remonte la liste en haut (tests/avis-fil.test.ts).
    expect(feed.match(/followingAtTop\.current = /g)).toHaveLength(2);
    expect(feed).toContain("if (takeOwnPost()) {");
    expect(feed.match(/\{\.\.\.followingTitle\.scrollProps\}/g)).toHaveLength(1);
    expect(feed.slice(feed.indexOf("ref={followingList}"), feed.indexOf("<PinnedTitle pinned={followingTitle}"))).toContain("{...followingTitle.scrollProps}");
  });
});
