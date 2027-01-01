import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Retours du build 5 (demandes 8, 10 et 11 : « je n'ai qu'une seule photo
// pour la pièce », « des sites dits sans prix alors que je vois un prix ») :
// la lecture PURE d'une page de boutique (lib/shopPage.ts). Pages d'exemple
// écrites à la main sur les formes réelles (tests/fixtures/pages-boutiques/) :
// ce bac à sable ne peut joindre aucune boutique.
import {
  availabilityOf,
  extractShopPage,
  mergePhotos,
  parseShopPrice,
  photoKey,
  readShopifyProductJson,
  redirectedToOtherPage,
  samePage,
  shopifyProductJsonUrl,
  shopifySized,
} from "../src/lib/shopPage.js";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures/pages-boutiques", name), "utf8");
const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe("pages d'exemple : le produit, ses photos, son prix", () => {
  it("JSON-LD Product : photos du produit d'abord (og:image en double retirée, même photo en une autre taille), prix et stock", () => {
    const page = extractShopPage(fixture("jsonld-produit.html"), "https://www.maison-exemple.fr/femme/vestes/margaux");
    expect(page.products).toBe(1);
    expect(page.chosen).toBe(true);
    expect(page.photos).toEqual([
      "https://www.maison-exemple.fr/media/catalog/margaux-1.jpg",
      "https://www.maison-exemple.fr/media/catalog/margaux-2.jpg",
      "https://www.maison-exemple.fr/media/catalog/margaux-3.jpg",
    ]);
    expect(page.mainCandidates[0]).toBe("https://www.maison-exemple.fr/media/catalog/margaux-1.jpg");
    expect(page.offer).toEqual({ price: 289, currency: "EUR", from: false, inStock: true });
    expect(page).toMatchObject({ price: "ok", stock: "in", source: "jsonld", platform: null, shopifyHandle: null });
  });

  it("@graph + mainEntity + type en adresse complète + image par renvoi @id ; prix barré (ListPrice) jamais pris ; produit voisin (isRelatedTo) jamais lu", () => {
    const page = extractShopPage(fixture("graph-mainentity.html"), "https://boutique-graph.example/sac-cabas");
    expect(page.products).toBe(1);
    expect(page.photos).toEqual(["https://boutique-graph.example/img/sac-1.jpg", "https://boutique-graph.example/img/sac-2.jpg", "https://boutique-graph.example/img/sac-social.jpg"]);
    expect(page.photos).not.toContain("https://boutique-graph.example/img/portefeuille.jpg");
    expect(page.offer).toEqual({ price: 349, currency: "EUR", from: false, inStock: false });
    expect(page.stock).toBe("out");
  });

  it("ProductGroup + hasVariant : sans variante désignée, toutes les offres (129 et 149 → « à partir de » 129), photos du groupe ou de la première variante", () => {
    const page = extractShopPage(fixture("productgroup-variantes.html"), "https://www.robes-exemple.com/products/robe-lin");
    expect(page.products).toBe(1);
    expect(page.offer).toEqual({ price: 129, currency: "EUR", from: true, inStock: true });
    expect(page.photos[0]).toBe("https://www.robes-exemple.com/cdn/shop/files/robe-noire.jpg?v=1700000000&width=1920");
    // L'og:image est la même photo en une autre largeur : un seul exemplaire.
    expect(page.photos).toHaveLength(1);
    expect(page.platform).toBe("shopify");
    expect(page.shopifyHandle).toBe("robe-lin");
  });

  it("ProductGroup : la variante désignée par l'adresse de la page (variant=222) donne SON prix, SON stock et sa photo en premier", () => {
    const page = extractShopPage(fixture("productgroup-variantes.html"), "https://www.robes-exemple.com/products/robe-lin?variant=222");
    expect(page.offer).toEqual({ price: 149, currency: "EUR", from: false, inStock: false });
    expect(page.photos[0]).toBe("https://www.robes-exemple.com/cdn/shop/files/robe-sable.jpg?v=1700000001&width=1920");
  });

  it("AggregateOffer 89–129 → 89 « à partir de »", () => {
    const page = extractShopPage(fixture("aggregateoffer.html"), "https://chaussures.example/p/paolo");
    expect(page.offer).toEqual({ price: 89, currency: "EUR", from: true, inStock: true });
  });

  it("plusieurs produits : celui de l'adresse de la page ; aucun ne correspond → ni prix, ni stock, photos og:image seulement", () => {
    const html = fixture("plusieurs-produits.html");
    const pull = extractShopPage(html, "https://multi.example/p/pull-marin/");
    expect(pull).toMatchObject({ products: 2, chosen: true, offer: { price: 95, currency: "EUR", from: false, inStock: true } });
    expect(pull.photos).toEqual(["https://www.multi.example/img/pull-1.jpg", "https://www.multi.example/img/pull-2.jpg", "https://www.multi.example/img/pull-og.jpg"]);
    const other = extractShopPage(html, "https://www.multi.example/p/echarpe");
    expect(other).toMatchObject({ products: 2, chosen: false, offer: null, price: "none" });
    expect(other.photos).toEqual(["https://www.multi.example/img/pull-og.jpg"]);
  });

  it("balises product:price sur une page « produit » : prix (« 1 070,00 » → 1070) et stock ; photos og:image", () => {
    const page = extractShopPage(fixture("meta-produit.html"), "https://createur.example/ceinture");
    expect(page.offer).toEqual({ price: 1070, currency: "EUR", from: false, inStock: true });
    expect(page.source).toBe("meta");
    expect(page.photos).toEqual(["https://createur.example/uploads/ceinture-1.jpg", "https://createur.example/uploads/ceinture-2.jpg"]);
  });

  it("microdonnées : un seul itemtype Product, un prix, une devise → prix et stock", () => {
    const page = extractShopPage(fixture("microdonnees.html"), "https://atelier.example/chemise-oxford");
    expect(page.offer).toEqual({ price: 79.9, currency: "EUR", from: false, inStock: true });
    expect(page.source).toBe("microdata");
  });

  it("page Shopify : reconnue, nom du produit relevé, offres au même prix → ce prix, une offre en stock → en stock ; og:image en http refusée", () => {
    const page = extractShopPage(fixture("shopify-produit.html"), "https://atelier-shopify.example/products/blouson-cuir");
    expect(page).toMatchObject({ platform: "shopify", shopifyHandle: "blouson-cuir", source: "jsonld" });
    expect(page.offer).toEqual({ price: 450, currency: "EUR", from: false, inStock: true });
    expect(page.photos).toEqual(["https://atelier-shopify.example/cdn/shop/products/blouson-1.jpg?v=1690000000&width=1920"]);
    expect(page.photos.some((photo) => photo.startsWith("http:"))).toBe(false);
  });

  it("page Shopify : l'offre désignée par l'adresse de la page (variant=4002) donne son stock", () => {
    const page = extractShopPage(fixture("shopify-produit.html"), "https://atelier-shopify.example/products/blouson-cuir?variant=4002");
    expect(page.offer).toEqual({ price: 450, currency: "EUR", from: false, inStock: false });
  });

  it("fichier public Shopify : ses images (en https), jamais son prix ; même hôte que la page", () => {
    expect(readShopifyProductJson(fixture("shopify-produit.js.json"))).toEqual([
      "https://atelier-shopify.example/cdn/shop/products/blouson-1.jpg?v=1690000000",
      "https://atelier-shopify.example/cdn/shop/products/blouson-2.jpg?v=1690000001",
      "https://atelier-shopify.example/cdn/shop/products/blouson-3.jpg?v=1690000002",
      "https://atelier-shopify.example/cdn/shop/products/blouson-1.jpg?v=1690000000",
    ]);
    expect(readShopifyProductJson("{oups")).toEqual([]);
    expect(readShopifyProductJson('{"price":45000}')).toEqual([]);
    expect(shopifyProductJsonUrl("https://atelier-shopify.example/fr/products/blouson-cuir?variant=1", "blouson-cuir")).toBe("https://atelier-shopify.example/products/blouson-cuir.js");
  });
});

// Essai du build 17 (31 décembre 2026) : une boutique Shopify sans JSON-LD de produit ni balise de prix restait sans prix.
describe("Shopify : le prix que la plateforme écrit dans chaque page de produit", () => {
  const PAGE = "https://ceintures.example/products/ceinture-tressee";
  const variant = (id: string, amount: unknown, currencyCode: unknown = "EUR", url = "\\/fr\\/products\\/ceinture-tressee?_pos=1") =>
    `{"price":{"amount":${JSON.stringify(amount)},"currencyCode":${JSON.stringify(currencyCode)}},"product":{"title":"Ceinture [tressée] \\"large\\"","id":"9","url":"${url}"},"id":"${id}","sku":"C]1"}`;
  const shop = (variants: string, head = "") => `<html><head>${head}<script>Shopify.shop = "x.example"; var x = 1;</script></head><body><script>webPixels({initData: {"cart":null,"productVariants":[${variants}],"purchasingCompany":null}},"fin]")</script></body></html>`;

  it("un seul prix, ou le plus bas avec « à partir de » ; la variante de l'adresse a le sien", () => {
    expect(extractShopPage(shop(variant("1", 169) + "," + variant("2", "169.0")), PAGE)).toMatchObject({ offer: { price: 169, currency: "EUR", from: false, inStock: null }, price: "ok", source: "shopify" });
    const two = shop(variant("1", 189) + "," + variant("2", 169));
    expect(extractShopPage(two, PAGE).offer).toMatchObject({ price: 169, from: true });
    expect(extractShopPage(two, `${PAGE}?variant=1`).offer).toMatchObject({ price: 189, from: false });
    expect(extractShopPage(two, `${PAGE}?variant=99`).offer).toMatchObject({ price: 169, from: true });
  });

  it("jamais le prix d'une autre pièce, ni sans devise, ni d'une liste illisible ou jamais refermée", () => {
    const none = (html: string, url = PAGE) => expect(extractShopPage(html, url)).toMatchObject({ offer: null });
    none(shop(variant("1", 169, "EUR", "\\/products\\/autre-ceinture")));
    none(shop(variant("1", 169, null)));
    none(shop(variant("1", 169) + "," + variant("2", 169, "USD")));
    none(shop(variant("1", 169) + ",{oups}"));
    none(shop(variant("1", 169)).replace(/\],"purchasingCompany.*$/s, ""));
    none(shop(variant("1", 169)), "https://ceintures.example/collections/ceintures");
  });

  it("les balises de la page passent d'abord, et leur disponibilité reste dite", () => {
    const meta = `<meta property="og:type" content="product"><meta property="og:price:amount" content="150"><meta property="og:price:currency" content="EUR">`;
    expect(extractShopPage(shop(variant("1", 169), meta), PAGE)).toMatchObject({ offer: { price: 150 }, source: "meta" });
    const stock = `<meta property="og:type" content="product"><meta property="og:availability" content="out of stock">`;
    expect(extractShopPage(shop(variant("1", 169), stock), PAGE)).toMatchObject({ offer: { price: 169, inStock: false }, stock: "out", source: "shopify" });
  });
});

describe("le prix : devise obligatoire, jamais au moindre doute", () => {
  const product = (offers: unknown) => ld({ "@type": "Product", name: "x", image: "https://b.example/x.jpg", offers });
  const priceOf = (offers: unknown) => extractShopPage(product(offers), "https://b.example/x");

  it("permis : Offer simple ; variantes au même prix → ce prix, sans « à partir de »", () => {
    expect(priceOf({ "@type": "Offer", price: "12,50", priceCurrency: "eur" }).offer).toMatchObject({ price: 12.5, currency: "EUR", from: false });
    expect(priceOf([{ "@type": "Offer", price: 40, priceCurrency: "GBP" }, { "@type": "Offer", price: "40.00", priceCurrency: "GBP" }]).offer).toMatchObject({ price: 40, from: false });
  });

  it("refusé : devises mêlées, sans devise, nombre ambigu", () => {
    expect(priceOf([{ "@type": "Offer", price: 40, priceCurrency: "EUR" }, { "@type": "Offer", price: 45, priceCurrency: "USD" }])).toMatchObject({ offer: null, price: "ambiguous" });
    expect(priceOf({ "@type": "Offer", price: 40 })).toMatchObject({ offer: null, price: "none" });
    expect(priceOf({ "@type": "Offer", price: "1.234", priceCurrency: "EUR" })).toMatchObject({ offer: null, price: "ambiguous" });
    expect(priceOf({ "@type": "Offer", price: "€ 40", priceCurrency: "EUR" })).toMatchObject({ offer: null, price: "ambiguous" });
    expect(priceOf({ "@type": "Offer", price: "-5", priceCurrency: "EUR" })).toMatchObject({ offer: null, price: "ambiguous" });
  });

  it("refusé : seulement un prix de catalogue (StrikethroughPrice) → aucun prix", () => {
    expect(priceOf({ "@type": "Offer", priceSpecification: { "@type": "UnitPriceSpecification", priceType: "https://schema.org/StrikethroughPrice", price: 99, priceCurrency: "EUR" } }).offer).toBeNull();
  });

  it("stock : précommande → inconnu ; toutes épuisées → épuisée ; une en stock → en stock", () => {
    expect(priceOf({ "@type": "Offer", price: 10, priceCurrency: "EUR", availability: "https://schema.org/PreOrder" }).offer?.inStock).toBeNull();
    expect(
      priceOf([
        { "@type": "Offer", price: 10, priceCurrency: "EUR", availability: "OutOfStock" },
        { "@type": "Offer", price: 10, priceCurrency: "EUR", availability: "https://schema.org/SoldOut" },
      ]).offer?.inStock
    ).toBe(false);
    expect(
      priceOf([
        { "@type": "Offer", price: 10, priceCurrency: "EUR", availability: "OutOfStock" },
        { "@type": "Offer", price: 10, priceCurrency: "EUR", availability: "InStock" },
      ]).offer?.inStock
    ).toBe(true);
  });

  it.each([
    ["12", 12],
    ["12.5", 12.5],
    ["12,50", 12.5],
    ["1 234,50", 1234.5],
    ["1 234,50", 1234.5],
    ["1,234.50", 1234.5],
    ["1.234,50", 1234.5],
    [89, 89],
  ])("permis : « %s » → %s", (raw, value) => {
    expect(parseShopPrice(raw)).toBe(value);
  });

  it.each([["1.234"], ["1,234"], ["12.345"], ["abc"], ["-3"], ["1e3"], [2_000_000]])("refusé : « %s » → ambigu", (raw) => {
    expect(parseShopPrice(raw)).toBe("ambiguous");
  });

  it("zéro ou vide : aucun prix (pas un doute)", () => {
    expect(parseShopPrice("0")).toBeNull();
    expect(parseShopPrice("")).toBeNull();
    expect(parseShopPrice(undefined)).toBeNull();
  });
});

describe("balises et microdonnées : seulement sans doute possible", () => {
  it("refusé : product:price sans page « produit » ni produit unique", () => {
    const html = `<meta property="product:price:amount" content="40"><meta property="product:price:currency" content="EUR">`;
    expect(extractShopPage(html, "https://b.example/x").offer).toBeNull();
    expect(extractShopPage(`<meta property="og:type" content="product">${html}`, "https://b.example/x").offer).toMatchObject({ price: 40, currency: "EUR" });
  });

  it("refusé : deux valeurs différentes de product:price:amount", () => {
    const html = `<meta property="og:type" content="product"><meta property="product:price:amount" content="40"><meta property="product:price:amount" content="55"><meta property="product:price:currency" content="EUR">`;
    expect(extractShopPage(html, "https://b.example/x")).toMatchObject({ offer: null, price: "ambiguous" });
  });

  it("product:sale_price présent : le prix soldé seulement, jamais le prix habituel (barré) ; doute → aucun prix", () => {
    const base = `<meta property="og:type" content="product"><meta property="product:price:amount" content="200"><meta property="product:price:currency" content="EUR">`;
    expect(extractShopPage(base, "https://b.example/x").offer).toMatchObject({ price: 200, currency: "EUR" });
    const sale = `${base}<meta property="product:sale_price:amount" content="120"><meta property="product:sale_price:currency" content="EUR">`;
    expect(extractShopPage(sale, "https://b.example/x")).toMatchObject({ offer: { price: 120, currency: "EUR", from: false }, source: "meta" });
    const saleSansDevise = `${base}<meta property="product:sale_price:amount" content="120">`;
    expect(extractShopPage(saleSansDevise, "https://b.example/x").offer).toMatchObject({ price: 120, currency: "EUR" });
    const deuxSoldes = `${sale}<meta property="product:sale_price:amount" content="99">`;
    expect(extractShopPage(deuxSoldes, "https://b.example/x")).toMatchObject({ offer: null, price: "ambiguous" });
  });

  it("refusé : deux itemtype Product dans la page (microdonnées)", () => {
    const one = `<div itemscope itemtype="https://schema.org/Product"><span itemprop="price" content="20">20</span><meta itemprop="priceCurrency" content="EUR"></div>`;
    expect(extractShopPage(one, "https://b.example/x").offer).toMatchObject({ price: 20 });
    expect(extractShopPage(one + one.replace('"20"', '"30"'), "https://b.example/x").offer).toBeNull();
  });

  // 30 décembre 2026 (vérification des prix la nuit) : des boutiques n'écrivent que l'offre, sans itemtype Product.
  it("une seule offre dans la page, sans itemtype Product : lue ; deux offres, une offre groupée ou une liste : rien", () => {
    const offer = `<div itemprop="offers" itemscope itemtype="http://schema.org/Offer"><meta itemprop="priceCurrency" content="EUR" /><meta itemprop="price" content="116" /><meta itemprop="availability" content="in_stock" /></div>`;
    expect(extractShopPage(offer, "https://b.example/x")).toMatchObject({ offer: { price: 116, currency: "EUR", from: false, inStock: true }, source: "microdata", chosen: false });
    for (const html of [offer + offer, offer.replace("/Offer", "/AggregateOffer"), `<ul itemscope itemtype="https://schema.org/ItemList">${offer}</ul>`, offer.replace(/ itemscope itemtype="[^"]*"/, "")]) expect(extractShopPage(html, "https://b.example/x").offer, html).toBeNull();
  });
});

describe("le bon produit et les formats", () => {
  it("refusé : un produit seulement sous itemListElement (liste de produits voisins) n'est jamais lu", () => {
    const html = ld({ "@type": "ItemList", itemListElement: [{ "@type": "ListItem", item: { "@type": "Product", image: "https://b.example/voisin.jpg", offers: { price: 5, priceCurrency: "EUR" } } }] });
    expect(extractShopPage(html, "https://b.example/x")).toMatchObject({ products: 0, photos: [], offer: null });
  });

  it("deux blocs pour le même produit (même @id) n'en font qu'un", () => {
    const node = { "@type": "Product", "@id": "https://b.example/x#p", image: "https://b.example/x.jpg", offers: { price: 5, priceCurrency: "EUR" } };
    expect(extractShopPage(ld(node) + ld(node), "https://b.example/autre")).toMatchObject({ products: 1, chosen: true, offer: { price: 5 } });
  });

  it("deux produits sans adresse → aucun retenu", () => {
    const html = ld([{ "@type": "Product", image: "https://b.example/a.jpg" }, { "@type": "Product", image: "https://b.example/b.jpg" }]);
    expect(extractShopPage(html, "https://b.example/x")).toMatchObject({ products: 2, chosen: false, photos: [] });
  });

  it("bloc coupé ou JSON invalide : ignoré sans bloquer, le bloc suivant est lu", () => {
    const html = `<script type="application/ld+json">{"@type":"Product",</script>${ld({ "@type": "Product", image: "https://b.example/ok.jpg" })}`;
    expect(extractShopPage(html, "https://b.example/x").photos).toEqual(["https://b.example/ok.jpg"]);
  });

  it("retour à la ligne ou tabulation bruts dans une chaîne JSON-LD : le produit est lu quand même ; JSON vraiment cassé : toujours ignoré", () => {
    const html = `<script type="application/ld+json">{"@type":"Product","description":"Ligne 1\nLigne\t2","image":"https://b.example/p.jpg","offers":{"price":"59","priceCurrency":"EUR"}}</script>`;
    expect(html).toContain("\n");
    expect(extractShopPage(html, "https://b.example/x")).toMatchObject({ products: 1, photos: ["https://b.example/p.jpg"], offer: { price: 59, currency: "EUR" } });
    const casse = `<script type="application/ld+json">{"@type":"Product",\n"image":"https://b.example/p.jpg"</script>`;
    expect(extractShopPage(casse, "https://b.example/x")).toMatchObject({ products: 0, photos: [] });
  });

  it("une page hostile de 512 Ko est lue en moins de 300 ms", () => {
    const size = 512 * 1024;
    for (const html of ["<meta ".repeat(size / 6), "<div itemprop ".repeat(size / 14), `<script type="application/ld+json">`.repeat(size / 35), "<a ".repeat(size / 3)]) {
      const started = performance.now();
      extractShopPage(html, "https://b.example/x");
      expect(performance.now() - started).toBeLessThan(300);
    }
  });
});

describe("adresses", () => {
  it("samePage : même site (www ou non), même chemin, préfixe toléré ; jamais un autre chemin, ni « / »", () => {
    expect(samePage("https://shop.example/products/x", "https://www.shop.example/products/x/?utm=1")).toBe(true);
    expect(samePage("/products/x", "https://shop.example/fr/products/x")).toBe(true);
    expect(samePage("https://shop.example/products/x", "https://shop.example/collections/ete/products/x")).toBe(true);
    expect(samePage("https://shop.example/products/y", "https://shop.example/products/x")).toBe(false);
    expect(samePage("https://autre.example/products/x", "https://shop.example/products/x")).toBe(false);
    expect(samePage("https://shop.example/", "https://shop.example/")).toBe(false);
    expect(samePage("https://shop.example/x", "https://shop.example/a/x")).toBe(false);
  });

  it("redirection : vers un autre produit, une catégorie ou l'accueil du même site → refusée ; même page, même fin de chemin ou autre site → permise", () => {
    expect(redirectedToOtherPage("https://shop.example/products/veste-a", "https://shop.example/products/veste-b")).toBe(true);
    expect(redirectedToOtherPage("https://shop.example/products/veste-a", "https://www.shop.example/collections/vestes")).toBe(true);
    expect(redirectedToOtherPage("https://shop.example/products/veste-a", "https://shop.example/")).toBe(true);
    expect(redirectedToOtherPage("https://shop.example/products/veste-a", "https://www.shop.example/fr/products/veste-a/?v=1")).toBe(false);
    expect(redirectedToOtherPage("https://shop.example/veste-a.html", "https://shop.example/fr-fr/veste-a.html")).toBe(false);
    expect(redirectedToOtherPage("https://go.redirect.example/r?u=1", "https://shop.example/products/veste-b")).toBe(false);
  });

  it("même photo en une autre taille : même clé ; autre photo : autre clé", () => {
    expect(photoKey("https://s.example/cdn/shop/files/a.jpg?v=1&width=600")).toBe(photoKey("https://s.example/cdn/shop/files/a.jpg?v=2&width=1920"));
    expect(photoKey("https://cdn.shopify.com/s/files/a_600x.jpg")).toBe(photoKey("https://cdn.shopify.com/s/files/a.jpg"));
    expect(photoKey("https://s.example/image?id=1")).not.toBe(photoKey("https://s.example/image?id=2"));
    expect(mergePhotos([["https://s.example/a.jpg?w=100"], ["https://s.example/a.jpg?w=2000", "https://s.example/b.jpg"]], "https://s.example/p")).toEqual(["https://s.example/a.jpg?w=100", "https://s.example/b.jpg"]);
  });

  it("images Shopify demandées en largeur 1 200 ; les autres inchangées", () => {
    expect(shopifySized("https://s.example/cdn/shop/files/a.jpg?v=1&width=1920&height=800&crop=center")).toBe("https://s.example/cdn/shop/files/a.jpg?v=1&width=1200");
    expect(shopifySized("https://cdn.shopify.com/s/files/a.jpg")).toBe("https://cdn.shopify.com/s/files/a.jpg?width=1200");
    expect(shopifySized("https://s.example/media/a.jpg?width=300")).toBe("https://s.example/media/a.jpg?width=300");
  });

  it("disponibilité : schema.org et balises", () => {
    expect(availabilityOf("https://schema.org/InStock")).toBe("in");
    expect(availabilityOf("in stock")).toBe("in");
    expect(availabilityOf("oos")).toBe("out");
    expect(availabilityOf("BackOrder")).toBe("unknown");
    expect(availabilityOf(undefined)).toBeNull();
  });
});
