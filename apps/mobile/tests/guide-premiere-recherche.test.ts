import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { FIRST_RUN_GUIDE_KEY, FIRST_RUN_GUIDE_STEPS, claimFirstRunGuide, firstRunHelps, nextGuideStep, skipFirstRunGuide, type GuideStore } from "../src/lib/first-run-guide";

// Lot « recherche confiance » : le guide de la première recherche (trois
// étapes, une seule fois par appareil). Logique pure et lecture du code des
// écrans (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

/** Stockage factice (AsyncStorage) : une table en mémoire, qui peut tomber en panne. */
function fakeStore(options: { failRead?: boolean; failWrite?: boolean } = {}): GuideStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: vi.fn(async (key: string) => {
      if (options.failRead) throw new Error("stockage indisponible");
      return values.get(key) ?? null;
    }),
    setItem: vi.fn(async (key: string, value: string) => {
      if (options.failWrite) throw new Error("stockage plein");
      values.set(key, value);
    }),
  };
}

describe("guide de la première recherche", () => {
  it("montré une seule fois par appareil, même s'il n'a pas été fermé ; jamais à quelqu'un qui a déjà spotté", async () => {
    const store = fakeStore();
    expect(await claimFirstRunGuide(store)).toBe(true);
    expect(store.values.get(FIRST_RUN_GUIDE_KEY)).toBe("1");
    expect(await claimFirstRunGuide(store)).toBe(false);
    const experienced = fakeStore();
    await skipFirstRunGuide(experienced);
    expect(await claimFirstRunGuide(experienced)).toBe(false);
    // Convention des marques « déjà vu » de l'app : une clé « spotto.… » sans accent.
    expect(FIRST_RUN_GUIDE_KEY).toMatch(/^spotto\.[a-z-]+$/);
  });

  it("stockage illisible ou plein : pas de guide (plutôt que de le montrer à chaque ouverture)", async () => {
    expect(await claimFirstRunGuide(fakeStore({ failRead: true }))).toBe(false);
    expect(await claimFirstRunGuide(fakeStore({ failWrite: true }))).toBe(false);
    await expect(skipFirstRunGuide(fakeStore({ failWrite: true }))).resolves.toBeUndefined();
  });

  it("trois étapes, dans l'ordre demandé, en français et en anglais ; la dernière, « C'est parti », ferme simplement le guide", () => {
    expect(FIRST_RUN_GUIDE_STEPS).toBe(3);
    expect(fr.firstRunGuide.steps).toEqual(["Partagez la vidéo depuis TikTok ou Instagram, ou collez son lien", "Entourez la pièce", "Comparez les boutiques et les prix, créez une alerte"]);
    expect(en.firstRunGuide.steps).toHaveLength(3);
    expect([nextGuideStep(0), nextGuideStep(1), nextGuideStep(2)]).toEqual([1, 2, null]);
    // Lot « simplicité » (décision 3) : le guide fait ce qu'il annonce.
    expect(fr.firstRunGuide.start).toBe("C'est parti");
    expect(en.firstRunGuide.start).toBe("Let's go");
    expect(fr.firstRunGuide.startHint).toContain("Ferme le guide");
    expect(en.firstRunGuide.startHint).toContain("Closes the guide");
    const screen = code("app/(app)/(tabs)/index.tsx");
    // Lot « historique » : l'historique entier vient de useSearchHistory (`empty` : vide une fois lu).
    expect(screen).toContain("const guide = useFirstRunGuide(recentLoaded ? history.empty : null);");
    expect(screen).toContain('{helps.includes("guide") ? <FirstRunGuide onClose={guide.close} /> : null}');
    // Refusé : le dernier bouton n'ouvre plus le sélecteur de photos.
    const guideCard = code("components/first-run-guide.tsx");
    expect(guideCard).not.toContain("onStart");
    expect(screen).not.toMatch(/guide\.close\(\);\s*entries\.addPhoto\(\)/);
  });

  it("une seule aide à la fois : la règle (historique vide ou non, guide vu ou non, fermé pendant la visite ou non)", () => {
    // Historique pas encore lu : rien.
    expect(firstRunHelps(null, "unknown", false)).toEqual([]);
    // Refusé : historique vide et guide affiché → ni « Comment ça marche », ni astuce, ni question.
    expect(firstRunHelps(true, "shown", false)).toEqual(["guide"]);
    // Refusé : guide fermé pendant cette visite → rien d'autre ne prend sa place.
    expect(firstRunHelps(true, "hidden", true)).toEqual([]);
    // Guide pas encore décidé : rien (jamais deux cartes l'une après l'autre).
    expect(firstRunHelps(true, "unknown", false)).toEqual([]);
    // Permis : visite suivante, historique toujours vide → « Comment ça marche » seul.
    expect(firstRunHelps(true, "hidden", false)).toEqual(["howItWorks"]);
    // Permis : après une première recherche → l'astuce et la question peuvent s'afficher.
    expect(firstRunHelps(false, "hidden", false)).toEqual(["tip", "latestVideoQuestion"]);
    expect(firstRunHelps(false, "hidden", true)).toEqual(["tip", "latestVideoQuestion"]);
    // Refusé : l'astuce et la question jamais avant la première recherche.
    for (const guide of ["unknown", "shown", "hidden"] as const) {
      for (const closed of [false, true]) {
        expect(firstRunHelps(true, guide, closed)).not.toContain("tip");
        expect(firstRunHelps(true, guide, closed)).not.toContain("latestVideoQuestion");
      }
    }
  });

  it("l'écran suit la règle : chaque aide n'est rendue que si elle est dans la liste", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    expect(screen).toContain("const helps = firstRunHelps(recentLoaded ? history.empty : null, guide.state, guide.closedThisVisit);");
    expect(screen).toContain('{helps.includes("tip") ? <VisualSearchTip /> : null}');
    expect(screen).toContain('{helps.includes("howItWorks") ? <HowItWorksCard /> : null}');
    expect(screen).toContain('{helps.includes("latestVideoQuestion") && latestVideo.state.kind === "ask" ? <LatestVideoQuestion');
    // Refusé : les anciennes conditions qui laissaient les cartes s'empiler.
    expect(screen).not.toContain('guide.state === "hidden" ? <VisualSearchTip />');
    expect(screen).not.toContain('guide.state !== "shown" ? <HowItWorksCard />');
    expect(screen).not.toMatch(/\{latestVideo\.state\.kind === "ask" \? <LatestVideoQuestion/);
    // La fermeture est retenue pour la visite (le hook la garde tant que Spotter est monté).
    const hook = code("lib/use-first-run-guide.ts");
    expect(hook).toContain("setClosedThisVisit(true);");
  });

  it("accessible et à nous : dessins décoratifs masqués, étape lue et annoncée, aucun fondu avec « Réduire les animations », aucune image ni vidéo d'un tiers", () => {
    const guide = code("components/first-run-guide.tsx");
    expect(guide).toContain('importantForAccessibility="no-hide-descendants" accessibilityElementsHidden');
    expect(guide).toContain("AccessibilityInfo.announceForAccessibility(`${stepLabel}. ${text}`);");
    expect(guide).toContain("if (reduceMotion) return;");
    expect(guide).toContain("accessibilityLabel={t.firstRunGuide.skipLabel}");
    expect(guide).toContain('accessibilityRole="header"');
    expect(guide).not.toMatch(/expo-image|expo-video|<Image|https?:\/\//);
    // Aucune hauteur fixe sur un texte (grandes tailles de texte de l'iPhone) : seulement des hauteurs minimales.
    expect(guide).not.toMatch(/\bheight: \d+, (?:font|line)/);
    expect(code("lib/use-first-run-guide.ts")).toContain("claimFirstRunGuide(AsyncStorage)");
  });
});
