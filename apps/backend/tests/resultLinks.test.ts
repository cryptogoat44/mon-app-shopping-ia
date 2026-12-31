import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import sharp from "sharp";
import type { FastifyBaseLogger } from "fastify";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Décision du fondateur du 30 décembre 2026 : « quand je clique sur le lien, ce
// n'est pas le bon […] je veux tomber sur le bon site qui renvoie la bonne
// photo ». Derrière RESULT_LINK_CHECK_ENABLED (allumé par défaut depuis le 31 décembre 2026). SANS base ni
// réseau : réponses des boutiques simulées, noms inventés.
const { httpsRequest, switches } = vi.hoisted(() => ({ httpsRequest: vi.fn(), switches: { links: true, facts: true } }));
vi.mock("node:https", () => ({ default: { request: httpsRequest } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return {
    env: new Proxy(original.env, {
      get: (target, key) =>
        key === "RESULT_LINK_CHECK_ENABLED"
          ? switches.links
          : key === "MERCHANT_PAGE_FACTS_ENABLED" || key === "MERCHANT_GALLERY_ENABLED"
            ? switches.facts
            : target[key as keyof typeof target],
    }),
  };
});

import type { Resolver } from "../src/lib/publicImage.js";
import { NOTHING_OWNED, shownProposal } from "../src/lib/keptPieces.js";
import { rememberedGallery, resetMerchantImageMemory } from "../src/lib/merchantImage.js";
import { CLEARLY_DIFFERENT, photoPrint, printDistance } from "../src/lib/photoPrint.js";
import {
  LINK_CHECK_FIRST,
  badLinksLast,
  linkIssue,
  namesAnotherPiece,
  namesAnotherPieceSameLanguage,
  pageLanguage,
  queueLinkChecks,
  rememberLink,
  resetResultLinks,
  saysMissing,
  sentToHomeOrList,
  withCheckedLinks,
} from "../src/lib/resultLinks.js";
import { displayedSection, toProductSearch, type MatchRow, type SearchRow } from "../src/lib/searchRows.js";

const PUBLIC: Resolver = async () => [{ address: "93.184.215.14", family: 4 }];
const HTML = { "content-type": "text/html; charset=utf-8" };
const JPEG = { "content-type": "image/jpeg" };
const log = { info: vi.fn(), warn: vi.fn() } as unknown as FastifyBaseLogger;

type Answer = { status: number; headers?: Record<string, string>; body?: Buffer };
let answer: (url: string) => Answer | null = () => ({ status: 404 });
const requested = () => httpsRequest.mock.calls.map((call) => String(call[0]));
const flush = async () => {
  for (let i = 0; i < 60; i++) await new Promise((done) => setImmediate(done));
};

/** Deux photos vraiment différentes : des bandes, dans un sens puis dans l'autre. */
async function stripes(width: number, height: number, seed: number): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels[y * width + x] = Math.round(127 + 120 * Math.sin((x / width) * seed + (y / height) * (9 - seed)));
  }
  return sharp(pixels, { raw: { width, height, channels: 1 } }).jpeg().toBuffer();
}
let jacket: Buffer;
let jacketThumb: Buffer;
let lamp: Buffer;

beforeAll(async () => {
  jacket = await stripes(900, 1200, 7);
  jacketThumb = await sharp(jacket).resize(180).jpeg({ quality: 60 }).toBuffer();
  lamp = await stripes(800, 800, 2.4);
});

const product = (name: string, photos: string[], extra = "") =>
  `<html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify({ "@type": "Product", name, image: photos, offers: { "@type": "Offer", price: "129", priceCurrency: "EUR", availability: "https://schema.org/InStock" } })}</script></head><body><h1>${name}</h1>${extra}</body></html>`;
const html = (body: string): Answer => ({ status: 200, headers: HTML, body: Buffer.from(body) });
const link = (n: number, more: Partial<{ merchantUrl: string; productName: string; imageUrl: string }> = {}) => ({
  merchantUrl: `https://boutique-${n}.example/p/veste-laine-aubépine-${n}`,
  productName: "Veste en laine Aubépine",
  imageUrl: "https://vignettes.example/veste.jpg",
  ...more,
});

/** Les pages données ; robots.txt absent ; les photos selon leur nom. */
function shops(pages: Record<string, Answer | null>) {
  answer = (url) => {
    if (url.endsWith("/robots.txt")) return pages[url] ?? { status: 404 };
    if (url in pages) return pages[url]!;
    if (url.includes("lampe")) return { status: 200, headers: JPEG, body: lamp };
    if (url.startsWith("https://vignettes.example")) return { status: 200, headers: JPEG, body: jacketThumb };
    if (url.endsWith(".jpg")) return { status: 200, headers: JPEG, body: jacket };
    return html(product("Veste en laine Aubépine", ["https://photos.example/veste-1.jpg"]));
  };
}

beforeEach(() => {
  httpsRequest.mockReset();
  httpsRequest.mockImplementation((url: URL, _options: unknown, callback: (response: Readable) => void) =>
    Object.assign(new EventEmitter(), {
      end: () =>
        setImmediate(() => {
          const a = answer(String(url));
          if (!a) return; // La boutique ne répond jamais.
          callback(Object.assign(Readable.from(a.body ? [a.body] : []), { statusCode: a.status, headers: a.headers ?? {} }));
        }),
    })
  );
  resetMerchantImageMemory();
  resetResultLinks();
  switches.links = true;
  switches.facts = true;
  vi.mocked(log.info).mockClear();
  shops({});
});

const urls = (matches: readonly { merchantUrl: string }[]) => matches.map((match) => match.merchantUrl);

describe("interrupteur RESULT_LINK_CHECK_ENABLED", () => {
  // Décision écrite du fondateur, 31 décembre 2026 : « allumer le contrôle qui repousse les pages mortes ou la mauvaise pièce ».
  it("allumé sans rien régler ; seule la valeur exacte \"false\" le coupe", () => {
    const source = readFileSync(new URL("../src/env.ts", import.meta.url), "utf8");
    expect(source).toMatch(/RESULT_LINK_CHECK_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value !== "false"\)/);
  });

  it("éteint : rien n'est lu, l'ordre reçu, aucun défaut connu", async () => {
    switches.links = false;
    const matches = [link(1), link(2)];
    rememberLink(matches[0]!.merchantUrl, "gone");
    expect(await withCheckedLinks(matches, log, { resolver: PUBLIC })).toEqual({ matches, changed: false });
    queueLinkChecks(matches, log);
    await flush();
    expect(httpsRequest).not.toHaveBeenCalled();
    expect(linkIssue(matches[0]!.merchantUrl)).toBeNull();
    expect(badLinksLast(matches, (match) => match.merchantUrl)).toEqual(matches);
  });
});

describe("les premières propositions, avant de les montrer", () => {
  it("bons liens : ordre gardé ; prix, stock et photos déjà en mémoire, sans seconde lecture", async () => {
    const matches = [link(1), link(2)];
    expect(await withCheckedLinks(matches, log, { resolver: PUBLIC })).toEqual({ matches, changed: false });
    const facts = rememberedGallery(matches[0]!.merchantUrl)?.facts;
    expect(facts?.offer).toMatchObject({ price: 129, currency: "EUR" });
    const count = requested().length;
    await withCheckedLinks(matches, log, { resolver: PUBLIC });
    expect(requested()).toHaveLength(count);
  });

  it("page disparue (404) et page renvoyée vers l'accueil : à la fin, dans leur ordre ; rien n'est retiré", async () => {
    const matches = [link(1), link(2), link(3), link(4)];
    shops({
      [new URL(matches[0]!.merchantUrl).toString()]: { status: 404 },
      [new URL(matches[1]!.merchantUrl).toString()]: { status: 302, headers: { location: "https://boutique-2.example/" } },
      "https://boutique-2.example/": html("<title>Accueil</title>"),
    });
    const result = await withCheckedLinks(matches, log, { resolver: PUBLIC });
    expect(urls(result.matches)).toEqual(urls([matches[2]!, matches[3]!, matches[0]!, matches[1]!]));
    expect(result.changed).toBe(true);
    expect([linkIssue(matches[0]!.merchantUrl), linkIssue(matches[1]!.merchantUrl)]).toEqual(["gone", "elsewhere"]);
  });

  it("page de gros : quitte la liste ; jamais si c'est la seule proposition", async () => {
    const gros = html("<title>Veste</title><p>Min. order: 200 pieces</p><a>Request a quote</a>");
    const matches = [link(1), link(2)];
    shops({ [new URL(matches[0]!.merchantUrl).toString()]: gros });
    expect(urls((await withCheckedLinks(matches, log, { resolver: PUBLIC })).matches)).toEqual([matches[1]!.merchantUrl]);
    expect(await withCheckedLinks([matches[0]!], log, { resolver: PUBLIC })).toEqual({ matches: [matches[0]], changed: false });
  });

  it("autre produit : seulement si le nom ET les photos sont différents", async () => {
    const matches = [link(1), link(2), link(3), link(4)].map((match, index) => ({ ...match, merchantUrl: `https://boutique-${index + 1}.example/p/10${index}` }));
    const [bad, sameName, samePhoto, onePhoto] = matches as [(typeof matches)[0], (typeof matches)[0], (typeof matches)[0], (typeof matches)[0]];
    shops({
      [bad.merchantUrl]: html(product("Lampe de bureau Orion", ["https://photos.example/lampe-1.jpg", "https://photos.example/lampe-2.jpg"])),
      [sameName.merchantUrl]: html(product("Veste Aubépine", ["https://photos.example/lampe-1.jpg", "https://photos.example/lampe-2.jpg"])),
      [samePhoto.merchantUrl]: html(product("Wool blazer", ["https://photos.example/lampe-1.jpg", "https://photos.example/veste-1.jpg"])),
      [onePhoto.merchantUrl]: html(product("Lampe de bureau Orion", ["https://photos.example/lampe-1.jpg"])),
    });
    const result = await withCheckedLinks(matches, log, { resolver: PUBLIC });
    expect(urls(result.matches)).toEqual(urls([sameName, samePhoto, onePhoto, bad]));
    expect(linkIssue(bad.merchantUrl)).toBe("other_piece");
  });

  // Essai sur de vraies boutiques, 31 décembre 2026 : deux sur trois ne donnent le nom que dans og:title, avec une seule photo.
  it("nom dans og:title et une seule photo : reconnue dans la langue de la recherche ; jamais la bonne pièce, une traduction ou une page sans prix", async () => {
    const page = (title: string, more: { lang?: string; photo?: string; price?: boolean } = {}) =>
      html(`<html lang="${more.lang ?? "fr"}"><head><title>${title}</title><meta property="og:type" content="product"><meta property="og:title" content="${title} | Boutique"><meta property="og:image" content="https://photos.example/${more.photo ?? "lampe-1"}.jpg">${more.price === false ? "" : '<meta property="product:price:amount" content="89"><meta property="product:price:currency" content="EUR">'}</head><body><h1>${title}</h1></body></html>`);
    const at = (n: number, path: string) => link(n, { merchantUrl: `https://boutique-${n}.example/products/${path}`, productName: "Veste en laine Aubépine femme" });
    const pages = [at(1, "lampe-orion"), at(2, "veste-laine"), at(3, "wool-blazer"), at(4, "lampe-orion"), at(5, "lampe-orion")] as const;
    const answers = [page("Lampe Orion pour femme"), page("Veste laine Aubépine"), page("Wool blazer", { lang: "en" }), page("Lampe Orion", { price: false }), page("Lampe Orion", { photo: "veste-1" })];
    shops(Object.fromEntries(pages.map((match, index) => [match.merchantUrl, answers[index]!])));
    await withCheckedLinks(pages, log, { language: "fr", resolver: PUBLIC });
    expect(pages.map((match) => linkIssue(match.merchantUrl))).toEqual(["other_piece", null, null, null, null]);
    // Langue de la recherche inconnue : la règle exigeante, deux photos au moins.
    resetResultLinks();
    await withCheckedLinks(pages, log, { resolver: PUBLIC });
    expect(pages.map((match) => linkIssue(match.merchantUrl))).toEqual([null, null, null, null, null]);
  });

  it("refusé aux robots, en panne, ou interdit par robots.txt : jamais puni, jamais contourné", async () => {
    const matches = [link(1), link(2), link(3), link(4)];
    const address = (index: number) => new URL(matches[index]!.merchantUrl).toString();
    shops({
      [address(0)]: { status: 403 },
      [address(1)]: { status: 503 },
      "https://boutique-3.example/robots.txt": { status: 200, headers: { "content-type": "text/plain" }, body: Buffer.from("User-agent: *\nDisallow: /p/") },
    });
    expect(await withCheckedLinks(matches, log, { resolver: PUBLIC })).toEqual({ matches, changed: false });
    expect(matches.map((match) => linkIssue(match.merchantUrl))).toEqual([null, null, null, null]);
    expect(requested()).not.toContain(address(2));
  });

  it("trop lente : la réponse part sans l'attendre, à sa place", async () => {
    const matches = [link(21), link(22)];
    shops({ [new URL(matches[0]!.merchantUrl).toString()]: null });
    const started = Date.now();
    expect(await withCheckedLinks(matches, log, { waitMs: 120, resolver: PUBLIC })).toEqual({ matches, changed: false });
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it(`seules les ${LINK_CHECK_FIRST} premières pages sont ouvertes ; le journal ne contient que des nombres`, async () => {
    const matches = Array.from({ length: 12 }, (_, index) => link(index + 1));
    await withCheckedLinks(matches, log, { resolver: PUBLIC });
    const pages = requested().filter((url) => url.includes("/p/"));
    expect(new Set(pages).size).toBe(LINK_CHECK_FIRST);
    for (const [fields] of vi.mocked(log.info).mock.calls.filter((call) => call[1] === "Liens des premières propositions")) {
      for (const value of Object.values(fields as unknown as Record<string, unknown>)) expect(typeof value).toBe("number");
    }
  });
});

describe("règles", () => {
  it.each([
    ["https://a.example/fr/p/veste-1", "https://a.example/fr/", true],
    ["https://a.example/p/veste-1", "https://www.a.example/", true],
    ["https://a.example/p/veste-1", "https://a.example/collections/vestes", true],
    // Renvoyés chez nous : autre langue, autre pays, autre site. Doute : rien.
    ["https://a.example/p/veste-1", "https://a.example/en-us/", false],
    ["https://a.example/fr/p/veste-1", "https://a.example/us/", false],
    ["https://a.example/p/veste-1", "https://us.a.example/", false],
    ["https://a.example/p/veste-1", "https://autre.example/", false],
    ["https://a.example/p/veste-1", "https://a.example/p/veste-1-bleue", false],
    ["https://a.example/", "https://a.example/", false],
    ["pas une adresse", "https://a.example/", false],
  ])("renvoyée vers l'accueil ou une liste : %s → %s : %s", (from, to, expected) => {
    expect(sentToHomeOrList(from, to)).toBe(expected);
  });

  it.each([
    ["404 – Page introuvable", true],
    ["404", true],
    ["Error 404 | Maison Aubépine", true],
    ["Page not found | Aubépine", true],
    ["Cette page n’existe plus", true],
    ["Montre 404 Automatique", false],
    ["404 Automatique", false],
    ["Veste en laine", false],
  ])("la page dit qu'elle n'existe plus : « %s » : %s", (title, expected) => {
    expect(saysMissing(`<title>${title}</title>`, { products: 0, offer: null })).toBe(expected);
    // Un produit décrit : jamais.
    expect(saysMissing(`<title>${title}</title>`, { products: 1, offer: null })).toBe(false);
  });

  it("autre nom : aucun mot commun, ni dans l'adresse ; moins de la moitié quand la page a été renvoyée ailleurs", () => {
    const url = "https://a.example/p/1024";
    expect(namesAnotherPiece("Veste en laine Aubépine", "Lampe Orion", url, false)).toBe(true);
    expect(namesAnotherPiece("Veste en laine Aubépine", "Aubépine wool jacket", url, false)).toBe(false);
    expect(namesAnotherPiece("Veste en laine Aubépine", "Wool jacket", "https://a.example/p/veste-laine", false)).toBe(false);
    expect(namesAnotherPiece("Veste en laine Aubépine", null, url, false)).toBe(false);
    expect(namesAnotherPiece("Veste", "Lampe Orion", url, false)).toBe(false);
  });

  // Titres de la forme de ceux de vraies boutiques, noms inventés.
  it("page dans la langue de la recherche : un tiers des mots en commun au plus, et une adresse qui nomme une autre pièce", () => {
    const other = (title: string, page: string | null, address: string) => namesAnotherPieceSameLanguage(title, page, `https://www.maison.example/p/${address}`);
    const mules = "Mules à petits talons et brides fines en vernis plissé lilas | ALPILLE pour Femme | Maison";
    expect(other(mules, "Ballerines slingbacks en vernis plissé noir | NOE pour Femme | Maison", "ballerines-slingbacks-23528.html")).toBe(true);
    expect(other("Le marcel en coton bio · Maison", "Le sac à dos en toile · Maison", "sac-a-dos-femme")).toBe(true);
    // La même pièce : même titre, titre raccourci, autre couleur ; ou une adresse qui la nomme, ou qui ne dit rien.
    expect(other(mules, mules, "mules-a-petits-talons-25674.html")).toBe(false);
    expect(other(mules, "Mules Alpille lilas", "chaussures-ete-25674.html")).toBe(false);
    expect(other(mules, "Sandales à talons noires", "mules-25674.html")).toBe(false);
    expect(other(mules, "Ballerines slingbacks noires", "25674.html")).toBe(false);
    expect(other("Mules", "Ballerines slingbacks", "ballerines-1.html")).toBe(false);
    expect(other(mules, null, "ballerines-1.html")).toBe(false);
    expect([pageLanguage('<!doctype html><html class="js" lang="fr-FR">'), pageLanguage("<html lang=en>"), pageLanguage('<html data-lang="de">'), pageLanguage("<html>")]).toEqual(["fr", "en", null, null]);
  });

  it("empreinte : la même photo en petit reste proche, une autre photo est loin ; une image unie ou illisible n'en a pas", async () => {
    const [big, small, other] = await Promise.all([photoPrint(jacket), photoPrint(jacketThumb), photoPrint(lamp)]);
    expect(printDistance(big!, small!)).toBeLessThanOrEqual(6);
    expect(printDistance(big!, other!)).toBeGreaterThan(CLEARLY_DIFFERENT);
    expect(await photoPrint(await sharp({ create: { width: 90, height: 90, channels: 3, background: "#ffffff" } }).jpeg().toBuffer())).toBeNull();
    expect(await photoPrint(Buffer.from("pas une image"))).toBeNull();
  });
});

describe("à la relecture", () => {
  const search: SearchRow = { id: "e0000000-0000-4000-8000-000000000001", status: "done", query: null, source_type: "photo", created_at: "2026-12-30T10:00:00Z" } as unknown as SearchRow;
  const row = (n: number): MatchRow =>
    ({ id: `f0000000-0000-4000-8000-00000000000${n}`, search_id: search.id, rank: n, product_name: `Veste ${n}`, brand: null, merchant_name: "Boutique", merchant_url: `https://boutique-${n}.example/p/${n}`, image_url: "https://vignettes.example/v.jpg", price: null, currency: null, origin: "lens" }) as unknown as MatchRow;

  it("un lien reconnu mauvais passe à la fin et porte « badLink » ; les autres ne portent rien", () => {
    const rows = [row(1), row(2), row(3)];
    rememberLink(rows[0]!.merchant_url, "gone");
    const matches = toProductSearch(search, rows, new Map(), new Map()).matches;
    expect(matches.map((match) => match.merchantUrl)).toEqual([rows[1]!, rows[2]!, rows[0]!].map((r) => r.merchant_url));
    expect(matches.map((match) => match.badLink)).toEqual([undefined, undefined, true]);
  });

  // Fondateur, 31 décembre 2026 : « je veux que ce soit le bon lien affiché ».
  it("dans les boutiques : écarté du verdict et de la grande carte (`demoted`), derrière toutes les autres", () => {
    const rows = [row(1), row(2)].map((r) => ({ ...r, origin: "shopping" }) as MatchRow);
    rememberLink(rows[0]!.merchant_url, "other_piece");
    const matches = toProductSearch(search, rows, new Map(), new Map()).matches;
    expect(matches.map((match) => match.id)).toEqual([rows[1]!.id, rows[0]!.id]);
    expect(matches[1]).toMatchObject({ demoted: true, badLink: true });
    expect(matches[0]).not.toHaveProperty("demoted");
  });

  it("jamais la vignette de l'historique quand une bonne page existe, sauf une pièce gardée", () => {
    const rows = [row(1), row(2)];
    expect(shownProposal(rows, NOTHING_OWNED)?.id).toBe(rows[0]!.id);
    rememberLink(rows[0]!.merchant_url, "gone");
    expect(shownProposal(rows, NOTHING_OWNED)?.id).toBe(rows[1]!.id);
    expect(shownProposal(rows, { ...NOTHING_OWNED, kept: new Set([rows[0]!.id]) })?.id).toBe(rows[0]!.id);
    rememberLink(rows[1]!.merchant_url, "gone");
    expect(shownProposal(rows, NOTHING_OWNED)?.id).toBe(rows[0]!.id);
  });

  it("les pages encore inconnues sont lues après la réponse, pour la prochaine ouverture", async () => {
    const url = "https://93.184.215.14/p/1";
    shops({ [url]: { status: 410 } });
    queueLinkChecks([link(1, { merchantUrl: url })], log);
    await vi.waitFor(() => expect(httpsRequest).toHaveBeenCalled());
  });
});

describe("« Cette pièce dans d'autres boutiques » : du plus proche au moins proche (30 décembre 2026)", () => {
  const offer = (site: string, title_tier: number | null, price: number | null = 100, brand_shop = false) => ({ merchant_url: `https://${site}/p/veste-1`, price_min: price, currency: price === null ? null : "EUR", brand_shop, title_tier });
  const sites = (rows: ReturnType<typeof offer>[]) => displayedSection("shopping", rows, []).map(({ row }) => new URL(row.merchant_url).hostname);

  it("le titre qui nomme la marque et le modèle passe devant, même sans prix et même devant une boutique connue", () => {
    expect(sites([offer("a.example", 0, null), offer("b.example", 1), offer("zalando.fr", 1), offer("c.example", 0), offer("d.example", 2)])).toEqual(["a.example", "c.example", "zalando.fr", "b.example", "d.example"]);
  });

  it("un seul palier inconnu (recherche d'avant 0055) : l'ordre d'avant", () => {
    const rows = [offer("a.example", 2), offer("b.example", null), offer("c.example", 0)];
    expect(sites(rows)).toEqual(["a.example", "b.example", "c.example"]);
  });
});
