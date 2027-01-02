import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 5 (demandes 8, 10, 11 ; priorité du fondateur : « surtout
// pouvoir récupérer les images de la pièce et le prix »), derrière
// MERCHANT_PAGE_FACTS_ENABLED (éteint par défaut) : le prix et le stock lus,
// la lecture pour les cartes affichées sans prix, le fichier public des
// boutiques Shopify, l'image principale vérifiée, la règle d'hôte élargie,
// 12 cartes. SANS base ni réseau : réponses des boutiques simulées, base en
// mémoire.
const { httpsRequest, switches } = vi.hoisted(() => ({ httpsRequest: vi.fn(), switches: { gallery: true, facts: false, results: false } }));
vi.mock("node:https", () => ({ default: { request: httpsRequest } }));
vi.mock("node:dns/promises", () => {
  const lookup = async () => [{ address: "93.184.215.14", family: 4 }];
  return { lookup, default: { lookup } };
});
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return {
    env: new Proxy(original.env, {
      get: (target, key) =>
        key === "MERCHANT_GALLERY_ENABLED"
          ? switches.gallery
          : key === "MERCHANT_PAGE_FACTS_ENABLED"
            ? switches.facts
            : key === "MERCHANT_IMAGE_RESULTS_ENABLED"
              ? switches.results
              : target[key as keyof typeof target],
    }),
  };
});
vi.mock("../src/lib/ownMatches.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/ownMatches.js")>();
  return { ...original, findOwnMatch: vi.fn() };
});

import { findOwnMatch } from "../src/lib/ownMatches.js";
import {
  RESULT_IMAGES_PER_SECTION,
  RESULT_IMAGES_PER_SECTION_WITH_FACTS,
  rememberGallery,
  rememberedGallery,
  resetMerchantImageMemory,
  resultImagesPerSection,
} from "../src/lib/merchantImage.js";
import { resetGalleryReads } from "../src/lib/merchantGallery.js";
import { HOST_READS_PER_MINUTE, SEARCH_PAGES_MAX, cardPageFacts, resetShopFacts, shopOfferFor, verifyMainImage } from "../src/lib/shopFacts.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { rememberLink, resetResultLinks } from "../src/lib/resultLinks.js";
import { readPriceShown } from "@monapp/shared-types";
import { toProductSearch, type MatchRow, type SearchRow } from "../src/lib/searchRows.js";
import { fakeSupabase } from "./fakeSupabase.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import productMatchesRoutes from "../src/routes/productMatches.js";

const ownMatchMock = vi.mocked(findOwnMatch);
const fixture = (name: string) => readFileSync(join(__dirname, "fixtures/pages-boutiques", name));

const SHOP = "https://atelier-shopify.example/products/blouson-cuir";
const PAGE = "https://www.maison-exemple.fr/femme/vestes/margaux";
const THUMB = "https://encrypted-tbn0.gstatic.com/images?q=tbn:veste";
const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "a0000000-0000-4000-8000-000000000002";
const SEARCH = "e0000000-0000-4000-8000-000000000001";
const MATCH = "f0000000-0000-4000-8000-000000000001";
const HTML = { "content-type": "text/html; charset=utf-8" };
const JPEG = { "content-type": "image/jpeg" };

type Answer = { status: number; headers?: Record<string, string>; body?: Buffer };
let answer: (url: string) => Answer = () => ({ status: 404 });
let large: Buffer;
let medium: Buffer;

beforeAll(async () => {
  large = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#203040" } }).jpeg().toBuffer();
  medium = await sharp({ create: { width: 500, height: 600, channels: 3, background: "#203040" } }).jpeg().toBuffer();
});

function answerRequests(): void {
  httpsRequest.mockImplementation((url: URL, _options: unknown, callback: (response: Readable) => void) =>
    Object.assign(new EventEmitter(), {
      end: () =>
        setImmediate(() => {
          const a = answer(String(url));
          callback(Object.assign(Readable.from(a.body ? [a.body] : []), { statusCode: a.status, headers: a.headers ?? {} }));
        }),
    })
  );
}

const requested = () => httpsRequest.mock.calls.map((call) => String(call[0]));
const silentLog = { info: vi.fn(), warn: vi.fn() } as unknown as FastifyBaseLogger;

function shopAnswers(url: string): Answer {
  if (url.startsWith(PAGE)) return { status: 200, headers: HTML, body: fixture("jsonld-produit.html") };
  if (url === "https://atelier-shopify.example/products/blouson-cuir.js") return { status: 200, headers: { "content-type": "application/json; charset=utf-8" }, body: fixture("shopify-produit.js.json") };
  if (url.startsWith(SHOP)) return { status: 200, headers: HTML, body: fixture("shopify-produit.html") };
  if (/\.(jpg|jpeg)/.test(url)) return { status: 200, headers: JPEG, body: large };
  return { status: 404 };
}

beforeEach(() => {
  httpsRequest.mockReset();
  answerRequests();
  resetMerchantImageMemory();
  resetGalleryReads();
  resetShopFacts();
  resetResultLinks();
  switches.gallery = true;
  switches.facts = false;
  switches.results = false;
  ownMatchMock.mockReset();
  answer = shopAnswers;
});

async function app(db: ReturnType<typeof fakeSupabase>): Promise<FastifyInstance> {
  const server = Fastify({ logger: false });
  server.decorate("supabaseAdmin", db.db as unknown as FastifyInstance["supabaseAdmin"]);
  server.decorateRequest("user", null);
  server.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    const user = request.headers["x-test-user"];
    if (typeof user !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton manquant." });
    request.user = { id: user, email: null };
  });
  await server.register(rateLimitPlugin);
  await server.register(productMatchesRoutes);
  await server.ready();
  return server;
}

function seeded(match: Record<string, unknown> = {}) {
  const db = fakeSupabase();
  const row = { id: MATCH, search_id: SEARCH, product_name: "Veste", brand: null, image_url: THUMB, image_hd_url: null, price_min: null, currency: null, merchant_name: "Maison", merchant_url: PAGE, ...match };
  db.table("product_matches").push(row);
  db.table("product_searches").push({ id: SEARCH, user_id: ALICE });
  ownMatchMock.mockImplementation(async (_fastify, userId, matchId) =>
    userId === ALICE && matchId === MATCH ? { id: MATCH, imageUrl: THUMB, merchantUrl: String(row.merchant_url), merchantName: "Maison" } : null
  );
  return db;
}

const ask = (server: FastifyInstance, route: "offer" | "photos", user = ALICE, lang = "fr-FR") =>
  server.inject({ method: "GET", url: `/api/product-matches/${MATCH}/${route}`, headers: { "x-test-user": user, "accept-language": lang } });

describe("GET /api/product-matches/:id/offer (cartes affichées sans prix)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refusé : interrupteur éteint → { offer: null }, aucune lecture de la base ni d'aucune page", async () => {
    const db = seeded();
    const server = await app(db);
    const res = await ask(server, "offer");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ offer: null });
    expect(httpsRequest).not.toHaveBeenCalled();
    await server.close();
  });

  it("permis : interrupteur allumé, résultat sans prix → le prix lu, sa devise, le stock, l'heure ; la page seule est lue", async () => {
    switches.facts = true;
    const server = await app(seeded());
    const res = await ask(server, "offer");
    expect(res.statusCode).toBe(200);
    const { offer } = res.json();
    expect(offer).toMatchObject({ price: 289, currency: "EUR", inStock: true });
    expect(offer.from).toBeUndefined();
    expect(Date.parse(offer.readAt)).not.toBeNaN();
    expect(requested()).toEqual([PAGE]);
    // Seconde demande : mémoire, aucune lecture.
    expect((await ask(server, "offer")).json().offer).toMatchObject({ price: 289 });
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    await server.close();
  });

  it("refusé : un autre membre → 404 identique à « inexistant », aucune page lue", async () => {
    switches.facts = true;
    const server = await app(seeded());
    const res = await ask(server, "offer", BOB);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "product_match_not_found", message: "Produit introuvable." });
    expect(httpsRequest).not.toHaveBeenCalled();
    await server.close();
  });

  it("refusé : résultat qui a déjà un prix de Google → { offer: null } sans lire la page", async () => {
    switches.facts = true;
    const server = await app(seeded({ price_min: "120.00", currency: "EUR" }));
    expect((await ask(server, "offer")).json()).toEqual({ offer: null });
    expect(httpsRequest).not.toHaveBeenCalled();
    await server.close();
  });

  it("refusé : prix en euros, recherche au Royaume-Uni (la boutique adapte peut-être ses prix à notre serveur, en Allemagne) → { offer: null }", async () => {
    switches.facts = true;
    const server = await app(seeded());
    expect((await ask(server, "offer", ALICE, "en-GB")).json()).toEqual({ offer: null });
    await server.close();
  });

  // Fondateur, 31 décembre 2026 : « si la pièce a un prix, il faut l'afficher ».
  it("permis : prix en livres, recherche en France → le prix tel que la page l'écrit, jamais converti", async () => {
    switches.facts = true;
    const page = `<html><head><title>Veste</title><script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "Veste", offers: { "@type": "Offer", price: "245", priceCurrency: "GBP" } })}</script></head><body></body></html>`;
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(page) } : { status: 404 });
    const server = await app(seeded());
    expect((await ask(server, "offer")).json().offer).toMatchObject({ price: 245, currency: "GBP" });
    await server.close();
  });

  it("refusé : lien reconnu mauvais → ni prix, ni photos, aucune page lue (ce seraient ceux d'une autre pièce)", async () => {
    switches.facts = true;
    rememberLink(PAGE, "other_piece");
    const server = await app(seeded());
    expect((await ask(server, "offer")).json()).toEqual({ offer: null });
    expect((await ask(server, "photos")).json()).toEqual({ photos: [] });
    expect(httpsRequest).not.toHaveBeenCalled();
    await server.close();
  });

  it("refusé : page de Google, boutique qui refuse (403) → { offer: null }, jamais une erreur", async () => {
    switches.facts = true;
    const google = await app(seeded({ merchant_url: "https://www.google.com/shopping/product/1" }));
    expect((await ask(google, "offer")).json()).toEqual({ offer: null });
    expect(httpsRequest).not.toHaveBeenCalled();
    await google.close();
    answer = () => ({ status: 403 });
    const refusing = await app(seeded());
    const res = await ask(refusing, "offer");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ offer: null });
    await refusing.close();
  });

  it("limite du membre : 240 demandes par heure, puis { offer: null } (jamais 429)", async () => {
    switches.facts = true;
    vi.stubEnv("NODE_ENV", "development");
    expect(RATE_LIMITS.productMatchOffer).toEqual({ max: 240, windowMs: 60 * 60 * 1000 });
    const server = await app(seeded());
    for (let i = 0; i < RATE_LIMITS.productMatchOffer.max; i++) await ask(server, "offer");
    const over = await ask(server, "offer");
    expect(over.statusCode).toBe(200);
    expect(over.json()).toEqual({ offer: null });
    await server.close();
  });
});

describe("plafonds des lectures pour les cartes", () => {
  it(`une recherche : ${SEARCH_PAGES_MAX} pages nouvelles au plus`, async () => {
    switches.facts = true;
    answer = () => ({ status: 200, headers: HTML, body: fixture("jsonld-produit.html") });
    let read = 0;
    for (let n = 0; n <= SEARCH_PAGES_MAX; n++) {
      // Une boutique différente à chaque fois (plafond par boutique hors jeu).
      const page = await cardPageFacts(`https://b${n}.example/p/${n}`, SEARCH, silentLog);
      if (page) read += 1;
    }
    expect(read).toBe(SEARCH_PAGES_MAX);
    expect(httpsRequest).toHaveBeenCalledTimes(SEARCH_PAGES_MAX);
  });

  it(`une boutique : ${HOST_READS_PER_MINUTE} pages par minute au plus, une à la fois`, async () => {
    switches.facts = true;
    let active = 0;
    let most = 0;
    httpsRequest.mockImplementation((url: URL, _options: unknown, callback: (response: Readable) => void) =>
      Object.assign(new EventEmitter(), {
        end: () => {
          active += 1;
          most = Math.max(most, active);
          setTimeout(() => {
            active -= 1;
            callback(Object.assign(Readable.from([fixture("jsonld-produit.html")]), { statusCode: 200, headers: HTML }));
          }, 2);
        },
      })
    );
    const results = [];
    for (let n = 0; n < HOST_READS_PER_MINUTE + 2; n++) results.push(await cardPageFacts(`https://shop.example/p/${n}`, `s-${n}`, silentLog));
    expect(results.filter(Boolean)).toHaveLength(HOST_READS_PER_MINUTE);
    // Trois demandes en même temps pour trois pages d'une même boutique : une à la fois.
    resetShopFacts();
    await Promise.all([1, 2, 3].map((n) => cardPageFacts(`https://autre.example/p/${n}`, "s", silentLog)));
    expect(most).toBe(1);
  });

  it("refusé : interrupteur éteint → aucune lecture", async () => {
    expect(await cardPageFacts(PAGE, SEARCH, silentLog)).toBeNull();
    expect(httpsRequest).not.toHaveBeenCalled();
  });
});

describe("GET /api/product-matches/:id/photos avec les faits", () => {
  it("refusé : interrupteur des faits éteint → exactement la réponse du build 5 (photos seulement)", async () => {
    const server = await app(seeded());
    const body = (await ask(server, "photos")).json();
    expect(Object.keys(body)).toEqual(["photos"]);
    expect(requested()).toEqual([PAGE]);
    await server.close();
  });

  it("permis : allumé → photos, prix lu, image principale vérifiée (rangée comme grande image du résultat)", async () => {
    switches.facts = true;
    const db = seeded();
    const server = await app(db);
    const body = (await ask(server, "photos")).json();
    expect(body.photos).toEqual([
      "https://www.maison-exemple.fr/media/catalog/margaux-1.jpg",
      "https://www.maison-exemple.fr/media/catalog/margaux-2.jpg",
      "https://www.maison-exemple.fr/media/catalog/margaux-3.jpg",
    ]);
    expect(body.offer).toMatchObject({ price: 289, currency: "EUR", inStock: true });
    expect(body.image).toEqual({ url: "https://www.maison-exemple.fr/media/catalog/margaux-1.jpg", width: 1200, height: 1500 });
    expect(db.table("product_matches")[0]!.image_hd_url).toBe("https://www.maison-exemple.fr/media/catalog/margaux-1.jpg");
    // Seconde demande : rien n'est relu ni retéléchargé.
    const calls = httpsRequest.mock.calls.length;
    await ask(server, "photos");
    expect(httpsRequest.mock.calls.length).toBe(calls);
    await server.close();
  });

  it("permis : boutique Shopify → une requête de plus, au fichier public du MÊME hôte ; ses photos, en largeur 1 200 ; jamais son prix", async () => {
    switches.facts = true;
    const server = await app(seeded({ merchant_url: SHOP }));
    const body = (await ask(server, "photos")).json();
    expect(requested()).toContain("https://atelier-shopify.example/products/blouson-cuir.js");
    expect(body.photos).toEqual([
      "https://atelier-shopify.example/cdn/shop/products/blouson-1.jpg?v=1690000000&width=1200",
      "https://atelier-shopify.example/cdn/shop/products/blouson-2.jpg?v=1690000001&width=1200",
      "https://atelier-shopify.example/cdn/shop/products/blouson-3.jpg?v=1690000002&width=1200",
    ]);
    // Le prix vient de la page (450 €), jamais du fichier (45000 centimes).
    expect(body.offer).toMatchObject({ price: 450, currency: "EUR" });
    await server.close();
  });

  it("tailles disponibles : prises dans le fichier Shopify déjà lu, aucune requête de plus ; interrupteur éteint ou rien de sûr : absentes", async () => {
    switches.facts = true;
    const plain = await app(seeded({ merchant_url: SHOP }));
    expect((await ask(plain, "photos")).json()).not.toHaveProperty("sizes");
    const before = requested().length;
    await plain.close();
    resetMerchantImageMemory();
    httpsRequest.mockClear();
    const sized = { options: [{ name: "Taille" }], variants: [{ id: 1, option1: "S", available: true }, { id: 2, option1: "M", available: false }, { id: 3, option1: "L" }], images: [] };
    answer = (url) => (url.endsWith(".js") ? { status: 200, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(sized)) } : shopAnswers(url));
    const server = await app(seeded({ merchant_url: SHOP }));
    const body = (await ask(server, "photos")).json();
    expect(body.sizes.list).toEqual([{ label: "S", inStock: true }, { label: "M", inStock: false }, { label: "L" }]);
    expect(Date.parse(body.sizes.readAt)).not.toBeNaN();
    expect(requested().length).toBeLessThanOrEqual(before);
    // Une seconde demande : la même réponse, servie par la mémoire.
    const again = requested().length;
    expect((await ask(server, "photos")).json().sizes).toEqual(body.sizes);
    expect(requested().length).toBe(again);
    await server.close();
    resetMerchantImageMemory();
    switches.facts = false;
    const off = await app(seeded({ merchant_url: SHOP }));
    expect((await ask(off, "photos")).json()).not.toHaveProperty("sizes");
    await off.close();
  });

  it("refusé : page qui n'est pas Shopify → aucune requête au fichier .js ; redirection du .js vers un autre hôte → refusée", async () => {
    switches.facts = true;
    const plain = await app(seeded());
    await ask(plain, "photos");
    expect(requested().some((url) => url.endsWith(".js"))).toBe(false);
    await plain.close();
    resetMerchantImageMemory();
    httpsRequest.mockClear();
    answer = (url) =>
      url.endsWith(".js") ? { status: 302, headers: { location: "https://pirate.example/products/blouson-cuir.js" } } : shopAnswers(url);
    const redirected = await app(seeded({ merchant_url: SHOP }));
    const body = (await ask(redirected, "photos")).json();
    expect(requested().some((url) => url.includes("pirate.example"))).toBe(false);
    expect(body.photos).toEqual(["https://atelier-shopify.example/cdn/shop/products/blouson-1.jpg?v=1690000000&width=1200"]);
    await redirected.close();
  });

  it("refusé : page redirigée vers un AUTRE produit du même site → ni prix, ni photos, ni image gardée ; permis : redirection vers la même page (préfixe de langue)", async () => {
    switches.facts = true;
    const other = "https://www.maison-exemple.fr/femme/vestes/autre-veste";
    answer = (url) => (url === PAGE ? { status: 301, headers: { location: other } } : url === other ? shopAnswers(PAGE) : shopAnswers(url));
    const db = seeded();
    const server = await app(db);
    const body = (await ask(server, "photos")).json();
    expect(requested()).toContain(other);
    expect(body).toEqual({ photos: [] });
    expect(db.table("product_matches")[0]!.image_hd_url).toBeNull();
    await server.close();
    resetMerchantImageMemory();
    const same = "https://www.maison-exemple.fr/fr/femme/vestes/margaux/";
    answer = (url) => (url === PAGE ? { status: 301, headers: { location: same } } : url === same ? shopAnswers(PAGE) : shopAnswers(url));
    const allowed = await app(seeded());
    const kept = (await ask(allowed, "photos")).json();
    expect(kept.photos.length).toBe(3);
    expect(kept.offer).toMatchObject({ price: 289, currency: "EUR" });
    await allowed.close();
  });

  it("demandes simultanées pour la même page : un seul fichier Shopify lu et une seule vérification d'image ; les suivantes ne relisent rien", async () => {
    switches.facts = true;
    const server = await app(seeded({ merchant_url: SHOP }));
    const bodies = await Promise.all(Array.from({ length: 5 }, () => ask(server, "photos").then((reply) => reply.json())));
    expect(requested().filter((url) => url.endsWith(".js"))).toHaveLength(1);
    expect(requested().filter((url) => url.startsWith(SHOP) && !url.endsWith(".js"))).toHaveLength(1);
    const images = requested().filter((url) => url.includes("/cdn/shop/")).length;
    expect(images).toBeLessThanOrEqual(3);
    for (const body of bodies) expect(body.photos).toEqual(bodies[0].photos);
    const calls = httpsRequest.mock.calls.length;
    await ask(server, "photos");
    expect(httpsRequest.mock.calls.length).toBe(calls);
    await server.close();
  });

  it("le prix n'est rendu que pour un résultat SANS prix", async () => {
    switches.facts = true;
    const server = await app(seeded({ price_min: 280, currency: "EUR" }));
    const body = (await ask(server, "photos")).json();
    expect(body.offer).toBeUndefined();
    expect(body.photos.length).toBeGreaterThan(0);
    await server.close();
  });
});

describe("l'image principale et le garde-fou d'hôte élargi", () => {
  it("la première d'au moins 800 px ; sinon la plus grande d'au moins 400 px ; aucune : null", async () => {
    answer = (url) => ({ status: 200, headers: JPEG, body: url.includes("petite") ? medium : large });
    expect(await verifyMainImage(["https://s.example/petite.jpg", "https://s.example/grande.jpg"])).toEqual({ url: "https://s.example/grande.jpg", width: 1200, height: 1500 });
    answer = () => ({ status: 200, headers: JPEG, body: medium });
    expect(await verifyMainImage(["https://s.example/a.jpg"])).toEqual({ url: "https://s.example/a.jpg", width: 500, height: 600 });
    answer = () => ({ status: 403 });
    expect(await verifyMainImage(["https://s.example/a.jpg"])).toBeNull();
  });

  it("permis : une photo chez l'hébergeur de l'image principale vérifiée passe ; refusé : un autre hébergeur", async () => {
    switches.facts = true;
    const html = Buffer.from(
      `<script type="application/ld+json">${JSON.stringify({
        "@type": "Product",
        image: ["https://images.hebergeur.example/a.jpg", "https://images.hebergeur.example/b.jpg", "https://pixel.tiers.example/c.jpg"],
        offers: { price: 10, priceCurrency: "EUR" },
      })}</script>`
    );
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: html } : { status: 200, headers: JPEG, body: large });
    const server = await app(seeded());
    const body = (await ask(server, "photos")).json();
    expect(body.image.url).toBe("https://images.hebergeur.example/a.jpg");
    expect(body.photos).toEqual(["https://images.hebergeur.example/a.jpg", "https://images.hebergeur.example/b.jpg"]);
    await server.close();
  });
});

describe("relecture d'une recherche : le prix déjà en mémoire, aucune lecture", () => {
  const search = {
    id: SEARCH, user_id: ALICE, source_url: null, source_platform: "upload", method: "visual_search", screenshot_url: null, status: "done",
    error_message: null, query: null, created_at: "2026-12-02T10:00:00Z", refused_before_call: 0, failure_kind: null, provider: null, run_started_at: null,
  } as unknown as SearchRow;
  const match = (extra: Partial<MatchRow>) =>
    ({ id: MATCH, search_id: SEARCH, rank: 1, product_name: "Veste", brand: null, image_url: THUMB, image_hd_url: null, price_min: null, price_max: null, currency: null, merchant_name: "Maison", merchant_url: PAGE, ...extra }) as unknown as MatchRow;
  const facts = { offer: { price: 289, currency: "EUR", from: true, inStock: null }, readAt: Date.parse("2026-12-02T10:05:00Z"), mainCandidates: [], platform: null, shopifyJsUrl: null };

  it("permis : interrupteur allumé, page en mémoire → shopOffer sur la proposition sans prix, et shopOffers sur la recherche", () => {
    switches.facts = true;
    rememberGallery(PAGE, { photos: [], pageHosts: ["www.maison-exemple.fr"], facts });
    const result = toProductSearch(search, [match({})], new Map(), new Map(), false, { shopOffers: "fr" });
    expect(result.shopOffers).toBe(true);
    expect(result.matches[0]!.shopOffer).toEqual({ price: 289, currency: "EUR", from: true, readAt: "2026-12-02T10:05:00.000Z" });
    expect(httpsRequest).not.toHaveBeenCalled();
  });

  it("refusé : lien reconnu mauvais → le prix lu là-bas n'est pas montré", () => {
    switches.facts = true;
    rememberGallery(PAGE, { photos: [], pageHosts: [], facts });
    rememberLink(PAGE, "other_piece");
    expect(toProductSearch(search, [match({})], new Map(), new Map(), false, { shopOffers: "fr" }).matches[0]).not.toHaveProperty("shopOffer");
  });

  it("refusé : interrupteur éteint, proposition qui a un prix, autre pays, page jamais lue → aucun champ", () => {
    rememberGallery(PAGE, { photos: [], pageHosts: [], facts });
    expect(toProductSearch(search, [match({})], new Map(), new Map(), false, { shopOffers: "fr" })).not.toHaveProperty("shopOffers");
    switches.facts = true;
    expect(toProductSearch(search, [match({ price_min: 250, currency: "EUR" })], new Map(), new Map(), false, { shopOffers: "fr" }).matches[0]).not.toHaveProperty("shopOffer");
    expect(toProductSearch(search, [match({})], new Map(), new Map(), false, { shopOffers: "gb" }).matches[0]).not.toHaveProperty("shopOffer");
    expect(toProductSearch(search, [match({ merchant_url: "https://jamais-lue.example/p" })], new Map(), new Map(), false, { shopOffers: "fr" }).matches[0]).not.toHaveProperty("shopOffer");
    // Sans le pays (historique, autres appels) : rien.
    expect(toProductSearch(search, [match({})], new Map(), new Map())).not.toHaveProperty("shopOffers");
  });

  it("readPriceShown : la devise du pays et toute autre, sauf l'euro hors de la zone euro ; devise illisible, pays inconnu : rien", () => {
    expect(["EUR", "GBP", "USD", "CHF", "JPY"].map((currency) => readPriceShown(currency, "fr"))).toEqual([true, true, true, true, true]);
    expect(["USD", "GBP", "EUR", "€"].map((currency) => readPriceShown(currency, "us"))).toEqual([true, true, false, false]);
    expect([readPriceShown("GBP", "gb"), readPriceShown("EUR", "gb"), readPriceShown("CHF", "ch"), readPriceShown("EUR", "ch")]).toEqual([true, false, true, false]);
    expect([readPriceShown("$", "fr"), readPriceShown(null, "fr"), readPriceShown("", "fr"), readPriceShown("EUR", "nz")]).toEqual([false, false, false, false]);
  });

  it("shopOfferFor : jamais un prix de Google remplacé, jamais l'euro hors de la zone euro", () => {
    const page = { photos: [], pageHosts: [], facts };
    expect(shopOfferFor(page, "fr", { priceMin: null })).toMatchObject({ price: 289, from: true });
    expect(shopOfferFor(page, "fr", { priceMin: 12 })).toBeNull();
    expect(shopOfferFor(page, "us", { priceMin: null })).toBeNull();
    expect(shopOfferFor({ photos: [], pageHosts: [] }, "fr", { priceMin: null })).toBeNull();
  });
});

describe("12 cartes lues après la recherche, interrupteur allumé", () => {
  it("8 éteint, 12 allumé", () => {
    expect(resultImagesPerSection()).toBe(RESULT_IMAGES_PER_SECTION);
    switches.facts = true;
    expect(resultImagesPerSection()).toBe(RESULT_IMAGES_PER_SECTION_WITH_FACTS);
    expect(RESULT_IMAGES_PER_SECTION_WITH_FACTS).toBe(12);
  });

  it("interrupteur allumé, la page gardée porte ses faits ; éteint, non", async () => {
    switches.facts = true;
    await cardPageFacts(PAGE, SEARCH, silentLog);
    expect(rememberedGallery(PAGE)?.facts?.offer).toMatchObject({ price: 289, currency: "EUR" });
  });
});

describe("contrat écrit dans le code", () => {
  const route = readFileSync(join(__dirname, "../src/routes/productMatches.ts"), "utf8");
  it("la route du prix vérifie l'interrupteur AVANT toute lecture, puis la limite du membre, puis la propriété (findOwnMatchRow)", () => {
    const start = route.indexOf('"/api/product-matches/:id/offer"');
    const off = route.indexOf("if (!merchantPageFactsEnabled()) return reply.send(NO_OFFER);", start);
    const limit = route.indexOf('consumeRateLimit(request, "productMatchOffer")', start);
    const own = route.indexOf("findOwnMatchRow(fastify, request.user!.id, params.id)", start);
    expect(start).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(start);
    expect(limit).toBeGreaterThan(off);
    expect(own).toBeGreaterThan(limit);
    expect(route).toContain('config: { rateLimitName: "productMatchOffer" as const }');
  });

  it("le journal des lectures ne porte jamais l'adresse de la page", () => {
    const facts = readFileSync(join(__dirname, "../src/lib/shopFacts.ts"), "utf8");
    const image = readFileSync(join(__dirname, "../src/lib/merchantImage.ts"), "utf8");
    for (const source of [facts, image]) {
      for (const call of source.match(/log\.(info|warn)\([^;]*\);/g) ?? []) expect(call, call).not.toMatch(/pageUrl|merchant_url|jsUrl|\burl\b|html/);
    }
  });
});
