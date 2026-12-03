import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// Retours du build 5, lot 7 : la boutique officielle de la marque de la pièce
// passe devant (interrupteur BRAND_SHOP_FIRST_ENABLED, éteint par défaut).
// Partie pure, sans base ni réseau : la règle « la pièce chez sa marque »
// (lib/shopTrust.ts), le champ envoyé à l'app (lib/searchRows.ts) et
// l'interrupteur. Le complément : tests/voieC.test.ts ; les routes :
// tests/boutiquesEnsuiteRoute.test.ts. Les sites sont ceux de la vraie liste
// (src/listes/boutiquesOfficielles.ts) ; revendeurs fictifs.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, BRAND_SHOP_FIRST_ENABLED: false } };
});

import { env } from "../src/env.js";
import { brandShopFirstEnabled } from "../src/lib/aiSwitches.js";
import { brandHasOfficialShop, isBrandPiece, isBrandShop } from "../src/lib/shopTrust.js";
import { brandShopOf, toProductSearch, type MatchRow, type SearchRow } from "../src/lib/searchRows.js";
import { COMPLEMENT_LOG_MESSAGE, complementLogLine, type ComplementMeasure } from "../src/lib/searchMeasure.js";
import { decrireComplement, extraireComplement, resumerComplements } from "../scripts/lib/render-logs.js";

const KELLY = { brand: "Hermès", model: "Kelly 18" };

describe("isBrandPiece : la pièce chez sa marque", () => {
  it("permis : le site de la marque de la pièce, et un titre qui nomme la marque ET le modèle", () => {
    expect(isBrandPiece("https://www.hermes.com/fr/fr/product/ceinture-kelly-18", "Ceinture Kelly 18 | Hermès France", KELLY)).toBe(true);
    // Autre pays de la même liste, autre ordre des mots, sans accent.
    expect(isBrandPiece("https://www.hermes.com/us/en/product/kelly-18-belt", "HERMES Kelly 18 belt", KELLY)).toBe(true);
  });

  it("refusé : le titre ne nomme pas le modèle ; modèle inconnu ; un revendeur qui nomme marque et modèle ; la boutique d'une autre marque ; un nom de marque plus long", () => {
    expect(isBrandPiece("https://www.hermes.com/fr/fr/product/autre", "Ceinture en cuir | Hermès France", KELLY)).toBe(false);
    expect(isBrandPiece("https://www.hermes.com/fr/fr/product/ceinture-kelly-18", "Ceinture Kelly 18 | Hermès France", { brand: "Hermès", model: "" })).toBe(false);
    expect(isBrandPiece("https://revendeur-luxe.example/kelly-18", "Ceinture Kelly 18 Hermès", KELLY)).toBe(false);
    expect(isBrandPiece("https://www.zara.com/fr/kelly-18", "Ceinture Kelly 18 façon Hermès", KELLY)).toBe(false);
    // isBrandShop inchangé : « Jules & Jenn » n'est pas jules.com, même avec le modèle dans le titre.
    expect(isBrandShop("https://www.jules.com/fr/sac", "Jules & Jenn")).toBe(false);
    expect(isBrandPiece("https://www.jules.com/fr/sac-mila", "Jules & Jenn sac Mila", { brand: "Jules & Jenn", model: "Mila" })).toBe(false);
  });

  it("brandHasOfficialShop : un oui ou un non pour le compteur, jamais deviné sur un mot", () => {
    expect(brandHasOfficialShop("Hermès")).toBe(true);
    expect(brandHasOfficialShop("Zara")).toBe(true);
    expect(brandHasOfficialShop("Exemplor")).toBe(false);
    expect(brandHasOfficialShop("Jules & Jenn")).toBe(false);
    expect(brandHasOfficialShop("")).toBe(false);
  });
});

const SEARCH: SearchRow = {
  id: "s1",
  user_id: "u1",
  source_url: null,
  source_platform: "photo",
  method: "manual_screenshot",
  screenshot_url: null,
  status: "completed",
  error_message: null,
  query: null,
  created_at: "2026-12-02T10:00:00Z",
  refused_before_call: 0,
  failure_kind: null,
  provider: null,
  run_started_at: null,
};

const row = (id: string, rank: number, merchantUrl: string, extra: Partial<MatchRow> = {}): MatchRow => ({
  id,
  search_id: "s1",
  rank,
  product_name: "Ceinture Kelly 18 Hermès",
  brand: null,
  image_url: `https://images.exemple.fr/${id}.jpg`,
  image_hd_url: null,
  price_min: 1070,
  price_max: null,
  currency: "EUR",
  merchant_name: null,
  merchant_url: merchantUrl,
  ...extra,
});

const ROWS: MatchRow[] = [
  row("lens-revendeur", 1, "https://revendeur-luxe.example/a"),
  row("lens-marque", 2, "https://www.hermes.com/fr/fr/product/kelly-18", { brand_shop: true }),
  row("lens-marque-sans-oui", 3, "https://www.hermes.com/fr/fr/product/autre"),
  row("shop-palier-0", 4, "https://www.hermes.com/fr/fr/product/kelly-18-or", { origin: "shopping", brand_shop: true, title_tier: 0 }),
  row("shop-palier-1", 5, "https://www.hermes.com/fr/fr/product/autre-2", { origin: "shopping", brand_shop: true, title_tier: 1 }),
  row("shop-sans-palier", 6, "https://www.hermes.com/fr/fr/product/autre-3", { origin: "shopping", brand_shop: true }),
  row("mots", 7, "https://www.hermes.com/fr/fr/product/autre-4", { origin: "words", brand_shop: true, title_tier: 0 }),
  row("site-retire", 8, "https://ancien-site-marque.example/kelly", { brand_shop: true }),
];

describe("toProductSearch : le champ brandShop envoyé à l'app", () => {
  it("permis, interrupteur allumé : la ligne Lens notée, et la ligne « shopping » notée au palier 0 — rien d'autre", () => {
    const sent = toProductSearch(SEARCH, ROWS, new Map(), new Map(), false, { brandShopFirst: true });
    expect(sent.matches.filter((match) => match.brandShop === true).map((match) => match.id)).toEqual(["lens-marque", "shop-palier-0"]);
    // Refusés : palier 1 ou vide, « vos mots », site qui n'est plus dans la liste (plus de mention), ligne sans le oui.
    for (const id of ["shop-palier-1", "shop-sans-palier", "mots", "site-retire", "lens-marque-sans-oui", "lens-revendeur"]) {
      expect(sent.matches.find((match) => match.id === id)!.brandShop, id).toBeUndefined();
    }
  });

  it("refusé, interrupteur éteint (ou option absente) : jamais le champ, et la réponse est exactement celle d'avant", () => {
    const before = toProductSearch(SEARCH, ROWS, new Map(), new Map());
    const off = toProductSearch(SEARCH, ROWS, new Map(), new Map(), false, { brandShopFirst: false });
    expect(off).toEqual(before);
    expect(before.matches.some((match) => "brandShop" in match)).toBe(false);
  });

  it("l'ordre des sections envoyé ne change pas : seul le champ s'ajoute", () => {
    const off = toProductSearch(SEARCH, ROWS, new Map(), new Map());
    const on = toProductSearch(SEARCH, ROWS, new Map(), new Map(), false, { brandShopFirst: true });
    expect(on.matches.map((match) => match.id)).toEqual(off.matches.map((match) => match.id));
    expect(on.matches.map(({ brandShop: _ignored, ...rest }) => rest)).toEqual(off.matches);
  });

  it("brandShopOf : il faut la mention « official_shop » recalculée ET le oui", () => {
    expect(brandShopOf({ origin: "lens", brand_shop: true, title_tier: null }, "official_shop")).toBe(true);
    expect(brandShopOf({ origin: "lens", brand_shop: true, title_tier: null }, "known_shop")).toBe(false);
    expect(brandShopOf({ origin: "lens", brand_shop: null, title_tier: 0 }, "official_shop")).toBe(false);
    expect(brandShopOf({ origin: "shopping", brand_shop: true, title_tier: 0 }, "official_shop")).toBe(true);
    expect(brandShopOf({ origin: "shopping", brand_shop: true, title_tier: 1 }, "official_shop")).toBe(false);
    expect(brandShopOf({ origin: "words", brand_shop: true, title_tier: 0 }, "official_shop")).toBe(false);
  });
});

describe("ligne « Mesure complément » : la boutique de la marque manquait-elle ? (des nombres, jamais de contenu)", () => {
  const base: ComplementMeasure = {
    source: "ai",
    status: "shown",
    queryFromCache: false,
    shoppingFromCache: false,
    calls: 1,
    aiMs: null,
    shoppingMs: null,
    received: null,
    kept: null,
    keptWithPrice: null,
    tier0: null,
    tier1: null,
    googleLinks: null,
    inputTokens: null,
    outputTokens: null,
    aiErrorKind: null,
    noQueryReason: null,
    shoppingFailureKind: null,
  };
  it("permis : les deux compteurs quand ils sont connus ; absents sinon (ligne d'avant inchangée)", () => {
    expect(complementLogLine({ ...base, brandShopListed: true, brandPieces: 0 }, { lensFromCache: false, totalMs: 1 })).toMatchObject({ brandShopListed: true, brandPieces: 0 });
    const without = complementLogLine(base, { lensFromCache: false, totalMs: 1 });
    expect("brandShopListed" in without || "brandPieces" in without).toBe(false);
  });

  it("le lecteur des journaux du fondateur fait le bilan : présente / absente, seulement sur les lignes qui ont le compteur", () => {
    const message = (measure: ComplementMeasure) => JSON.stringify({ level: 30, ...complementLogLine(measure, { lensFromCache: false, totalMs: 2_000, deferred: true }), msg: COMPLEMENT_LOG_MESSAGE, brand: "Hermès" });
    const lines = [
      { ...base, brandShopListed: true, brandPieces: 0 },
      { ...base, brandShopListed: true, brandPieces: 2 },
      { ...base, brandShopListed: false },
      base,
    ].map((measure) => extraireComplement(message(measure))!);
    expect(resumerComplements(lines)).toContain("boutique de la marque (marque de la liste, modèle connu) : présente 1, absente 1");
    expect(resumerComplements([extraireComplement(message(base))!])).not.toContain("boutique de la marque");
    expect(JSON.stringify(lines) + lines.map(decrireComplement).join("")).not.toMatch(/herm/i);
  });
});

describe("l'interrupteur BRAND_SHOP_FIRST_ENABLED", () => {
  it("éteint par défaut ; seule la valeur exacte \"true\" l'allume", () => {
    expect(env.BRAND_SHOP_FIRST_ENABLED).toBe(false);
    expect(brandShopFirstEnabled()).toBe(false);
    const envSource = readFileSync(join(__dirname, "../src/env.ts"), "utf8");
    const start = envSource.indexOf("  BRAND_SHOP_FIRST_ENABLED: z");
    expect(start).toBeGreaterThan(0);
    expect(envSource.slice(start, start + 140)).toContain('.transform((value) => value === "true")');
  });

  it("hors de la liste des variables modifiables par les outils (render-guard) : le fondateur seul l'allume, à la main", async () => {
    const { assertEditableVariable } = await import("../scripts/lib/render-guard.js");
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "BRAND_SHOP_FIRST_ENABLED", value)).toThrow(/refusée/);
    }
  });

  it("aucun appel payant de plus : ni le complément ni la route n'appellent quoi que ce soit pour aller chercher la boutique", () => {
    const voieC = readFileSync(join(__dirname, "../src/lib/voieC.ts"), "utf8");
    const note = voieC.slice(voieC.indexOf("function noteBrandPieces"), voieC.indexOf("function keepingBrandPieces"));
    expect(note).not.toMatch(/ports\.|searchText|reserve|askQuery/);
    const route = readFileSync(join(__dirname, "../src/routes/searches.ts"), "utf8");
    const write = route.slice(route.indexOf("async function noteLensBrandPieces"), route.indexOf("/** Les boutiques ensuite d'une recherche, selon son état"));
    expect(write).toContain("if (!brandShopFirstEnabled()");
    expect(write).not.toMatch(/searchText|reserve|runComplement|askShoppingQuery/);
  });
});
