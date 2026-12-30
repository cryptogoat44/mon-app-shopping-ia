import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// « Voir les formules » depuis la vidéo ou le miroir : l'adresse ne se cherche qu'à un endroit, et le bouton n'existe que si
// l'écran est dans l'app (il arrive d'une autre branche).
vi.mock("expo-router", () => ({ router: { push: vi.fn() }, useSitemap: vi.fn(() => null) }));

const SRC = join(__dirname, "../src");
const node = (href: unknown, ...children: { href: unknown; children: never[] }[]) => ({ href, children });

describe("la route des formules", () => {
  it("trouvée dans la carte des écrans, groupes compris ou non ; absente, sans carte : non", async () => {
    const { FORMULAS_ROUTE, hasRoute } = await import("../src/lib/open-formulas");
    expect(FORMULAS_ROUTE).toBe("/formules");
    const leaf = (href: unknown) => node(href) as { href: unknown; children: never[] };
    expect(hasRoute(node("/", leaf("/(app)/settings"), leaf("/(app)/formules")), FORMULAS_ROUTE)).toBe(true);
    expect(hasRoute(node("/", leaf("/formules")), FORMULAS_ROUTE)).toBe(true);
    expect(hasRoute(node("/", leaf("/(app)/formules-anciennes"), leaf({ pathname: "/formules" })), FORMULAS_ROUTE)).toBe(false);
    expect(hasRoute(null, FORMULAS_ROUTE)).toBe(false);
  });

  it("l'ouverture : une seule adresse, après la fermeture de la cabine", async () => {
    const { openFormulas } = await import("../src/lib/open-formulas");
    const { router } = await import("expo-router");
    openFormulas();
    expect(vi.mocked(router.push).mock.calls).toEqual([["/formules"]]);
    const window = readFileSync(join(SRC, "components/tryon-window.tsx"), "utf8");
    // La cabine d'abord fermée, l'écran ensuite : il s'ouvrirait derrière elle (lib/after-sheet-close.ts).
    expect(window).toMatch(/next\.schedule\(\(\) => \{\s+onClose\(\);\s+openFormulas\(\);/);
    expect(window).toContain("onFormulas={seeFormulas}");
  });

  it("rappel pour la fusion : l'écran n'est pas encore dans cette branche ; une fois posé, ce test le dit", () => {
    const here = existsSync(join(SRC, "app/(app)/formules.tsx"));
    // Posé : relire le commentaire de lib/open-formulas.ts (sa règle « en vente » s'ajoute à useFormulasRoute), puis ôter ce test.
    if (here) expect(readFileSync(join(SRC, "lib/open-formulas.ts"), "utf8")).toContain("formulasForSale(");
    else expect(here).toBe(false);
  });
});
