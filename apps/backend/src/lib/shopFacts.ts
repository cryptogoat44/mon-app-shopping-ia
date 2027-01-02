// Faits lus sur la page de la boutique (retours du build 5, demandes 8, 10 et
// 11 — sa priorité du 2 décembre : « ce que je veux c'est surtout pouvoir
// récupérer les images de la pièce et le prix »). INTERRUPTEUR
// MERCHANT_PAGE_FACTS_ENABLED, ÉTEINT par défaut (seule la valeur exacte
// "true" l'allume, src/env.ts) : éteint, rien ici ne lit ni ne rend quoi que
// ce soit.
//
// Allumé :
// - la grande carte (GET /api/product-matches/:id/photos) rend en plus le prix
//   lu (`offer`, seulement pour un résultat sans prix) et l'image principale
//   vérifiée (`image`) ; pour une boutique Shopify reconnue dans la page dont
//   l'adresse est en /products/<nom>, une seule requête de plus vers le
//   fichier public du produit sur LE MÊME HÔTE (/products/<nom>.js : 4 s,
//   512 Ko, JSON seulement, hôte épinglé à chaque redirection) pour ses
//   photos et ses tailles en vente (lib/shopSizes.ts, demande du 27 décembre
//   2026) — jamais son prix (en centimes, sans devise) ;
// - les cartes affichées sans prix (GET /api/product-matches/:id/offer) : la
//   page seule, pour le prix et le stock ;
// - la relecture d'une recherche joint le prix déjà en mémoire (aucune
//   lecture) : lib/searchRows.ts.
//
// Garanties : la mémoire de 24 h de la galerie (lib/merchantImage.ts, par
// page, commune à tous les membres, sans lien avec un compte) ; prix montré
// dans la devise écrite par la page, jamais converti (readPriceShown, table
// unique ; jusqu'au 31 décembre 2026 : seulement celle du pays de la recherche ;
// le fondateur : « si la pièce a un prix, il faut l'afficher ») ; jamais une
// page de Google ; la pause des boutiques qui refusent ;
// plafonds : 60 pages par minute pour tout le serveur et 12 par minute par
// boutique (une lecture à la fois par boutique, 3 en attente au plus), 30
// pages nouvelles par recherche, 240 demandes par heure et par membre
// (lib/rateLimits.ts). Aucun appel payant, aucune IA. Journal : des nombres
// et des listes fermées seulement.
import type { FastifyBaseLogger } from "fastify";
import { readPriceShown, type ShopImage, type ShopOffer, type ShopSizes } from "@monapp/shared-types";
import {
  GALLERY_MEMORY_MS,
  type GalleryPage,
  MERCHANT_PAGE_MAX_BYTES,
  PAGE_REQUEST_HEADERS,
  type VerifiedImage,
  failedGalleryPage,
  failureMemoryMs,
  galleryOfPage,
  hostPaused,
  isMerchantPage,
  measureMainImage,
  merchantPageFactsEnabled,
  noteHostOutcome,
  pageReadFailure,
  readShopPage,
  rememberGallery,
  rememberedGalleryEntry,
  usableRememberedGallery,
} from "./merchantImage.js";
import { PublicImageError, downloadPublicImage, openPublicUrl, type Resolver } from "./publicImage.js";
import { looksLikeSiteAsset, mergePhotos, readShopifyProductJson, shopifySized } from "./shopPage.js";
import { type SizeRead, readShopifySizes } from "./shopSizes.js";
import { singleFlight } from "./singleFlight.js";

/** Pages lues au plus par minute pour les cartes, pour tout le serveur. */
export const CARD_READS_PER_MINUTE = 60;
/** Pages lues au plus par minute et par boutique (cartes). */
export const HOST_READS_PER_MINUTE = 12;
/** Lectures en attente au plus pour une même boutique (une à la fois). */
export const HOST_WAITING_MAX = 3;
/** Pages nouvelles lues au plus pour une même recherche. */
export const SEARCH_PAGES_MAX = 30;
/** Fichier public de Shopify : délai et taille. */
export const SHOPIFY_JSON_TIMEOUT_MS = 4_000;
/** Image principale : la première d'au moins ce petit côté est gardée. */
export const SHARP_IMAGE_MIN_SIDE = 800;
/** Image principale : temps au plus pour les vérifications (aucune nouvelle
 * image n'est téléchargée au-delà). */
export const MAIN_IMAGE_BUDGET_MS = 8_000;

const SEARCH_MEMORY_MAX = 5_000;
const HOST_MEMORY_MAX = 5_000;

let cardWindowStart = 0;
let cardWindowCount = 0;
const hostWindows = new Map<string, { start: number; count: number }>();
const hostChains = new Map<string, { tail: Promise<void>; waiting: number }>();
const searchPages = new Map<string, { at: number; count: number }>();

/** Pour les tests seulement : remet les plafonds à zéro. */
export function resetShopFacts(): void {
  cardWindowStart = 0;
  cardWindowCount = 0;
  hostWindows.clear();
  hostChains.clear();
  searchPages.clear();
}

function takeCardRead(host: string, now: number): boolean {
  if (now - cardWindowStart >= 60_000) {
    cardWindowStart = now;
    cardWindowCount = 0;
  }
  const window = hostWindows.get(host);
  const hostWindow = window && now - window.start < 60_000 ? window : { start: now, count: 0 };
  if (cardWindowCount >= CARD_READS_PER_MINUTE || hostWindow.count >= HOST_READS_PER_MINUTE) return false;
  cardWindowCount += 1;
  hostWindow.count += 1;
  hostWindows.delete(host);
  hostWindows.set(host, hostWindow);
  while (hostWindows.size > HOST_MEMORY_MAX) {
    const oldest = hostWindows.keys().next().value;
    if (oldest === undefined) break;
    hostWindows.delete(oldest);
  }
  return true;
}

function takeSearchPage(searchId: string, now: number): boolean {
  const entry = searchPages.get(searchId);
  const current = entry && now - entry.at < GALLERY_MEMORY_MS ? entry : { at: now, count: 0 };
  if (current.count >= SEARCH_PAGES_MAX) return false;
  current.count += 1;
  searchPages.delete(searchId);
  searchPages.set(searchId, current);
  while (searchPages.size > SEARCH_MEMORY_MAX) {
    const oldest = searchPages.keys().next().value;
    if (oldest === undefined) break;
    searchPages.delete(oldest);
  }
  return true;
}

/** Une lecture à la fois par boutique : attend la précédente ; null si trop
 * de lectures attendent déjà cette boutique. */
async function withHost<T>(host: string, run: () => Promise<T>): Promise<T | null> {
  const chain = hostChains.get(host) ?? { tail: Promise.resolve(), waiting: 0 };
  if (chain.waiting >= HOST_WAITING_MAX) return null;
  chain.waiting += 1;
  hostChains.set(host, chain);
  const previous = chain.tail;
  let release!: () => void;
  chain.tail = new Promise<void>((resolve) => (release = resolve));
  try {
    await previous;
    return await run();
  } finally {
    chain.waiting -= 1;
    release();
    if (chain.waiting === 0 && hostChains.get(host) === chain) hostChains.delete(host);
  }
}

function hostOf(address: string): string | null {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Le prix à montrer : seulement pour un résultat SANS prix, dans la devise de
 * la page (readPriceShown) ; sinon null. Pure. */
export function shopOfferFor(page: GalleryPage | null, country: string, match: { priceMin: number | null }): ShopOffer | null {
  const offer = page?.facts?.offer;
  if (!offer || match.priceMin !== null) return null;
  if (!readPriceShown(offer.currency, country)) return null;
  return {
    price: offer.price,
    currency: offer.currency,
    ...(offer.from ? { from: true as const } : {}),
    ...(offer.inStock !== null ? { inStock: offer.inStock } : {}),
    readAt: new Date(page!.facts!.readAt).toISOString(),
  };
}

/** Le prix déjà en mémoire pour cette page (aucune lecture) : pour la
 * relecture d'une recherche. Interrupteur éteint : null. */
export function rememberedShopOffer(pageUrl: string | null, country: string, match: { priceMin: number | null }): ShopOffer | null {
  if (!merchantPageFactsEnabled() || !pageUrl || match.priceMin !== null) return null;
  return shopOfferFor(usableRememberedGallery(pageUrl), country, match);
}

/** La page d'une carte affichée sans prix : depuis la mémoire, ou lue
 * maintenant (page seule, dans les plafonds). null : rien à lire ou plafond.
 * Ne rejette jamais. */
export async function cardPageFacts(pageUrl: string, searchId: string, log: FastifyBaseLogger, resolver?: Resolver): Promise<GalleryPage | null> {
  if (!merchantPageFactsEnabled() || !isMerchantPage(pageUrl)) return null;
  const remembered = usableRememberedGallery(pageUrl);
  if (remembered) return remembered;
  const host = hostOf(pageUrl);
  if (!host || hostPaused(host)) return null;
  try {
    return await singleFlight(`faits:${pageUrl}`, async () => {
      const again = usableRememberedGallery(pageUrl);
      if (again) return again;
      return withHost(host, async () => {
        const later = usableRememberedGallery(pageUrl);
        if (later) return later;
        const now = Date.now();
        if (!takeCardRead(host, now)) {
          log.info("Page boutique : plafond de la minute atteint");
          return null;
        }
        if (!takeSearchPage(searchId, now)) {
          log.info("Page boutique : plafond de la recherche atteint");
          return null;
        }
        let page: GalleryPage;
        let ttl = GALLERY_MEMORY_MS;
        try {
          const { page: read, shop } = await readShopPage(pageUrl, "card", log, resolver);
          page = galleryOfPage(pageUrl, read, shop);
        } catch (error) {
          page = failedGalleryPage();
          ttl = failureMemoryMs(pageReadFailure(error, Date.now() - now).outcome);
        }
        rememberGallery(pageUrl, page, Date.now(), ttl);
        return page;
      });
    });
  } catch {
    return null;
  }
}

/** Ce qui est pris dans le fichier public d'un produit Shopify. */
export interface ShopifyProductRead {
  images: string[];
  sizes: SizeRead[] | null;
}

/** La variante désignée par l'adresse d'une page Shopify (?variant=…), ou null. */
function shopifyVariantOf(pageUrl: string): string | null {
  try {
    return new URL(pageUrl).searchParams.get("variant");
  } catch {
    return null;
  }
}

/** Les images et les tailles du fichier public d'un produit Shopify, sur le
 * même hôte que la page (épinglé à chaque redirection), 4 s, 512 Ko, JSON
 * seulement. Toute difficulté : rien. */
export async function fetchShopifyProduct(jsUrl: string, pageUrl: string, resolver?: Resolver): Promise<ShopifyProductRead> {
  const nothing: ShopifyProductRead = { images: [], sizes: null };
  const host = hostOf(jsUrl);
  if (!host || hostPaused(host)) return nothing;
  try {
    const { response } = await openPublicUrl(
      jsUrl,
      { accept: "application/json", "user-agent": PAGE_REQUEST_HEADERS["user-agent"] },
      AbortSignal.timeout(SHOPIFY_JSON_TIMEOUT_MS),
      resolver,
      (hostname) => hostname.toLowerCase() === host
    );
    const type = String(response.headers["content-type"] ?? "").toLowerCase();
    if (!/json|javascript/.test(type)) {
      response.resume();
      return nothing;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of response) {
        const buffer = chunk as Buffer;
        size += buffer.length;
        if (size > MERCHANT_PAGE_MAX_BYTES) return nothing;
        chunks.push(buffer);
      }
    } finally {
      response.destroy();
    }
    const text = Buffer.concat(chunks).toString("utf8");
    return { images: readShopifyProductJson(text), sizes: readShopifySizes(text, shopifyVariantOf(pageUrl)) };
  } catch (error) {
    if (error instanceof PublicImageError && error.status !== undefined) noteHostOutcome(host, pageReadFailure(error, 0).outcome, error.status);
    return nothing;
  }
}

/** L'image principale : parmi les candidates (images Shopify en largeur
 * 1 200), la première d'au moins 800 px de petit côté, sinon la plus grande
 * d'au moins 400 px ; téléchargées avec les garde-fous habituels, une à la
 * fois, 8 s au plus pour commencer une vérification. Retours du build 11 :
 * jamais en bandeau ni un dessin sur fond blanc (measureMainImage : le logo
 * d'une boutique, son nom et sa devise), sur l'image déjà téléchargée. null :
 * aucune. */
export async function verifyMainImage(candidates: readonly string[], resolver?: Resolver): Promise<VerifiedImage | null> {
  const started = Date.now();
  let best: VerifiedImage | null = null;
  for (const candidate of candidates.slice(0, 3)) {
    if (Date.now() - started > MAIN_IMAGE_BUDGET_MS) break;
    const url = shopifySized(candidate);
    try {
      const size = await measureMainImage(await downloadPublicImage(url, resolver));
      if (!size) continue;
      const image = { url, ...size };
      if (Math.min(size.width, size.height) >= SHARP_IMAGE_MIN_SIDE) return image;
      if (!best || size.width * size.height > best.width * best.height) best = image;
    } catch {
      // Candidate suivante.
    }
  }
  return best;
}

/** Complète la page de la grande carte (interrupteur allumé) : photos du
 * fichier public de Shopify (une fois), image principale vérifiée (une
 * fois) ; la mémoire est mise à jour sans changer sa durée. Une seule
 * lecture à la fois par page (singleFlight) : les demandes simultanées
 * partagent la même, et celles d'après trouvent la page déjà complétée. */
export async function completeHeroFacts(pageUrl: string, page: GalleryPage, resolver?: Resolver): Promise<GalleryPage> {
  if (!merchantPageFactsEnabled() || !page.facts) return page;
  if (page.facts.shopifyRead && page.facts.image !== undefined) return page;
  return singleFlight(`hero:${pageUrl}`, async () => {
    const remembered = rememberedGalleryEntry(pageUrl)?.page;
    return completeHeroPage(pageUrl, remembered?.facts ? remembered : page, resolver);
  });
}

async function completeHeroPage(pageUrl: string, page: GalleryPage, resolver?: Resolver): Promise<GalleryPage> {
  const facts = page.facts!;
  let next: GalleryPage = page;
  let extra: string[] = [];
  if (!facts.shopifyRead && facts.shopifyJsUrl) {
    const product = await fetchShopifyProduct(facts.shopifyJsUrl, pageUrl, resolver);
    extra = product.images;
    // Les tailles du fichier passent avant celles de la page : il dit pour chacune si elle est en vente.
    next = { ...next, photos: mergePhotos([next.photos, extra], pageUrl), facts: { ...next.facts!, shopifyRead: true, ...(product.sizes ? { sizes: product.sizes } : {}) } };
  } else if (!facts.shopifyRead) next = { ...next, facts: { ...next.facts!, shopifyRead: true } };
  if (next.facts!.image === undefined) {
    // Retours du build 11 : à défaut de candidate lue sur la page, seulement la
    // première image du fichier public du produit Shopify (les données du
    // produit lui-même) qui n'est pas un élément du site — jamais la première
    // photo de la galerie, souvent l'og:image d'une page qui n'est pas celle
    // d'un produit (le logo de la boutique).
    const fromProduct = mergePhotos([extra], pageUrl).filter((address) => !looksLikeSiteAsset(address, "main")).slice(0, 1);
    const candidates = next.facts!.mainCandidates.length > 0 ? next.facts!.mainCandidates : fromProduct;
    next = { ...next, facts: { ...next.facts!, image: await verifyMainImage(candidates, resolver) } };
  }
  if (next !== page) {
    const entry = rememberedGalleryEntry(pageUrl);
    if (entry) rememberGallery(pageUrl, next, entry.at, entry.ttl);
  }
  return next;
}

/** Les tailles à rendre à l'app, avec l'heure de leur lecture, ou null. */
export function shopSizesOf(page: GalleryPage | null): ShopSizes | null {
  const facts = page?.facts;
  if (!facts?.sizes || facts.sizes.length === 0) return null;
  return {
    list: facts.sizes.map(({ label, inStock }) => ({ label, ...(inStock !== null ? { inStock } : {}) })),
    readAt: new Date(facts.readAt).toISOString(),
  };
}

/** L'image principale à rendre à l'app, ou null. */
export function shopImageOf(page: GalleryPage | null): ShopImage | null {
  const image = page?.facts?.image;
  return image ? { url: image.url, width: image.width, height: image.height } : null;
}
