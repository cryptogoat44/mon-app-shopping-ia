// Galerie de photos d'une pièce (retours du build 4, point 7 : « qu'on puisse
// regarder à droite, en balayant à droite, quelles sont les autres images du
// site » ; précision du fondateur : « fait dès maintenant »). Option A de
// l'étude : quand un membre regarde une de SES pièces en grand, l'app demande
// GET /api/product-matches/:id/photos ; notre serveur lit alors la page
// publique de la boutique, avec exactement les garde-fous de la grande image
// (lib/merchantImage.ts : https, adresses publiques revérifiées, 6 s, 512 Ko,
// page HTML seulement, aucun JavaScript exécuté, robot honnête), et rend les
// adresses de ses photos. Gratuit : aucun service payant, aucune IA, aucun
// crédit de recherche ; aucune image téléchargée par le serveur, aucune copie,
// aucune colonne, aucune migration.
//
// INTERRUPTEUR MERCHANT_GALLERY_ENABLED, ÉTEINT par défaut (seule la valeur
// exacte "true" l'allume, src/env.ts) : éteint, la route répond « aucune
// photo » sans rien lire, ni page ni base.
//
// Vie privée : la boutique ne reçoit RIEN du membre (c'est notre serveur qui
// appelle, sans cookie ni « referer ») ; seulement l'adresse de sa propre
// page. GARDE-FOU D'HÔTE : seules les photos sur le site de la boutique (le
// nom d'hôte de la page, ou un sous-domaine direct du même site) ou sur
// l'hôte de la grande image DÉJÀ affichée pour ce résultat sont rendues :
// une page ne peut pas faire charger au téléphone une image chez un tiers.
//
// Limites : mémoire de 24 h par page (lib/merchantImage.ts, bornée en nombre
// ET en taille, effacée au redémarrage, sans lien avec le compte), 30 pages
// lues par minute pour tout le serveur (à part du pool des résultats), une
// seule lecture à la fois pour une même page (les autres demandes attendent
// la même, y compris celle déjà lancée pour la grande image d'un résultat :
// readMerchantPage), 60 demandes par heure et par membre (lib/rateLimits.ts). Toute
// difficulté : « aucune photo », jamais une erreur visible. Journal : des
// nombres seulement, jamais une adresse, un identifiant ni un nom de boutique.
import type { FastifyBaseLogger } from "fastify";
import { PRODUCT_MATCH_PHOTOS_MAX, type ProductMatchPhotosResponse } from "@monapp/shared-types";
import { z } from "zod";
import {
  GALLERY_MEMORY_MS,
  type GalleryPage,
  failureMemoryMs,
  galleryOfPage,
  isMerchantPage,
  merchantGalleryEnabled,
  merchantPageFactsEnabled,
  merchantPageReadInProgress,
  pageReadFailure,
  readShopPage,
  failedGalleryPage,
  rememberGallery,
  usableRememberedGallery,
} from "./merchantImage.js";
import type { Resolver } from "./publicImage.js";
import { completeHeroFacts, shopImageOf, shopOfferFor, shopSizesOf } from "./shopFacts.js";
import { photoKey, sameImageFamily, shopifySized } from "./shopPage.js";
import { singleFlight } from "./singleFlight.js";

/** Pages lues au plus par minute pour la galerie, pour tout le serveur. */
export const GALLERY_READS_PER_MINUTE = 30;

/** La réponse de la route, revérifiée avant l'envoi : des adresses https, 6
 * au plus, sans doublon. */
const PHOTO_ADDRESS = z.url({ protocol: /^https$/ }).max(2048);

export const PRODUCT_MATCH_PHOTOS_RESPONSE = z
  .object({
    photos: z
      .array(PHOTO_ADDRESS)
      .max(PRODUCT_MATCH_PHOTOS_MAX)
      .refine((photos) => new Set(photos).size === photos.length, "Doublon"),
  })
  .strict();

let readsWindowStart = 0;
let readsWindowCount = 0;

/** Pour les tests seulement : remet le plafond de la minute à zéro. */
export function resetGalleryReads(): void {
  readsWindowStart = 0;
  readsWindowCount = 0;
}

function takeGalleryRead(now: number): boolean {
  if (now - readsWindowStart >= 60_000) {
    readsWindowStart = now;
    readsWindowCount = 0;
  }
  if (readsWindowCount >= GALLERY_READS_PER_MINUTE) return false;
  readsWindowCount += 1;
  return true;
}

function siteOf(host: string): string {
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** Le garde-fou d'hôte : vrai si `photoHost` est le même hôte que `anchorHost`,
 * la même adresse avec ou sans « www. », ou un sous-domaine DIRECT du même
 * site (« images.boutique.com » pour une page « www.boutique.com »). Jamais
 * un autre site, ni un sous-domaine plus profond, ni un domaine parent
 * (« boutique.com » n'autorise pas « autre.com », « shop.boutique.com »
 * n'autorise pas « images.boutique.com »). Aucune liste de domaines : la règle
 * est la même pour toutes les boutiques. */
export function sameShopHost(photoHost: string, anchorHost: string): boolean {
  const photo = photoHost.toLowerCase().replace(/\.$/, "");
  const anchor = anchorHost.toLowerCase().replace(/\.$/, "");
  if (!photo || !anchor) return false;
  if (photo === anchor) return true;
  const site = siteOf(anchor);
  // Un site a au moins deux étiquettes, dont la première n'est pas vide.
  if (!/^[^.]+\.[^.]+/.test(site)) return false;
  if (siteOf(photo) === site) return true;
  const dot = photo.indexOf(".");
  return dot > 0 && photo.slice(dot + 1) === site;
}

function hostOf(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function normalized(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(address);
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/** Ce que le garde-fou a fait d'une galerie (pour le journal : des nombres). */
export interface GalleryCounts {
  found: number;
  kept: number;
  refusedByHost: number;
}

/** Les photos à rendre pour un résultat : celles de la page qui passent le
 * garde-fou d'hôte (hôtes de la page, ou celui de la grande image déjà
 * affichée `imageHdUrl`), l'image affichée en premier quand elle figure dans
 * la liste, PRODUCT_MATCH_PHOTOS_MAX au plus. Pure. */
export function galleryPhotos(
  page: GalleryPage,
  shown: { imageUrl: string; imageHdUrl: string | null },
  verifiedImageUrl: string | null = null
): { photos: string[]; counts: GalleryCounts } {
  const anchors = [...page.pageHosts];
  const hdHost = hostOf(shown.imageHdUrl);
  if (hdHost) anchors.push(hdHost);
  // Retours du build 5 (interrupteur des faits) : aussi l'hôte de l'image
  // principale que NOTRE serveur a téléchargée et vérifiée pour cette page.
  const verifiedHost = hostOf(verifiedImageUrl);
  if (verifiedHost) anchors.push(verifiedHost);
  const allowed: string[] = [];
  let refusedByHost = 0;
  for (const photo of page.photos) {
    const host = hostOf(photo);
    if (host && anchors.some((anchor) => sameShopHost(host, anchor))) {
      if (!allowed.includes(photo)) allowed.push(photo);
    } else refusedByHost += 1;
  }
  const displayed = normalized(shown.imageHdUrl ?? shown.imageUrl);
  const index = displayed ? allowed.indexOf(displayed) : -1;
  if (index > 0) allowed.unshift(...allowed.splice(index, 1));
  const photos = allowed.slice(0, PRODUCT_MATCH_PHOTOS_MAX);
  return { photos, counts: { found: page.photos.length, kept: photos.length, refusedByHost } };
}

/** La galerie d'une page : depuis la mémoire, ou lue maintenant (une seule
 * lecture à la fois par page, dans le plafond de la minute). null : rien à
 * lire (pas une page de boutique, plafond atteint) ; une page illisible donne
 * une galerie vide, gardée 24 h comme les autres. Ne rejette jamais. */
export async function galleryOfMerchantPage(pageUrl: string, log: FastifyBaseLogger, resolver?: Resolver): Promise<GalleryPage | null> {
  if (!isMerchantPage(pageUrl)) return null;
  const remembered = usableRememberedGallery(pageUrl);
  if (remembered) return remembered;
  try {
    return await singleFlight(`galerie:${pageUrl}`, async () => {
      // Une autre demande vient peut-être de la remplir.
      const again = usableRememberedGallery(pageUrl);
      if (again) return again;
      // La même page en cours de lecture pour sa grande image (pool des
      // résultats, file) : on attend cette lecture, sans en demander une
      // seconde à la boutique ni prendre une place du plafond.
      const inProgress = merchantPageReadInProgress(pageUrl);
      if (!inProgress && !takeGalleryRead(Date.now())) {
        log.info("Galerie d'une pièce : plafond de la minute atteint");
        return null;
      }
      let page: GalleryPage;
      // Retours du build 5 : un incident passager (délai, 429, 5xx) n'est
      // gardé que 15 minutes ; un refus net reste gardé 24 h. Journal « Page
      // boutique lue » (readShopPage) pour la lecture lancée ici.
      let ttl = GALLERY_MEMORY_MS;
      const started = Date.now();
      try {
        const { page: read, shop } = await readShopPage(pageUrl, "hero", log, resolver);
        page = galleryOfPage(pageUrl, read, shop);
      } catch (error) {
        page = failedGalleryPage();
        ttl = failureMemoryMs(pageReadFailure(error, Date.now() - started).outcome);
      }
      rememberGallery(pageUrl, page, Date.now(), ttl);
      return page;
    });
  } catch {
    return null;
  }
}

/** Retours du build 11 (captures 24 et 25 : la photo d'une basket remplacée,
 * un instant après, par le logo de la boutique) : l'image principale vérifiée
 * ne remplace la grande image déjà rangée pour ce résultat (`imageHdUrl` :
 * celle de Google Lens, prise sur le site de la boutique, ou une grande image
 * déjà trouvée) que si elle est la même photo ou de la même famille
 * d'adresses (lib/shopPage.ts, imageFamily : même hôte, mêmes dossiers du
 * catalogue). Sinon l'app garde l'image d'avant : jamais une moins bonne. Sans
 * grande image rangée (seulement la vignette de Google), rien à comparer :
 * permis. Pure. */
export function mayReplaceShownImage(candidate: string, shown: { imageHdUrl: string | null }): boolean {
  const reference = shown.imageHdUrl;
  if (!reference) return true;
  return photoKey(candidate) === photoKey(reference) || sameImageFamily(candidate, reference);
}

/** Les photos d'un résultat dont la personne est propriétaire (vérifié par
 * la route) : interrupteur éteint, pas de page de boutique, plafond ou page
 * illisible : liste vide. Ne rejette jamais. */
export async function productMatchPhotos(
  match: { merchantUrl: string; imageUrl: string; imageHdUrl: string | null },
  log: FastifyBaseLogger,
  resolver?: Resolver
): Promise<string[]> {
  return (await productMatchGallery(match, log, null, resolver)).photos;
}

/** La galerie d'un résultat, et (retours du build 5, interrupteur
 * MERCHANT_PAGE_FACTS_ENABLED allumé) le prix lu — seulement pour un
 * résultat sans prix (`priceMin` null) et dans la devise du pays `country` —
 * et l'image principale vérifiée. Interrupteur des faits éteint : les photos
 * seulement, exactement comme le build 5. Ne rejette jamais. */
export async function productMatchGallery(
  match: { merchantUrl: string; imageUrl: string; imageHdUrl: string | null; priceMin?: number | null },
  log: FastifyBaseLogger,
  country: string | null,
  resolver?: Resolver
): Promise<ProductMatchPhotosResponse> {
  if (!merchantGalleryEnabled()) return { photos: [] };
  let page = await galleryOfMerchantPage(match.merchantUrl, log, resolver);
  if (!page) return { photos: [] };
  const facts = merchantPageFactsEnabled() && !!page.facts;
  if (facts) page = await completeHeroFacts(match.merchantUrl, page, resolver).catch(() => page!);
  const verified = facts ? shopImageOf(page) : null;
  // Retours du build 11 : jamais à la place d'une grande image d'une autre famille.
  const image = verified && mayReplaceShownImage(verified.url, match) ? verified : null;
  // Le garde-fou d'hôte garde l'hôte de l'image vérifiée par notre serveur, comme avant.
  const { photos: kept, counts } = galleryPhotos(page, match, verified?.url ?? null);
  // Images Shopify demandées en largeur 1 200 (interrupteur des faits).
  const photos = facts ? [...new Set(kept.map(shopifySized))] : kept;
  // Des nombres seulement : ni adresse, ni identifiant, ni nom de boutique.
  log.info(counts, "Galerie d'une pièce : photos trouvées, gardées, refusées par le garde-fou");
  const checked = PRODUCT_MATCH_PHOTOS_RESPONSE.safeParse({ photos });
  const offer = facts && country ? shopOfferFor(page, country, { priceMin: match.priceMin ?? null }) : null;
  const sizes = facts ? shopSizesOf(page) : null;
  return {
    photos: checked.success ? checked.data.photos : [],
    ...(offer ? { offer } : {}),
    ...(image && PHOTO_ADDRESS.safeParse(image.url).success ? { image } : {}),
    ...(sizes ? { sizes } : {}),
  };
}
