import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// « Voir les formules » depuis la cabine (photo, vidéo, miroir) : la même adresse, la même règle de vente, et la cabine
// fermée d'abord.
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");

describe("« Voir les formules » depuis la cabine", () => {
  it("une seule adresse, et l'écran existe", async () => {
    const { openFormulas } = await import("../src/lib/open-formulas");
    const { router } = await import("expo-router");
    openFormulas();
    expect(vi.mocked(router.push).mock.calls).toEqual([["/formules"]]);
    expect(existsSync(join(SRC, "app/(app)/formules.tsx"))).toBe(true);
  });

  it("après la fermeture de la cabine : l'écran s'ouvrirait derrière elle (lib/after-sheet-close.ts)", () => {
    const window = source("components/tryon-window.tsx");
    expect(window).toMatch(/next\.schedule\(\(\) => \{\s+onClose\(\);\s+openFormulas\(\);/);
    expect(window).toContain("onFormulas={seeFormulas}");
  });

  it("vidéo et miroir : jamais proposé si ce build ne sait pas acheter, ou si le serveur ne vend rien", () => {
    expect(source("components/tryon-mode-screen.tsx")).toContain("const see = formulasForSale(member, status) && higherFormulaGives(mode, allowance, member);");
  });
});
