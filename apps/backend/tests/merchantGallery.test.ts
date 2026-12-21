import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 4, point 7 (« qu'on puisse regarder à droite, en balayant
// à droite, quelles sont les autres images du site » ; précision : « fait dès
// maintenant ») : la galerie d'une pièce, lue à la demande sur la page
// publique de la boutique, derrière MERCHANT_GALLERY_ENABLED (éteint par
// défaut). SANS base ni réseau : résolutions de noms et réponses des sites
// simulées, base en mémoire, propriété du résultat simulée (findOwnMatch).
const { httpsRequest, switches } = vi.hoisted(() => ({ httpsRequest: vi.fn(), switches: { gallery: false, results: false } }));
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
        key === "MERCHANT_GALLERY_ENABLED" ? switches.gallery : key === "MERCHANT_IMAGE_RESULTS_ENABLED" ? switches.results : target[key as keyof typeof target],
    }),
  };
});
vi.mock("../src/lib/ownMatches.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/ownMatches.js")>();
  return { ...original, findOwnMatch: vi.fn() };
});

import { PRODUCT_MATCH_PHOTOS_MAX } from "@monapp/shared-types";
import { DatabaseReadError } from "../src/lib/validation.js";
import { findOwnMatch } from "../src/lib/ownMatches.js";
import {
  GALLERY_MEMORY_MAX_CHARS,
  GALLERY_MEMORY_MAX_ENTRIES,
  GALLERY_MEMORY_MS,
  MERCHANT_GALLERY_CANDIDATES_MAX,
  extractMerchantImageUrl,
  extractMerchantImageUrls,
  galleryMemoryStats,
  rememberGallery,
  rememberedGallery,
  resetMerchantImageMemory,
  upgradeResultMerchantImages,
} from "../src/lib/merchantImage.js";
import { GALLERY_READS_PER_MINUTE, PRODUCT_MATCH_PHOTOS_RESPONSE, galleryPhotos, productMatchPhotos, resetGalleryReads, sameShopHost } from "../src/lib/merchantGallery.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { fakeSupabase } from "./fakeSupabase.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import productMatchesRoutes from "../src/routes/productMatches.js";

const ownMatchMock = vi.mocked(findOwnMatch);

const PAGE = "https://www.boutique.example/veste";
const THUMB = "https://encrypted-tbn0.gstatic.com/images?q=tbn:veste";
const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "a0000000-0000-4000-8000-000000000002";
const MATCH = "f0000000-0000-4000-8000-000000000001";
const OTHER = "f0000000-0000-4000-8000-000000000002";
const HTML = { "content-type": "text/html; charset=utf-8" };

type Answer = { status: number; headers?: Record<string, string>; body?: Buffer };
let answer: (url: string) => Answer = () => ({ status: 404 });
let held: (() => void)[] | null = null;

beforeAll(() => {
  httpsRequest.mockImplementation((url: URL, _options: unknown, callback: (response: Readable) => void) => {
    const req = Object.assign(new EventEmitter(), {
      end: () => {
        const send = () => {
          const a = answer(String(url));
          callback(Object.assign(Readable.from(a.body ? [a.body] : []), { statusCode: a.status, headers: a.headers ?? {} }));
        };
        if (held) held.push(send);
        else setImmediate(send);
      },
    });
    return req;
  });
});

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const page = (head: string) => Buffer.from(`<!doctype html><html><head>${head}</head><body>…</body></html>`);
const photo = (n: number, host = "www.boutique.example") => `https://${host}/media/veste-${n}.jpg`;

beforeEach(() => {
  httpsRequest.mockClear();
  resetMerchantImageMemory();
  resetGalleryReads();
  switches.gallery = false;
  switches.results = false;
  held = null;
  ownMatchMock.mockReset();
  answer = () => ({ status: 200, headers: HTML, body: page(ld({ "@type": "Product", image: [photo(1), photo(2), photo(3)] })) });
});

describe("toutes les photos annoncées par une page (extractMerchantImageUrls)", () => {
  it("permis : toute la liste « image » du premier Product en JSON-LD, dans l'ordre", () => {
    const html = ld({ "@graph": [{ "@type": "WebSite", image: photo(9) }, { "@type": "Product", image: [photo(1), { url: photo(2) }, { contentUrl: photo(3) }] }] });
    expect(extractMerchantImageUrls(html, PAGE)).toEqual([photo(1), photo(2), photo(3)]);
    // L'extraction existante ne change pas : la première seulement.
    expect(extractMerchantImageUrl(html, PAGE)).toBe(photo(1));
  });

  it("permis : les photos du produit d'abord (retours du build 5), puis les og:image ; refusé : un doublon (même adresse, ou au fragment près) n'est gardé qu'une fois", () => {
    const html = `<meta property="og:image" content="${photo(1)}"><meta property="og:image" content="/media/veste-2.jpg"><meta property="og:image" content="${photo(1)}#zoom">${ld({
      "@type": "Product",
      image: [photo(2), photo(3)],
    })}`;
    expect(extractMerchantImageUrls(html, PAGE)).toEqual([photo(2), photo(3), photo(1)]);
  });

  it("refusé : http://, data:, localhost, une adresse IP en chiffres, un port, une adresse trop longue ; permis : « //cdn » devient https", () => {
    const long = `https://www.boutique.example/${"a".repeat(2100)}.jpg`;
    const html = ld({
      "@type": "Product",
      image: ["http://www.boutique.example/a.jpg", "data:image/png;base64,AAAA", "https://localhost/a.jpg", "https://10.0.0.5/a.jpg", "https://[::1]/a.jpg", "https://www.boutique.example:8443/a.jpg", long, "//www.boutique.example/b.jpg"],
    });
    expect(extractMerchantImageUrls(html, PAGE)).toEqual(["https://www.boutique.example/b.jpg"]);
  });

  it("au plus MERCHANT_GALLERY_CANDIDATES_MAX adresses gardées par page", () => {
    const html = ld({ "@type": "Product", image: Array.from({ length: 40 }, (_, n) => photo(n)) });
    expect(extractMerchantImageUrls(html, PAGE)).toHaveLength(MERCHANT_GALLERY_CANDIDATES_MAX);
  });

  it("refusé : un bloc JSON-LD jamais fermé ou une balise géante ne bloquent pas la lecture (et ne donnent rien)", () => {
    const started = Date.now();
    const open = `<script type="application/ld+json">${"{".repeat(200_000)}`;
    const giant = `<meta property="og:image" content="${photo(1)}" data-x="${"x".repeat(300_000)}">`;
    const noise = `<meta ${"a ".repeat(200_000)}>`;
    expect(extractMerchantImageUrls(open, PAGE)).toEqual([]);
    expect(extractMerchantImageUrls(giant + noise, PAGE)).toEqual([]);
    // Permis : la balise normale après la balise géante est lue.
    expect(extractMerchantImageUrls(`${giant}<meta property="og:image" content="${photo(2)}">`, PAGE)).toEqual([photo(2)]);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("le garde-fou d'hôte (sameShopHost)", () => {
  it.each([
    ["www.boutique.com", "www.boutique.com"],
    ["boutique.com", "www.boutique.com"],
    ["www.boutique.com", "boutique.com"],
    ["images.boutique.com", "www.boutique.com"],
    ["images.boutique.com", "boutique.com"],
    ["cdn.boutique.co.uk", "www.boutique.co.uk"],
  ])("permis : une photo sur « %s » pour l'hôte « %s »", (photoHost, anchor) => {
    expect(sameShopHost(photoHost, anchor)).toBe(true);
  });

  it.each([
    ["autre.com", "www.boutique.com"],
    ["boutique.com.evil.net", "www.boutique.com"],
    ["evilboutique.com", "boutique.com"],
    ["a.b.boutique.com", "www.boutique.com"],
    ["images.boutique.com", "shop.boutique.com"],
    ["boutique.com", "shop.boutique.com"],
    ["tracker.example", "localhost"],
    ["", "www.boutique.com"],
  ])("refusé : une photo sur « %s » pour l'hôte « %s »", (photoHost, anchor) => {
    expect(sameShopHost(photoHost, anchor)).toBe(false);
  });
});

describe("les photos rendues pour un résultat (galleryPhotos)", () => {
  const shown = { imageUrl: THUMB, imageHdUrl: null };

  it("permis : le site de la page et l'hôte de la grande image déjà affichée ; refusé : tout autre hôte", () => {
    const pageData = {
      photos: [photo(1), photo(2, "images.boutique.example"), photo(3, "pixel.tiers.example"), photo(4, "cdn.hebergeur.example"), photo(5, "encrypted-tbn0.gstatic.com")],
      pageHosts: ["www.boutique.example"],
    };
    expect(galleryPhotos(pageData, shown)).toEqual({ photos: [photo(1), photo(2, "images.boutique.example")], counts: { found: 5, kept: 2, refusedByHost: 3 } });
    // Grande image déjà affichée chez l'hébergeur : ses photos passent ; la vignette de Google n'ouvre jamais son hôte.
    const withHd = galleryPhotos(pageData, { imageUrl: THUMB, imageHdUrl: photo(4, "cdn.hebergeur.example") });
    expect(withHd.photos).toEqual([photo(4, "cdn.hebergeur.example"), photo(1), photo(2, "images.boutique.example")]);
    expect(withHd.counts.refusedByHost).toBe(2);
  });

  it("permis : l'image déjà affichée vient en premier quand elle figure dans la liste ; refusé : sinon, rien n'est ajouté", () => {
    const pageData = { photos: [photo(1), photo(2), photo(3)], pageHosts: ["www.boutique.example"] };
    expect(galleryPhotos(pageData, { imageUrl: THUMB, imageHdUrl: photo(3) }).photos).toEqual([photo(3), photo(1), photo(2)]);
    expect(galleryPhotos(pageData, { imageUrl: THUMB, imageHdUrl: photo(7) }).photos).toEqual([photo(1), photo(2), photo(3)]);
  });

  it("permis : 9 photos → les 6 premières ; la réponse passe la vérification zod", () => {
    const pageData = { photos: Array.from({ length: 9 }, (_, n) => photo(n)), pageHosts: ["www.boutique.example"] };
    const { photos } = galleryPhotos(pageData, shown);
    expect(photos).toEqual(Array.from({ length: PRODUCT_MATCH_PHOTOS_MAX }, (_, n) => photo(n)));
    expect(PRODUCT_MATCH_PHOTOS_RESPONSE.safeParse({ photos }).success).toBe(true);
  });

  it("refusé par la vérification zod : http, doublon, plus de 6, champ inconnu", () => {
    expect(PRODUCT_MATCH_PHOTOS_RESPONSE.safeParse({ photos: ["http://a.example/x.jpg"] }).success).toBe(false);
    expect(PRODUCT_MATCH_PHOTOS_RESPONSE.safeParse({ photos: [photo(1), photo(1)] }).success).toBe(false);
    expect(PRODUCT_MATCH_PHOTOS_RESPONSE.safeParse({ photos: Array.from({ length: 7 }, (_, n) => photo(n)) }).success).toBe(false);
    expect(PRODUCT_MATCH_PHOTOS_RESPONSE.safeParse({ photos: [], extra: 1 }).success).toBe(false);
  });
});

describe("la mémoire de la galerie : 24 h, bornée en nombre ET en taille", () => {
  it("permis : relue dans les 24 h ; refusé : oubliée après", () => {
    rememberGallery(PAGE, { photos: [photo(1)], pageHosts: ["www.boutique.example"] }, 1_000);
    expect(rememberedGallery(PAGE, 1_000 + GALLERY_MEMORY_MS - 1)?.photos).toEqual([photo(1)]);
    expect(rememberedGallery(PAGE, 1_000 + GALLERY_MEMORY_MS)).toBeNull();
    expect(galleryMemoryStats()).toEqual({ entries: 0, chars: 0 });
  });

  it("au plus GALLERY_MEMORY_MAX_ENTRIES pages : les plus anciennes oubliées d'abord", () => {
    for (let n = 0; n <= GALLERY_MEMORY_MAX_ENTRIES; n++) rememberGallery(`https://b${n}.example/p`, { photos: [], pageHosts: [] });
    expect(galleryMemoryStats().entries).toBe(GALLERY_MEMORY_MAX_ENTRIES);
    expect(rememberedGallery("https://b0.example/p")).toBeNull();
    expect(rememberedGallery(`https://b${GALLERY_MEMORY_MAX_ENTRIES}.example/p`)).not.toBeNull();
  });

  it("au plus GALLERY_MEMORY_MAX_CHARS caractères pour toutes les pages", () => {
    const big = Array.from({ length: 12 }, (_, n) => `https://www.boutique.example/${String(n).padStart(4, "0")}${"a".repeat(2000)}.jpg`);
    for (let n = 0; n < 200; n++) rememberGallery(`https://b${n}.example/p`, { photos: big, pageHosts: ["www.boutique.example"] });
    const stats = galleryMemoryStats();
    expect(stats.chars).toBeLessThanOrEqual(GALLERY_MEMORY_MAX_CHARS);
    expect(stats.entries).toBeLessThan(200);
    expect(rememberedGallery("https://b199.example/p")).not.toBeNull();
  });
});

// La vraie route, sur une fausse base.
describe("GET /api/product-matches/:id/photos", () => {
  let lines: string[] = [];

  async function photoApp(db = fakeSupabase()): Promise<FastifyInstance> {
    const app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } } });
    app.decorate("supabaseAdmin", db.db as unknown as FastifyInstance["supabaseAdmin"]);
    app.decorateRequest("user", null);
    app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
      const user = request.headers["x-test-user"];
      if (typeof user !== "string") return reply.code(401).send({ error: "unauthorized", message: "Jeton manquant." });
      request.user = { id: user, email: null };
    });
    await app.register(rateLimitPlugin);
    await app.register(productMatchesRoutes);
    await app.ready();
    return app;
  }

  function seeded(match: Record<string, unknown> = {}) {
    const db = fakeSupabase();
    db.table("product_matches").push({ id: MATCH, image_url: THUMB, image_hd_url: null, merchant_url: PAGE, ...match });
    ownMatchMock.mockImplementation(async (_fastify, userId, matchId) =>
      userId === ALICE && matchId === MATCH ? { id: MATCH, imageUrl: THUMB, merchantUrl: String(match.merchant_url ?? PAGE), merchantName: "Boutique" } : null
    );
    return db;
  }

  const ask = (app: FastifyInstance, user = ALICE, id = MATCH) => app.inject({ method: "GET", url: `/api/product-matches/${id}/photos`, headers: { "x-test-user": user } });

  beforeEach(() => {
    lines = [];
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refusé : interrupteur éteint → { photos: [] }, aucune lecture de la base ni d'aucune page", async () => {
    const app = await photoApp(seeded());
    const res = await ask(app);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ photos: [] });
    expect(ownMatchMock).not.toHaveBeenCalled();
    expect(httpsRequest).not.toHaveBeenCalled();
    await app.close();
  });

  it("permis : interrupteur allumé, la propriétaire reçoit les photos de la page de la boutique", async () => {
    switches.gallery = true;
    const app = await photoApp(seeded());
    const res = await ask(app);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ photos: [photo(1), photo(2), photo(3)] });
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    expect(String(httpsRequest.mock.calls[0]![0])).toBe(PAGE);
    await app.close();
  });

  it("refusé : un autre membre reçoit 404, exactement comme un résultat inexistant ; aucune page lue", async () => {
    switches.gallery = true;
    const app = await photoApp(seeded());
    const other = await ask(app, BOB);
    const missing = await ask(app, ALICE, OTHER);
    expect(other.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(other.body).toBe(missing.body);
    expect(other.json()).toEqual({ error: "product_match_not_found", message: "Produit introuvable." });
    expect(httpsRequest).not.toHaveBeenCalled();
    await app.close();
  });

  it("refusé : identifiant mal formé → 400, comme les autres routes ; sans compte → 401", async () => {
    switches.gallery = true;
    const app = await photoApp(seeded());
    expect((await ask(app, ALICE, "pas-un-identifiant")).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: `/api/product-matches/${MATCH}/photos` })).statusCode).toBe(401);
    await app.close();
  });

  it("permis : la grande image déjà affichée vient en premier ; refusé : une photo chez un tiers n'est jamais rendue", async () => {
    switches.gallery = true;
    answer = () => ({ status: 200, headers: HTML, body: page(ld({ "@type": "Product", image: [photo(1), photo(2, "pixel.tiers.example"), photo(3)] })) });
    const app = await photoApp(seeded({ image_hd_url: photo(3) }));
    expect((await ask(app)).json()).toEqual({ photos: [photo(3), photo(1)] });
    await app.close();
  });

  it("permis : une seconde demande dans les 24 h est servie par la mémoire, sans relire la page", async () => {
    switches.gallery = true;
    const app = await photoApp(seeded());
    await ask(app);
    const again = await ask(app);
    expect(again.json()).toEqual({ photos: [photo(1), photo(2), photo(3)] });
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("permis : deux demandes en même temps pour la même page attendent la même lecture", async () => {
    switches.gallery = true;
    const app = await photoApp(seeded());
    held = [];
    const both = Promise.all([ask(app), ask(app)]);
    await vi.waitFor(() => expect(held!.length).toBe(1));
    for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    const sends = held;
    held = null;
    sends.forEach((send) => send());
    const [a, b] = await both;
    expect(a.json()).toEqual(b.json());
    expect(a.json().photos).toHaveLength(3);
    await app.close();
  });

  describe("une page déjà en cours de lecture pour la grande image n'est pas lue deux fois (décision 7)", () => {
    const poolLog = { info: vi.fn(), warn: vi.fn() } as unknown as FastifyBaseLogger;
    let portrait: Buffer;
    beforeAll(async () => {
      portrait = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "#203040" } }).jpeg().toBuffer();
    });
    const pageRequests = () => httpsRequest.mock.calls.filter((call) => String(call[0]) === PAGE).length;
    async function release() {
      for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
      const sends = held!;
      held = null;
      sends.forEach((send) => send());
    }

    it("permis : la galerie demandée pendant la lecture du pool attend cette lecture : une seule requête à la boutique, sans place du plafond", async () => {
      switches.gallery = true;
      switches.results = true;
      answer = (url) =>
        !url.includes("/media/")
          ? { status: 200, headers: HTML, body: page(ld({ "@type": "Product", image: [photo(1), photo(2), photo(3)] })) }
          : { status: 200, headers: { "content-type": "image/jpeg" }, body: portrait };
      const db = seeded();
      const app = await photoApp(db);
      held = [];
      const pool = upgradeResultMerchantImages({ supabaseAdmin: db.db } as unknown as FastifyInstance, poolLog, [{ id: MATCH, merchant_url: PAGE }]);
      await vi.waitFor(() => expect(held!.length).toBe(1));
      const gallery = ask(app);
      await release();
      expect((await gallery).json()).toEqual({ photos: [photo(1), photo(2), photo(3)] });
      await pool;
      expect(pageRequests()).toBe(1);
      // Aucune place du plafond prise : il en reste GALLERY_READS_PER_MINUTE.
      let n = 0;
      ownMatchMock.mockImplementation(async () => ({ id: MATCH, imageUrl: THUMB, merchantUrl: `https://www.boutique.example/q${n++}`, merchantName: null }));
      for (let i = 0; i < GALLERY_READS_PER_MINUTE; i++) expect((await ask(app)).json().photos.length).toBeGreaterThan(0);
      await app.close();
    });

    it("refusé : la lecture du pool lancée pendant celle de la galerie ne redemande pas la page à la boutique", async () => {
      switches.gallery = true;
      switches.results = true;
      answer = (url) =>
        url === PAGE
          ? { status: 200, headers: HTML, body: page(`<meta property="og:type" content="product"><meta property="og:image" content="${photo(1)}">`) }
          : { status: 200, headers: { "content-type": "image/jpeg" }, body: portrait };
      const db = seeded();
      const app = await photoApp(db);
      held = [];
      const gallery = ask(app);
      await vi.waitFor(() => expect(held!.length).toBe(1));
      const pool = upgradeResultMerchantImages({ supabaseAdmin: db.db } as unknown as FastifyInstance, poolLog, [{ id: MATCH, merchant_url: PAGE }]);
      await release();
      expect((await gallery).json()).toEqual({ photos: [photo(1)] });
      expect(await pool).toMatchObject({ written: 1 });
      expect(pageRequests()).toBe(1);
      await app.close();
    });
  });

  it("permis : l'adresse de la grande image arrivée APRÈS une première demande ouvre son hôte à la demande suivante, servie par la mémoire (contrat 9b : rappeler la route quand imageHdUrl change)", async () => {
    switches.gallery = true;
    const cdn = (n: number) => photo(n, "cdn.hebergeur.example");
    answer = () => ({ status: 200, headers: HTML, body: page(ld({ "@type": "Product", image: [cdn(1), cdn(2)] })) });
    const db = seeded();
    const app = await photoApp(db);
    // Refusé : grande image pas encore écrite, les photos chez l'hébergeur ne passent pas le garde-fou.
    expect((await ask(app)).json()).toEqual({ photos: [] });
    // Permis : le pool a écrit image_hd_url ; la route relit la ligne, pas la page.
    db.table("product_matches")[0]!.image_hd_url = cdn(2);
    expect((await ask(app)).json()).toEqual({ photos: [cdn(2), cdn(1)] });
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("refusé : plafond de la minute atteint → { photos: [] }, aucune lecture ; permis : sous le plafond, lue", async () => {
    switches.gallery = true;
    const db = seeded();
    const app = await photoApp(db);
    // Chaque demande vise une page différente : la mémoire ne sert pas.
    let n = 0;
    ownMatchMock.mockImplementation(async () => ({ id: MATCH, imageUrl: THUMB, merchantUrl: `https://www.boutique.example/p${n++}`, merchantName: null }));
    for (let i = 0; i < GALLERY_READS_PER_MINUTE; i++) expect((await ask(app)).json().photos.length).toBeGreaterThan(0);
    expect(httpsRequest).toHaveBeenCalledTimes(GALLERY_READS_PER_MINUTE);
    const over = await ask(app);
    expect(over.statusCode).toBe(200);
    expect(over.json()).toEqual({ photos: [] });
    expect(httpsRequest).toHaveBeenCalledTimes(GALLERY_READS_PER_MINUTE);
    // Le plafond n'est pas gardé comme une galerie vide : la page sera lue plus tard.
    expect(rememberedGallery(`https://www.boutique.example/p${GALLERY_READS_PER_MINUTE}`)).toBeNull();
    await app.close();
  });

  it("refusé : une page de Google, ou en http, n'est jamais lue", async () => {
    switches.gallery = true;
    for (const merchantUrl of ["https://www.google.com/shopping/product/123", "http://www.boutique.example/veste"]) {
      const app = await photoApp(seeded({ merchant_url: merchantUrl }));
      const res = await ask(app);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ photos: [] });
      await app.close();
    }
    expect(httpsRequest).not.toHaveBeenCalled();
  });

  it("refusé : page illisible (403, pas du HTML) → { photos: [] }, gardé 24 h (la boutique n'est pas relue) ; jamais une erreur", async () => {
    switches.gallery = true;
    answer = () => ({ status: 403 });
    const app = await photoApp(seeded());
    expect((await ask(app)).json()).toEqual({ photos: [] });
    expect((await ask(app)).json()).toEqual({ photos: [] });
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("refusé : base indisponible → 200 { photos: [] }, jamais une erreur visible", async () => {
    switches.gallery = true;
    const app = await photoApp(seeded());
    ownMatchMock.mockRejectedValue(new DatabaseReadError("Lecture d'un résultat de recherche impossible"));
    const res = await ask(app);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ photos: [] });
    expect(httpsRequest).not.toHaveBeenCalled();
    await app.close();
  });

  it("limite du membre : 60 demandes par heure, puis { photos: [] } (jamais 429), sans lecture", async () => {
    switches.gallery = true;
    vi.stubEnv("NODE_ENV", "development");
    const app = await photoApp(seeded());
    expect(RATE_LIMITS.productMatchPhotos).toEqual({ max: 60, windowMs: 60 * 60 * 1000 });
    for (let i = 0; i < RATE_LIMITS.productMatchPhotos.max; i++) expect((await ask(app)).json().photos).toHaveLength(3);
    resetMerchantImageMemory();
    const over = await ask(app);
    expect(over.statusCode).toBe(200);
    expect(over.json()).toEqual({ photos: [] });
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    // Permis : un autre membre n'est pas touché par la limite d'Alice.
    ownMatchMock.mockResolvedValue({ id: MATCH, imageUrl: THUMB, merchantUrl: PAGE, merchantName: null });
    expect((await ask(app, BOB)).json().photos).toHaveLength(3);
    await app.close();
  });

  it("le journal ne porte que des nombres : ni adresse, ni hôte, ni identifiant", async () => {
    switches.gallery = true;
    answer = () => ({ status: 200, headers: HTML, body: page(ld({ "@type": "Product", image: [photo(1), photo(2, "pixel.tiers.example")] })) });
    const app = await photoApp(seeded());
    await ask(app);
    const gallery = lines.filter((line) => line.includes("Galerie"));
    expect(gallery).toHaveLength(1);
    expect(JSON.parse(gallery[0]!)).toMatchObject({ found: 2, kept: 1, refusedByHost: 1 });
    for (const secret of ["boutique", "tiers", "veste", MATCH, ALICE, "https"]) expect(gallery[0]).not.toContain(secret);
    await app.close();
  });
});

describe("la lecture déjà faite après une recherche remplit la mémoire, sans rien lire de plus", () => {
  const log = { info: vi.fn(), warn: vi.fn() } as unknown as FastifyBaseLogger;
  let portrait: Buffer;
  beforeAll(async () => {
    portrait = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "#203040" } }).jpeg().toBuffer();
  });

  function poolAnswers() {
    answer = (url) =>
      url === PAGE
        ? { status: 200, headers: HTML, body: page(`<meta property="og:image" content="${photo(1)}">${ld({ "@type": "Product", image: [photo(1), photo(2)] })}`) }
        : { status: 200, headers: { "content-type": "image/jpeg" }, body: portrait };
  }

  it("permis : galerie allumée, la page lue pour la grande image du résultat est gardée ; la route ne la relit pas", async () => {
    switches.gallery = true;
    switches.results = true;
    poolAnswers();
    const db = fakeSupabase();
    db.table("product_matches").push({ id: MATCH, image_url: THUMB, image_hd_url: null, merchant_url: PAGE });
    await upgradeResultMerchantImages({ supabaseAdmin: db.db } as unknown as FastifyInstance, log, [{ id: MATCH, merchant_url: PAGE }]);
    expect(httpsRequest).toHaveBeenCalledTimes(2); // la page, puis l'image vérifiée
    expect(rememberedGallery(PAGE)).toEqual({ photos: [photo(1), photo(2)], pageHosts: ["www.boutique.example"] });
  });

  it("refusé : galerie éteinte, rien n'est gardé", async () => {
    switches.results = true;
    poolAnswers();
    const db = fakeSupabase();
    db.table("product_matches").push({ id: MATCH, image_url: THUMB, image_hd_url: null, merchant_url: PAGE });
    await upgradeResultMerchantImages({ supabaseAdmin: db.db } as unknown as FastifyInstance, log, [{ id: MATCH, merchant_url: PAGE }]);
    expect(galleryMemoryStats()).toEqual({ entries: 0, chars: 0 });
  });
});

describe("productMatchPhotos, sans la route", () => {
  const log = { info: vi.fn(), warn: vi.fn() } as unknown as FastifyBaseLogger;
  const match = { merchantUrl: PAGE, imageUrl: THUMB, imageHdUrl: null };

  it("refusé : interrupteur éteint → [], aucune lecture, même avec une galerie déjà en mémoire", async () => {
    rememberGallery(PAGE, { photos: [photo(1), photo(2)], pageHosts: ["www.boutique.example"] });
    expect(await productMatchPhotos(match, log)).toEqual([]);
    expect(httpsRequest).not.toHaveBeenCalled();
  });

  it("permis : interrupteur allumé → les photos", async () => {
    switches.gallery = true;
    expect(await productMatchPhotos(match, log)).toEqual([photo(1), photo(2), photo(3)]);
  });
});

describe("contrat écrit dans le code", () => {
  const route = readFileSync(join(__dirname, "../src/routes/productMatches.ts"), "utf8");
  it("la route vérifie l'interrupteur AVANT toute lecture, puis la limite du membre, puis la propriété (findOwnMatch)", () => {
    const off = route.indexOf("if (!merchantGalleryEnabled()) return reply.send(NO_PHOTOS);");
    const limit = route.indexOf('consumeRateLimit(request, "productMatchPhotos")');
    const own = route.indexOf("findOwnMatch(fastify, request.user!.id, params.id)");
    expect(off).toBeGreaterThan(0);
    expect(limit).toBeGreaterThan(off);
    expect(own).toBeGreaterThan(limit);
    expect(route).toContain('config: { rateLimitName: "productMatchPhotos" as const }');
  });
});
