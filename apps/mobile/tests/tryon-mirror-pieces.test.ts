import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));
vi.mock("../src/lib/analytics", () => ({ trackEvent: vi.fn() }));

import type { Piece, SpotResult, WishlistItem } from "../src/api/types";
import { inSearch, keepTray, knownPiece, openTray, refusePiece, toggled, trayChoices, TRAY_MAX, type TrayPiece } from "../src/lib/tryon-mirror-pieces";

// Les pièces du miroir (lib/tryon-mirror-pieces.ts) : seulement ce que le serveur sait poser, 5 au plus, retenues le temps que
// l'app est ouverte.

const id = (n: number) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const piece = (n: number, change: Partial<Piece> = {}): Piece => ({
  id: id(n),
  name: "Robe en laine",
  reference: null,
  material: null,
  imageUrl: "https://images.exemple/robe.jpg",
  priceFrom: 89,
  currency: "EUR",
  merchantName: "Maison Rivière",
  merchantUrl: "https://boutique.exemple/robe",
  affiliateUrl: "https://lien.exemple/robe",
  real: true,
  ...change,
});
const wish = (n: number, change: Partial<WishlistItem> = {}): WishlistItem => ({ ...piece(n), id: `envie-${n}`, addedAt: "2026-12-01T10:00:00Z", productMatchId: id(n), ...change });
const search = (pieces: Piece[], more: Partial<SpotResult> = {}): SpotResult => ({ searchId: "s1", status: "identified", pieces, similarPieces: [], ...more }) as SpotResult;
const tray = (n: number): TrayPiece => trayChoices(search([piece(n)]), [], "fr").results[0]!;
const ids = (pieces: readonly TrayPiece[]) => pieces.map(({ itemId }) => itemId);

describe("ce qu'on peut mettre dans la cabine", () => {
  it("la recherche et les Envies, chaque proposition une fois, avec le prix et la boutique", () => {
    const choices = trayChoices(search([piece(1), piece(2)], { similarPieces: [piece(3)], complement: { shopping: [piece(2), piece(4)], words: [piece(5)] } as SpotResult["complement"] }), [wish(1), wish(6)], "fr");
    expect(ids(choices.results)).toEqual([id(1), id(2), id(3), id(4), id(5)]);
    expect(ids(choices.wishes)).toEqual([id(6)]);
    expect(choices.results[0]).toMatchObject({ from: "result", piece: { name: "Robe en laine", shop: "Maison Rivière", link: "https://boutique.exemple/robe" } });
    expect(choices.results[0]!.piece.price).toContain("89");
  });

  it("jamais ce que le serveur ne saurait pas poser", () => {
    const { results, wishes } = trayChoices(
      search([piece(1, { real: false }), piece(2, { name: "Sac cabas en cuir" }), piece(3, { merchantUrl: null, affiliateUrl: null }), piece(4, { feedbackReason: "wrong_type" as Piece["feedbackReason"] }), piece(5)]),
      [wish(6, { productMatchId: null }), wish(7, { imageUrl: "" }), wish(8)],
      "fr"
    );
    expect(ids(results)).toEqual([id(5)]);
    expect(ids(wishes)).toEqual([id(8)]);
  });

  it("sans recherche ouverte : les Envies seules ; sans prix : pas de prix", () => {
    const { results, wishes } = trayChoices(null, [wish(1, { priceFrom: null })], "fr");
    expect(results).toEqual([]);
    expect(wishes[0]!.piece.price).toBeNull();
  });
});

describe("la pièce de la fiche ouverte", () => {
  it("retrouvée dans les Envies, ou dans la recherche ; sinon telle quelle", () => {
    expect(knownPiece(id(1), search([piece(1)]), [wish(1)])).toMatchObject({ from: "wish", raw: { id: "envie-1" } });
    expect(knownPiece(id(1), search([piece(1)]), [])).toMatchObject({ from: "result", raw: { id: id(1) } });
    expect(knownPiece(id(1), null, [])).toEqual({ from: "here", raw: null });
    expect(inSearch(search([piece(1)]), id(1))).toBe(true);
    expect(inSearch(search([piece(1)]), id(2))).toBe(false);
  });
});

describe("la cabine", () => {
  it("on ajoute jusqu'à 5, on retire, jamais la dernière", () => {
    let now: TrayPiece[] = [tray(1)];
    expect(toggled(now, tray(1))).toBeNull();
    for (const n of [2, 3, 4, 5]) now = toggled(now, tray(n))!;
    expect(ids(now)).toEqual([1, 2, 3, 4, 5].map(id));
    expect(now).toHaveLength(TRAY_MAX);
    expect(toggled(now, tray(6))).toBeNull();
    expect(ids(toggled(now, tray(3))!)).toEqual([1, 2, 4, 5].map(id));
  });

  it("retenue d'une ouverture à l'autre, la pièce de la fiche en tête, pour ce membre seulement", () => {
    keepTray("membre", [1, 2, 3, 4, 5].map(tray));
    expect(ids(openTray("membre", tray(6)))).toEqual([6, 1, 2, 3, 4].map(id));
    expect(ids(openTray("membre", tray(3)))).toEqual([3, 1, 2, 4, 5].map(id));
    expect(ids(openTray("quelqu'un d'autre", tray(6)))).toEqual([id(6)]);
  });

  it("refusée par le serveur : plus proposée, et partie de la cabine", () => {
    keepTray("membre", [tray(1), tray(9)]);
    refusePiece(id(9));
    expect(ids(openTray("membre", tray(1)))).toEqual([id(1)]);
    expect(ids(trayChoices(search([piece(9), piece(1)]), [], "fr").results)).toEqual([id(1)]);
  });
});
