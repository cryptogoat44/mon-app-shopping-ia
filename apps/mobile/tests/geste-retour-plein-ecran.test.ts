import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { fakeSource, SRC, withoutComments, type Source } from "./charte-sources";
import {
  EDGE_BACK_GESTURE,
  FULL_BACK_GESTURE,
  NATIVE_FULL_SCREEN_IOS,
  CLOSED_GESTURE_ZONE,
  NO_BACK_GESTURE,
  ROUTE_BACK_GESTURES,
  backGestureFor,
  backGestureOptions,
  nativeFullScreenBack,
  routeBackGestureKind,
  screenBackGesture,
  type BackGestureKind,
} from "../src/lib/back-gesture";

// Build 12, lot 6 (point 66 des retours, fondateur, 18 décembre 2026 : « que ça fonctionne mieux » ; charte, « Geste de
// retour et fluidité ») : comme Instagram, revenir en glissant N'IMPORTE OÙ sur les écrans de lecture, à partir
// d'iOS 26 (le geste natif) ; depuis le bord gauche là où un glissé de côté sert déjà ; jamais pendant une recherche.
// Ce test garde :
// 1. la règle de la version d'iOS (avant iOS 26, le plein écran serait une imitation : jamais livré) ;
// 2. le classement de CHAQUE écran de src/app, à un seul endroit (lib/back-gesture.ts) : un nouvel écran sans
//    classement fait échouer ce test ;
// 3. qu'aucun écran « full » ne rende (même de loin, par ses imports) un glissé dessiné en JavaScript, que le geste
//    natif lui prendrait ;
// 4. les deux piles et le crochet des écrans branchés sur ce classement ;
// 5. ce que dit le code installé (react-native-screens 4.26.2) : le geste d'iOS 26 laisse la main aux listes qui
//    défilent sur le côté ; `gestureResponseDistance` ne règle que le plein écran (le bord d'iOS ne s'élargit pas).

const APP = join(SRC, "app");
const packageDir = (name: string) => dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const code = (path: string) => withoutComments(read(path));

describe("la version d'iOS : le plein écran seulement là où il est le geste natif (iOS 26 et plus)", () => {
  it("iPhone sous iOS 26 ou plus : oui ; avant (18, 17…) ou version illisible : non ; Android et le site : jamais", () => {
    expect(NATIVE_FULL_SCREEN_IOS).toBe(26);
    for (const version of ["26.0", "26", "26.1.2", "27.0", 26, 26.2, 30]) expect(nativeFullScreenBack("ios", version), String(version)).toBe(true);
    // « 19.0 » : la version qu'iOS 26 annonce à une app construite avec un ancien SDK, où le geste natif n'existe pas.
    for (const version of ["18.6", "18.0", "17.5", "16.4.1", "19.0", "25.9", 18, 25.99, "", "inconnue"]) {
      expect(nativeFullScreenBack("ios", version), String(version)).toBe(false);
    }
    for (const os of ["android", "web", "macos", "windows"]) {
      expect(nativeFullScreenBack(os, "26.0"), os).toBe(false);
      expect(nativeFullScreenBack(os, 35), os).toBe(false);
    }
  });

  it("le classement donne ses options : « full » = plein écran sous iOS 26, le bord avant ; « edge » = le bord ; « none » = rien", () => {
    expect(FULL_BACK_GESTURE).toEqual({ gestureEnabled: true, fullScreenGestureEnabled: true });
    expect(backGestureFor("full", true)).toBe(FULL_BACK_GESTURE);
    expect(backGestureFor("full", false)).toBe(EDGE_BACK_GESTURE);
    expect(backGestureFor("edge", true)).toBe(EDGE_BACK_GESTURE);
    expect(backGestureFor("edge", false)).toBe(EDGE_BACK_GESTURE);
    expect(backGestureFor("none", true)).toBe(NO_BACK_GESTURE);
    expect(backGestureFor("none", false)).toBe(NO_BACK_GESTURE);
    // Une recherche ou une saisie en cours : aucun geste, quel que soit le classement.
    for (const kind of ["full", "edge", "none"] as const) {
      expect(backGestureOptions(false, kind, true), kind).toBe(NO_BACK_GESTURE);
      expect(backGestureOptions(false, kind, false), kind).toBe(NO_BACK_GESTURE);
    }
    expect(backGestureOptions(true, "full", true)).toBe(FULL_BACK_GESTURE);
    expect(backGestureOptions(true, "full", false)).toBe(EDGE_BACK_GESTURE);
    // Sans classement donné : le bord (les écrans du parcours de Spotter, comme avant).
    expect(backGestureOptions(true)).toBe(EDGE_BACK_GESTURE);
    // Toujours une valeur écrite pour le plein écran : laissé vide, react-native-screens l'ouvre sous iOS 26.
    for (const options of [EDGE_BACK_GESTURE, FULL_BACK_GESTURE, NO_BACK_GESTURE]) expect(typeof options.fullScreenGestureEnabled).toBe("boolean");
  });

  it("un nom d'écran inconnu : le bord (la valeur d'avant le lot 6), jamais le plein écran", () => {
    expect(routeBackGestureKind("ecran-inconnu")).toBe("edge");
    expect(routeBackGestureKind("profil")).toBe("full");
  });
});

/** Le nom d'un écran dans sa pile, d'après son fichier sous src/app (null : pas un écran). Les écrans des onglets
 * vivent dans la barre d'onglets, sous la place « (tabs) » de la pile de l'app ; un groupe qui a sa propre navigation
 * (« (app)/_layout.tsx ») est l'écran « (app) » de la pile racine. */
function stackRouteName(file: string): { stack: "racine" | "app"; name: string } | null {
  const path = file.replace(/\\/g, "/").replace(/(\.(ios|android|native|web))?\.tsx?$/, "");
  if (path === "_layout" || path === "+html" || path === "+native-intent") return null;
  if (path === "(app)/_layout") return { stack: "racine", name: "(app)" };
  if (path.startsWith("(app)/(tabs)/")) return { stack: "app", name: "(tabs)" };
  if (path.startsWith("(app)/")) return { stack: "app", name: path.slice("(app)/".length) };
  return { stack: "racine", name: path };
}

function routeFiles(dir: string = APP): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return /\.tsx?$/.test(entry.name) ? [relative(APP, path)] : [];
  });
}

describe("chaque écran de src/app a son classement, à un seul endroit (lib/back-gesture.ts)", () => {
  const routes = routeFiles().flatMap((file) => {
    const route = stackRouteName(file);
    return route ? [{ file, ...route }] : [];
  });
  const classified = ROUTE_BACK_GESTURES as Record<string, BackGestureKind>;

  it("aucun écran sans classement, aucun classement sans écran", () => {
    expect(routes.length).toBeGreaterThan(40);
    // Les écrans d'essai de développement (dossier dev/ de la pile de l'app) : jamais nommés dans le code (aucun lien
    // n'y mène, tests/player-capture.test.ts), donc hors du tableau ; ils gardent le bord par défaut.
    const dev = routes.filter((route) => route.stack === "app" && route.name.startsWith("dev/"));
    expect(dev.length).toBeGreaterThan(0);
    for (const route of dev) {
      expect(route.name in classified, route.name).toBe(false);
      expect(routeBackGestureKind(route.name), route.name).toBe("edge");
    }
    const missing = routes
      .filter((route) => !dev.includes(route) && !(route.name in classified))
      .map((route) => `${route.file} → « ${route.name} »`);
    expect(missing, "écran à classer dans ROUTE_BACK_GESTURES (lib/back-gesture.ts)").toEqual([]);
    const names = new Set(routes.map((route) => route.name));
    expect(Object.keys(classified).filter((name) => !names.has(name)), "classement d'un écran disparu").toEqual([]);
    for (const [name, kind] of Object.entries(classified)) expect(["full", "edge", "none"], name).toContain(kind);
  });

  it("les deux piles n'ont aucun nom d'écran en commun (le classement se lit par le seul nom)", () => {
    const racine = new Set(routes.filter((route) => route.stack === "racine").map((route) => route.name));
    const app = new Set(routes.filter((route) => route.stack === "app").map((route) => route.name));
    expect([...racine].filter((name) => app.has(name))).toEqual([]);
  });

  it("le classement retenu avec le fondateur : la lecture n'importe où ; les gestes de côté, les saisies et le parcours de Spotter depuis le bord ; les feuilles sans retour", () => {
    const byKind = (kind: BackGestureKind) =>
      Object.entries(classified)
        .filter(([, value]) => value === kind)
        .map(([name]) => name)
        .sort();
    expect(byKind("full")).toEqual(
      [
        "+not-found",
        "_sitemap",
        "aide",
        "blocked-users",
        "choisir-conversation",
        "collection-ami",
        "conditions",
        "confidentialite",
        "edit-profile",
        "enregistrements",
        "envie",
        "envoyer-envie",
        // 30 décembre 2026 : « Ma formule » et les formules, deux écrans de lecture de plus.
        "formules",
        "look",
        "looks-partages",
        "ma-formule",
        "membres",
        "moderation",
        // Nouveau look (version 8) : les pièces échangées avec une personne, un écran de lecture de plus.
        "pieces-echangees",
        "profil",
        "publication",
        "settings",
        "vault-item/[id]",
      ].sort()
    );
    // Le lecteur et sa barre, la frise, le tracé, la conversation, la barre du bas des résultats : jamais le plein écran.
    for (const name of ["spot/lecteur", "spot/video", "spot/ciblage", "spot/lancer", "spot/analysis", "spot/result", "spot/piece-video", "conversation", "exemple", "people-search"]) {
      expect(classified[name], name).toBe("edge");
    }
    expect(byKind("none")).toEqual(["post-item/new", "vault-item/new"]);
  });

  it("le garde-fou lit bien les fichiers : un nouvel écran (même dans un dossier) est trouvé, les fichiers d'outillage non", () => {
    expect(stackRouteName("(app)/nouvel-ecran.tsx")).toEqual({ stack: "app", name: "nouvel-ecran" });
    expect(stackRouteName("(app)/dossier/[id].tsx")).toEqual({ stack: "app", name: "dossier/[id]" });
    expect(stackRouteName("(app)/(tabs)/feed/index.tsx")).toEqual({ stack: "app", name: "(tabs)" });
    expect(stackRouteName("(app)/_layout.tsx")).toEqual({ stack: "racine", name: "(app)" });
    expect(stackRouteName("page.web.tsx")).toEqual({ stack: "racine", name: "page" });
    for (const tool of ["_layout.tsx", "+html.tsx", "+native-intent.ts"]) expect(stackRouteName(tool), tool).toBeNull();
  });
});

// Un glissé dessiné en JavaScript (PanResponder, toucher suivi à la main) ou une page web : le geste natif plein écran
// d'iOS 26 le prendrait (react-native-screens annule alors les touchers de la page). Chaque fichier qui en a un est
// ici, avec sa raison : soit il fait d'un écran un écran « edge », soit il ne gêne pas.
/** Fichiers à glissé de côté (ou page web) : un écran « full » n'en importe aucun, même de loin. */
const SIDEWAYS: Record<string, string> = {
  "components/tab-bar.tsx": "la barre du bas qu'on parcourt du doigt (onglets, barre des résultats)",
  "components/swipe-to-reply.tsx": "glisser une bulle vers la droite pour répondre",
  "components/photo-strip.tsx": "la bande des photos du lecteur",
  "components/player-controls.tsx": "la barre du lecteur",
  "components/video-scrubber.tsx": "la frise du moment",
  "components/trace-layer.tsx": "le tracé de la zone",
  "components/zoom-trace.tsx": "le tracé sur l'image agrandie",
  "components/official-stage.tsx": "la scène du lecteur officiel",
  "components/embedded-player.tsx": "le lecteur (page web)",
  "components/robot-check-frame.tsx": "la vérification anti-robot (page web)",
  "lib/use-instagram-player.ts": "le lecteur Instagram (page web)",
  "lib/use-official-driver.ts": "le lecteur officiel (page web)",
  "lib/use-tiktok-official.ts": "le lecteur TikTok (page web)",
  "app/(app)/spot/lecteur.tsx": "le lecteur lui-même",
  "app/(app)/dev/capture-essai.tsx": "écran d'essai (captures du lecteur)",
};
/** Fichiers à glissé qui ne gênent pas un écran « full ». */
const HARMLESS: Record<string, string> = {
  // Relecture finale du lot 6 : le doigt resté posé d'un zoom tenu déplace l'image (de côté aussi) ; l'écran coupe alors
  // son geste, et le geste déjà commencé ne part pas (la zone de départ fermée) : vérifié plus bas.
  "components/image-viewer.tsx": "le pincement sur place (deux doigts ; un doigt seul laisse la page) coupe le geste de l'écran tant que l'image est agrandie ; l'image en grand est un Modal",
  "components/sheet.tsx": "dans un Modal (hors de la pile), glissé vers le bas",
  "components/avatar-crop.tsx": "dans le Modal du recadrage de la photo",
  // 1er janvier 2027 : `onTouchMove` regarde le doigt sans jamais prendre le geste (lib/press-squeeze.ts) ; le glissé pour répondre est
  // celui de components/swipe-to-reply.tsx, plus haut.
  "app/(app)/conversation.tsx": "la bulle se relâche dès que le doigt bouge ; rien ne suit le doigt",
  "components/message-actions-sheet.tsx": "dans un Modal (le menu d'un message)",
  "components/keep-alert-pop.tsx": "la carte de l'alerte après « Garder » (1er janvier 2027) : vers le bas seulement (plus bas que de côté), jamais de côté",
  "components/search-ready-banner.tsx": "posé à côté de la pile (app/(app)/_layout.tsx), glissé vers le haut",
  "lib/toast-context.tsx": "posé hors de la pile, glissé vers le bas",
};

const DRAG = /PanResponder\.create|onResponderMove|onTouchMove|<WebView/;

/** Tous les sources (écrans d'essai compris : ce sont des écrans de la pile). */
function allSources(): Source[] {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return files(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });
  return files(SRC).map((path) => {
    const text = readFileSync(path, "utf8");
    return { name: relative(SRC, path).replace(/\\/g, "/"), text, code: withoutComments(text) };
  });
}

/** Les fichiers qu'un source importe pour de vrai (pas `import type`), toutes variantes de plateforme comprises. */
function importsOf(source: Source, known: Map<string, Source>): string[] {
  const found: string[] = [];
  for (const match of source.code.matchAll(/\b(?:import|export)\s+(?!type\b)(?:[^"'`;]*?\bfrom\s*)?["']([^"']+)["']/g)) {
    const spec = match[1]!;
    let base: string;
    if (spec.startsWith("@/")) base = spec.slice(2);
    else if (spec.startsWith(".")) base = join(dirname(source.name), spec).replace(/\\/g, "/");
    else continue;
    for (const suffix of [".tsx", ".ts", ".ios.tsx", ".ios.ts", ".native.tsx", ".native.ts", ".web.tsx", ".web.ts", "/index.tsx", "/index.ts"]) {
      if (known.has(base + suffix)) found.push(base + suffix);
    }
  }
  return found;
}

/** Tout ce qu'un écran rend ou appelle, de proche en proche. */
function closure(start: string, known: Map<string, Source>): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const next = known.get(queue.shift()!);
    if (!next) continue;
    for (const dep of importsOf(next, known)) {
      if (!seen.has(dep)) {
        seen.add(dep);
        queue.push(dep);
      }
    }
  }
  return seen;
}

describe("un écran « full » ne rend aucun glissé de côté (le geste natif d'iOS 26 le lui prendrait)", () => {
  const sources = allSources();
  const known = new Map(sources.map((source) => [source.name, source]));

  it("chaque glissé dessiné en JavaScript (ou page web) de l'app est connu, avec sa raison", () => {
    const drags = sources.filter((source) => DRAG.test(source.code)).map((source) => source.name).sort();
    expect(drags).toEqual([...Object.keys(SIDEWAYS), ...Object.keys(HARMLESS)].sort());
  });

  it("aucun écran « full » n'importe, même de loin, un fichier à glissé de côté", () => {
    const fullFiles = routeFiles()
      .map((file) => ({ file: `app/${file.replace(/\\/g, "/")}`, route: stackRouteName(file) }))
      .filter((entry) => entry.route !== null && routeBackGestureKind(entry.route.name) === "full");
    expect(fullFiles.length).toBeGreaterThan(15);
    const conflicts = fullFiles.flatMap(({ file }) => [...closure(file, known)].filter((dep) => dep in SIDEWAYS).map((dep) => `${file} → ${dep}`));
    expect(conflicts).toEqual([]);
  });

  it("le garde-fou suit les imports de proche en proche (et ignore `import type`)", () => {
    const fake = new Map<string, Source>([
      ["app/(app)/essai.tsx", fakeSource("app/(app)/essai.tsx", 'import type { X } from "@/components/tab-bar";\nimport { Carte } from "@/components/carte";')],
      ["components/carte.tsx", fakeSource("components/carte.tsx", 'export { Barre } from "./barre";')],
      ["components/barre.tsx", fakeSource("components/barre.tsx", 'import {\n  SwipeToReply,\n} from "@/components/swipe-to-reply";')],
      ["components/swipe-to-reply.tsx", fakeSource("components/swipe-to-reply.tsx", "PanResponder.create({})")],
      ["components/tab-bar.tsx", fakeSource("components/tab-bar.tsx", "PanResponder.create({})")],
    ]);
    const reached = closure("app/(app)/essai.tsx", fake);
    expect(reached.has("components/swipe-to-reply.tsx")).toBe(true);
    expect(reached.has("components/tab-bar.tsx")).toBe(false);
  });

  it("les écrans de lecture rendent bien leurs listes de côté natives (le geste d'iOS 26 leur laisse la main, voir plus bas)", () => {
    const reach = (file: string) => closure(file, known);
    expect(reach("app/(app)/publication.tsx").has("components/post-carousel.tsx")).toBe(true);
    expect(reach("app/(app)/profil.tsx").has("components/friend-collections.tsx")).toBe(true);
    expect(read("components/post-carousel.tsx")).toMatch(/<FlatList[\s\S]*?horizontal[\s\S]*?pagingEnabled/);
    expect(read("components/friend-collections.tsx")).toContain("<ScrollView horizontal");
  });
});

describe("branché : les deux piles et le crochet des écrans suivent le classement", () => {
  it("chaque pile donne à chaque écran le geste de son classement (et la version d'iOS est lue une fois, côté iPhone)", () => {
    for (const layout of ["app/_layout.tsx", "app/(app)/_layout.tsx"]) {
      expect(code(layout), layout).toContain("<Stack screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}>");
      expect(code(layout), layout).toContain('import { routeBackGesture } from "@/lib/use-back-gesture";');
    }
    const hook = code("lib/use-back-gesture.ts");
    expect(hook).toContain("const NATIVE_FULL_SCREEN = nativeFullScreenBack(Platform.OS, Platform.Version);");
    expect(hook).toMatch(/export function routeBackGesture\(name: string\): BackGestureOptions \{\s*return backGestureFor\(routeBackGestureKind\(name\), NATIVE_FULL_SCREEN\);\s*\}/);
  });

  it("un écran qui coupe son geste (saisie, recherche) rouvre celui de SON classement, lu par son nom dans la pile", () => {
    const hook = code("lib/use-back-gesture.ts");
    expect(hook).toContain("const kind = routeBackGestureKind(useRoute().name);");
    expect(hook).toMatch(/useLayoutEffect\(\(\) => \{\s*navigation\.setOptions\(screenBackGesture\(open, kind, NATIVE_FULL_SCREEN\)\);\s*\}, \[navigation, open, kind\]\);/);
    // La lecture « pure » (lib/back-gesture.ts) n'importe rien de React Native : vitest la lit.
    expect(code("lib/back-gesture.ts")).not.toMatch(/from "react-native"/);
  });

  it("les recherches qui montent en haut d'un écran poussé (R5) : aucun geste pendant la recherche, « Annuler » pour en sortir", () => {
    for (const file of ["app/(app)/envoyer-envie.tsx", "app/(app)/choisir-conversation.tsx", "app/(app)/membres.tsx", "app/(app)/enregistrements.tsx"]) {
      // Juste après l'état de la recherche, en tête de l'écran : avant tout retour anticipé (règle des crochets).
      expect(code(file), file).toMatch(/const (?:\[searching, setSearching\] = useState\(false\)|searching = [^;\n]+);\s*useBackGesture\(!searching\);/);
      expect(routeBackGestureKind(stackRouteName(file.slice("app/".length))!.name), file).toBe("full");
    }
    // Plus de réglage du geste posé à la main dans ces écrans (il ne connaîtrait pas le classement).
    for (const file of ["app/(app)/envoyer-envie.tsx", "app/(app)/choisir-conversation.tsx"]) expect(code(file), file).not.toContain("<Stack.Screen");
  });

  it("coupé, le geste ne part pas non plus s'il était déjà commencé (la zone de départ du plein écran fermée) ; rouvert, la zone par défaut", () => {
    for (const kind of ["full", "edge", "none"] as const) {
      for (const nativeFull of [true, false]) {
        const off = screenBackGesture(false, kind, nativeFull);
        expect(off, kind).toEqual({ ...NO_BACK_GESTURE, gestureResponseDistance: CLOSED_GESTURE_ZONE });
        const on = screenBackGesture(true, kind, nativeFull);
        expect(on, kind).toEqual({ ...backGestureOptions(true, kind, nativeFull) });
        // Toujours écrite, vide une fois rouvert : la valeur fermée posée avant par l'écran ne reste pas.
        expect("gestureResponseDistance" in on, kind).toBe(true);
        expect(on.gestureResponseDistance, kind).toBeUndefined();
      }
    }
    expect(screenBackGesture(true, "full", true).fullScreenGestureEnabled).toBe(true);
    // Un départ qu'aucun écran n'atteint.
    expect(CLOSED_GESTURE_ZONE.start).toBeGreaterThanOrEqual(100_000);
  });

  it("les écrans « full » qui pincent une image sur place coupent leur geste tant qu'elle est agrandie (le doigt resté posé la déplace)", () => {
    const pinching = routeFiles()
      .map((file) => ({ file: `app/${file.replace(/\\/g, "/")}`, route: stackRouteName(file) }))
      .filter((entry) => entry.route !== null && routeBackGestureKind(entry.route.name) === "full")
      .filter((entry) => /onZoomStateChange=\{setZoomState\}/.test(code(entry.file)))
      .map((entry) => entry.file)
      .sort();
    expect(pinching).toEqual(["app/(app)/envie.tsx", "app/(app)/vault-item/[id].tsx"]);
    expect(code("app/(app)/envie.tsx")).toMatch(/const \[zoomState, setZoomState\] = useState<ZoomState>\("idle"\);\s*useBackGesture\(zoomState === "idle"\);/);
    expect(code("app/(app)/vault-item/[id].tsx")).toContain('useBackGesture(!editing && !saving && zoomState === "idle");');
    // Le zoom se dit dès le second doigt posé (avant que le geste du système ne parte) et jusqu'au retour en place.
    const viewer = code("components/image-viewer.tsx");
    expect(viewer).toMatch(/onPanResponderGrant: \(\) => \{\s*changeStateRef\.current\("zooming"\);/);
    expect(viewer).toMatch(/if \(finished\) changeStateRef\.current\("idle"\);/);
  });

  it("les réglages écrits dans la navigation (départ sans geste, bord) ne visent que des écrans « edge »", () => {
    const layout = code("app/(app)/_layout.tsx");
    const fixed = [...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"\s+options=\{[^\n]*?(EDGE_BACK_GESTURE|NO_BACK_GESTURE)/g)].map((match) => match[1]!);
    expect(fixed.sort()).toEqual(["spot/analysis", "spot/ciblage", "spot/lancer", "spot/lecteur", "spot/video"]);
    for (const name of fixed) expect(routeBackGestureKind(name), name).toBe("edge");
    expect(layout).not.toContain("FULL_BACK_GESTURE");
  });

});

describe("ce que dit le code installé (react-native-screens 4.26.2, sous expo-router)", () => {
  const screens = packageDir("react-native-screens");
  const stack = readFileSync(join(screens, "ios/RNSScreenStack.mm"), "utf8");
  const screen = readFileSync(join(screens, "ios/RNSScreen.mm"), "utf8");

  it("la version vérifiée ; le plein écran laissé vide est ouvert sous iOS 26 (d'où une valeur toujours écrite)", () => {
    expect(JSON.parse(readFileSync(join(screens, "package.json"), "utf8")).version).toBe("4.26.2");
    expect(screen).toMatch(/case RNSOptionalBooleanUndefined:\s*if \(@available\(iOS 26, \*\)\) \{\s*return YES;/);
    const types = readFileSync(join(screens, "src/types.tsx"), "utf8");
    expect(types).toContain("For iOS 26 and up, native `interactiveContentPopGestureRecognizer` is used");
    expect(types).toContain("default iOS swipe animation\n   * is not achievable due to usage of custom recognizer.");
  });

  it("iOS 26 : le geste natif attend qu'une liste qui défile sur le côté (contenu plus large qu'elle) renonce : le carrousel et les rangées gardent leur glissé", () => {
    const requireFailure = stack.slice(stack.indexOf("shouldRequireFailureOfGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer\n{"));
    expect(requireFailure).toMatch(
      /gestureRecognizer == _controller\.interactiveContentPopGestureRecognizer &&\s*\[self isScrollViewPanGestureRecognizer:otherGestureRecognizer\]\) \{[\s\S]*?return \[self scrollViewHasHorizontalPart:static_cast<UIScrollView \*>\(otherGestureRecognizer\.view\)\];/
    );
    expect(stack).toContain("return scrollView.contentSize.width > scrollView.frame.size.width;");
    // Les listes de React Native sont bien des UIScrollView (leur geste est celui que l'on attend).
    const rn = packageDir("react-native");
    expect(readFileSync(join(rn, "React/Fabric/Mounting/ComponentViews/ScrollView/RCTEnhancedScrollView.h"), "utf8")).toContain("@interface RCTEnhancedScrollView : UIScrollView");
  });

  it("`gestureResponseDistance` ne règle que le plein écran : le geste du bord d'iOS garde sa zone (rien à élargir sans le plein écran)", () => {
    // Trois apparitions : sa définition, le plein écran imité (avant iOS 26), le geste natif plein écran (iOS 26).
    expect(stack.match(/isInGestureResponseDistance:/g)?.length).toBe(3);
    expect(stack).toMatch(/gestureRecognizer == _controller\.interactiveContentPopGestureRecognizer &&\s*!\[self isInGestureResponseDistance:gestureRecognizer topScreen:topScreen\]/);
    // Le geste du bord (« _UIParallaxTransitionPanGestureRecognizer ») commence sans regarder la distance.
    expect(stack).toMatch(/\/\/ _UIParallaxTransitionPanGestureRecognizer \(other\.\.\.\)\s*\[self cancelTouchesInParent\];\s*return YES;/);
    // Et « start » est un minimum (x < start refusé) : « start: 50 » ferait partir le geste à 50 pt du bord, pas avant.
    expect(stack).toContain("(start != -1 && x < start)");
  });

  it("coupé en cours de geste : « gestureEnabled » et le plein écran ne sont relus qu'au premier contact d'un doigt, la zone de départ au départ du geste", () => {
    const receive = stack.slice(stack.indexOf("shouldReceivePressOrTouchEvent:(NSObject *)event\n{"), stack.indexOf("- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceivePress:"));
    expect(receive).toContain("!topScreen.gestureEnabled");
    expect(receive).toContain("topScreen.isFullScreenSwipeEffectivelyEnabled");
    const begin = stack.slice(stack.indexOf("- (BOOL)gestureRecognizerShouldBegin:"), stack.indexOf("- (void)setupGestureHandlers"));
    expect(begin).not.toContain("gestureEnabled");
    expect(begin).toMatch(/gestureRecognizer == _controller\.interactiveContentPopGestureRecognizer &&\s*!\[self isInGestureResponseDistance:gestureRecognizer topScreen:topScreen\]\) \{\s*return NO;/);
    // Relue à chaque mise à jour de l'écran ; laissée vide, -1 (aucune limite).
    expect(screen).toContain("setGestureResponseDistance:[RNSConvert");
    expect(readFileSync(join(screens, "src/components/Screen.tsx"), "utf8")).toContain("start: gestureResponseDistance?.start ?? -1,");
  });

  it("expo-router passe bien nos options à react-native-screens (et rien à Android)", () => {
    const view = readFileSync(join(packageDir("expo-router"), "build/react-navigation/native-stack/views/NativeStackView.native.js"), "utf8");
    expect(view).toContain("fullScreenSwipeEnabled: fullScreenGestureEnabled");
    expect(view).toContain("customAnimationOnSwipe: animationMatchesGesture");
    expect(view).toMatch(/gestureEnabled: react_native_1\.Platform\.OS === 'android'\s*\?[^:]*false\s*:\s*gestureEnabled/);
    // Le crochet `useRoute` vient bien d'expo-router (le nom de l'écran dans sa pile).
    expect(readFileSync(join(packageDir("expo-router"), "build/exports.d.ts"), "utf8")).toContain("export { useRoute } from './react-navigation/core/useRoute';");
  });
});
