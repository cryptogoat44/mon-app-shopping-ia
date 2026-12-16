import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import sharp from "sharp";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 11 (captures 24 et 25 du fondateur) : sur un résultat, la
// grande image d'une basket s'affiche, puis un instant après elle est
// REMPLACÉE par le logo de la boutique (une image blanche, « MAISON EXEMPLE » et
// « Le style de tous les jours »), lu sur sa page. Règle du fondateur : jamais
// remplacer une bonne image par une moins bonne. Une image lue sur la page
// n'est gardée que si elle est très probablement la photo du produit ; sinon
// l'image d'avant (celle de Google Lens) reste. SANS base ni réseau : pages et
// images des boutiques simulées, base en mémoire, images fabriquées ici.
const { httpsRequest, switches } = vi.hoisted(() => ({ httpsRequest: vi.fn(), switches: { gallery: true, facts: true } }));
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
        key === "MERCHANT_GALLERY_ENABLED" ? switches.gallery : key === "MERCHANT_PAGE_FACTS_ENABLED" ? switches.facts : target[key as keyof typeof target],
    }),
  };
});
vi.mock("../src/lib/ownMatches.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/ownMatches.js")>();
  return { ...original, findOwnMatch: vi.fn() };
});

import { findOwnMatch } from "../src/lib/ownMatches.js";
import type { Resolver } from "../src/lib/publicImage.js";
import { extractMerchantImageUrl, findMerchantImage, looksLikeFlatGraphic, measureMainImage, resetMerchantImageMemory } from "../src/lib/merchantImage.js";
import { mayReplaceShownImage, resetGalleryReads } from "../src/lib/merchantGallery.js";
import { resetShopFacts, verifyMainImage } from "../src/lib/shopFacts.js";
import { extractShopPage, imageFamily, looksLikeSiteAsset, sameImageFamily, siteLogoKeys } from "../src/lib/shopPage.js";
import { fakeSupabase } from "./fakeSupabase.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import productMatchesRoutes from "../src/routes/productMatches.js";

const ownMatchMock = vi.mocked(findOwnMatch);
const PUBLIC: Resolver = async () => [{ address: "93.184.215.14", family: 4 }];

const SITE = "https://www.maisonexemple.example";
const PAGE = `${SITE}/fr/baskets-toile-rayures-noir.html`;
/** La grande image de Google Lens, prise sur le site de la boutique. */
const LENS = `${SITE}/media/catalog/product/m/e/me-basket-rayures-1.jpg`;
const PRODUCT_2 = `${SITE}/media/catalog/product/m/e/me-basket-rayures-2.jpg`;
/** Le logo de la boutique, à une adresse qui ne dit pas « logo ». */
const NEUTRAL_LOGO = `${SITE}/media/wysiwyg/quotidien-style.jpg`;
const THUMB = "https://encrypted-tbn0.gstatic.com/images?q=tbn:basket";
const ALICE = "a0000000-0000-4000-8000-000000000001";
const SEARCH = "e0000000-0000-4000-8000-000000000001";
const MATCH = "f0000000-0000-4000-8000-000000000001";
const HTML = { "content-type": "text/html; charset=utf-8" };
const JPEG = { "content-type": "image/jpeg" };

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const PRODUCT_TYPE = `<meta property="og:type" content="product">`;
const og = (address: string) => `<meta property="og:image" content="${address}">`;

// ---------------------------------------------------------------------------
// Images fabriquées : un logo (lettres en traits noirs et une ligne de texte
// sur fond blanc, comme « MAISON EXEMPLE / Le style de tous les jours »), une image blanche,
// une « pièce » (un corps plein et nuancé sur fond blanc).

function canvas(width: number, height: number, channels: 3 | 4 = 3) {
  const data = Buffer.alloc(width * height * channels, channels === 4 ? 0 : 255);
  const paint = (x0: number, y0: number, w: number, h: number, shade: (x: number, y: number) => number | null) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x++) {
        const value = shade(x, y);
        if (value === null) continue;
        const at = (y * width + x) * channels;
        data[at] = value;
        data[at + 1] = value;
        data[at + 2] = value;
        if (channels === 4) data[at + 3] = 255;
      }
    }
  };
  const image = () => sharp(data, { raw: { width, height, channels } });
  return { paint, image };
}

function drawLogo(paint: ReturnType<typeof canvas>["paint"], width: number, top: number): void {
  // Huit lettres creuses (traits de 14 px), puis une ligne de texte fine.
  for (let i = 0; i < 8; i++) {
    const x = Math.round(width / 20) + i * Math.round(width / 8.9);
    const [w, h, stroke] = [Math.round(width / 11), 220, 14];
    paint(x, top, w, stroke, () => 10);
    paint(x, top + h - stroke, w, stroke, () => 10);
    paint(x, top, stroke, h, () => 10);
    paint(x + w - stroke, top, stroke, h, () => 10);
  }
  for (let i = 0; i < 10; i++) paint(Math.round(width / 15) + i * Math.round(width / 11.5), top + 300, Math.round(width / 17), 8, () => 15);
}

const logoJpeg = (width = 1200, height = 1200) => {
  const c = canvas(width, height);
  drawLogo(c.paint, width, Math.round(height / 2) - 180);
  return c.image().jpeg({ quality: 85 }).toBuffer();
};

const logoPngTransparent = () => {
  const c = canvas(1000, 1000, 4);
  drawLogo(c.paint, 1000, 320);
  return c.image().png().toBuffer();
};

const productJpeg = (rx: number, ry: number, width = 1000, height = 1000) => {
  const c = canvas(width, height);
  c.paint(0, 0, width, height, (x, y) => {
    const dx = (x - width / 2) / rx;
    const dy = (y - height * 0.56) / ry;
    if (dx * dx + dy * dy > 1) return null;
    return Math.round(25 + (70 * ((x + y) % 97)) / 97 + (40 * (y - height * 0.56 + ry)) / (2 * ry));
  });
  return c.image().jpeg({ quality: 85 }).toBuffer();
};

let logo: Buffer;
let wideLogo: Buffer;
let transparentLogo: Buffer;
let blank: Buffer;
let sneaker: Buffer;
let smallPiece: Buffer;
let wideBanner: Buffer;
let darkPhoto: Buffer;

beforeAll(async () => {
  [logo, wideLogo, transparentLogo, sneaker, smallPiece] = await Promise.all([logoJpeg(), logoJpeg(1200, 900), logoPngTransparent(), productJpeg(400, 220), productJpeg(200, 110)]);
  blank = await sharp({ create: { width: 900, height: 900, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
  wideBanner = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#203040" } }).jpeg().toBuffer();
  darkPhoto = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#203040" } }).jpeg().toBuffer();
});

type Answer = { status: number; headers?: Record<string, string>; body?: Buffer };
let answer: (url: string) => Answer = () => ({ status: 404 });

beforeEach(() => {
  httpsRequest.mockReset();
  httpsRequest.mockImplementation((url: URL, _options: unknown, callback: (response: Readable) => void) =>
    Object.assign(new EventEmitter(), {
      end: () =>
        setImmediate(() => {
          const a = answer(String(url));
          callback(Object.assign(Readable.from(a.body ? [a.body] : []), { statusCode: a.status, headers: a.headers ?? {} }));
        }),
    })
  );
  resetMerchantImageMemory();
  resetGalleryReads();
  resetShopFacts();
  switches.gallery = true;
  switches.facts = true;
  ownMatchMock.mockReset();
  answer = () => ({ status: 404 });
});

const requested = () => httpsRequest.mock.calls.map((call) => String(call[0]));

// ---------------------------------------------------------------------------
// Lecture de la page (pure)

describe("image principale lue sur la page : jamais le logo de la boutique", () => {
  it("refusé : page qui n'est pas celle d'un produit (accueil, catégorie) — son og:image, souvent le logo, n'est jamais candidate", () => {
    for (const head of [og(NEUTRAL_LOGO), `<meta property="og:type" content="website">${og(NEUTRAL_LOGO)}`, `<meta name="twitter:image" content="${NEUTRAL_LOGO}">`]) {
      const page = extractShopPage(head, PAGE);
      expect(page.mainCandidates, head).toEqual([]);
      expect(extractMerchantImageUrl(head, PAGE)).toBeNull();
    }
  });

  it("refusé : sur une page produit, une og:image dont l'adresse dit logo, marque, bannière, favicon, attente, partage, ou un SVG", () => {
    for (const address of [
      `${SITE}/media/logo/stores/1/maisonexemple.png`,
      `${SITE}/static/frontend/Maisonexemple/default/fr_FR/images/logo-white.jpg`,
      `${SITE}/media/wysiwyg/MaisonexempleLogo.jpg`,
      `${SITE}/media/banners/home-quotidien-style.jpg`,
      `${SITE}/media/brand/maisonexemple-quotidien.jpg`,
      `${SITE}/media/favicon/default/favicon-512.png`,
      `${SITE}/media/catalog/product/placeholder/default/no_image.jpg`,
      `${SITE}/media/images/coming-soon.jpg`,
      `${SITE}/media/social/share-default.jpg`,
      `${SITE}/media/og-image.jpg`,
      `${SITE}/media/sprite.png`,
      `${SITE}/media/maisonexemple.svg`,
      `${SITE}/favicon.ico`,
    ]) {
      expect(extractShopPage(`${PRODUCT_TYPE}${og(address)}`, PAGE).mainCandidates, address).toEqual([]);
    }
  });

  it("refusé : une og:image qui est le logo déclaré par la page elle-même (JSON-LD, <link rel=icon>, élément « logo », itemprop) ; même en une autre taille", () => {
    const declarations = [
      ld({ "@type": "Organization", name: "MAISON EXEMPLE", logo: NEUTRAL_LOGO }),
      ld({ "@graph": [{ "@type": "WebSite", publisher: { "@id": "#org" } }, { "@type": "Organization", "@id": "#org", logo: { "@type": "ImageObject", url: NEUTRAL_LOGO } }] }),
      `<link rel="apple-touch-icon" sizes="180x180" href="/media/wysiwyg/quotidien-style.jpg">`,
      `<a class="header__logo" href="/"><img src="${NEUTRAL_LOGO}" alt="MAISON EXEMPLE"></a>`,
      `<div id="site-logo"><a href="/"><img data-src="${NEUTRAL_LOGO}"></a></div>`,
      `<img class="logo-main" src="/media/wysiwyg/quotidien-style.jpg" alt="">`,
      `<meta itemprop="logo" content="${NEUTRAL_LOGO}">`,
    ];
    for (const declaration of declarations) {
      const html = `${PRODUCT_TYPE}${og(NEUTRAL_LOGO)}${declaration}`;
      expect(siteLogoKeys(html, PAGE).size, declaration).toBeGreaterThan(0);
      const page = extractShopPage(html, PAGE);
      expect(page.mainCandidates, declaration).toEqual([]);
      // La galerie ne le montre pas non plus.
      expect(page.photos, declaration).toEqual([]);
    }
    // Permis : un logo dessiné en <svg> ne fait pas prendre pour logo la photo du produit qui le suit.
    const svgLogo = `${PRODUCT_TYPE}${og(LENS)}<a class="header__logo" href="/"><svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg></a><img src="${LENS}">`;
    expect(siteLogoKeys(svgLogo, PAGE).size).toBe(0);
    expect(extractShopPage(svgLogo, PAGE).mainCandidates).toEqual([LENS]);
    // Boutique Shopify : le logo de l'en-tête en 200 px, l'og:image en 1 200 × 630 — la même image.
    const shopify = "https://maisonexemple-shop.example/products/baskets-rayures";
    const html = `${og("https://maisonexemple-shop.example/cdn/shop/files/maisonexemple_1200x630.png?v=1")}<a class="site-header__logo-image" href="/"><img src="//maisonexemple-shop.example/cdn/shop/files/maisonexemple_200x.png?v=1"></a><script src="https://cdn.shopify.com/s/x.js"></script>`;
    expect(extractShopPage(html, shopify).mainCandidates).toEqual([]);
  });

  it("refusé : une og:image annoncée en carte de partage (1 200 × 630) ou trop petite ; permis : annoncée en 1 200 × 1 500", () => {
    const sized = (w: number, h: number) => `${PRODUCT_TYPE}${og(LENS)}<meta property="og:image:width" content="${w}"><meta property="og:image:height" content="${h}">`;
    expect(extractShopPage(sized(1200, 630), PAGE).mainCandidates).toEqual([]);
    expect(extractShopPage(sized(300, 300), PAGE).mainCandidates).toEqual([]);
    expect(extractShopPage(sized(1200, 1500), PAGE).mainCandidates).toEqual([LENS]);
  });

  it("refusé : produit décrit avec ses photos du catalogue → une og:image d'une autre famille d'adresses n'est pas candidate ; permis : de la même famille", () => {
    const product = ld({ "@type": "Product", name: "Baskets à rayures", image: [LENS, PRODUCT_2] });
    expect(extractShopPage(`${PRODUCT_TYPE}${og(NEUTRAL_LOGO)}${product}`, PAGE).mainCandidates).toEqual([LENS]);
    const sameFamily = `${SITE}/media/catalog/product/m/e/me-basket-rayures-3.jpg`;
    expect(extractShopPage(`${PRODUCT_TYPE}${og(sameFamily)}${product}`, PAGE).mainCandidates).toEqual([LENS, sameFamily]);
  });

  it("refusé : l'image JSON-LD du produit qui est le logo du site est passée, la photo suivante du produit est prise", () => {
    const html = `${ld({ "@type": "Organization", logo: NEUTRAL_LOGO })}${ld({ "@type": "Product", image: [NEUTRAL_LOGO, LENS] })}`;
    const page = extractShopPage(html, PAGE);
    expect(page.mainCandidates).toEqual([LENS]);
    expect(page.photos).toEqual([LENS]);
  });

  it("permis : les vraies photos du produit (JSON-LD, og:type product, Shopify /products/, product:price, microdonnées)", () => {
    expect(extractShopPage(ld({ "@type": "Product", image: LENS }), PAGE).mainCandidates).toEqual([LENS]);
    expect(extractShopPage(`${PRODUCT_TYPE}${og(LENS)}`, PAGE).mainCandidates).toEqual([LENS]);
    const shopify = "https://maisonexemple-shop.example/products/baskets-rayures";
    const shopifyImage = "https://maisonexemple-shop.example/cdn/shop/products/baskets-rayures-noir.jpg?v=1700000000";
    expect(extractShopPage(`${og(shopifyImage)}<script>Shopify.shop = "x";</script>`, shopify).mainCandidates).toEqual([shopifyImage]);
    expect(extractShopPage(`<meta property="product:price:amount" content="52.00">${og(LENS)}`, PAGE).mainCandidates).toEqual([LENS]);
    expect(extractShopPage(`<div itemscope itemtype="https://schema.org/Product">${og(LENS)}</div>`, PAGE).mainCandidates).toEqual([LENS]);
    // Une pièce dont le nom ressemble à un mot refusé reste une pièce : « iconic », « brandy », PrestaShop « large_default ».
    for (const address of [`${SITE}/media/catalog/product/iconic-bag.jpg`, `${SITE}/img/brandy-top.jpg`, `${SITE}/12345-large_default/basket-rayures.jpg`]) {
      expect(extractShopPage(`${PRODUCT_TYPE}${og(address)}`, PAGE).mainCandidates, address).toEqual([address]);
    }
  });

  it("les mots d'une adresse : refusés pour l'image principale, la galerie garde les photos « de partage »", () => {
    expect(looksLikeSiteAsset(`${SITE}/media/logo.png`, "main")).toBe(true);
    expect(looksLikeSiteAsset(`${SITE}/media/logo.png`, "gallery-og")).toBe(true);
    expect(looksLikeSiteAsset(`${SITE}/img/sac-social.jpg`, "main")).toBe(true);
    expect(looksLikeSiteAsset(`${SITE}/img/sac-social.jpg`, "gallery-og")).toBe(false);
    // Les images du produit (galerie) : seulement les éléments du site, jamais le mot « logo » (« Sweat à logo » est une pièce).
    expect(looksLikeSiteAsset(`${SITE}/media/catalog/product/sweat-logo-brode.jpg`, "gallery")).toBe(false);
    expect(looksLikeSiteAsset(`${SITE}/media/catalog/product/sweat-logo-brode.jpg`, "main")).toBe(true);
    expect(looksLikeSiteAsset(`${SITE}/media/placeholder.jpg`, "gallery")).toBe(true);
    expect(looksLikeSiteAsset(`${SITE}/media/vector.SVG`, "gallery")).toBe(true);
    expect(looksLikeSiteAsset(`${SITE}/media/catalog/product/basket%20logo.jpg`, "main")).toBe(true);
    expect(looksLikeSiteAsset("pas une adresse", "main")).toBe(true);
  });

  it("famille d'adresses : mêmes hôte et dossiers du catalogue, chiffres effacés", () => {
    expect(sameImageFamily(LENS, PRODUCT_2)).toBe(true);
    expect(sameImageFamily(LENS, NEUTRAL_LOGO)).toBe(false);
    expect(sameImageFamily(LENS, `${SITE}/media/logo/stores/1/x.png`)).toBe(false);
    expect(sameImageFamily(LENS, `https://maisonexemple.example/media/catalog/product/x/y/z.jpg`)).toBe(true);
    expect(sameImageFamily(LENS, `https://cdn.maisonexemple.example/media/catalog/product/x.jpg`)).toBe(false);
    expect(sameImageFamily("https://b.example/12345-large_default/a.jpg", "https://b.example/12346-large_default/b.jpg")).toBe(true);
    expect(imageFamily("pas une adresse")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// L'image téléchargée (aucune requête de plus)

describe("image téléchargée : ni dessin sur fond blanc, ni bandeau", () => {
  it("refusé : un logo sur fond blanc (JPEG ou PNG transparent), une image blanche", async () => {
    expect(await looksLikeFlatGraphic(logo)).toBe(true);
    expect(await looksLikeFlatGraphic(wideLogo)).toBe(true);
    expect(await looksLikeFlatGraphic(transparentLogo)).toBe(true);
    expect(await looksLikeFlatGraphic(blank)).toBe(true);
    expect(await measureMainImage(logo)).toBeNull();
    expect(await measureMainImage(transparentLogo)).toBeNull();
  });

  it("permis : une pièce sur fond blanc (grande ou petite), une photo sans fond blanc", async () => {
    expect(await looksLikeFlatGraphic(sneaker)).toBe(false);
    expect(await looksLikeFlatGraphic(smallPiece)).toBe(false);
    expect(await looksLikeFlatGraphic(darkPhoto)).toBe(false);
    expect(await measureMainImage(sneaker)).toEqual({ width: 1000, height: 1000 });
    expect(await measureMainImage(darkPhoto)).toEqual({ width: 1200, height: 1500 });
  });

  it("refusé : une image en largeur au-delà de 1,7:1 (carte de partage 1 200 × 630)", async () => {
    expect(await measureMainImage(wideBanner)).toBeNull();
  });

  it("verifyMainImage : le logo n'est jamais retenu, même s'il est la seule ou la plus grande candidate", async () => {
    answer = (url) => ({ status: 200, headers: JPEG, body: url.includes("quotidien") ? logo : sneaker });
    expect(await verifyMainImage([NEUTRAL_LOGO])).toBeNull();
    expect(await verifyMainImage([NEUTRAL_LOGO, LENS])).toEqual({ url: LENS, width: 1000, height: 1000 });
  });
});

// ---------------------------------------------------------------------------
// La grande image des résultats (pool et pièces gardées : findMerchantImage)

describe("grande image d'un résultat lue sur la page (findMerchantImage)", () => {
  it("refusé : page produit dont l'og:image, sans mot révélateur, est un logo blanc → rien n'est rangé", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(`${PRODUCT_TYPE}${og(NEUTRAL_LOGO)}`) } : { status: 200, headers: JPEG, body: logo });
    expect(await findMerchantImage(PAGE, PUBLIC)).toBeNull();
  });

  it("refusé : page qui n'est pas celle d'un produit → aucune image téléchargée", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(og(LENS)) } : { status: 200, headers: JPEG, body: sneaker });
    expect(await findMerchantImage(PAGE, PUBLIC)).toBeNull();
    expect(requested()).toEqual([PAGE]);
  });

  it("permis : la photo du produit", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(ld({ "@type": "Product", image: LENS })) } : { status: 200, headers: JPEG, body: sneaker });
    expect(await findMerchantImage(PAGE, PUBLIC)).toBe(LENS);
  });
});

// ---------------------------------------------------------------------------
// La grande carte : GET /api/product-matches/:id/photos (l'app remplace la
// grande image par `image` dès qu'elle est chargée)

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

function seeded(imageHdUrl: string | null) {
  const db = fakeSupabase();
  db.table("product_matches").push({ id: MATCH, search_id: SEARCH, product_name: "Sneakers", image_url: THUMB, image_hd_url: imageHdUrl, price_min: 52, currency: "EUR", merchant_name: "MAISON EXEMPLE", merchant_url: PAGE });
  db.table("product_searches").push({ id: SEARCH, user_id: ALICE });
  ownMatchMock.mockImplementation(async (_fastify, userId, matchId) => (userId === ALICE && matchId === MATCH ? { id: MATCH, imageUrl: THUMB, merchantUrl: PAGE, merchantName: "MAISON EXEMPLE" } : null));
  return db;
}

const photos = (server: FastifyInstance) => server.inject({ method: "GET", url: `/api/product-matches/${MATCH}/photos`, headers: { "x-test-user": ALICE, "accept-language": "fr-FR" } });

describe("GET /api/product-matches/:id/photos : l'image principale ne remplace jamais une bonne image par le logo", () => {
  it("refusé (le cas de la boutique au logo) : résultat de Google Lens, page produit dont l'og:image est le logo blanc → aucune `image`, la grande image de Lens reste", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(`${PRODUCT_TYPE}${og(NEUTRAL_LOGO)}`) } : { status: 200, headers: JPEG, body: logo });
    const db = seeded(LENS);
    const server = await app(db);
    const body = (await photos(server)).json();
    expect(body.image).toBeUndefined();
    expect(db.table("product_matches")[0]!.image_hd_url).toBe(LENS);
    await server.close();
  });

  it("refusé : sans grande image (vignette de Google seulement), le logo blanc n'est ni rendu ni rangé", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(`${PRODUCT_TYPE}${og(NEUTRAL_LOGO)}`) } : { status: 200, headers: JPEG, body: logo });
    const db = seeded(null);
    const server = await app(db);
    const body = (await photos(server)).json();
    expect(body.image).toBeUndefined();
    expect(db.table("product_matches")[0]!.image_hd_url).toBeNull();
    await server.close();
  });

  it("refusé : une vraie photo, mais d'une autre famille que la grande image de Lens → l'image de Lens reste", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(`${PRODUCT_TYPE}${og(NEUTRAL_LOGO)}`) } : { status: 200, headers: JPEG, body: darkPhoto });
    const server = await app(seeded(LENS));
    expect((await photos(server)).json().image).toBeUndefined();
    await server.close();
    expect(mayReplaceShownImage(NEUTRAL_LOGO, { imageHdUrl: LENS })).toBe(false);
    expect(mayReplaceShownImage(NEUTRAL_LOGO, { imageHdUrl: null })).toBe(true);
  });

  it("permis : la photo du produit, de la même famille que celle de Lens, plus grande → rendue (l'app peut la montrer)", async () => {
    answer = (url) => (url.startsWith(PAGE) ? { status: 200, headers: HTML, body: Buffer.from(ld({ "@type": "Product", image: [PRODUCT_2, LENS] })) } : { status: 200, headers: JPEG, body: darkPhoto });
    const db = seeded(LENS);
    const server = await app(db);
    const body = (await photos(server)).json();
    expect(body.image).toEqual({ url: PRODUCT_2, width: 1200, height: 1500 });
    // Une grande image déjà rangée n'est jamais remplacée dans la base.
    expect(db.table("product_matches")[0]!.image_hd_url).toBe(LENS);
    await server.close();
  });
});
