import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appSources, elements, fakeSource, lineOf, SRC, type Source } from "./charte-sources";
import { EDGE_BACK_GESTURE, FULL_BACK_GESTURE, NO_BACK_GESTURE } from "../src/lib/back-gesture";
import { RESULT_BAR_TABS } from "../src/lib/result-tab-bar";

// Garde de la charte d'homogénéité, règles R6 et R18 (décision du fondateur du 16 décembre 2026 : « une application
// homogène, élégante… Je ne veux que tu rates aucun endroit » ; essai du 15 décembre : « slider vers la droite pour
// retourner, avec une transition fluide », « inspire-toi de Instagram »). Partout où « ‹ » revient simplement en
// arrière, l'iPhone revient en arrière en glissant ; build 12, lot 6 (point 66, 18 décembre 2026) : chaque écran
// reçoit le geste de SON classement (lib/back-gesture.ts, gardé par tests/geste-retour-plein-ecran.test.ts) :
// n'importe où sur les écrans de lecture à partir d'iOS 26, depuis le bord gauche là où un glissé de côté sert déjà.
// Le geste n'est coupé que là où revenir perdrait quelque chose (une saisie, un envoi, une recherche qui part),
// chaque fois avec sa raison ci-dessous. Et aucune impasse : une adresse inconnue ouvre la page introuvable commune,
// avec le chemin de l'accueil. Commentaires exclus.

/** Les piles de navigation (`<Stack …>`, pas `<Stack.Screen>`) qui ne donnent pas à chaque écran le geste de son
 * classement. */
function stacksWithoutEdgeGesture(source: Source): string[] {
  return elements(source.code, "Stack")
    .filter((stack) => !stack.open.includes("screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}"))
    .map((stack) => `${source.name}:${stack.line}`);
}

/** Le geste plein écran (`fullScreenGestureEnabled`) réglé ailleurs que dans lib/back-gesture.ts (le classement). */
function fullScreenGestures(source: Source): string[] {
  if (source.name === "lib/back-gesture.ts") return [];
  return [...source.code.matchAll(/\bfullScreenGestureEnabled\b/g)].map((match) => `${source.name}:${lineOf(source.code, match.index)}`);
}

/** Les endroits où le geste de retour est coupé à la main (`gestureEnabled: false`), et pourquoi. Un nouvel endroit
 * s'ajoute ici avec sa raison (R6 : seulement là où revenir perdrait quelque chose) ; sinon, NO_BACK_GESTURE ou
 * backGestureOptions (lib/back-gesture.ts, une recherche en cours). */
const GESTURE_OFF: Record<string, string> = {
  "lib/back-gesture.ts": "NO_BACK_GESTURE : la valeur commune (une recherche part ou attend sa réponse)",
  "app/(app)/post-item/new.tsx": "la feuille « Nouvelle publication » ne se ferme pas en glissant pendant l'envoi ni tant qu'une saisie est là (« Annuler » demande d'abord)",
  "app/(app)/vault-item/new.tsx": "la feuille d'ajout à Mes achats, de même (envoi en cours, saisie gardée)",
  "app/(app)/_layout.tsx": "le lecteur ouvert par un partage depuis une autre app arrive en fondu, sans écran dessous où revenir",
};

function gestureOffPlaces(sources: Source[]): string[] {
  return sources.filter((source) => /\bgestureEnabled\s*:\s*false\b/.test(source.code)).map((source) => source.name);
}

describe("R6 : revenir en arrière en glissant, partout, selon le classement de l'écran", () => {
  it("les valeurs communes : le bord ; n'importe où (iOS 26) ; aucun geste pendant une recherche", () => {
    expect(EDGE_BACK_GESTURE).toEqual({ gestureEnabled: true, fullScreenGestureEnabled: false });
    expect(FULL_BACK_GESTURE).toEqual({ gestureEnabled: true, fullScreenGestureEnabled: true });
    expect(NO_BACK_GESTURE).toEqual({ gestureEnabled: false, fullScreenGestureEnabled: false });
  });

  it("chaque pile de navigation de l'app donne à chacun de ses écrans le geste de son classement", () => {
    const stacks = appSources().filter((source) => elements(source.code, "Stack").length > 0);
    expect(stacks.map((source) => source.name).sort()).toEqual(["app/(app)/_layout.tsx", "app/_layout.tsx"]);
    expect(stacks.flatMap(stacksWithoutEdgeGesture)).toEqual([]);
  });

  it("le plein écran n'est réglé qu'à un endroit, le classement (il prenait les frises, le tracé, la barre du lecteur)", () => {
    expect(appSources().flatMap(fullScreenGestures)).toEqual([]);
  });

  it("le geste n'est coupé à la main que là où revenir perdrait quelque chose, chaque fois avec sa raison", () => {
    expect(gestureOffPlaces(appSources()).sort()).toEqual(Object.keys(GESTURE_OFF).sort());
  });

  it("le garde-fou refuse une pile sans le classement, le plein écran posé à la main, une coupure sans raison ; permis : les valeurs communes", () => {
    const bad = fakeSource(
      "app/essai/_layout.tsx",
      '<Stack screenOptions={{ headerShown: false }}>\n  <Stack.Screen name="a" options={{ fullScreenGestureEnabled: true }} />\n</Stack>\nconst LOCKED = { gestureEnabled: false };'
    );
    expect(stacksWithoutEdgeGesture(bad)).toEqual(["app/essai/_layout.tsx:1"]);
    expect(fullScreenGestures(bad)).toEqual(["app/essai/_layout.tsx:2"]);
    expect(gestureOffPlaces([bad])).toEqual(["app/essai/_layout.tsx"]);
    // L'ancienne valeur fixe (le bord pour tous) ne suit plus le classement : refusée elle aussi.
    expect(stacksWithoutEdgeGesture(fakeSource("app/essai/_layout.tsx", "<Stack screenOptions={{ headerShown: false, ...EDGE_BACK_GESTURE }}>\n</Stack>"))).toEqual(["app/essai/_layout.tsx:1"]);
    const fine = fakeSource(
      "app/essai/_layout.tsx",
      '// Jamais fullScreenGestureEnabled ni gestureEnabled: false ici.\n<Stack screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}>\n  <Stack.Screen name="a" options={NO_BACK_GESTURE} />\n  <Stack.Screen name="b" options={backGestureOptions(!searching)} />\n</Stack>'
    );
    expect(stacksWithoutEdgeGesture(fine)).toEqual([]);
    expect(fullScreenGestures(fine)).toEqual([]);
    expect(gestureOffPlaces([fine])).toEqual([]);
  });
});

describe("R18 : aucune impasse", () => {
  it("une adresse inconnue (et /_sitemap) ouvre la page introuvable commune, qui ramène à l'accueil", () => {
    for (const route of ["app/+not-found.tsx", "app/_sitemap.tsx"]) {
      expect(existsSync(join(SRC, route)), route).toBe(true);
      expect(appSources().find((source) => source.name === route)?.code, route).toContain('export { NotFoundScreen as default } from "@/components/not-found-screen";');
    }
    const page = appSources().find((source) => source.name === "components/not-found-screen.tsx")!;
    // Version 6 : le message pleine page commun (components/connecting.tsx), son action en bas, un bouton plein.
    expect(page.code).toContain('actions={<Button fullWidth label={t.site.notFoundHome} onPress={() => router.replace("/")} />}');
    expect(page.code).toContain("<PageMessage title={t.site.notFoundTitle} body={t.site.notFoundBody} />");
  });
});

// Croquis 53, variante A, et 54 (validés par le fondateur le 16 décembre 2026 ; ils remplacent le croquis 21, l'icône des
// messages en haut à droite du Fil et de Spotter, et le « + » à menu au milieu de la barre) : la barre du bas est
// Spotter · Fil · Messages · Activité · Profil, Messages étant un onglet ordinaire avec son nombre de non lus ; aucune
// barre du haut ne porte plus d'icône des messages ; le « + » du Fil ouvre directement « Nouvelle publication ».

/** Les écarts : un en-tête qui porte encore l'entrée des messages (icône, pastille, lien vers « /messages ») ; un menu
 * du « + » ; un « + » du Fil qui ouvrirait autre chose que la publication. */
function barFindings(sources: Source[]): string[] {
  return sources.flatMap((source) => {
    const found: string[] = [];
    for (const match of source.code.matchAll(/\b(MessagesButton|PlusMenuButton|PublishDisk|plusMenu)\b/g)) {
      found.push(`${source.name}:${lineOf(source.code, match.index)} ${match[1]}`);
    }
    // Les racines d'onglet (sauf Messages lui-même) n'ouvrent jamais la liste des conversations depuis leur en-tête.
    if (/^app\/\(app\)\/\(tabs\)\/(?!messages\.tsx|_layout\.tsx)/.test(source.name)) {
      for (const match of source.code.matchAll(/"\/messages"/g)) found.push(`${source.name}:${lineOf(source.code, match.index)} /messages`);
    }
    return found;
  });
}

describe("R11 : la barre du bas et les barres du haut (croquis 53 et 54)", () => {
  const layout = appSources().find((source) => source.name === "app/(app)/(tabs)/_layout.tsx")!;
  const feed = appSources().find((source) => source.name === "app/(app)/(tabs)/feed/index.tsx")!;

  it("cinq onglets, dans l'ordre de la barre (et de VoiceOver) : Spotter, Fil, Messages, Activité, Profil", () => {
    const names = [...layout.code.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((match) => match[1]);
    expect(names).toEqual(["index", "feed", "messages", "activite", "profile"]);
    // La barre des résultats montre les mêmes places, dans le même ordre.
    expect([...RESULT_BAR_TABS]).toEqual(["index", "feed", "messages", "activite", "profile"]);
    // Chaque écran du dossier des onglets est l'un d'eux (plus d'onglet « publish » caché derrière un « + »).
    for (const file of ["index.tsx", "feed/index.tsx", "messages.tsx", "activite.tsx", "profile/index.tsx"]) {
      expect(existsSync(join(SRC, "app/(app)/(tabs)", file)), file).toBe(true);
    }
    expect(existsSync(join(SRC, "app/(app)/(tabs)/publish.tsx"))).toBe(false);
    // Une seule adresse « /messages » : la liste n'est plus aussi un écran de la pile.
    expect(existsSync(join(SRC, "app/(app)/messages.tsx"))).toBe(false);
  });

  it("aucune icône des messages en haut, aucun menu du « + » ; le « + » du Fil ouvre directement « Nouvelle publication »", () => {
    expect(barFindings(appSources())).toEqual([]);
    // Version 6 : le bouton commun des barres (components/screen-header.tsx) : un bouton nommé pour VoiceOver, 44 points.
    expect(feed.code).toMatch(/<HeaderButton\s+label=\{t\.publish\.title\}\s+icon=\{<NewPostIcon size=\{HEADER_ICON_SIZE\} tint=\{color\.encre\} \/>\}\s+edge="newPost"\s+onPress=\{\(\) => router\.push\("\/post-item\/new"\)\}/);
    const header = appSources().find((source) => source.name === "components/screen-header.tsx")!;
    expect(header.code).toMatch(/accessibilityRole="button"\s+accessibilityLabel=\{accessibilityLabel\}\s+accessibilityHint=\{hint\}/);
    expect(header.code).toContain("  side: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    // Juste après la loupe, comme sur le croquis.
    expect(feed.code.indexOf('testID="fil-rechercher-profil"')).toBeLessThan(feed.code.indexOf('testID="fil-nouvelle-publication"'));
  });

  it("le garde-fou refuse l'ancienne icône, le menu du « + » et un lien vers les messages dans un en-tête d'onglet ; permis : l'onglet lui-même", () => {
    const bad = fakeSource(
      "app/(app)/(tabs)/feed/index.tsx",
      '<MessagesButton testID="entree-messages" />\n<PlusMenuButton onSpot={spot} />\n<Pressable onPress={() => router.push("/messages")} />'
    );
    expect(barFindings([bad])).toEqual([
      "app/(app)/(tabs)/feed/index.tsx:1 MessagesButton",
      "app/(app)/(tabs)/feed/index.tsx:2 PlusMenuButton",
      "app/(app)/(tabs)/feed/index.tsx:3 /messages",
    ]);
    const fine = fakeSource("app/(app)/(tabs)/messages.tsx", '// Jamais MessagesButton ici.\nrouter.replace("/messages");');
    expect(barFindings([fine])).toEqual([]);
  });
});
