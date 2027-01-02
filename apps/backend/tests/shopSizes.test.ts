import { describe, expect, it } from "vitest";
import { extractShopPage } from "../src/lib/shopPage.js";
import { SHOP_SIZES_MAX, isSizeName, mergeSizes, readShopifySizes, sizeLabel } from "../src/lib/shopSizes.js";

// Tailles disponibles d'une pièce (demande du fondateur, 27 décembre 2026) : lues là où le serveur lit déjà les photos.
// Rien au moindre doute : même couleur seulement, et jamais une liste sans aucune disponibilité connue.

const PAGE = "https://www.robes-exemple.com/robes/lin";
const variant = (size: unknown, stock: string | null, more: Record<string, unknown> = {}) => ({
  "@type": "Product",
  ...(size === undefined ? {} : { size }),
  ...more,
  offers: { "@type": "Offer", price: "129.00", priceCurrency: "EUR", ...(stock ? { availability: `https://schema.org/${stock}` } : {}) },
});
const page = (variants: unknown[], address = PAGE, group: Record<string, unknown> = {}) =>
  extractShopPage(`<html><head><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "ProductGroup", name: "Robe en lin", url: PAGE, hasVariant: variants, ...group })}</script></head></html>`, address);

describe("tailles lues dans les variantes d'une page (JSON-LD)", () => {
  it("permis : une seule couleur, chaque taille avec sa disponibilité, dans l'ordre de la boutique", () => {
    expect(page([variant("36", "InStock"), variant(38, "OutOfStock"), variant({ "@type": "SizeSpecification", name: "40" }, "LimitedAvailability"), variant("42", "PreOrder")]).sizes).toEqual([
      { label: "36", inStock: true },
      { label: "38", inStock: false },
      { label: "40", inStock: true },
      { label: "42", inStock: null },
    ]);
  });

  it("permis : la taille dite par une propriété nommée ; la même taille lue deux fois est en stock dès qu'une l'est", () => {
    const named = (value: string) => ({ additionalProperty: [{ "@type": "PropertyValue", name: "Matière", value: "Lin" }, { "@type": "PropertyValue", name: "Taille", value }] });
    expect(page([variant(undefined, "OutOfStock", named("S")), variant(undefined, "InStock", named("S")), variant(undefined, "InStock", named("M"))]).sizes).toEqual([
      { label: "S", inStock: true },
      { label: "M", inStock: true },
    ]);
  });

  it("plusieurs couleurs : seulement les tailles de celle que l'adresse désigne ; aucune désignée : rien", () => {
    const at = (id: string) => `${PAGE}?variant=${id}`;
    const variants = [
      variant("S", "InStock", { color: "Noir", url: at("1") }),
      variant("M", "OutOfStock", { color: "Noir", url: at("2") }),
      variant("S", "OutOfStock", { color: "Sable", url: at("3") }),
      variant("L", "InStock", { color: "Sable", url: at("4") }),
    ];
    expect(page(variants, at("3")).sizes).toEqual([{ label: "S", inStock: false }, { label: "L", inStock: true }]);
    expect(page(variants).sizes).toBeNull();
  });

  it("refusé : aucune disponibilité dite, aucune taille, un produit simple, plusieurs tailles sur une variante, des tailles douteuses", () => {
    expect(page([variant("S", null), variant("M", "PreOrder")]).sizes).toBeNull();
    expect(page([variant(undefined, "InStock")]).sizes).toBeNull();
    expect(page([variant(["S", "M"], "InStock")]).sizes).toBeNull();
    expect(page([variant("<b>S</b>", "InStock"), variant("Une taille beaucoup trop longue pour en être une", "InStock")]).sizes).toBeNull();
    expect(extractShopPage(`<script type="application/ld+json">{"@type":"Product","name":"Sac","size":"M","offers":{"price":"10","priceCurrency":"EUR","availability":"InStock"}}</script>`, PAGE).sizes).toBeNull();
    expect(page(Array.from({ length: SHOP_SIZES_MAX + 1 }, (_, i) => variant(String(i + 1), "InStock"))).sizes).toBeNull();
  });
});

describe("tailles du fichier public d'un produit Shopify", () => {
  const file = (options: unknown[], variants: unknown[][]) =>
    JSON.stringify({ options, variants: variants.map(([id, option1, option2, available]) => ({ id, option1, option2, option3: null, available })) });
  const coloured = file([{ name: "Couleur", position: 1 }, { name: "Taille", position: 2 }], [
    [11, "Noir", "S", true],
    [12, "Noir", "M", false],
    [13, "Sable", "S", false],
    [14, "Sable", "M", true],
  ]);

  it("permis : une seule couleur ; options en objets ou en simple texte ; la variante de l'adresse choisit la couleur", () => {
    const expected = [{ label: "S", inStock: true }, { label: "M", inStock: false }];
    expect(readShopifySizes(file([{ name: "Size" }], [[1, "S", null, true], [2, "M", null, false]]), null)).toEqual(expected);
    expect(readShopifySizes(file(["Size"], [[1, "S", null, true], [2, "M", null, false]]), null)).toEqual(expected);
    expect(readShopifySizes(coloured, "12")).toEqual(expected);
    expect(readShopifySizes(coloured, "13")).toEqual([{ label: "S", inStock: false }, { label: "M", inStock: true }]);
  });

  it("refusé : plusieurs couleurs sans variante (ou une variante inconnue), option qui n'est pas la taille, « Default Title », fichier illisible", () => {
    expect(readShopifySizes(coloured, null)).toBeNull();
    expect(readShopifySizes(coloured, "999")).toBeNull();
    expect(readShopifySizes(file([{ name: "Longueur" }], [[1, "Court", null, true]]), null)).toBeNull();
    expect(readShopifySizes(file([{ name: "Title" }], [[1, "Default Title", null, true]]), null)).toBeNull();
    for (const text of ["{oups", "[]", "null", '{"options":[]}', '{"options":[null],"variants":[null]}', '{"options":["Size"],"variants":"S"}']) expect(readShopifySizes(text, null)).toBeNull();
  });
});

describe("noms et écriture des tailles", () => {
  it("les noms d'option qui disent « taille », dans plusieurs langues ; jamais une autre option", () => {
    for (const name of ["Size", "Taille", "EU Size", "Shoe size (EU)", "Pointure", "Größe", "Talla", "Taglia"]) expect(isSizeName(name)).toBe(true);
    for (const name of ["Couleur", "Longueur", "Taille de la montre en or", "Bracelet size and colour", "", null, 3]) expect(isSizeName(name)).toBe(false);
  });

  it("les tailles courantes passent ; le reste non", () => {
    for (const label of ["XS", "38", "38 1/3", "38½", "W32 L34", "S/M", "Taille unique", "2XL", "EU 42.5"]) expect(sizeLabel(label)).toBe(label);
    expect(sizeLabel("  M \n")).toBe("M");
    for (const label of ["", "   ", "Default Title", "<script>", "https://exemple.fr/x", "{{size}}", null, undefined, {}, Number.NaN]) expect(sizeLabel(label)).toBeNull();
  });

  it("mergeSizes : jamais « épuisée » si la même taille est en vente ailleurs dans la liste", () => {
    expect(mergeSizes([{ label: "m", inStock: true }, { label: "M", inStock: false }, { label: "L", inStock: null }])).toEqual([{ label: "m", inStock: true }, { label: "L", inStock: null }]);
    expect(mergeSizes([])).toBeNull();
  });
});
