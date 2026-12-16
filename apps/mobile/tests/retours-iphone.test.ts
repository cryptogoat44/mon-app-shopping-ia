import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";

// Retours du premier build iPhone (23 novembre 2026, essais du fondateur) :
// - « on ne peut pas faire demi-tour » : sur les écrans où le geste « glisser
//   pour revenir » est coupé (cadre à tracer, frise, lecteur), la petite
//   flèche « ‹ » seule passait inaperçue. Le retour y est écrit en toutes
//   lettres : « ‹ Retour » ;
// - « quand on colle un lien, on ne peut pas le supprimer » : le champ du lien
//   a une croix qui le vide.
const source = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

/** Les écrans dont le geste de retour est réglé (build 11, troisième vague : depuis le bord gauche seulement, coupé
 * pendant une recherche), lus dans la navigation elle-même. */
function screensWithBackGestureRule(): string[] {
  const layout = source("app/(app)/_layout.tsx");
  const fixed = [...layout.matchAll(/<Stack\.Screen name="([^"]+)" options=\{(?:EDGE_BACK_GESTURE|NO_BACK_GESTURE)\} \/>/g)].map((m) => m[1]!);
  // Build 10 : des options selon l'entrée (le lecteur ouvert par un partage arrive en fondu, geste coupé) ; ouvert
  // autrement : le geste depuis le bord.
  const byEntry = [...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"\s+options=\{\(\{ route \}\) => \(([^\n]+)\)\}\s*\/>/g)]
    .filter((m) => m[2]!.includes("gestureEnabled: false") && m[2]!.includes("EDGE_BACK_GESTURE"))
    .map((m) => m[1]!);
  return [...fixed, ...byEntry];
}

// Build 11, troisième vague (« slider vers la droite pour retourner », essai du fondateur du 15 décembre 2026) : le
// geste revient, depuis le bord gauche seulement, et reste coupé pendant une recherche ; « ‹ Retour » reste écrit (le
// geste ne se devine pas, et il est parfois coupé).
describe("écrans au geste de retour réglé (bord gauche seulement) : le retour est écrit en toutes lettres", () => {
  it("la navigation règle bien le geste sur les écrans attendus (sinon ce test ne vérifierait rien)", () => {
    expect(screensWithBackGestureRule().sort()).toEqual(["spot/analysis", "spot/ciblage", "spot/lancer", "spot/lecteur", "spot/video"]);
  });

  // Charte d'homogénéité (R11, décision du 16 décembre 2026 : « pushed screens = ‹ back (44 pt) + the same title style
  // everywhere ») : ces écrans prennent la barre commune du Spotter (components/spot-flow-header.tsx) : le « ‹ » de 44 pt
  // des écrans poussés, nommé « Retour » pour VoiceOver, et « Fermer » ; jamais un « ‹ » écrit en texte.
  it("permis : chacun de ces écrans a le retour commun (« ‹ » de 44 pt nommé « Retour ») ; refusé : la flèche « ‹ » écrite en texte", () => {
    for (const screen of screensWithBackGestureRule()) {
      const text = source(`app/(app)/${screen}.tsx`);
      const shared = text.includes("<SpotFlowHeader") || text.includes("label: t.common.back");
      expect(shared, screen).toBe(true);
      expect(text.includes(">‹</Text>"), screen).toBe(false);
      expect(text.includes("‹ {t.common.back}"), screen).toBe(false);
    }
    expect(source("components/screen-header.tsx")).toContain("accessibilityLabel={backLabel ?? t.common.back}");
  });

  it("le mot affiché existe en français et en anglais", () => {
    expect(fr.common.back).toBe("Retour");
    expect(en.common.back.length).toBeGreaterThan(0);
  });
});

describe("champ du lien : une croix pour le vider", () => {
  const entry = source("components/link-entry.tsx");

  it("permis : la croix vide le lien et son message, avec un nom pour VoiceOver en français et en anglais", () => {
    expect(entry).toContain("accessibilityLabel={t.spotter.clearLink}");
    expect(entry).toMatch(/function handleClear\(\) \{\s*setLink\(""\);\s*setMessage\(null\);\s*\}/);
    expect(entry).toContain("onPress={handleClear}");
    expect(fr.spotter.clearLink).toBe("Effacer le lien");
    expect(en.spotter.clearLink).toBe("Clear the link");
  });

  it("refusé : pas de croix quand le champ est vide", () => {
    expect(entry).toMatch(/\{link\.length > 0 \? \(\s*<Pressable onPress=\{handleClear\}/);
  });
});
