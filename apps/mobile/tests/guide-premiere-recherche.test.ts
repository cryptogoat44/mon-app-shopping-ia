import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { FIRST_RUN_GUIDE_KEY, FIRST_RUN_GUIDE_STEPS, claimFirstRunGuide, firstRunHelps, skipFirstRunGuide, type GuideStore } from "../src/lib/first-run-guide";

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

  it("trois étapes, dans l'ordre demandé, en français et en anglais ; « Compris » ferme simplement le guide", () => {
    expect(FIRST_RUN_GUIDE_STEPS).toBe(3);
    // Décision du fondateur (16 décembre 2026) : les trois façons de commencer restent celles d'aujourd'hui.
    expect(fr.firstRunGuide.steps).toEqual(["Partagez la vidéo depuis TikTok ou Instagram, ou collez son lien", "Entourez la pièce", "Comparez les boutiques et les prix, créez une alerte"]);
    expect(en.firstRunGuide.steps).toHaveLength(3);
    // Croquis 36 (validé le 16 décembre 2026) : le titre du croquis, et « Compris » ; le guide fait ce qu'il annonce.
    expect(fr.firstRunGuide.title).toBe("Votre première pièce, en 3 gestes");
    expect(fr.firstRunGuide.done).toBe("Compris");
    expect(en.firstRunGuide.done).toBe("Got it");
    expect(fr.firstRunGuide.doneHint).toContain("Ferme le guide");
    expect(fr.firstRunGuide.doneHint).toContain("juste au-dessus");
    expect(en.firstRunGuide.doneHint).toContain("Closes the guide");
    const screen = code("app/(app)/(tabs)/index.tsx");
    // Lot « historique » : l'historique entier vient de useSearchHistory (`empty` : vide une fois lu). Analyse « premier
    // lancement » (16 décembre 2026) : décidé seulement Spotter visible (refusé : compté « vu » sous un partage).
    expect(screen).toContain("const guide = useFirstRunGuide(recentLoaded && !hiddenForShare ? history.empty : null);");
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
    // Permis : après une première recherche, UNE aide par visite (analyse « premier lancement », 16 décembre 2026) :
    // l'astuce d'iOS 26 d'abord ; la question sur la dernière vidéo à une visite où l'astuce n'est plus due.
    expect(firstRunHelps(false, "hidden", false, true)).toEqual(["tip"]);
    expect(firstRunHelps(false, "hidden", true, true)).toEqual(["tip"]);
    expect(firstRunHelps(false, "hidden", false, false)).toEqual(["latestVideoQuestion"]);
    expect(firstRunHelps(false, "hidden", false)).toEqual(["latestVideoQuestion"]);
    // Refusé : deux cartes d'un coup ; l'astuce pas encore sue → rien (jamais l'une puis l'autre dans la même visite).
    for (const due of [true, false, null] as const) expect(firstRunHelps(false, "hidden", false, due).length).toBeLessThanOrEqual(1);
    expect(firstRunHelps(false, "hidden", false, null)).toEqual([]);
    // Refusé : l'astuce et la question jamais avant la première recherche.
    for (const guide of ["unknown", "shown", "hidden"] as const) {
      for (const closed of [false, true]) {
        for (const due of [true, false, null] as const) {
          expect(firstRunHelps(true, guide, closed, due)).not.toContain("tip");
          expect(firstRunHelps(true, guide, closed, due)).not.toContain("latestVideoQuestion");
        }
      }
    }
  });

  it("l'écran suit la règle : chaque aide n'est rendue que si elle est dans la liste", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    expect(screen).toContain("const tipDue = useVisualSearchTipDue();");
    // Croquis 50 (16 décembre 2026) : la carte du partage en un geste entre dans la même règle (rien pendant qu'un partage
    // s'ouvre : Spotter est caché, elle y serait comptée « vue » sans avoir été lue).
    expect(screen).toContain("const shareDue = useShareGestureDue();");
    expect(screen).toContain("const helps = firstRunHelps(recentLoaded ? history.empty : null, guide.state, guide.closedThisVisit, tipDue, hiddenForShare ? null : shareDue);");
    // L'astuce est lue sans être marquée « vue » (elle ne l'est qu'en s'affichant).
    const tip = code("components/visual-search-tip.tsx");
    expect(tip).toContain(".then((seen) => alive && setDue(seen === null))");
    expect(screen).toContain('{helps.includes("tip") ? <VisualSearchTip /> : null}');
    expect(screen).toContain('{helps.includes("howItWorks") ? <HowItWorksCard /> : null}');
    expect(screen).toContain('{helps.includes("shareGesture") ? <ShareGestureCard /> : null}');
    // Croquis 32 (16 décembre 2026) : la même place sert d'abord à la question sur les captures, puis à celle sur la
    // dernière vidéo (une visite suivante) ; toutes deux seulement si l'aide est dans la liste.
    expect(screen).toContain('{helps.includes("latestVideoQuestion") && screenshots.state.kind === "ask" ? (');
    expect(screen).toContain('helps.includes("latestVideoQuestion") && !screenshots.answeredThisVisit && latestVideo.state.kind === "ask" ? (\n        <LatestVideoQuestion');
    expect(screen.match(/<LatestVideoQuestion /g)).toHaveLength(1);
    expect(screen.match(/<LatestScreenshotsQuestion /g)).toHaveLength(1);
    // Refusé : les anciennes conditions qui laissaient les cartes s'empiler.
    expect(screen).not.toContain('guide.state === "hidden" ? <VisualSearchTip />');
    expect(screen).not.toContain('guide.state !== "shown" ? <HowItWorksCard />');
    expect(screen).not.toMatch(/\{latestVideo\.state\.kind === "ask" \? <LatestVideoQuestion/);
    // La fermeture est retenue pour la visite (le hook la garde tant que Spotter est monté).
    const hook = code("lib/use-first-run-guide.ts");
    expect(hook).toContain("setClosedThisVisit(true);");
  });

  it("croquis 36 : les outils d'abord, le guide dessous, à la place de « Comment ça marche » (l'écran vide de Spotter)", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    const at = (part: string) => screen.indexOf(part);
    const guidePlace = at('{helps.includes("guide") ? <FirstRunGuide');
    // Refusé : la carte au-dessus du champ du lien et des tuiles (elle les poussait sous la barre d'un iPhone SE).
    expect(at("<LinkEntry ")).toBeGreaterThan(-1);
    expect(guidePlace).toBeGreaterThan(at("<LinkEntry "));
    expect(guidePlace).toBeGreaterThan(at("<EntryTiles"));
    expect(guidePlace).toBeLessThan(at('{helps.includes("howItWorks") ? <HowItWorksCard />'));
    expect(screen.match(/<FirstRunGuide /g)).toHaveLength(1);
    // Une carte courte, d'un coup : les trois étapes numérotées, un dessin de 72 pt, « Compris » le texte seul (R16).
    const guide = code("components/first-run-guide.tsx");
    expect(guide).toContain("{steps.map((text, index) => (");
    expect(guide).toContain("{`${index + 1}. ${text}`}");
    expect(guide).toContain("const ART = 72;");
    expect(guide).toContain('<Button variant="tertiary" label={t.firstRunGuide.done} onPress={close} accessibilityHint={t.firstRunGuide.doneHint}');
    // Refusé : les pages « Étape 1 sur 3 », « Suivant », « Passer » et un bouton plein.
    expect(guide).not.toMatch(/stepOf|firstRunGuide\.next|firstRunGuide\.skip|fullWidth/);
    expect(guide).toContain('trackFirstRunGuide("finished", FIRST_RUN_GUIDE_STEPS - 1);');
  });

  it("accessible et à nous : dessin décoratif masqué, titre en en-tête, aucun fondu avec « Réduire les animations », aucune image ni vidéo d'un tiers", () => {
    const guide = code("components/first-run-guide.tsx");
    expect(guide).toContain('importantForAccessibility="no-hide-descendants" accessibilityElementsHidden');
    // « Compris » : un fondu court commun (theme/motion.ts), aucun avec « Réduire les animations ».
    expect(guide).toContain("if (reduceMotion) return onClose();");
    expect(guide).toContain("Animated.timing(opacity, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver })");
    expect(guide).toContain('accessibilityRole="header"');
    expect(guide).not.toMatch(/expo-image|expo-video|<Image|https?:\/\//);
    // Aucune hauteur fixe sur un texte (grandes tailles de texte de l'iPhone) : seulement des hauteurs minimales.
    expect(guide).not.toMatch(/\bheight: \d+, (?:font|line)/);
    expect(code("lib/use-first-run-guide.ts")).toContain("claimFirstRunGuide(AsyncStorage)");
  });
});
