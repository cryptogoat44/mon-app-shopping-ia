import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import type { FastifyBaseLogger } from "fastify";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 5, SANS interrupteur (rien de juridique ne change : même
// page, mêmes moments) : la mémoire courte des échecs passagers, la pause
// d'une boutique qui refuse, et la ligne de journal « Page boutique lue »
// (des nombres et des listes fermées, jamais une adresse ni un morceau de la
// page). Sans réseau : réponses des boutiques simulées.
const { httpsRequest, switches } = vi.hoisted(() => ({ httpsRequest: vi.fn(), switches: { gallery: true } }));
vi.mock("node:https", () => ({ default: { request: httpsRequest } }));
vi.mock("node:dns/promises", () => {
  const lookup = async () => [{ address: "93.184.215.14", family: 4 }];
  return { lookup, default: { lookup } };
});
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return {
    env: new Proxy(original.env, {
      get: (target, key) => (key === "MERCHANT_GALLERY_ENABLED" ? switches.gallery : target[key as keyof typeof target]),
    }),
  };
});

import {
  GALLERY_MEMORY_MS,
  HOST_PAUSE_MS,
  PAGE_FAILURE_MEMORY_MS,
  failureMemoryMs,
  hostPaused,
  noteHostOutcome,
  pageReadFailure,
  readShopPage,
  rememberedGalleryEntry,
  resetMerchantImageMemory,
} from "../src/lib/merchantImage.js";
import { galleryOfMerchantPage, resetGalleryReads } from "../src/lib/merchantGallery.js";
import { PublicImageError } from "../src/lib/publicImage.js";

const PAGE = "https://www.boutique.example/produits/veste-margaux";
const HTML = { "content-type": "text/html; charset=utf-8" };
type Answer = { status: number; headers?: Record<string, string>; body?: Buffer };
let answer: (url: string) => Answer = () => ({ status: 404 });

beforeAll(() => {
  httpsRequest.mockImplementation((url: URL, _options: unknown, callback: (response: Readable) => void) =>
    Object.assign(new EventEmitter(), {
      end: () =>
        setImmediate(() => {
          const a = answer(String(url));
          callback(Object.assign(Readable.from(a.body ? [a.body] : []), { statusCode: a.status, headers: a.headers ?? {} }));
        }),
    })
  );
});

const productPage = Buffer.from(
  `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify({
    "@type": "Product",
    image: ["https://www.boutique.example/m/1.jpg", "https://www.boutique.example/m/2.jpg"],
    offers: { "@type": "Offer", price: "189.00", priceCurrency: "EUR", availability: "https://schema.org/InStock" },
  })}</script></head><body>Veste Margaux</body></html>`
);

function logger() {
  const lines: { fields: Record<string, unknown>; message: string }[] = [];
  const log = { info: (fields: Record<string, unknown>, message: string) => void lines.push({ fields, message }), warn: () => undefined } as unknown as FastifyBaseLogger;
  return { log, lines };
}

beforeEach(() => {
  httpsRequest.mockClear();
  resetMerchantImageMemory();
  resetGalleryReads();
  switches.gallery = true;
  answer = () => ({ status: 200, headers: HTML, body: productPage });
});

describe("« Page boutique lue » : le journal dit enfin pourquoi", () => {
  it("permis : une page lue → résultat, nombres, plateforme, source, prix et stock ; jamais d'adresse ni de contenu", async () => {
    const { log, lines } = logger();
    await readShopPage(PAGE, "hero", log);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.message).toBe("Page boutique lue");
    expect(lines[0]!.fields).toMatchObject({ need: "hero", outcome: "ok", status: null, bytes: productPage.length, truncated: false, platform: null, products: 1, source: "jsonld", photos: 2, price: "ok", stock: "in" });
    const text = JSON.stringify(lines.map((line) => line.fields));
    for (const secret of ["boutique", "margaux", "Margaux", "https", "189", "m/1.jpg"]) expect(text).not.toContain(secret);
  });

  it("refusé : un 403 → outcome refused, status 403 ; une page qui n'est pas du HTML → not_html", async () => {
    const { log, lines } = logger();
    answer = () => ({ status: 403 });
    await expect(readShopPage(PAGE, "card", log)).rejects.toThrow();
    expect(lines[0]!.fields).toMatchObject({ need: "card", outcome: "refused", status: 403, products: null, price: null });
    answer = () => ({ status: 200, headers: { "content-type": "application/json" }, body: Buffer.from("{}") });
    await expect(readShopPage("https://autre.example/p", "pool", log)).rejects.toThrow();
    expect(lines[1]!.fields).toMatchObject({ outcome: "not_html", status: null });
  });

  it("retours du build 5 : redirectedAway dit qu'une page redirigée vers une autre page du même site a été écartée ; jamais l'adresse", async () => {
    const { log, lines } = logger();
    await readShopPage(PAGE, "hero", log);
    expect(lines[0]!.fields).toMatchObject({ outcome: "ok", redirectedAway: false, price: "ok" });
    // Permis : la boutique renvoie vers un autre produit → page écartée, compté.
    answer = (url) =>
      url.endsWith("/veste-retiree") ? { status: 301, headers: { location: "https://www.boutique.example/produits/autre-veste" } } : { status: 200, headers: HTML, body: productPage };
    await readShopPage("https://www.boutique.example/produits/veste-retiree", "card", log);
    expect(lines[1]!.fields).toMatchObject({ outcome: "ok", redirectedAway: true, price: "none", photos: 0 });
    expect(JSON.stringify(lines[1]!.fields)).not.toMatch(/boutique|veste|https/);
    // Refusé : une page qui n'a pas été lue ne dit rien (null).
    answer = () => ({ status: 403 });
    await expect(readShopPage("https://autre.example/p", "card", log)).rejects.toThrow();
    expect(lines[2]!.fields).toMatchObject({ outcome: "refused", redirectedAway: null });
  });

  it("deux demandes pour la même page en même temps : une seule lecture, une seule ligne", async () => {
    const { log, lines } = logger();
    await Promise.all([readShopPage(PAGE, "hero", log), readShopPage(PAGE, "pool", log)]);
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    expect(lines.filter((line) => line.message === "Page boutique lue")).toHaveLength(1);
  });
});

describe("la pause d'une boutique qui refuse", () => {
  it("permis : un 403 met la boutique en pause 6 h : plus aucune requête vers elle, même pour une autre page ; outcome paused", async () => {
    const { log, lines } = logger();
    answer = () => ({ status: 403 });
    await expect(readShopPage(PAGE, "hero", log)).rejects.toThrow();
    expect(hostPaused("www.boutique.example")).toBe(true);
    await expect(readShopPage("https://www.boutique.example/produits/autre", "card", log)).rejects.toThrow();
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    expect(lines[1]!.fields).toMatchObject({ outcome: "paused" });
    // Une autre boutique n'est pas touchée.
    answer = () => ({ status: 200, headers: HTML, body: productPage });
    await readShopPage("https://autre-boutique.example/p", "hero", log);
    expect(httpsRequest).toHaveBeenCalledTimes(2);
  });

  it("429 : en pause seulement au 3ᵉ refus dans l'heure ; la pause finit après 6 h", () => {
    const now = 1_000_000;
    noteHostOutcome("shop.example", "rate_limited", 429, now);
    noteHostOutcome("shop.example", "rate_limited", 429, now + 1);
    expect(hostPaused("shop.example", now + 2)).toBe(false);
    noteHostOutcome("shop.example", "rate_limited", 429, now + 2);
    expect(hostPaused("shop.example", now + 3)).toBe(true);
    expect(hostPaused("shop.example", now + 2 + HOST_PAUSE_MS)).toBe(false);
  });

  it("refusé : un délai, une page sans produit ou un 404 ne mettent pas en pause", () => {
    noteHostOutcome("a.example", "timeout", null);
    noteHostOutcome("a.example", "refused", 404);
    noteHostOutcome("a.example", "server_error", 500);
    expect(hostPaused("a.example")).toBe(false);
  });
});

describe("la mémoire des échecs : 15 minutes pour un incident passager, 24 h pour un refus net", () => {
  it("classement des échecs", () => {
    expect(pageReadFailure(new PublicImageError("x", 429), 10)).toEqual({ outcome: "rate_limited", status: 429 });
    expect(pageReadFailure(new PublicImageError("x", 503), 10)).toEqual({ outcome: "server_error", status: 503 });
    expect(pageReadFailure(new PublicImageError("x", 403), 10)).toEqual({ outcome: "refused", status: 403 });
    expect(pageReadFailure(new PublicImageError("Trop de redirections"), 10).outcome).toBe("redirects");
    expect(pageReadFailure(new PublicImageError("Seules les adresses https sont acceptées"), 10).outcome).toBe("redirects");
    expect(pageReadFailure(new PublicImageError("Page injoignable"), 6_000).outcome).toBe("timeout");
    expect(pageReadFailure(new PublicImageError("Adresse interne refusée"), 5).outcome).toBe("unreachable");
    expect(failureMemoryMs("refused")).toBe(GALLERY_MEMORY_MS);
    expect(failureMemoryMs("timeout")).toBe(PAGE_FAILURE_MEMORY_MS);
    expect(failureMemoryMs("server_error")).toBe(PAGE_FAILURE_MEMORY_MS);
  });

  it("permis : un 503 n'est gardé que 15 minutes (la page sera relue) ; refusé : un 404 reste gardé 24 h", async () => {
    const { log } = logger();
    answer = () => ({ status: 503 });
    expect(await galleryOfMerchantPage(PAGE, log)).toEqual({ photos: [], pageHosts: [] });
    expect(rememberedGalleryEntry(PAGE)?.ttl).toBe(PAGE_FAILURE_MEMORY_MS);
    const other = "https://www.autre.example/p";
    answer = () => ({ status: 404 });
    await galleryOfMerchantPage(other, log);
    expect(rememberedGalleryEntry(other)?.ttl).toBe(GALLERY_MEMORY_MS);
    const entry = rememberedGalleryEntry(PAGE)!;
    expect(rememberedGalleryEntry(PAGE, entry.at + PAGE_FAILURE_MEMORY_MS)).toBeNull();
  });

  it("permis : une page lue est gardée 24 h, avec les photos du produit", async () => {
    const { log } = logger();
    const page = await galleryOfMerchantPage(PAGE, log);
    expect(page?.photos).toEqual(["https://www.boutique.example/m/1.jpg", "https://www.boutique.example/m/2.jpg"]);
    expect(rememberedGalleryEntry(PAGE)?.ttl).toBe(GALLERY_MEMORY_MS);
    // Interrupteur des faits éteint : aucun fait gardé (le build 5, plus les photos).
    expect(page?.facts).toBeUndefined();
  });
});
