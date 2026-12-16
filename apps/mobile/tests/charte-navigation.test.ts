import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appSources, elements, fakeSource, lineOf, SRC, type Source } from "./charte-sources";
import { EDGE_BACK_GESTURE, NO_BACK_GESTURE } from "../src/lib/back-gesture";

// Garde de la charte d'homogénéité, règles R6 et R18 (décision du fondateur du 16 décembre 2026 : « une application
// homogène, élégante… Je ne veux que tu rates aucun endroit » ; essai du 15 décembre : « slider vers la droite pour
// retourner, avec une transition fluide », « inspire-toi de Instagram »). Partout où « ‹ » revient simplement en
// arrière, l'iPhone revient en arrière en glissant DEPUIS LE BORD GAUCHE (jamais le plein écran d'iOS 26, qui prenait
// les gestes du contenu) ; le geste n'est coupé que là où revenir perdrait quelque chose (une saisie, un envoi, une
// recherche qui part), chaque fois avec sa raison ci-dessous. Et aucune impasse : une adresse inconnue ouvre la page
// introuvable commune, avec le chemin de l'accueil. Commentaires exclus.

/** Les piles de navigation (`<Stack …>`, pas `<Stack.Screen>`) sans le geste depuis le bord par défaut. */
function stacksWithoutEdgeGesture(source: Source): string[] {
  return elements(source.code, "Stack")
    .filter((stack) => !/screenOptions=\{\{[^}]*\.\.\.EDGE_BACK_GESTURE\b/.test(stack.open))
    .map((stack) => `${source.name}:${stack.line}`);
}

/** Le geste plein écran d'iOS 26 (`fullScreenGestureEnabled`) réglé ailleurs que dans lib/back-gesture.ts. */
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

describe("R6 : revenir en arrière en glissant depuis le bord gauche, partout par défaut", () => {
  it("les valeurs communes : le bord seulement ; aucun geste pendant une recherche", () => {
    expect(EDGE_BACK_GESTURE).toEqual({ gestureEnabled: true, fullScreenGestureEnabled: false });
    expect(NO_BACK_GESTURE).toEqual({ gestureEnabled: false, fullScreenGestureEnabled: false });
  });

  it("chaque pile de navigation de l'app donne le geste depuis le bord à tous ses écrans", () => {
    const stacks = appSources().filter((source) => elements(source.code, "Stack").length > 0);
    expect(stacks.map((source) => source.name).sort()).toEqual(["app/(app)/_layout.tsx", "app/_layout.tsx"]);
    expect(stacks.flatMap(stacksWithoutEdgeGesture)).toEqual([]);
  });

  it("jamais le geste plein écran d'iOS 26 (il prenait les listes, les frises, le tracé de la zone)", () => {
    expect(appSources().flatMap(fullScreenGestures)).toEqual([]);
  });

  it("le geste n'est coupé à la main que là où revenir perdrait quelque chose, chaque fois avec sa raison", () => {
    expect(gestureOffPlaces(appSources()).sort()).toEqual(Object.keys(GESTURE_OFF).sort());
  });

  it("le garde-fou refuse une pile sans le geste du bord, le plein écran, une coupure sans raison ; permis : les valeurs communes", () => {
    const bad = fakeSource(
      "app/essai/_layout.tsx",
      '<Stack screenOptions={{ headerShown: false }}>\n  <Stack.Screen name="a" options={{ fullScreenGestureEnabled: true }} />\n</Stack>\nconst LOCKED = { gestureEnabled: false };'
    );
    expect(stacksWithoutEdgeGesture(bad)).toEqual(["app/essai/_layout.tsx:1"]);
    expect(fullScreenGestures(bad)).toEqual(["app/essai/_layout.tsx:2"]);
    expect(gestureOffPlaces([bad])).toEqual(["app/essai/_layout.tsx"]);
    const fine = fakeSource(
      "app/essai/_layout.tsx",
      '// Jamais fullScreenGestureEnabled ni gestureEnabled: false ici.\n<Stack screenOptions={{ headerShown: false, ...EDGE_BACK_GESTURE }}>\n  <Stack.Screen name="a" options={NO_BACK_GESTURE} />\n  <Stack.Screen name="b" options={backGestureOptions(!searching)} />\n</Stack>'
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
    expect(page.code).toContain('action={{ label: t.site.notFoundHome, onPress: () => router.replace("/") }}');
  });
});
