import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MatchFeedbackReason } from "@monapp/shared-types";
import { isListingPage, listingsLast } from "../src/lib/listingPage.js";
import { isMerchantPage } from "../src/lib/merchantImage.js";
import { NOTHING_OWNED, shownProposal } from "../src/lib/keptPieces.js";
import { brandShopOf, displayedSection, keptMatchRows, toProductSearch, trustOfferOf, type MatchRow, type SearchRow } from "../src/lib/searchRows.js";
import { filterVisualMatches } from "../src/services/visualSearch.js";
import { filterShoppingItems } from "../src/services/textSearch.js";
import type { ProviderVisualMatch } from "../src/services/searchProvider.js";

// Défaut signalé par le fondateur le 30 décembre 2026 (« parfois le lien
// qu'on a retenu ne renvoie pas vers la pièce directement ») : une page de
// liste reconnue à coup sûr ne passe plus pour la pièce. Aucun appel, aucune
// base ; pièces, vendeurs et numéros inventés, seule la FORME des adresses
// est celle des sites.

const LISTS = [
  "https://www.chrono24.com/exemplor/nuage--mod2.htm",
  "https://www.chrono24.ie/exemplor/index.htm",
  "https://www.chrono24.fr/exemplor/ref-128000.htm",
  "https://www.chrono24.com/search/index.htm?query=exemplor",
  "https://fr.vestiairecollective.com/search/?q=exemplor",
  "https://www.vestiairecollective.com/women-bags/handbags/exemplor/",
  "https://www.vinted.fr/catalog?search_text=exemplor",
  "https://www.vinted.com/catalog/1904-women-shoes",
  "https://www.ebay.fr/sch/i.html?_nkw=exemplor",
  "https://www.ebay.co.uk/b/Exemplor-Watches/31387/bn_1234567",
  "https://www.etsy.com/fr/market/exemplor",
  "https://www.etsy.com/search?q=exemplor",
  "https://www.etsy.com/c/jewelry/necklaces",
  "https://www.grailed.com/shop",
  "https://www.therealreal.com/products?keywords=exemplor",
  "https://boutique.example/search?q=veste",
  "https://boutique.example/fr/recherche/veste",
  "https://boutique.example/collections/vestes",
  "https://boutique.example/fr-fr/collections/vestes?page=2",
  "https://boutique.example/category/vestes/",
  "https://boutique.example/product-category/femme/vestes",
  // Essai du build 17 (1er janvier 2027) : en deuxième place de deux vraies recherches.
  "https://boutique.example/fr/les-nouveautes-page-47.html",
  "https://boutique.example/les-nouveautes-page-47.html?tri=prix",
  "https://boutique.example/robes/page/2",
  "https://boutique.example/fr/marques-femme/exemplor/chaussures-femme/bottines",
  "https://boutique.example/en/brands/exemplor/handbags",
  "https://boutique.example/designers-women/exemplor/shoes-women",
];

const PIECES = [
  // Les mêmes sites : la page d'une pièce, même vendue ou retirée.
  "https://www.chrono24.com/exemplor/nuage-36-bleu--id12345678.htm",
  "https://fr.vestiairecollective.com/women-bags/handbags/exemplor/sac-en-cuir-48217734.shtml",
  "https://www.vinted.fr/items/9439503568-veste-bleue",
  "https://www.ebay.fr/itm/267153498498",
  "https://www.ebay.com/itm/Veste-Bleue/267153498498",
  "https://www.etsy.com/fr/listing/1808282840/collier-argent",
  "https://www.grailed.com/listings/103661046-exemplor-veste",
  "https://www.therealreal.com/products/women/handbags/exemplor-sac-abc12",
  // Doute : rien ne change.
  "https://boutique.example/collections/vestes/products/veste-nuage",
  "https://marque.example/fr/collections/joaillerie/bracelets/nuage-b6035517.html",
  "https://marque.example/collections/bracelet-nuage-60355",
  "https://marque.example/collection/bracelet-nuage",
  "https://boutique.example/collections/vestes/bleues",
  "https://boutique.example/search/veste-nuage-128000.html",
  "https://boutique.example/femme/vestes",
  "https://boutique.example/marques/exemplor/bottine-nuage",
  "https://boutique.example/marques/exemplor",
  "https://boutique.example/marques-femme/exemplor/bottines/bottine-nuage-60355",
  "https://boutique.example/chaussures-femme/bottines",
  "https://boutique.example/products/carnet-page-47",
  "https://boutique.example/homepage-12/veste-nuage",
  "https://boutique.example/veste-nuage?page=81",
  "https://boutique.example/p/veste?q=nuage&sort=prix",
  "https://boutique.example/",
  "https://boutique.example/collections",
  "https://boutique.example/research/veste",
  "https://www.google.fr/search?ibp=oshop&q=veste&prds=productid:4455667788",
  "pas une adresse",
  "javascript:alert(1)",
];

describe("page de liste reconnue à coup sûr", () => {
  it("permis : recherche, modèle, marque, référence, catégorie", () => {
    for (const link of LISTS) expect(isListingPage(link), link).toBe(true);
  });

  it("refusé : la page d'une pièce, et tout ce qui laisse un doute", () => {
    for (const link of PIECES) expect(isListingPage(link), link).toBe(false);
    for (const link of [null, undefined, ""]) expect(isListingPage(link)).toBe(false);
  });

  it("refusé : aucun des liens des vraies réponses enregistrées de Google (tests/fixtures/serpapi) n'est pris pour une liste", () => {
    const dir = join(__dirname, "fixtures/serpapi");
    const links = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => [...readFileSync(join(dir, name), "utf8").matchAll(/"(?:link|product_link)":\s*"(https?:[^"]+)"/g)].map((found) => found[1]!));
    expect(links.length).toBeGreaterThan(200);
    expect(links.filter((link) => isListingPage(link))).toEqual([]);
  });

  it("jamais lue par notre robot : ses photos et ses prix sont ceux d'autres pièces", () => {
    expect(isMerchantPage(LISTS[2]!)).toBe(false);
    expect(isMerchantPage(PIECES[0]!)).toBe(true);
  });
});

describe("listingsLast : après les vraies pages, sans rien retirer", () => {
  it("l'ordre reçu est gardé de chaque côté ; sans page de liste, la même liste", () => {
    const [list, second] = LISTS as [string, string];
    const [a, b] = PIECES as [string, string];
    expect(listingsLast([list, a, second, b], (link) => link)).toEqual([a, b, list, second]);
    expect(listingsLast([b, a], (link) => link)).toEqual([b, a]);
    expect(listingsLast([list, second], (link) => link)).toEqual([list, second]);
  });
});

const LIST_LINK = "https://www.chrono24.com/exemplor/ref-128000.htm";

describe("à la recherche : la place de Google gardée, jamais de prix", () => {
  const match = (position: number, link: string, price?: number): ProviderVisualMatch => ({
    position,
    title: `Montre ${position}`,
    link,
    source: "Boutique",
    thumbnail: `https://images.example/${position}.jpg`,
    ...(price === undefined ? {} : { price: { extracted_value: price, currency: "€" } }),
  });

  it("recherche visuelle : l'ordre donné à l'IA des boutiques ne change pas, le prix de la liste n'est pas gardé", () => {
    const { matches } = filterVisualMatches({ matches: [match(1, LIST_LINK, 9000), match(2, "https://boutique.example/p/1", 12000)], received: 2 }, "fr");
    expect(matches.map((m) => [m.merchantUrl, m.priceValue, m.currency])).toEqual([
      [LIST_LINK, null, null],
      ["https://boutique.example/p/1", 12000, "€"],
    ]);
  });

  it("refusé : une page de liste ajoutée au-delà des 30 premières pour son prix ; une vraie page l'est toujours", () => {
    const first = Array.from({ length: 30 }, (_, index) => match(index + 1, `https://boutique.example/p/${index + 1}`));
    const { matches } = filterVisualMatches({ matches: [...first, match(31, LIST_LINK, 9000), match(32, "https://boutique.example/p/32", 12000)], received: 32 }, "fr");
    expect(matches).toHaveLength(31);
    expect(matches.some((m) => m.merchantUrl === LIST_LINK)).toBe(false);
    expect(matches.some((m) => m.merchantUrl === "https://boutique.example/p/32")).toBe(true);
  });

  it("Google Shopping : pas de prix pour une page de liste, celui des autres inchangé", () => {
    const item = (link: string) => ({ title: "Montre", link, source: "Boutique", price: "9 000,00 €", extracted_price: 9000, thumbnail: "https://images.example/x.jpg" });
    const { matches } = filterShoppingItems({ items: [item(LIST_LINK), { ...item("https://boutique.example/p/1"), title: "Montre bleue" }], received: 2 } as Parameters<typeof filterShoppingItems>[0], "fr");
    expect(matches.map((m) => [m.merchantUrl, m.priceValue])).toEqual([
      [LIST_LINK, null],
      ["https://boutique.example/p/1", 9000],
    ]);
  });
});

function row(rank: number, merchantUrl: string, price: number | null, extra: Partial<MatchRow> = {}): MatchRow {
  return {
    id: `m${rank}`,
    search_id: "recherche",
    rank,
    product_name: `Montre ${rank}`,
    brand: null,
    image_url: `https://images.example/${rank}.jpg`,
    image_hd_url: null,
    price_min: price,
    price_max: price,
    currency: price === null ? null : "€",
    merchant_name: "Boutique",
    merchant_url: merchantUrl,
    ...extra,
  };
}

const SEARCH: SearchRow = {
  id: "recherche",
  user_id: "membre",
  source_url: null,
  source_platform: "camera",
  method: "image",
  screenshot_url: null,
  status: "completed",
  error_message: null,
  query: null,
  created_at: "2026-12-30T10:00:00+00:00",
  refused_before_call: 0,
  failure_kind: null,
  provider: null,
  run_started_at: null,
} as unknown as SearchRow;

const shown = (rows: MatchRow[], options = {}) => toProductSearch(SEARCH, rows, new Map(), new Map<string, MatchFeedbackReason>(), false, options).matches;

describe("à l'affichage (lancement, relecture, recherches d'avant)", () => {
  // Une recherche d'avant cette règle : la liste a gardé son prix, très bas, et la première place.
  const old = [row(1, LIST_LINK, 90), row(2, "https://boutique-a.example/p/1", 12000), row(3, "https://boutique-b.example/p/2", 12500), row(4, "https://boutique-c.example/p/3", null)];

  it("après toutes les vraies pages, sans prix, et le dit (`listing`) ; les vraies pages gardent leur ordre, leur rang et leur prix", () => {
    const matches = shown(old);
    expect(matches.map((m) => m.id)).toEqual(["m2", "m3", "m4", "m1"]);
    expect(matches.map((m) => m.priceMin)).toEqual([12000, 12500, null, null]);
    expect(matches[3]).toMatchObject({ rank: 1, priceMin: null, priceMax: null, currency: null, listing: true });
    expect(matches[3]).not.toHaveProperty("alertTrackable");
    expect(matches[3]).not.toHaveProperty("offerMark");
    for (const match of matches.slice(0, 3)) expect(match).not.toHaveProperty("listing");
  });

  it("jamais prix de référence : le prix d'une liste ne fait pas dire « prix inhabituellement bas » à une vraie page", () => {
    // Deux vraies pages vers 100, trois listes à 5 000 : comptées, elles feraient des vraies pages des « prix inhabituellement bas ».
    const lists = [LIST_LINK, "https://www.chrono24.com/exemplor/index.htm", "https://www.chrono24.com/exemplor/nuage--mod2.htm"];
    const rows = [row(1, "https://boutique-a.example/p/1", 100), ...lists.map((url, index) => row(index + 2, url, 5000)), row(5, "https://boutique-e.example/p/5", 110)];
    const real = rows.map((r) => ({ ...r, merchant_url: r.merchant_url.replace("www.chrono24.com", "boutique-f.example").replace(".htm", "-12345.htm") }));
    expect(shown(real).filter((m) => m.offerMark === "unusual_price").map((m) => m.id)).toEqual(["m1", "m5"]);
    expect(trustOfferOf(rows[1]!)).toEqual({ merchantUrl: LIST_LINK, priceValue: null, currency: null });
    expect(shown(rows).filter((m) => m.offerMark === "unusual_price")).toEqual([]);
    expect(keptMatchRows(rows)).toHaveLength(5);
  });

  it("« Cette pièce dans d'autres boutiques » : en fin de section, derrière une offre signalée, et `demoted`", () => {
    const shopping = (rank: number, url: string, price: number | null) => row(rank, url, price, { origin: "shopping" });
    const matches = shown([shopping(1, LIST_LINK, 9000), shopping(2, "https://boutique-a.example/p/1", 12000), shopping(3, "https://boutique-b.example/p/2", 12500)]);
    expect(matches.map((m) => m.id)).toEqual(["m2", "m3", "m1"]);
    expect(matches[2]).toMatchObject({ demoted: true, listing: true });
    expect(matches[0]).not.toHaveProperty("demoted");
  });

  it("jamais « Chez la marque » ; la case de l'historique montre une vraie page, sauf si la personne a gardé l'autre", () => {
    expect(brandShopOf({ origin: "lens", brand_shop: true, title_tier: 0, merchant_url: "https://marque.example/collections/vestes" }, "official_shop")).toBe(false);
    expect(brandShopOf({ origin: "lens", brand_shop: true, title_tier: 0, merchant_url: "https://marque.example/p/1" }, "official_shop")).toBe(true);
    expect(shownProposal(old, NOTHING_OWNED)?.id).toBe("m2");
    expect(shownProposal(old, { ...NOTHING_OWNED, kept: new Set(["m1"]) })?.id).toBe("m1");
    expect(shownProposal([old[0]!], NOTHING_OWNED)?.id).toBe("m1");
  });

  it("sans page de liste, rien ne change : même ordre, mêmes champs", () => {
    const rows = [row(1, "https://boutique-a.example/p/1", null), row(2, "https://boutique-b.example/p/2", 12500)];
    expect(displayedSection("lens", rows, []).map(({ row: r }) => r.id)).toEqual(["m1", "m2"]);
    expect(shown(rows).map((m) => [m.id, m.priceMin, "listing" in m])).toEqual([
      ["m1", null, false],
      ["m2", 12500, false],
    ]);
  });
});
