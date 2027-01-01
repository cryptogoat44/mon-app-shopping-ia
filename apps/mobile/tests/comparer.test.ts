import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Piece } from "../src/api/types";
import { comparedPiece, comparedPieces, spottedZoneBox } from "../src/lib/compare-pieces";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";

// « Comparer » (demande du fondateur, 1er janvier 2027) : toucher « Votre pièce » sur les résultats la montre à côté des
// propositions. L'image spottée reste sur l'appareil ; rien n'est envoyé, aucune recherche n'est lancée.
const entry = (id: string, index: number) => ({ index, piece: { id, name: id } as Piece });
const source = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

describe("les propositions à comparer", () => {
  it("la grande carte d'abord, puis l'ordre de la page, chacune une fois, avec son numéro d'origine", () => {
    const list = comparedPieces(entry("c", 2), [entry("a", 0), entry("b", 1)], null, [entry("c", 2), entry("d", 7)]);
    expect(list.map(({ piece, index }) => [piece.id, index])).toEqual([["c", 2], ["a", 0], ["b", 1], ["d", 7]]);
  });

  it("aucune grande carte, aucune proposition : une liste vide, jamais une erreur", () => {
    expect(comparedPieces(null, null, undefined)).toEqual([]);
    expect(comparedPiece([], "a")).toBeNull();
  });

  it("la proposition touchée reste montrée quand d'autres boutiques arrivent ; disparue, on revient à la première", () => {
    const before = [entry("a", 0), entry("b", 1)];
    expect(comparedPiece(before, null)?.piece.id).toBe("a");
    expect(comparedPiece([...before, entry("z", 9)], "b")?.piece.id).toBe("b");
    expect(comparedPiece([entry("a", 0)], "b")?.piece.id).toBe("a");
  });
});

describe("la zone spottée dans son cadre", () => {
  const size = { width: 1000, height: 2000 };
  const FRAME = { width: 150, height: 200 };
  /** La zone, en points du cadre. */
  const zoneIn = (crop: { x: number; y: number; width: number; height: number }, image = size) => {
    const box = spottedZoneBox({ uri: "x", size: image, crop }, FRAME.width, FRAME.height)!;
    return { box, left: box.left + crop.x * box.width, top: box.top + crop.y * box.height, right: box.left + (crop.x + crop.width) * box.width, bottom: box.top + (crop.y + crop.height) * box.height };
  };

  it.each([
    ["au milieu", { x: 0.3, y: 0.4, width: 0.3, height: 0.1 }],
    ["contre le haut à gauche", { x: 0, y: 0, width: 0.2, height: 0.3 }],
    ["contre le bas à droite", { x: 0.8, y: 0.7, width: 0.2, height: 0.3 }],
    ["haute et étroite", { x: 0.45, y: 0.1, width: 0.1, height: 0.6 }],
    ["toute la largeur", { x: 0, y: 0.5, width: 1, height: 0.1 }],
  ])("%s : toute la pièce se voit, sans bande vide, sans déformation", (_name, crop) => {
    const { box, left, top, right, bottom } = zoneIn(crop);
    expect(box.width / box.height).toBeCloseTo(0.5, 6);
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(-1e-6);
    expect(right).toBeLessThanOrEqual(FRAME.width + 1e-6);
    expect(bottom).toBeLessThanOrEqual(FRAME.height + 1e-6);
    // L'image couvre tout le cadre.
    expect(Math.max(box.left, box.top)).toBeLessThanOrEqual(1e-6);
    expect(box.left + box.width).toBeGreaterThanOrEqual(FRAME.width - 1e-6);
    expect(box.top + box.height).toBeGreaterThanOrEqual(FRAME.height - 1e-6);
  });

  it("toute une photo très haute : entière et centrée plutôt que coupée", () => {
    const { box, top, bottom } = zoneIn({ x: 0, y: 0, width: 1, height: 1 });
    expect([top, bottom]).toEqual([0, FRAME.height]);
    expect(box.left).toBeCloseTo((FRAME.width - box.width) / 2, 6);
  });

  it("taille inconnue, zone ou cadre vides : rien à placer (l'image entière est montrée)", () => {
    expect(spottedZoneBox({ uri: "x", size: null, crop: null }, 150, 200)).toBeNull();
    expect(spottedZoneBox({ uri: "x", size, crop: { x: 0, y: 0, width: 0, height: 0.2 } }, 150, 200)).toBeNull();
    expect(spottedZoneBox({ uri: "x", size, crop: null }, 0, 200)).toBeNull();
  });
});

describe("la feuille et l'écran", () => {
  const sheet = source("components/compare-sheet.tsx");
  const screen = source("app/(app)/spot/result.tsx");

  it("refusé : un envoi, une recherche, une boutique ouverte ou une statistique depuis la comparaison", () => {
    expect(sheet).not.toMatch(/runSearch|authorizedFetch|track\(|openBrowser|router|lib\/api"/);
    expect(sheet).toContain('cachePolicy="memory"');
  });

  it("« Voir cette pièce » passe par le choix habituel, sans rien changer quand elle est déjà en grand", () => {
    expect(screen).toContain("if (index !== bigIndex) selectPiece(index);");
  });

  it("la photo ouverte en grand retient la feuille qui la porte (iPhone)", () => {
    expect(sheet).toContain("useHoldBelow(enlarged !== null);");
  });

  it("les mêmes propositions que la page : la liste triée par prix, ou les sections de « Pertinence »", () => {
    expect(screen).toContain("comparedPieces({ piece, index: bigIndex }, layout.priceList ?? others, layout.priceList ? null : sections.shopping, layout.priceList ? null : sections.words)");
  });

  it("textes FR et EN, mot pour mot", () => {
    expect([fr.result.compare.title, fr.result.compare.see, fr.result.compare.openLabel]).toEqual(["Comparer", "Voir cette pièce", "Votre pièce, comparer avec les propositions"]);
    expect([en.result.compare.title, en.result.compare.see, en.result.compare.openLabel]).toEqual(["Compare", "View this piece", "Your piece, compare with the suggestions"]);
    expect(fr.result.compare.proposal("Sac")).toBe("Proposition\u00a0: Sac");
    expect(en.result.compare.proposal("Bag")).toBe("Suggestion: Bag");
  });
});
