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

import { createPhotoAsker, readPhotoFacts, sharpHeroCandidate, SHARP_HERO_IMAGE, type PhotoFacts } from "../src/lib/piece-gallery";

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
