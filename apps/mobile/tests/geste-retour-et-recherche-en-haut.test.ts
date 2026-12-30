import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { EDGE_BACK_GESTURE, NO_BACK_GESTURE, backGestureOptions, routeBackGestureKind, searchUnderway } from "../src/lib/back-gesture";
import { searchFieldOpen } from "../src/lib/wishlist-view";

// Build 11, troisième vague (essai du fondateur du 15 décembre 2026 : « slider vers la droite pour retourner, avec une
// transition fluide », « inspire-toi de Instagram ») :
// 1. le geste de retour de l'iPhone sur les écrans du parcours de Spotter : depuis le bord gauche seulement (iOS 26
//    l'accepte sinon n'importe où : tracé, frise, barre du lecteur), coupé pendant une recherche ;
// 2. la règle « Instagram » des recherches : taper dans une recherche la monte en haut de l'écran, le reste de la page
//    s'efface, les résultats dessous, « Annuler » pour en sortir — ici la recherche des Envies (Profil).
// Logique pure exécutée ; écrans lus comme du texte (aucun rendu).

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const packageDir = (name: string) => dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));

describe("geste de retour : depuis le bord gauche seulement, coupé pendant une recherche", () => {
  const layout = code("app/(app)/_layout.tsx");

  it("les options : le geste depuis le bord (jamais le plein écran d'iOS 26), ou aucun", () => {
    expect(backGestureOptions(true)).toEqual({ gestureEnabled: true, fullScreenGestureEnabled: false });
    expect(backGestureOptions(false)).toEqual({ gestureEnabled: false, fullScreenGestureEnabled: false });
    expect(backGestureOptions(true)).toBe(EDGE_BACK_GESTURE);
    expect(backGestureOptions(false)).toBe(NO_BACK_GESTURE);
  });

  it("les noms d'options existent bien dans la navigation installée (react-native-screens 4.26 sous expo-router)", () => {
    const types = readFileSync(join(packageDir("expo-router"), "build/react-navigation/native-stack/types.d.ts"), "utf8");
    expect(types).toContain("fullScreenGestureEnabled?: boolean;");
    expect(types).toContain("gestureEnabled?: boolean;");
    // iOS 26 : le plein écran est ouvert par défaut (d'où `false` écrit partout ici).
    expect(types).toMatch(/On iOS 26 and up:\s*\*\s*`true` by default/);
    const view = readFileSync(join(packageDir("expo-router"), "build/react-navigation/native-stack/views/NativeStackView.native.js"), "utf8");
    expect(view).toContain("fullScreenSwipeEnabled: fullScreenGestureEnabled");
    // Android : le geste natif n'est jamais branché (le bouton retour, en JS, ne change pas).
    expect(view).toMatch(/gestureEnabled: react_native_1\.Platform\.OS === 'android'\s*\?[^:]*false\s*:\s*gestureEnabled/);
    expect(readFileSync(join(packageDir("react-native-screens"), "package.json"), "utf8")).toMatch(/"version": "4\.26\./);
  });

  it("une recherche part ou attend sa réponse (ou l'accord s'enregistre juste avant) : pas de geste ; sinon, le geste", () => {
    expect(searchUnderway({ phase: { kind: "working" } })).toBe(true);
    expect(searchUnderway({ phase: { kind: "consent" }, saving: true })).toBe(true);
    for (const kind of ["ask", "consent", "not_found", "failed", "prepare_failed", "unsettled"]) {
      expect(searchUnderway({ phase: { kind }, saving: false }), kind).toBe(false);
    }
  });

  it("la navigation : départ de chaque écran (sans geste là où une recherche peut partir tout de suite) ; le partage reste en fondu, sans geste", () => {
    expect(layout).toContain('import { EDGE_BACK_GESTURE, NO_BACK_GESTURE } from "@/lib/back-gesture";');
    expect(layout).toContain('<Stack.Screen name="spot/analysis" options={NO_BACK_GESTURE} />');
    expect(layout).toContain('<Stack.Screen name="spot/lancer" options={NO_BACK_GESTURE} />');
    expect(layout).toContain('<Stack.Screen name="spot/video" options={EDGE_BACK_GESTURE} />');
    expect(layout).toContain('<Stack.Screen name="spot/ciblage" options={EDGE_BACK_GESTURE} />');
    expect(layout).toContain('? { gestureEnabled: false, animation: "fade", animationDuration: duration.quick } : EDGE_BACK_GESTURE)}');
    // Refusé : un écran du parcours laissé au plein écran d'iOS 26, ou le plein écran ouvert ailleurs que dans le
    // classement des écrans (lib/back-gesture.ts, build 12, lot 6 : les écrans de lecture seulement, pas ce parcours).
    expect(layout).not.toMatch(/name="spot\/(analysis|video|ciblage|lancer|lecteur)" options=\{\{ gestureEnabled: false \}\}/);
    const everywhere = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? everywhere(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    for (const file of everywhere(SRC)) {
      if (relative(SRC, file) === join("lib", "back-gesture.ts")) continue;
      expect(readFileSync(file, "utf8"), relative(SRC, file)).not.toMatch(/fullScreenGestureEnabled: true/);
    }
    for (const name of ["spot/analysis", "spot/video", "spot/ciblage", "spot/lancer", "spot/lecteur", "spot/result"]) expect(routeBackGestureKind(name), name).toBe("edge");
    // Les résultats : inchangés (aucune option de geste).
    expect(layout).not.toMatch(/name="spot\/result"[^\n]*(gestureEnabled|GESTURE)/);
  });

  it("l'écran suit ce qu'il fait (avant l'affichage) ; le lecteur ouvert par un partage garde le geste coupé", () => {
    const hook = code("lib/use-back-gesture.ts");
    expect(hook).toContain("const open = allowed && entree !== SHARED_LINK_ENTRY;");
    // Build 12, lot 6 : le geste rouvert est celui du classement de l'écran (le bord pour ce parcours).
    expect(hook).toMatch(/useLayoutEffect\(\(\) => \{\s*navigation\.setOptions\(screenBackGesture\(open, kind, NATIVE_FULL_SCREEN\)\);\s*\}, \[navigation, open, kind\]\);/);
  });

  it("chaque écran : coupé pendant la recherche ou son attente, ouvert sinon ; appelé avant tout retour anticipé", () => {
    const cases: [string, string, string][] = [
      // L'attente de l'identification : seulement une recherche restée sans issue (rien ne tourne).
      ["app/(app)/spot/analysis.tsx", "useBackGesture(unsettled !== null);", "if (!draft || !imageUri) return"],
      // Le moment d'une vidéo : coupé pendant que l'image choisie part (« Entourez la pièce » s'ouvrirait ailleurs).
      ["app/(app)/spot/video.tsx", "useBackGesture(busy === null);", "if (!video) {"],
      // Décision du fondateur du 16 décembre 2026 (au soir) : plus de vidéo sur cet écran, seulement une photo (son brouillon).
      ["app/(app)/spot/lancer.tsx", "useBackGesture(!searchUnderway(question.flow));", "if (!media.draft) return"],
      // Croquis 48 « Un seul écran, un seul verbe » (16 décembre 2026) : le cadre à entourer d'une vidéo de la galerie (ou
      // « Entourer à nouveau ») lance lui-même la recherche, par le bloc partagé : coupé pendant elle, comme spot/lancer.tsx.
      ["app/(app)/spot/ciblage.tsx", "useBackGesture(!searchUnderway(question.flow));", "if (!draft || !imageUri) return"],
      ["components/official-spot.tsx", "useBackGesture(!searchUnderway(question.flow));", "const openUrl = videoOpenUrl("],
    ];
    for (const [file, call, laterLine] of cases) {
      const text = code(file);
      expect(text, file).toContain(call);
      expect(text.indexOf(call), file).toBeLessThan(text.indexOf(laterLine));
    }
    // Le cadre à entourer s'ouvre sans recherche en cours : le geste depuis le bord au départ (la navigation).
    expect(layout).toContain('<Stack.Screen name="spot/ciblage" options={EDGE_BACK_GESTURE} />');
  });

  it("« ‹ » simple (router.back()) sur ces écrans : le geste fait la même chose ; « Annuler » de l'attente inchangé", () => {
    // Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter, dont le « ‹ » (nommé
    // « Retour » pour VoiceOver, components/screen-header.tsx) fait router.back(), comme le geste du bord gauche.
    expect(code("app/(app)/spot/video.tsx")).toContain("<SpotFlowHeader onBack={() => router.back()}");
    // Version 6 : « Entourez la pièce » est le titre de cette barre, au milieu ; le même « ‹ ».
    for (const file of ["app/(app)/spot/ciblage.tsx", "app/(app)/spot/lancer.tsx"]) {
      expect(code(file), file).toContain("<SpotFlowHeader title={t.targeting.title} onBack={() => router.back()} onClose={question.flow.close} />");
    }
    expect(code("app/(app)/spot/analysis.tsx")).toMatch(/function handleCancel\(\) \{\s+controller\.current\?\.abort\(\);\s+track\("spot_cancelled"\);\s+router\.back\(\);/);
  });
});

describe("recherche des Envies : en haut de l'écran, le reste de la page effacé, « Annuler » (règle « Instagram »)", () => {
  const tools = code("components/wishlist-tools.tsx");
  const panel = code("components/wishlist-panel.tsx");
  const profile = code("app/(app)/(tabs)/profile/index.tsx");

  it("la ligne de la recherche ouverte : le champ (une croix efface les mots) et « Annuler » ; le tri seulement hors recherche", () => {
    const open = tools.slice(tools.indexOf("{searching ? ("), tools.indexOf(") : (", tools.indexOf("{searching ? (")));
    // Version 6 : le champ commun (components/search-field.tsx), sa croix et son « Annuler », les mêmes partout.
    expect(open).toContain("<SearchField");
    expect(open).toContain("onChangeText={onQueryChange}");
    expect(open).toContain('clearTestID="effacer-recherche-envies"');
    expect(open).toContain("<SearchCancel");
    const field = code("components/search-field.tsx");
    expect(field).toContain("<TextInput");
    expect(field).toContain('{value.length > 0 ? (\n        <Pressable onPress={onClear ?? (() => onChangeText(""))} style={withPressed(styles.clear)} accessibilityRole="button" accessibilityLabel={clearLabel ?? t.wishlist.clearSearch}');
    expect(field).toContain("<Text style={styles.cancelLabel} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>\n        {t.common.cancel}\n      </Text>");
    // Charte d'homogénéité (R2, croquis 17) : le tri est un menu d'iOS accroché à sa pastille, hors de la recherche.
    expect(open).not.toContain("<ActionMenu");
    const closed = tools.slice(tools.indexOf(") : (", tools.indexOf("{searching ? (")), tools.indexOf("{searching ? totalLine : null}"));
    expect(closed).toContain("<ActionMenu\n                label={t.wishlist.sortButtonLabel(currentSort.label)}");
    // 44 points sous le doigt : « Annuler », la croix.
    expect(field).toMatch(/\n  cancel: \{[^}]*minHeight: size\.touchTarget/);
    expect(field).toMatch(/\n  clear: \{[^}]*minWidth: size\.touchTarget, minHeight: size\.touchTarget/);
  });

  it("un seul mouvement, celui du Fil (LayoutAnimation, la grille remontée en même temps) ; « Réduire les animations » : fondu seul ; rien sur le site", () => {
    expect(tools).toContain('import { EXPAND, FADE_ONLY } from "@/components/profile-search";');
    // Analyse « mouvement » du 16 décembre 2026 : le mouvement commun des recherches qui montent en haut (theme/motion.ts).
    expect(code("components/profile-search.tsx")).toContain("export const EXPAND = SEARCH_LAYOUT;");
    const set = tools.slice(tools.indexOf("function setSearchOpened(open: boolean)"), tools.indexOf("useEffect(", tools.indexOf("function setSearchOpened(open: boolean)")));
    expect(set).toContain('if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);');
    expect(set).toContain("if (open) scrollTargetToTop(list.current, !reduceMotion);");
    // La barre du Profil part dans le même rendu (le même mouvement), puis suit l'état réel.
    expect(set).toContain("onSearchChange?.(open);");
    expect(tools).toMatch(/useEffect\(\(\) => \{\s*onSearchChange\?\.\(searching\);\s*\}, \[searching, onSearchChange\]\);/);
    expect(tools).toContain("useEffect(() => () => onSearchChange?.(false), [onSearchChange]);");
  });

  it("« Annuler » et le retour d'Android (Profil à l'écran seulement) : les mots effacés, la page revient", () => {
    expect(tools).toMatch(/onPress=\{\(\) => \{\s*onQueryChange\(""\);\s*setSearchOpened\(false\);\s*\}\}/);
    // Fluidité (30 décembre 2026) : le même geste, toujours à jour, sans écrire une référence pendant le rendu (lib/use-stable-handlers.ts).
    expect(tools).toMatch(/cancel: \(\) => \{\s*setQuery\(""\);\s*setSearchOpened\(false\);\s*\},/);
    const back = tools.slice(tools.indexOf("useFocusEffect("), tools.indexOf("return { searchOpened, setSearchOpened, searching };"));
    expect(back).toContain('if (Platform.OS !== "android" || !searching) return;');
    expect(back).toContain('BackHandler.addEventListener("hardwareBackPress"');
  });

  it("le panneau : tout ce qui est au-dessus du champ s'efface pendant la recherche ; le champ reste à la même place (il garde le clavier)", () => {
    expect(panel).toContain("const search = useWishlistSearch({ available: hasItems, query, setQuery, list: grid, onSearchChange });");
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    const hidden = header.slice(header.indexOf("{search.searching ? null : ("), header.indexOf("{hasItems ? ("));
    // Croquis 40 (16 décembre 2026) : l'entrée d'Enregistrements à la place de « Mes envies | Reçues » et du signet.
    // Version 6 : cette entrée est un titre.
    for (const part of ["{profileHeader ?", 'testID: "entree-enregistrements"', 'testID="qui-voit-vos-envies"', "{collectionsRow ? (", "<WishAlertNewsBanner", "{error && hasItems ?"]) {
      expect(hidden, part).toContain(part);
    }
    // Les puces des collections sont devenues la barre d'une collection ouverte (son nom, dont le menu passe à une autre) :
    // elle s'efface aussi pendant la recherche.
    const bar = panel.slice(panel.indexOf("{inOneCollection && !search.searching ? ("), panel.indexOf("<TextSheet"));
    expect(bar).toContain("<PushedHeader");
    expect(bar).toContain('testID: "choisir-collection"');
    expect(header.indexOf("<WishlistTools")).toBeGreaterThan(header.indexOf("{search.searching ? null : ("));
    expect(hidden).not.toContain("<WishlistTools");
    // La grille : la même liste (remontée tout en haut à l'ouverture), toujours rangée pour l'onglet Profil.
    expect(panel).toMatch(/const attachScroll = \(node: ScrollTopTarget \| null\) => \{\s*grid\.current = node;\s*attachTabScroll\?\.\(node\);\s*\};/);
    // Refusé : un écran à part, ou un filtre invisible (le champ reste ouvert tant qu'un texte est tapé).
    expect(panel).not.toContain("router.push(\"/recherche");
    expect(searchFieldOpen(false, "veste")).toBe(true);
  });

  it("le Profil range sa barre du haut (@pseudo, réglages) pendant la recherche des Envies, et seulement là", () => {
    // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026) : la barre du haut (la barre commune des racines
    // d'onglet, R11) est en tête de l'en-tête du profil, qui défile ; la recherche des Envies efface cet en-tête, barre
    // comprise (son champ monte en haut de l'écran). Les autres onglets du profil n'ont pas de recherche : elle y reste.
    const profileTop = profile.slice(profile.indexOf("const profileHeader = (inset: boolean) => ("), profile.indexOf("<View style={styles.head}>"));
    expect(profileTop).toContain("<TabRootHeader");
    expect(profile).toContain("<WishlistPanel news={news} header={profileHeader(false)}");
    const top = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    expect(top.indexOf("{search.searching ? null : (")).toBeGreaterThan(-1);
    expect(top.indexOf("{search.searching ? null : (")).toBeLessThan(top.indexOf("{profileHeader ?"));
    // Refusé : une barre fixe gardée au-dessus de la liste pendant la recherche.
    expect(profile).not.toContain("wishlistSearching");
  });

  it("chaque champ de recherche de l'app a sa décision (un nouveau champ doit en avoir une)", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.tsx$/.test(name) ? [path] : [];
      });
    // Version 6 : le champ commun (components/search-field.tsx) porte le clavier « Rechercher » ; compte l'écran qui le pose,
    // ou qui dessine encore le sien.
    const searches = files(SRC)
      .filter((file) => /<SearchField\b|returnKeyType="search"/.test(readFileSync(file, "utf8")))
      .map((file) => relative(SRC, file))
      .filter((file) => file !== join("components", "search-field.tsx"))
      .sort();
    const decisions: Record<string, string> = {
      // Déjà faits (croquis 14 et 15) et celui-ci.
      "components/recent-searches.tsx": "Spotter : la recherche monte en haut de l'écran (history-search-mode.tsx)",
      "components/profile-search.tsx": "Fil : la pastille s'étire sur place, en haut de l'écran",
      "components/wishlist-tools.tsx": "Envies : la recherche monte en haut de l'écran (build 11, troisième vague)",
      // Déjà en haut de leur écran ou de leur feuille : rien ne monte.
      // « Rechercher un profil » (app/(app)/people-search.tsx) : la recherche du Fil, ouverte d'emblée (charte, R5).
      "app/(app)/post-item/new.tsx": "en haut de la feuille « Identifier des personnes »",
      // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : comme la feuille de partage d'Instagram.
      "components/send-sheet.tsx": "en haut de la feuille « Envoyer », au-dessus des visages",
      // Charte d'homogénéité (R5, 16 décembre 2026) : comme le Fil et Spotter.
      "app/(app)/envoyer-envie.tsx": "Envoyer à… : la recherche monte en haut de l'écran, « Annuler »",
      // Charte d'homogénéité (R5, 16 décembre 2026) : comme « Envoyer à… ».
      "app/(app)/choisir-conversation.tsx": "Envoyer dans… : la recherche monte en haut de l'écran, « Annuler »",
      // Croquis 53 (validé par le fondateur le 16 décembre 2026) : le champ « Rechercher » de l'onglet Messages, comme
      // « Envoyer dans… » : le titre s'efface, le champ est en haut de l'écran, « Annuler » à sa droite.
      "app/(app)/(tabs)/messages.tsx": "Messages : la recherche monte en haut de l'écran (le titre s'efface), « Annuler »",
      // Retours du build 11 (point 12, 16 décembre 2026) : le champ « Rechercher » des listes Abonnés et Abonnements, comme
      // Messages : la barre de l'écran s'efface, le champ est en haut de l'écran, « Annuler » à sa droite.
      "app/(app)/membres.tsx": "Abonnés, Abonnements : la recherche monte en haut de l'écran (la barre s'efface), « Annuler »",
    };
    expect(searches).toEqual(Object.keys(decisions).sort());
  });
});
