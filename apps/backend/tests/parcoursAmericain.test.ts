import { describe, expect, it } from "vitest";
import { alertCurrency, isCountryCurrency } from "@monapp/shared-types";
import { searchLocaleFor } from "../src/lib/locale.js";
import { isListingPage } from "../src/lib/listingPage.js";
import { isBrandShop, isKnownShop, isOfficialShop } from "../src/lib/shopTrust.js";
import { sizeLabel } from "../src/lib/shopSizes.js";
import { countedShopName } from "../src/lib/verdict.js";
import { googleDomainFor } from "../src/services/serpapi.js";

// Le parcours d'un membre américain, sur les données (30 décembre 2026) : boutiques des États-Unis, dollars, tailles
// américaines. Aucun appel : ce que le serveur demande et reconnaît, rien d'autre.
describe("un membre américain", () => {
  it("cherche aux États-Unis, en anglais, sur le Google américain ; sans région connue aussi", () => {
    for (const language of ["en-US", "en"]) expect(searchLocaleFor({ headers: { "accept-language": language } }), language).toEqual({ hl: "en", country: "us" });
    expect(googleDomainFor("us")).toBe("google.com");
  });

  it("paie en dollars : le dollar est chez lui, l'euro est signalé comme une boutique à l'étranger", () => {
    expect([alertCurrency("$", "us"), alertCurrency("USD", null)]).toEqual(["USD", "USD"]);
    expect([isCountryCurrency("$", "us"), isCountryCurrency("USD", "us"), isCountryCurrency("EUR", "us")]).toEqual([true, true, false]);
  });

  it("reconnaît ses grandes boutiques, et les sites américains des marques ; une adresse qui les imite, non", () => {
    for (const shop of ["nordstrom.com", "macys.com", "revolve.com", "zappos.com", "target.com", "amazon.com"]) expect(isKnownShop(`https://www.${shop}/s/dress/123`), shop).toBe(true);
    for (const [shop, brand] of [["ralphlauren.com", "Polo Ralph Lauren"], ["abercrombie.com", "Abercrombie & Fitch"], ["ae.com", "American Eagle"], ["thereformation.com", "Reformation"], ["lululemon.com", "lululemon"]] as const) {
      expect(isOfficialShop(`https://www.${shop}/p/123`), shop).toBe(true);
      expect(isBrandShop(`https://www.${shop}/p/123`, brand), brand).toBe(true);
    }
    for (const fake of ["https://nordstrom-outlet.shop/p/1", "https://ralphlauren.com.sale.top/p/1"]) expect([isKnownShop(fake), isOfficialShop(fake)], fake).toEqual([false, false]);
    // Un vendeur écrit son titre lui-même : jamais compté pour dire « la même pièce ».
    expect([countedShopName("https://www.amazon.com/dp/B0"), countedShopName("https://www.nordstrom.com/s/dress/1")]).toEqual([null, "nordstrom"]);
  });

  it("lit les tailles américaines telles que la boutique les écrit, jamais converties", () => {
    const american = ["00", "2", "8.5", "10 1/2", "W32 L34", "XS", "US 6", "7.5 M", "14W", "4 Petite"];
    expect(american.map(sizeLabel)).toEqual(american);
  });

  it("ouvre des pages de produit américaines, pas des pages de liste", () => {
    for (const page of ["https://www.nordstrom.com/s/satin-dress/7654321", "https://www.macys.com/shop/product/satin-dress?ID=1234567", "https://www.revolve.com/satin-dress/dp/ABCD-WD1/"]) expect(isListingPage(page), page).toBe(false);
  });
});
