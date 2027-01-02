import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ShopSize } from "@monapp/shared-types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { readPhotoFacts } from "../src/lib/piece-gallery";
import { readShopSizes } from "../src/lib/shop-offer";
import { SIZES_SHOWN_MAX, shownSizes, sizesByStock } from "../src/lib/shop-sizes";

// Les tailles d'une pièce sous son prix : demande du fondateur du 27 décembre 2026 ; présentation « B » (de petites
// cases) validée le 30 décembre 2026.
const READ_AT = "2026-12-30T10:00:00.000Z";
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

describe("ce que l'app accepte du serveur", () => {
  const list = [{ label: "36", inStock: true }, { label: "37", inStock: false }, { label: "38" }];

  it("les tailles et leur disponibilité, dans l'ordre de la boutique", () => {
    expect(readShopSizes({ list, readAt: READ_AT })).toEqual({ list, readAt: READ_AT });
    expect(readPhotoFacts({ photos: [], sizes: { list, readAt: READ_AT } }).sizes).toEqual({ list, readAt: READ_AT });
  });

  it("rien au moindre doute : forme inattendue, doublon, trop de tailles, aucune disponibilité connue", () => {
    for (const value of [
      null,
      "36",
      { list: [], readAt: READ_AT },
      { list, readAt: "hier" },
      { list: [{ label: "", inStock: true }], readAt: READ_AT },
      { list: [{ label: "x".repeat(21), inStock: true }], readAt: READ_AT },
      { list: [{ label: "36", inStock: true }, { label: "36", inStock: false }], readAt: READ_AT },
      { list: [{ label: "36" }], readAt: READ_AT },
      { list: Array.from({ length: 41 }, (_, index) => ({ label: String(index), inStock: true })), readAt: READ_AT },
    ]) {
      expect(readShopSizes(value)).toBeNull();
    }
  });

  it("un serveur plus ancien (sans tailles) : la réponse d'avant, à l'identique", () => {
    expect(readPhotoFacts({ photos: [] })).toEqual({ photos: [], offer: null, image: null });
  });
});

describe("les cases montrées", () => {
  it("toutes, dans l'ordre de la boutique, tant qu'elles tiennent", () => {
    const list = ["XS", "S", "M"].map((label, index) => ({ label, inStock: index !== 1 }));
    expect(shownSizes(list)).toEqual({ shown: list, more: 0 });
  });

  it("beaucoup de tailles : celles en vente d'abord, dans l'ordre de la boutique, puis « + N autres »", () => {
    const list: ShopSize[] = Array.from({ length: 20 }, (_, index) => ({ label: `W${index}`, inStock: index % 2 === 0 }));
    const { shown, more } = shownSizes(list);
    expect(shown).toHaveLength(SIZES_SHOWN_MAX);
    expect(more).toBe(20 - SIZES_SHOWN_MAX);
    expect(shown.filter((size) => size.inStock)).toHaveLength(10);
    expect(shown.map((size) => list.indexOf(size))).toEqual([...shown.map((size) => list.indexOf(size))].sort((a, b) => a - b));
  });
});

describe("ce que VoiceOver dit", () => {
  it("une seule phrase : disponibles, épuisées, sans précision", () => {
    const { available, soldOut, unknown } = sizesByStock([{ label: "36", inStock: true }, { label: "37", inStock: false }, { label: "38" }]);
    expect(fr.result.sizes.spoken(available, soldOut, unknown)).toBe("Tailles disponibles\u00a0: 36. Épuisées\u00a0: 37. Sans précision\u00a0: 38.");
    expect(en.result.sizes.spoken(available, soldOut, unknown)).toBe("Available sizes: 36. Sold out: 37. Not specified: 38.");
  });

  it("tout est épuisé : il le dit ; jamais « aucune » quand la boutique ne dit rien d'une taille", () => {
    expect(fr.result.sizes.spoken("", "36", "")).toBe("Aucune taille disponible. Épuisées\u00a0: 36.");
    expect(fr.result.sizes.spoken("", "36", "38")).toBe("Épuisées\u00a0: 36. Sans précision\u00a0: 38.");
  });
});

describe("l'écran", () => {
  const note = read("components/shop-sizes.tsx");
  const screen = read("app/(app)/spot/result.tsx");

  it("des informations, jamais des boutons ; plus aucune variante du croquis", () => {
    expect(note).not.toMatch(/Pressable|onPress|CROQUIS|globalThis/);
    expect(note).toContain("accessibilityLabel={t.result.sizes.spoken(available, soldOut, unknown)}");
  });

  it("les cases grandissent avec le texte (jamais une hauteur fixe)", () => {
    expect(note).toContain("minHeight: 28");
    expect(note).not.toMatch(/[^n]height: 28/);
  });

  it("sous le prix de la grande carte, pour la pièce affichée seulement", () => {
    expect(screen).toContain("const pieceSizes = arrivedSizes.get(piece.id) ?? null;");
    expect(screen).toContain("{pieceSizes ? <ShopSizesNote sizes={pieceSizes} /> : null}");
  });
});
