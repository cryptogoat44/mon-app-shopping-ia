import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 5, lot « résultats-données » (côté app) : plusieurs photos
// et une image nette (A), le prix lu sur le site (B), la boutique de la marque
// en premier (C). Logique pure et lecture du code ; un cas refusé et un cas
// permis par règle. Sans rendu ; `fetch` est simulé.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn(async () => new Blob(["photo"], { type: "image/jpeg" })) }));

import type { ProductMatch, ProductSearch } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../src/api/types";
import { createPhotoAsker, readPhotoFacts, sharpHeroCandidate, SHARP_HERO_IMAGE, type PhotoFacts } from "../src/lib/piece-gallery";
import {
  createOfferQueue,
  OFFER_CONCURRENCY,
  OFFER_MAX_PER_SCREEN,
  offerForCountry,
  offersOfSearch,
  offerWanted,
  shownPrice,
  shownStock,
  withOffers,
  withoutReadPrice,
} from "../src/lib/shop-offer";
import { formatReadAt } from "../src/lib/format";
import { hdRereadDue, matchToPiece, toSpotResult } from "../src/lib/spot-result";
import { cheapestIndex, priceSortedList, priceSummary, resultLayout } from "../src/lib/result-sort";
import { allPieces } from "../src/lib/result-sections";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const MATCH = "c1000000-0000-4000-8000-000000000001";
const shop = (name: string) => `https://boutique.test/${name}.jpg`;
const OFFER = { price: 149, currency: "EUR", readAt: "2026-12-02T13:32:00.000Z" };
const SHOWN = { hdUri: shop("veste-originale"), fallbackUri: "https://encrypted-tbn0.gstatic.com/vignette" };

function serveur(reponse: unknown, status = 200) {
  const chemins: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      chemins.push(`${init?.method ?? "GET"} ${url.replace("https://api.exemple.test", "")}`);
      return new Response(JSON.stringify(reponse), { status });
    })
  );
  return chemins;
}

describe("A. la réponse entière de /photos (photos, prix lu, image vérifiée)", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("permis : photos revérifiées, prix et image sous une forme connue", () => {
    const facts = readPhotoFacts({ photos: [shop("a"), "http://x.test/b.jpg"], offer: { ...OFFER, from: true, inStock: true }, image: { url: shop("nette"), width: 1200, height: 1500 } });
    expect(facts).toEqual({ photos: [shop("a")], offer: { ...OFFER, from: true, inStock: true }, image: { url: shop("nette"), width: 1200, height: 1500 } });
  });
  it("refusé : prix sans devise, à 0, devise mal écrite, heure illisible ; image en http ou sans taille → null (le build 5)", () => {
    for (const offer of [{ price: 149 }, { ...OFFER, price: 0 }, { ...OFFER, currency: "€" }, { ...OFFER, readAt: "hier" }, { ...OFFER, price: "149" }]) {
      expect(readPhotoFacts({ photos: [], offer }).offer).toBeNull();
    }
    for (const image of [{ url: "http://boutique.test/a.jpg", width: 900, height: 900 }, { url: shop("a"), width: 0, height: 900 }, { url: shop("a") }, "https://x"]) {
      expect(readPhotoFacts({ photos: [], image }).image).toBeNull();
    }
    expect(readPhotoFacts({ photos: [shop("a")] })).toEqual({ photos: [shop("a")], offer: null, image: null });
  });
  it("permis : GET /photos une seule fois par pièce, réponse entière gardée ; refusé : panne → null, redemandée", async () => {
    const { fetchProductMatchPhotoFacts } = await import("../src/lib/api");
    const chemins = serveur({ photos: [shop("a")], offer: OFFER });
    expect(await fetchProductMatchPhotoFacts(MATCH)).toEqual({ photos: [shop("a")], offer: OFFER, image: null });
    expect(chemins).toEqual([`GET /api/product-matches/${MATCH}/photos`]);
    serveur({ error: "product_match_not_found" }, 404);
    expect(await fetchProductMatchPhotoFacts(MATCH)).toBeNull();
    const fetcher = vi.fn(async (): Promise<PhotoFacts | null> => ({ photos: [shop("a")], offer: null, image: null }));
    const ask = createPhotoAsker<PhotoFacts>(fetcher);
    await ask("k", MATCH);
    expect(await ask("k", MATCH)).toEqual({ photos: [shop("a")], offer: null, image: null });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("image vérifiée : permis quand elle n'est ni l'image affichée ni sa vignette ; refusé sinon, ou constante à faux", () => {
    const image = { url: shop("nette"), width: 1200, height: 1200 };
    expect(sharpHeroCandidate(image, SHOWN)).toBe(shop("nette"));
    expect(sharpHeroCandidate(image, { fallbackUri: SHOWN.fallbackUri })).toBe(shop("nette"));
    expect(sharpHeroCandidate({ ...image, url: `${SHOWN.hdUri}?width=1200` }, SHOWN)).toBeNull();
    expect(sharpHeroCandidate({ ...image, url: SHOWN.fallbackUri }, SHOWN)).toBeNull();
    expect(sharpHeroCandidate(null, SHOWN)).toBeNull();
    expect(sharpHeroCandidate(image, SHOWN, false)).toBeNull();
    expect(SHARP_HERO_IMAGE).toBe(true);
  });
  it("l'écran : l'image vérifiée n'est prise qu'une fois chargée (jamais de case vide), la demande ne dépend pas d'elle", () => {
    const gallery = read("src/components/piece-gallery.tsx");
    expect(gallery).toContain('const sharpReady = sharp !== null && verdicts.get(sharp) === "ok";');
    expect(gallery).toContain("const requestKey = galleryRequestKey(matchId, hdUri);");
    expect(gallery).toContain("if (facts.offer) onOfferRef.current?.(matchId, facts.offer);");
    const tile = read("src/components/piece-tile.tsx");
    expect(tile).toContain("if (sight.reframed && firstSight !== null && !firstSight.reframed && !reduceMotion");
  });
});

// ---------------------------------------------------------------- B. prix lu sur le site

function piece(id: string, price: number | null, extra: Partial<Piece> = {}): Piece {
  return {
    id,
    name: `Pièce ${id}`,
    reference: null,
    material: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    priceFrom: price,
    currency: price === null ? null : "EUR",
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    real: true,
    ...extra,
  };
}
function success(lens: Piece[], shopping: Piece[] = []): SpotResult {
  return {
    searchId: "s1",
    status: "success",
    pieces: lens,
    similarPieces: [],
    complement: { shopping: shopping.map((p) => ({ ...p, origin: "shopping" as const })), words: [], status: "shown", query: null, suggestText: false, textStatus: null },
  };
}
const match = (extra: Record<string, unknown>): ProductMatch =>
  ({ id: "m1", rank: 1, productName: "Veste", brand: null, imageUrl: "https://boutique.test/m1.jpg", imageHdUrl: null, priceMin: null, priceMax: null, currency: null, merchantName: "Boutique", merchantUrl: "https://boutique.test/m1", affiliateUrl: "https://boutique.test/m1", feedbackReason: null, ...extra }) as ProductMatch;
const RELEVANCE = { sort: "relevance" as const, withPriceOnly: false };

describe("B. le prix lu : connu à l'ouverture, il compte ; arrivé pendant la visite, il s'écrit sur place", () => {
  it("permis : shopOffer reçu sur une proposition sans prix → compté comme un prix, avec sa mention ; « à partir de » si from", () => {
    const p = matchToPiece(match({ shopOffer: { ...OFFER, from: true, inStock: true } }));
    expect(p.priceFrom).toBe(149);
    expect(p.currency).toBe("EUR");
    expect(p.priceReadOnSite).toBe(true);
    expect(shownPrice(p)).toEqual({ amount: 149, currency: "EUR", from: true, read: true });
    // Stock de Google absent : celui lu sur la page, dit comme tel.
    expect(shownStock(p)).toEqual({ inStock: true, read: true });
  });
  it("refusé : un prix de Google n'est jamais remplacé ; forme inconnue ignorée ; stock de Google gardé", () => {
    expect(matchToPiece(match({ priceMin: 90, currency: "EUR", shopOffer: OFFER })).priceFrom).toBe(90);
    expect("priceReadOnSite" in matchToPiece(match({ priceMin: 90, currency: "EUR", shopOffer: OFFER }))).toBe(false);
    expect(matchToPiece(match({ shopOffer: { price: 149 } })).priceFrom).toBeNull();
    const google = matchToPiece(match({ inStock: false, shopOffer: { ...OFFER, inStock: true } }));
    expect(shownStock(google)).toEqual({ inStock: false, read: false });
  });
  it("le drapeau shopOffers : seulement un vrai true du serveur ; sinon l'app ne demande rien", () => {
    const search = { id: "s1", status: "completed", matches: [match({})], createdAt: "2026-12-02T10:00:00Z", query: null, sourceUrl: null } as unknown as ProductSearch;
    expect(toSpotResult({ ...search, shopOffers: true } as ProductSearch).shopOffers).toBe(true);
    expect("shopOffers" in toSpotResult(search)).toBe(false);
    expect(offerWanted(piece("a", null), true)).toBe(true);
    expect(offerWanted(piece("a", null), false)).toBe(false);
    expect(offerWanted(piece("a", 20), true)).toBe(false);
    expect(offerWanted(piece("a", null, { real: false }), true)).toBe(false);
    expect(offerWanted(piece("a", null, { shopOffer: OFFER }), true)).toBe(false);
  });
  it("arrivé pendant la visite (« attach ») : écrit sur la carte, ni la section, ni le rang, ni les filtres ne bougent", () => {
    const base = success([piece("a", 50), piece("b", null), piece("c", 80)]);
    const attached = withOffers(base, new Map([["b", { ...OFFER, price: 20 }]]), "attach");
    expect(attached.pieces[1]!.priceFrom).toBeNull();
    expect(shownPrice(attached.pieces[1]!)).toEqual({ amount: 20, currency: "EUR", from: false, read: true });
    const before = resultLayout(base, RELEVANCE, { selectedIndex: 0, pickedInPriceList: false, country: "fr" });
    const after = resultLayout(attached, RELEVANCE, { selectedIndex: 0, pickedInPriceList: false, country: "fr" });
    expect(after.sections.withoutPrice.map(({ index }) => index)).toEqual(before.sections.withoutPrice.map(({ index }) => index));
    expect(priceSortedList(attached, "price_asc", { country: "fr" }).map(({ index }) => index)).toEqual([0, 2, 1]);
    // Rien de neuf : le même objet.
    expect(withOffers(base, new Map(), "attach")).toBe(base);
  });
  it("au geste suivant (« price ») : la carte compte comme une carte avec prix (tri, « Avec prix », « Le moins cher »)", () => {
    const base = success([piece("a", 50), piece("b", null), piece("c", 80)]);
    const priced = withOffers(base, new Map([["b", { ...OFFER, price: 20 }]]), "price");
    expect(priceSortedList(priced, "price_asc", { country: "fr" }).map(({ index }) => index)).toEqual([1, 0, 2]);
    expect(priceSortedList(priced, "price_asc", { country: "fr", withPriceOnly: true })).toHaveLength(3);
    expect(cheapestIndex(priced, "fr")).toBe(1);
    expect(priceSummary(priced, "fr")!.count).toBe(3);
    // Refusé : sans le prix lu, « Le moins cher » est ailleurs (exactement vrai sur ce qui est affiché).
    expect(cheapestIndex(base, "fr")).toBe(0);
  });
  it("jamais un prix d'une autre devise", () => {
    expect(offerForCountry(OFFER, "fr")).toEqual(OFFER);
    expect(offerForCountry({ ...OFFER, currency: "USD" }, "fr")).toBeNull();
    expect(offerForCountry(OFFER, undefined)).toBeNull();
    const search = { matches: [match({ id: "x", shopOffer: OFFER }), match({ id: "y", shopOffer: { ...OFFER, currency: "GBP" } }), match({ id: "z", priceMin: 9, currency: "EUR", shopOffer: OFFER })] } as unknown as ProductSearch;
    expect([...offersOfSearch(search, "fr").keys()]).toEqual(["x"]);
  });
  it("« Garder » : le prix et le stock lus ne sont pas recopiés dans l'Envie", () => {
    const read = matchToPiece(match({ shopOffer: { ...OFFER, inStock: true } }));
    const given = withoutReadPrice(read);
    expect(given.priceFrom).toBeNull();
    expect(given.currency).toBeNull();
    expect(given.inStock).toBeUndefined();
    expect(given.shopOffer).toBeUndefined();
    const google = piece("g", 30, { inStock: true });
    expect(withoutReadPrice(google)).toBe(google);
  });
  it("l'heure de lecture, dite simplement (aujourd'hui, sinon le jour)", () => {
    const now = new Date(2026, 11, 2, 18, 0);
    expect(formatReadAt(new Date(2026, 11, 2, 14, 32).toISOString(), "fr", now)).toBe("aujourd'hui à 14 h 32");
    expect(formatReadAt(new Date(2026, 11, 1, 9, 5).toISOString(), "fr", now)).toBe("le 1er décembre à 9 h 05");
    expect(formatReadAt(new Date(2026, 11, 2, 14, 32).toISOString(), "en", now)).toBe("today at 2:32 pm");
    expect(formatReadAt("hier", "fr", now)).toBeNull();
  });
  it("relecture des grandes images : 12 cartes quand le serveur lit les pages, 8 sinon", () => {
    const shopping = Array.from({ length: 12 }, (_, i) => piece(`s${i}`, 10, { imageHdUrl: i < 8 ? "https://x.test/hd.jpg" : null }));
    expect(hdRereadDue(success([], shopping))).toBe(false);
    expect(hdRereadDue({ ...success([], shopping), shopOffers: true })).toBe(true);
  });
});

describe("B. la file des demandes « prix » : une fois chacune, 2 à la fois, 24 par écran", () => {
  it("permis : 2 à la fois, puis les suivantes ; refusé : la même deux fois, au-delà de 24", async () => {
    let running = 0;
    let peak = 0;
    const resolvers: Array<() => void> = [];
    const fetcher = vi.fn(
      (id: string) =>
        new Promise<typeof OFFER | null>((resolve) => {
          running += 1;
          peak = Math.max(peak, running);
          resolvers.push(() => {
            running -= 1;
            resolve(id === "a" ? OFFER : null);
          });
        })
    );
    const received: string[] = [];
    const queue = createOfferQueue(fetcher, (id) => received.push(id));
    expect(queue.enqueue("a")).toBe(true);
    expect(queue.enqueue("a")).toBe(false);
    queue.enqueue("b");
    queue.enqueue("c");
    await Promise.resolve();
    await Promise.resolve();
    expect(fetcher).toHaveBeenCalledTimes(OFFER_CONCURRENCY);
    while (resolvers.length) {
      resolvers.shift()!();
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    }
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(peak).toBe(2);
    expect(received).toEqual(["a"]);
    const many = createOfferQueue(async () => null, () => {});
    const accepted = Array.from({ length: 30 }, (_, i) => many.enqueue(`p${i}`)).filter(Boolean).length;
    expect(accepted).toBe(OFFER_MAX_PER_SCREEN);
  });
  it("l'écran fermé : plus rien ne part, une réponse en route est ignorée", async () => {
    const onOffer = vi.fn();
    const queue = createOfferQueue(async () => OFFER, onOffer);
    queue.enqueue("a");
    queue.stop();
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    expect(onOffer).not.toHaveBeenCalled();
    expect(queue.enqueue("b")).toBe(false);
  });
  it("la route : GET …/offer ; refusé en silence (offer null, 404 d'un ancien serveur, réponse illisible)", async () => {
    const { fetchProductMatchOffer } = await import("../src/lib/api");
    const chemins = serveur({ offer: OFFER });
    expect(await fetchProductMatchOffer(MATCH)).toEqual(OFFER);
    expect(chemins).toEqual([`GET /api/product-matches/${MATCH}/offer`]);
    serveur({ offer: null });
    expect(await fetchProductMatchOffer(MATCH)).toBeNull();
    serveur({ error: "product_match_not_found" }, 404);
    expect(await fetchProductMatchOffer(MATCH)).toBeNull();
    serveur({ offer: { price: -1, currency: "EUR", readAt: OFFER.readAt } });
    expect(await fetchProductMatchOffer(MATCH)).toBeNull();
    vi.unstubAllGlobals();
  });
  it("l'écran : la file seulement avec shopOffers, les cartes se signalent, le geste de tri ou de filtre compte les prix arrivés", () => {
    const screen = read("src/app/(app)/spot/result.tsx");
    expect(screen).toContain("const offerWatch = result?.shopOffers ? offerWatcher.current.watch : null;");
    expect(screen).toContain("<OfferWatchContext.Provider value={offerWatch}>");
    expect(screen).toContain("setAppliedOffers(arrivedOffers);");
    expect(screen).toContain('const result = readyResult ? withOffers(withOffers(readyResult, appliedOffers, "price"), arrivedOffers, "attach") : null;');
    expect(screen).toContain("const piece = withoutReadPrice(shown);");
    const card = read("src/components/proposal-card.tsx");
    expect(card).toContain("const wanted = watch !== null && offerWanted(piece, true);");
    expect(card).toContain("<ShopPriceNote piece={piece} />");
    // Jamais « d'après Google » pour un prix ou un stock lu par nous.
    const stock = read("src/components/stock-note.tsx");
    expect(stock).toContain("const source = stock.read ? t.result.shopPrice.stockSource : t.result.stock.source;");
  });
  it("les textes : FR et EN, jamais « d'après Google », jamais promotion ni prix barré", async () => {
    const { fr } = await import("../src/i18n/fr");
    const { en } = await import("../src/i18n/en");
    expect(fr.result.shopPrice.label).toBe("Prix lu sur le site");
    expect(en.result.shopPrice.label).toBe("Price read on the site");
    expect(fr.result.shopPrice.from("149 €")).toBe("à partir de 149 €");
    const all = JSON.stringify([fr.result.shopPrice.explanation("x"), fr.result.shopPrice.stockExplanation("x"), en.result.shopPrice.explanation("x"), en.result.shopPrice.stockExplanation("x")]);
    expect(all).not.toMatch(/Google|promotion|barré|référence|authentique/i);
    expect(fr.result.shopPrice.explanation("aujourd'hui à 14 h 32")).toContain("aujourd'hui à 14 h 32");
  });
});
