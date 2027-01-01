// Une grande image pour les pièces qui n'en ont qu'une petite (retours du
// build 2, 24 novembre 2026 : « la qualité des images quand elles sont
// grossies est nulle » ; retours du build 3, 25 novembre : « ce n'est
// toujours pas net »). Les résultats de Google Shopping n'ont qu'une petite
// vignette de Google (image_hd_url vide). Notre serveur lit la page publique
// de la boutique, comme le robot d'aperçu d'un lien, pour y trouver
// l'adresse de la grande image (og:image, puis twitter:image, puis l'image
// du produit décrite en JSON-LD). Gratuit : aucun service payant, seulement
// la bande passante du serveur.
//
// DEUX INTERRUPTEURS indépendants, ÉTEINTS par défaut (seule la valeur exacte
// "true" les allume, src/env.ts). Éteints : rien n'est lu, rien n'est écrit,
// aucune requête ne part.
// - MERCHANT_IMAGE_UPGRADE_ENABLED : pièces GARDÉES (Envies) ou ACHETÉES
//   (Vault) sans image HD. Une FILE en mémoire, remplie à la création, à
//   l'ouverture d'une fiche et à l'ouverture des listes des Envies et du
//   Vault : une lecture à la fois, 12 par minute au plus (minute pleine : la
//   file attend la suivante), 100 demandes en attente au plus (au-delà,
//   ignorées : elles reviendront à la prochaine ouverture), jamais deux fois
//   le même résultat.
// - MERCHANT_IMAGE_RESULTS_ENABLED : RÉSULTATS d'une recherche (décision du
//   fondateur, 26 novembre 2026), à n'allumer qu'avec la politique de
//   confidentialité mise à jour. Juste après le rangement d'une section
//   « boutiques » ou « vos mots » (routes/searches.ts), ses 8 premières
//   cartes telles qu'elles sont affichées (l'ordre de la relecture,
//   displayedSection dans lib/searchRows.ts : aucune règle d'ordre nouvelle),
//   jamais les propositions Lens (elles ont déjà leur image) ni une page de
//   Google.
//   Un POOL à part de la file : 3 lectures à la fois, une seule à la fois par
//   boutique (nom d'hôte), 16 s au total par section (ce qui n'a pas commencé
//   est abandonné), 30 lectures par minute pour tout le serveur (au-delà, le
//   reste est abandonné).
// - MERCHANT_GALLERY_ENABLED (retours du build 4) : la GALERIE d'une pièce,
//   lue à la demande par lib/merchantGallery.ts. Ici seulement l'extraction
//   de toutes les photos d'une page (extractMerchantImageUrls, à côté de
//   extractMerchantImageUrl qui ne change pas) et sa mémoire de 24 h, que la
//   lecture déjà faite par les deux interrupteurs ci-dessus remplit aussi au
//   passage, sans rien lire de plus (seulement si la galerie est allumée).
//
// Vie privée : la boutique ne reçoit RIEN du membre — ni identité, ni adresse
// IP (c'est notre serveur qui appelle), ni cookie, ni « referer » : seulement
// l'adresse de sa propre page, déjà rangée avec la pièce, et l'identité
// honnête de notre robot (la même que pour la copie des images).
// Garde-fous : tous ceux de lib/publicImage.ts (https, adresses publiques
// revérifiées à chaque redirection, DNS épinglé, 3 redirections au plus), et
// ici : 6 s au total par page, page text/html seulement, 512 Ko lus au plus.
// L'image trouvée passe les contrôles existants (adresse https vérifiée,
// téléchargée avec les mêmes garde-fous, vraie image JPEG/PNG/WebP/GIF/HEIF
// lisible), et doit être assez grande (400 px au moins de chaque côté) et de
// forme raisonnable (pas une bannière) : sinon rien n'est écrit. Retours du
// build 11 (le logo d'une boutique a remplacé la photo d'une basket) : la
// candidate doit être très probablement la photo du produit (lib/shopPage.ts,
// mainImageCandidates : jamais un logo, une bannière, une image « de
// partage » ni l'og:image d'une page qui n'est pas celle d'un produit), et
// l'image téléchargée n'est ni en bandeau ni un dessin sur fond blanc
// (measureMainImage). Sinon rien n'est écrit : l'image d'avant reste.
// Écrit seulement dans la colonne existante product_matches.image_hd_url, et
// seulement si elle est encore vide (aucune migration, aucun index).
// fetchHdImageUrls (lib/pieceImages.ts) et GET /api/searches/:id la servent
// ensuite ; l'app ne la montre que si elle est vraiment plus grande que la
// vignette.
// Jamais d'échec ni d'attente visible : tout se passe après la réponse, toute
// erreur est avalée (journal : compteurs seulement, jamais d'adresse ni
// d'identifiant). Une tentative par résultat et par jour au plus (mémoire du
// processus, commune aux deux, effacée au redémarrage).
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import sharp from "sharp";
import { env } from "../env.js";
import { isGoogleLink } from "../services/matchFilters.js";
import { isListingPage } from "./listingPage.js";
import { IMAGE_REQUEST_HEADERS, MAX_PUBLIC_IMAGE_BYTES, PublicImageError, checkImageUrl, downloadPublicImage, openPublicUrl, type Resolver } from "./publicImage.js";
import { MAX_INPUT_PIXELS, imageFormatOf } from "./imageSafety.js";
import {
  MAIN_IMAGE_MAX_LANDSCAPE,
  MAIN_IMAGE_MAX_RATIO,
  MAIN_IMAGE_MIN_SIDE,
  extractShopPage,
  redirectedToOtherPage,
  shopifyProductJsonUrl,
  type ShopPage,
  type ShopPageOffer,
} from "./shopPage.js";
import type { SizeRead } from "./shopSizes.js";

export const MERCHANT_PAGE_MAX_BYTES = 512 * 1024;
/** Une page dont les 512 premiers Ko ne disent pas le prix est lue un peu plus loin. Essai du build 17 (31 décembre 2026) :
 * une grande boutique n'écrit le sien qu'après 836 Ko. */
export const MERCHANT_PAGE_PRICE_MAX_BYTES = 1536 * 1024;
export const MERCHANT_PAGE_TIMEOUT_MS = 6_000;
/** Plus petit côté accepté pour la grande image (les vignettes de Google
 * font environ 180 à 280 px). */
export const MERCHANT_IMAGE_MIN_SIDE = MAIN_IMAGE_MIN_SIDE;
/** Rapport largeur/hauteur au plus (dans un sens ou l'autre) : au-delà,
 * c'est une bannière ou un logo, pas la photo d'une pièce. */
export const MERCHANT_IMAGE_MAX_RATIO = MAIN_IMAGE_MAX_RATIO;
const MAX_URL_LENGTH = 2048;
const ATTEMPT_MEMORY_MS = 24 * 60 * 60 * 1000;
const ATTEMPT_MEMORY_MAX = 5_000;
/** File des pièces gardées ou achetées : lectures par minute au plus (une
 * toutes les 5 s environ), une à la fois. */
const ATTEMPTS_PER_MINUTE = 12;
/** Demandes en attente dans la file au plus : au-delà, la demande est
 * ignorée (elle reviendra à la prochaine ouverture). */
export const MERCHANT_QUEUE_MAX = 100;

/** Même robot que pour les images (lib/publicImage.ts), qui demande une page. */
export const PAGE_REQUEST_HEADERS = {
  accept: "text/html,application/xhtml+xml;q=0.9",
  "user-agent": IMAGE_REQUEST_HEADERS["user-agent"],
} as const;

/** L'interrupteur : seule la valeur exacte "true" l'allume (src/env.ts). */
export function merchantImageUpgradeEnabled(): boolean {
  return env.MERCHANT_IMAGE_UPGRADE_ENABLED;
}

// ---------------------------------------------------------------------------
// Lecture de la page : lib/shopPage.ts (pure, sans réseau). Retours du build
// 5 : LE produit de la page est choisi (jamais les photos d'un produit voisin),
// plus de formats reconnus (ProductGroup, mainEntity, renvois @id, type en
// adresse complète), et les photos du produit passent avant les og:image
// (souvent une version réduite « pour les réseaux sociaux »).

/** L'adresse de la grande image annoncée par une page HTML, rendue absolue
 * par rapport à l'adresse de la page, ou null : la première image du produit
 * retenu, sinon og:image, sinon twitter:image. Seulement une adresse https
 * qui passe checkImageUrl (jamais http, data:, ni localhost…), jamais une
 * adresse IP écrite en chiffres. */
export function extractMerchantImageUrl(html: string, pageUrl: string): string | null {
  return extractShopPage(html, pageUrl).mainCandidates[0] ?? null;
}


// ---------------------------------------------------------------------------
// Galerie de photos d'une pièce (retours du build 4, MERCHANT_GALLERY_ENABLED,
// lib/merchantGallery.ts) : la même page, mais TOUTES les adresses d'images
// du produit. extractMerchantImageUrl ci-dessus ne change pas.

/** Adresses d'images gardées au plus par page lue (avant le garde-fou d'hôte
 * et la limite de 6 photos de la réponse, appliqués par lib/merchantGallery.ts). */
export const MERCHANT_GALLERY_CANDIDATES_MAX = 12;

/** Toutes les adresses d'images d'un produit annoncées par une page HTML :
 * celles du produit retenu (lib/shopPage.ts), puis chaque og:image (dans
 * l'ordre de la page) ; rendues absolues, sans doublon (même photo en une
 * autre taille comprise), au plus `max`. Mêmes gardes que
 * extractMerchantImageUrl : https seulement, checkImageUrl, 2 048 caractères
 * au plus, jamais une adresse IP écrite en chiffres (le téléphone ne doit
 * jamais être envoyé vers une machine désignée par son adresse). */
export function extractMerchantImageUrls(html: string, pageUrl: string, max = MERCHANT_GALLERY_CANDIDATES_MAX): string[] {
  return extractShopPage(html, pageUrl).photos.slice(0, max);
}

/** Ce que la lecture de la page a appris en plus des photos (retours du build
 * 5, gardé seulement interrupteur MERCHANT_PAGE_FACTS_ENABLED allumé) : le
 * prix lu (avec sa devise), les candidates pour l'image principale, la
 * plateforme, et ce qui a déjà été fait pour cette page (image principale
 * vérifiée, fichier public de Shopify lu). Rien du membre. */
export interface PageFacts {
  offer: ShopPageOffer | null;
  /** Heure de la lecture (millisecondes). */
  readAt: number;
  mainCandidates: string[];
  platform: "shopify" | null;
  /** Boutique Shopify, adresse en /products/<nom> : le fichier public du
   * produit sur le même hôte ; sinon null. */
  shopifyJsUrl: string | null;
  /** Image principale vérifiée par téléchargement ; null : aucune assez
   * grande ; absente : pas encore vérifiée. */
  image?: VerifiedImage | null;
  /** Le fichier public de Shopify a déjà été lu pour cette page. */
  shopifyRead?: boolean;
  /** Tailles de la pièce et leur disponibilité (lib/shopSizes.ts) ; absente ou null : rien de sûr. */
  sizes?: SizeRead[] | null;
}

/** Une image téléchargée et mesurée par notre serveur. */
export interface VerifiedImage {
  url: string;
  width: number;
  height: number;
}

/** La galerie lue sur une page : ses adresses d'images (avant le garde-fou
 * d'hôte), et les noms d'hôte de la page (demandée, puis finale après les
 * redirections) ; `facts` seulement interrupteur des faits allumé. */
export interface GalleryPage {
  photos: string[];
  pageHosts: string[];
  facts?: PageFacts;
}

/** Mémoire de la galerie, 24 h par page (lib/merchantGallery.ts). */
export const GALLERY_MEMORY_MS = 24 * 60 * 60 * 1000;
/** Échec passager (délai, 429, 5xx, boutique injoignable ou en pause) :
 * oublié après 15 minutes (retours du build 5 : un incident d'un instant ne
 * prive plus tout le monde de la galerie pendant 24 h). Un refus net (401,
 * 403, 451, 404…), une page qui n'est pas du HTML ou des redirections sans
 * fin restent gardés 24 h. */
export const PAGE_FAILURE_MEMORY_MS = 15 * 60 * 1000;
/** Pages gardées au plus. */
export const GALLERY_MEMORY_MAX_ENTRIES = 2_000;
/** Caractères gardés au plus pour toutes les pages (adresses seulement :
 * 2 millions de caractères, soit quelques Mo au plus). */
export const GALLERY_MEMORY_MAX_CHARS = 2_000_000;

const galleryMemory = new Map<string, { at: number; ttl: number; page: GalleryPage; size: number }>();
let galleryMemoryChars = 0;

/** L'interrupteur de la galerie : seule la valeur exacte "true" l'allume (src/env.ts). */
export function merchantGalleryEnabled(): boolean {
  return env.MERCHANT_GALLERY_ENABLED;
}

function forgetGalleryEntry(key: string): void {
  const entry = galleryMemory.get(key);
  if (!entry) return;
  galleryMemoryChars -= entry.size;
  galleryMemory.delete(key);
}

/** La galerie gardée pour cette page (demandée), avec l'heure de sa lecture
 * et sa durée, si elle n'est pas périmée. */
export function rememberedGalleryEntry(pageUrl: string, now = Date.now()): { page: GalleryPage; at: number; ttl: number } | null {
  const entry = galleryMemory.get(pageUrl);
  if (!entry) return null;
  if (now - entry.at < entry.ttl) return { page: entry.page, at: entry.at, ttl: entry.ttl };
  forgetGalleryEntry(pageUrl);
  return null;
}

/** La galerie gardée pour cette page (demandée), si elle n'est pas périmée
 * (24 h ; 15 minutes pour un échec passager). */
export function rememberedGallery(pageUrl: string, now = Date.now()): GalleryPage | null {
  return rememberedGalleryEntry(pageUrl, now)?.page ?? null;
}

function sizeOfPage(pageUrl: string, page: GalleryPage): number {
  const chars = (list: readonly string[]) => list.reduce((sum, value) => sum + value.length, 0);
  const facts = page.facts ? 100 + chars(page.facts.mainCandidates) + (page.facts.image?.url.length ?? 0) + (page.facts.shopifyJsUrl?.length ?? 0) + (page.facts.sizes ?? []).reduce((sum, size) => sum + size.label.length + 8, 0) : 0;
  return pageUrl.length + chars(page.photos) + chars(page.pageHosts) + facts;
}

/** Garde la galerie d'une page (une liste vide aussi : la page n'est pas
 * relue avant `ttl`, 24 h par défaut). Bornée en nombre de pages ET en
 * taille : les plus anciennes sont oubliées d'abord. Rien du membre, aucun
 * identifiant. */
export function rememberGallery(pageUrl: string, page: GalleryPage, now = Date.now(), ttl = GALLERY_MEMORY_MS): void {
  forgetGalleryEntry(pageUrl);
  const size = sizeOfPage(pageUrl, page);
  if (size > GALLERY_MEMORY_MAX_CHARS) return;
  galleryMemory.set(pageUrl, { at: now, ttl, page, size });
  galleryMemoryChars += size;
  while (galleryMemory.size > GALLERY_MEMORY_MAX_ENTRIES || galleryMemoryChars > GALLERY_MEMORY_MAX_CHARS) {
    const oldest = galleryMemory.keys().next().value;
    if (oldest === undefined) break;
    forgetGalleryEntry(oldest);
  }
}

/** Pour les tests : taille de la mémoire de la galerie. */
export function galleryMemoryStats(): { entries: number; chars: number } {
  return { entries: galleryMemory.size, chars: galleryMemoryChars };
}

/** L'interrupteur des faits lus sur la page (prix, stock, image principale,
 * lecture pour les cartes, fichier public de Shopify) : seule la valeur
 * exacte "true" l'allume (src/env.ts). Éteint : le build 5. */
export function merchantPageFactsEnabled(): boolean {
  return env.MERCHANT_PAGE_FACTS_ENABLED;
}

/** Les faits d'une page lue (interrupteur des faits allumé) ; `finalUrl` :
 * l'adresse finale de la page (le fichier public de Shopify est sur son hôte). */
export function factsOfShopPage(shop: ShopPage, finalUrl: string, now = Date.now()): PageFacts {
  return {
    offer: shop.offer,
    readAt: now,
    mainCandidates: shop.mainCandidates,
    platform: shop.platform,
    shopifyJsUrl: shop.shopifyHandle ? shopifyProductJsonUrl(finalUrl, shop.shopifyHandle) : null,
    ...(shop.sizes ? { sizes: shop.sizes } : {}),
  };
}

/** Une page qui n'a pas pu être lue : aucune photo ; interrupteur des faits
 * allumé, des faits vides (la page n'est pas relue pour les cartes avant la
 * fin de sa mémoire). */
export function failedGalleryPage(now = Date.now()): GalleryPage {
  return {
    photos: [],
    pageHosts: [],
    ...(merchantPageFactsEnabled() ? { facts: { offer: null, readAt: now, mainCandidates: [], platform: null, shopifyJsUrl: null, image: null, shopifyRead: true } } : {}),
  };
}

/** La page gardée en mémoire suffit-elle ? Interrupteur des faits allumé, une
 * page gardée sans ses faits (lue interrupteur éteint) est relue. */
export function usableRememberedGallery(pageUrl: string, now = Date.now()): GalleryPage | null {
  const page = rememberedGallery(pageUrl, now);
  if (!page) return null;
  return !merchantPageFactsEnabled() || page.facts ? page : null;
}

/** La galerie d'une page déjà lue (`page`, rendue par fetchMerchantPage ;
 * `shop` : sa lecture par lib/shopPage.ts, faite ici si absente). */
export function galleryOfPage(pageUrl: string, page: { html: string; url: string }, shop: ShopPage = extractShopPage(page.html, page.url)): GalleryPage {
  const hosts = new Set<string>();
  for (const address of [pageUrl, page.url]) {
    try {
      hosts.add(new URL(address).hostname.toLowerCase());
    } catch {
      // Adresse illisible : ignorée.
    }
  }
  return {
    photos: shop.photos.slice(0, MERCHANT_GALLERY_CANDIDATES_MAX),
    pageHosts: [...hosts],
    ...(merchantPageFactsEnabled() ? { facts: factsOfShopPage(shop, page.url) } : {}),
  };
}

/** Une page lue : son texte (512 Ko, ou 1,5 Mo si le prix n'y est pas), son adresse finale, les
 * octets lus et si la suite a été coupée (pour le journal). */
export interface MerchantPage {
  html: string;
  url: string;
  bytes?: number;
  truncated?: boolean;
}

/** Les premiers octets de la page publique d'une boutique (512 Ko ; jusqu'à
 * 1,5 Mo tant que son prix n'est pas lu), avec les garde-fous de lib/publicImage.ts ; refus si ce n'est pas du HTML. */
export async function fetchMerchantPage(pageUrl: string, resolver?: Resolver): Promise<MerchantPage> {
  const signal = AbortSignal.timeout(MERCHANT_PAGE_TIMEOUT_MS);
  const { response, url } = await openPublicUrl(pageUrl, PAGE_REQUEST_HEADERS, signal, resolver);
  const type = String(response.headers["content-type"] ?? "").toLowerCase();
  if (!type.startsWith("text/html") && !type.startsWith("application/xhtml+xml")) {
    response.resume();
    throw new PublicImageError(NOT_A_PAGE);
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let truncated = false;
  let limit = MERCHANT_PAGE_MAX_BYTES;
  try {
    for await (const chunk of response) {
      const buffer = chunk as Buffer;
      chunks.push(buffer);
      size += buffer.length;
      // Assez lu : l'image est annoncée dans l'en-tête de la page ; le prix, parfois bien plus loin.
      if (size >= limit && limit === MERCHANT_PAGE_MAX_BYTES && saysNoPriceYet(Buffer.concat(chunks).subarray(0, limit), url)) limit = MERCHANT_PAGE_PRICE_MAX_BYTES;
      if (size >= limit) {
        truncated = size > limit || !response.readableEnded;
        break;
      }
    }
  } catch {
    // La suite n'est pas venue (trop lente, coupée) : ce qui est déjà lu suffisait jusqu'ici, il sert.
    if (limit === MERCHANT_PAGE_MAX_BYTES) throw new PublicImageError("Page injoignable");
    truncated = true;
  } finally {
    response.destroy();
  }
  const body = Buffer.concat(chunks).subarray(0, limit);
  return { html: body.toString("utf8"), url: url.toString(), bytes: body.length, truncated };
}

/** Le début de la page ne dit pas encore le prix (ni qu'il est incertain). */
function saysNoPriceYet(start: Buffer, url: URL): boolean {
  return extractShopPage(start.toString("utf8"), url.toString()).price === "none";
}

/** Largeur et hauteur d'une vraie image (premiers octets vérifiés avant
 * sharp : jamais de SVG), lisible, assez grande (MERCHANT_IMAGE_MIN_SIDE) et
 * pas une bannière ; sinon null. */
export async function measureLargeImage(data: Buffer): Promise<{ width: number; height: number } | null> {
  if (data.length === 0 || data.length > MAX_PUBLIC_IMAGE_BYTES || !imageFormatOf(data)) return null;
  try {
    const { width, height } = await sharp(data, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!width || !height) return null;
    const ratio = Math.max(width, height) / Math.min(width, height);
    return Math.min(width, height) >= MERCHANT_IMAGE_MIN_SIDE && ratio <= MERCHANT_IMAGE_MAX_RATIO ? { width, height } : null;
  } catch {
    return null;
  }
}

/** Une vraie image, lisible, assez grande et pas une bannière. */
export async function isUsableLargeImage(data: Buffer): Promise<boolean> {
  return (await measureLargeImage(data)) !== null;
}

// ---------------------------------------------------------------------------
// L'image principale, vérifiée sur l'image DÉJÀ téléchargée (retours du build
// 11, captures 24 et 25 : le logo blanc d'une boutique, son nom et sa devise, a
// remplacé la photo d'une basket ; aucune requête de plus). En plus de
// measureLargeImage : jamais en largeur au-delà de MAIN_IMAGE_MAX_LANDSCAPE
// (bandeau, carte « de partage » 1,91:1), jamais un dessin sur fond blanc —
// un logo ou un nom de marque écrit sur blanc, une image presque vide.
// Mesuré sur 64 × 64 points pris tels quels (sans mélange : un trait fin reste
// un trait fin), la transparence posée sur du blanc. Réglé sur les captures du
// fondateur : la basket a 76 % de blanc et un corps plein (80 % de ses points
// entourés de points non blancs) ; le logo, 87 à 93 % de blanc et des traits
// fins (3 à 11 % de points pleins), à 66 à 90 % foncés. Une pièce minuscule ou
// toute blanche sur fond blanc peut être refusée à tort : l'image d'avant
// reste alors, jamais une moins bonne.

const FLAT_SAMPLE_SIDE = 64;
/** Un point « blanc » : ses trois couleurs au moins à cette valeur. */
const WHITE_LEVEL = 235;
/** Un point d'« encre » : une de ses couleurs au plus à cette valeur (noir, ou couleur franche). */
const INK_LEVEL = 155;
/** Image presque vide : au moins cette part de points blancs. */
export const BLANK_WHITE_SHARE = 0.985;
/** Dessin sur fond blanc : au moins cette part de points blancs… */
export const FLAT_WHITE_SHARE = 0.8;
/** … dont les autres points forment des traits fins (moins de cette part de
 * points « pleins », entourés de quatre points non blancs)… */
export const FLAT_SOLID_SHARE_MAX = 0.3;
/** … et sont surtout de l'encre (au moins cette part). */
export const FLAT_INK_SHARE_MIN = 0.5;

/** Vrai si l'image est presque vide, ou un dessin (logo, texte) sur fond
 * blanc plutôt que la photo d'une pièce. Illisible : faux (measureLargeImage
 * l'a déjà refusée). */
export async function looksLikeFlatGraphic(data: Buffer): Promise<boolean> {
  try {
    const { data: points, info } = await sharp(data, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
      .flatten({ background: "#ffffff" })
      .resize(FLAT_SAMPLE_SIDE, FLAT_SAMPLE_SIDE, { fit: "fill", kernel: "nearest" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const side = FLAT_SAMPLE_SIDE;
    const channels = info.channels;
    const darkest = (index: number): number => {
      const at = index * channels;
      return channels >= 3 ? Math.min(points[at]!, points[at + 1]!, points[at + 2]!) : points[at]!;
    };
    const white = (x: number, y: number) => darkest(y * side + x) >= WHITE_LEVEL;
    let whites = 0;
    let others = 0;
    let solid = 0;
    let ink = 0;
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        if (white(x, y)) {
          whites += 1;
          continue;
        }
        others += 1;
        if (darkest(y * side + x) <= INK_LEVEL) ink += 1;
        if (x > 0 && y > 0 && x < side - 1 && y < side - 1 && !white(x - 1, y) && !white(x + 1, y) && !white(x, y - 1) && !white(x, y + 1)) solid += 1;
      }
    }
    const whiteShare = whites / (side * side);
    if (whiteShare >= BLANK_WHITE_SHARE) return true;
    return whiteShare >= FLAT_WHITE_SHARE && others > 0 && solid / others < FLAT_SOLID_SHARE_MAX && ink / others >= FLAT_INK_SHARE_MIN;
  } catch {
    return false;
  }
}

/** Largeur et hauteur d'une image principale acceptable : measureLargeImage,
 * pas en largeur au-delà de MAIN_IMAGE_MAX_LANDSCAPE, pas un dessin sur fond
 * blanc (looksLikeFlatGraphic) ; sinon null. */
export async function measureMainImage(data: Buffer): Promise<{ width: number; height: number } | null> {
  const size = await measureLargeImage(data);
  if (!size || size.width / size.height > MAIN_IMAGE_MAX_LANDSCAPE) return null;
  return (await looksLikeFlatGraphic(data)) ? null : size;
}

/** Page de la boutique lisible par notre robot : https, et jamais une page de
 * Google (un résultat sans lien direct garde la fiche de Google Shopping) ni
 * une page de liste reconnue à coup sûr (lib/listingPage.ts : ses photos et
 * ses prix sont ceux d'autres pièces). */
export function isMerchantPage(url: string | null): url is string {
  if (!url) return false;
  try {
    checkImageUrl(url);
  } catch {
    return false;
  }
  return !isGoogleLink(url) && !isListingPage(url);
}

// ---------------------------------------------------------------------------
// Ce que la boutique a répondu, et la PAUSE d'une boutique qui refuse
// (retours du build 5, sans interrupteur : on lit moins, jamais plus). Une
// boutique qui répond 401, 403 ou 451, ou qui refuse 3 fois en une heure (429,
// 503), est laissée tranquille 6 h : aucune requête ne part vers elle, pour
// aucune lecture (grande image, galerie, faits). Mémoire du processus, nom
// d'hôte seulement, rien du membre.

export type PageReadOutcome = "ok" | "refused" | "rate_limited" | "server_error" | "timeout" | "redirects" | "not_html" | "unreachable" | "paused";
/** Qui a demandé la lecture (pour le journal). */
export type PageNeed = "card" | "hero" | "pool" | "kept" | "link";

export const HOST_PAUSE_MS = 6 * 60 * 60 * 1000;
export const HOST_REFUSALS_WINDOW_MS = 60 * 60 * 1000;
export const HOST_REFUSALS_BEFORE_PAUSE = 3;
const HOST_HEALTH_MAX = 5_000;
const NOT_A_PAGE = "Ce n'est pas une page";
const PAUSED = "Boutique en pause";

const hostHealth = new Map<string, { pausedUntil: number; refusals: number[] }>();

function hostOfPage(pageUrl: string): string | null {
  try {
    return new URL(pageUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Vrai si la boutique (nom d'hôte) est en pause. */
export function hostPaused(host: string, now = Date.now()): boolean {
  const health = hostHealth.get(host.toLowerCase());
  return !!health && health.pausedUntil > now;
}

/** Note la réponse d'une boutique : pause tout de suite pour 401/403/451,
 * après 3 refus en une heure pour 429/503. */
export function noteHostOutcome(host: string, outcome: PageReadOutcome, status: number | null, now = Date.now()): void {
  const key = host.toLowerCase();
  const immediate = outcome === "refused" && (status === 401 || status === 403 || status === 451);
  const counted = status === 429 || status === 503;
  if (!immediate && !counted) return;
  const health = hostHealth.get(key) ?? { pausedUntil: 0, refusals: [] };
  health.refusals = health.refusals.filter((at) => now - at < HOST_REFUSALS_WINDOW_MS);
  if (counted) health.refusals.push(now);
  if (immediate || health.refusals.length >= HOST_REFUSALS_BEFORE_PAUSE) {
    health.pausedUntil = now + HOST_PAUSE_MS;
    health.refusals = [];
  }
  hostHealth.delete(key);
  hostHealth.set(key, health);
  while (hostHealth.size > HOST_HEALTH_MAX) {
    const oldest = hostHealth.keys().next().value;
    if (oldest === undefined) break;
    hostHealth.delete(oldest);
  }
}

/** Ce qu'une lecture ratée veut dire (pour le journal et la mémoire). */
export function pageReadFailure(error: unknown, ms: number): { outcome: PageReadOutcome; status: number | null } {
  const status = error instanceof PublicImageError ? (error.status ?? null) : null;
  const message = error instanceof Error ? error.message : "";
  if (message === PAUSED) return { outcome: "paused", status: null };
  if (status !== null) {
    if (status === 429) return { outcome: "rate_limited", status };
    if (status >= 500) return { outcome: "server_error", status };
    return { outcome: "refused", status };
  }
  if (message === NOT_A_PAGE) return { outcome: "not_html", status: null };
  if (/redirection|https sont accept|Port non autoris|Hôte non autoris|Adresse d'image invalide/i.test(message)) return { outcome: "redirects", status: null };
  if (ms >= MERCHANT_PAGE_TIMEOUT_MS - 250) return { outcome: "timeout", status: null };
  return { outcome: "unreachable", status: null };
}

/** Combien de temps garder une page ratée : 24 h pour une réponse nette,
 * 15 minutes pour un incident passager. */
export function failureMemoryMs(outcome: PageReadOutcome): number {
  return outcome === "refused" || outcome === "not_html" || outcome === "redirects" ? GALLERY_MEMORY_MS : PAGE_FAILURE_MEMORY_MS;
}

/** La ligne « Page boutique lue » (retours du build 5) : des nombres et des
 * listes fermées seulement — jamais une adresse, un nom de boutique, un
 * identifiant ni un morceau de la page. */
export function logPageRead(
  log: Pick<FastifyBaseLogger, "info">,
  need: PageNeed,
  read: { outcome: PageReadOutcome; status: number | null; ms: number; page?: MerchantPage; shop?: ShopPage; redirectedAway?: boolean }
): void {
  const { shop, page } = read;
  log.info(
    {
      need,
      outcome: read.outcome,
      status: read.status,
      ms: Math.max(0, Math.round(read.ms)),
      bytes: page?.bytes ?? null,
      truncated: page?.truncated ?? null,
      platform: shop?.platform ?? null,
      products: shop?.products ?? null,
      source: shop?.source ?? null,
      photos: shop?.photos.length ?? null,
      price: shop?.price ?? null,
      stock: shop?.stock ?? null,
      // Retours du build 5 (lot « résultats-données ») : page lue mais écartée parce qu'elle redirigeait vers une autre
      // page du même site (redirectedToOtherPage) — un oui ou non, jamais l'adresse ; null quand la page n'a pas été lue.
      redirectedAway: read.redirectedAway ?? null,
    },
    "Page boutique lue"
  );
}

// Une seule lecture à la fois pour une même page, partagée entre la grande
// image (file et pool des résultats) et la galerie (lib/merchantGallery.ts) :
// une page déjà en cours de lecture n'est jamais demandée une seconde fois
// à la boutique ; celui qui arrive attend la même lecture.
const pageReads = new Map<string, Promise<MerchantPage>>();

/** La lecture de cette page déjà en cours, ou null. */
export function merchantPageReadInProgress(pageUrl: string): Promise<MerchantPage> | null {
  return pageReads.get(pageUrl) ?? null;
}

/** fetchMerchantPage, ou la même lecture déjà en cours pour cette page (même
 * résultat, même erreur ; rien n'est gardé une fois la lecture finie).
 * Boutique en pause : refus aussitôt, aucune requête. La réponse de la
 * boutique est notée (pause). */
export function readMerchantPage(pageUrl: string, resolver?: Resolver): Promise<MerchantPage> {
  const current = pageReads.get(pageUrl);
  if (current) return current;
  const host = hostOfPage(pageUrl);
  if (host && hostPaused(host)) return Promise.reject(new PublicImageError(PAUSED));
  const started = Date.now();
  const read = fetchMerchantPage(pageUrl, resolver)
    .catch((error: unknown) => {
      if (host) {
        const { outcome, status } = pageReadFailure(error, Date.now() - started);
        noteHostOutcome(host, outcome, status);
      }
      throw error;
    })
    .finally(() => {
      if (pageReads.get(pageUrl) === read) pageReads.delete(pageUrl);
    });
  pageReads.set(pageUrl, read);
  return read;
}

/** Lit la page (ou attend la lecture déjà en cours) et la lit avec
 * lib/shopPage.ts ; journal « Page boutique lue » pour celui qui a lancé la
 * lecture (jamais deux lignes pour une seule lecture). Rejette comme
 * readMerchantPage. */
export async function readShopPage(
  pageUrl: string,
  need: PageNeed,
  log: Pick<FastifyBaseLogger, "info"> | null,
  resolver?: Resolver
): Promise<{ page: MerchantPage; shop: ShopPage }> {
  const shared = merchantPageReadInProgress(pageUrl) !== null;
  const started = Date.now();
  let page: MerchantPage;
  try {
    page = await readMerchantPage(pageUrl, resolver);
  } catch (error) {
    if (log && !shared) logPageRead(log, need, { ...pageReadFailure(error, Date.now() - started), ms: Date.now() - started });
    throw error;
  }
  const read = extractShopPage(page.html, page.url);
  // Redirigée vers une autre page du même site (produit retiré renvoyé vers
  // un autre) : ni prix, ni stock, ni tailles, ni photos, ni image — jamais
  // ceux d'un autre produit.
  const redirectedAway = redirectedToOtherPage(pageUrl, page.url);
  const shop: ShopPage = redirectedAway
    ? { ...read, chosen: false, name: null, photos: [], mainCandidates: [], offer: null, price: "none", stock: "unknown", shopifyHandle: null, sizes: null }
    : read;
  if (log && !shared) logPageRead(log, need, { outcome: "ok", status: null, ms: Date.now() - started, page, shop, redirectedAway });
  return { page, shop };
}

/** Lit la page, trouve la grande image et la vérifie : son adresse, ou null. */
export async function findMerchantImage(pageUrl: string, resolver?: Resolver, log: Pick<FastifyBaseLogger, "info"> | null = null, need: PageNeed = "pool"): Promise<string | null> {
  // Page déjà lue pour vérifier son lien (lib/resultLinks.ts) : ses faits suffisent, la boutique n'est pas redemandée.
  const remembered = need === "pool" ? usableRememberedGallery(pageUrl)?.facts : undefined;
  let imageUrl = remembered?.mainCandidates[0];
  if (!remembered) {
    const { page, shop } = await readShopPage(pageUrl, need, log, resolver);
    // Galerie (retours du build 4) et faits (build 5) : la page déjà lue
    // remplit aussi la mémoire, sans rien lire de plus ; seulement interrupteur allumé.
    if (merchantGalleryEnabled() || merchantPageFactsEnabled()) rememberGallery(pageUrl, galleryOfPage(pageUrl, page, shop));
    imageUrl = shop.mainCandidates[0];
  }
  if (!imageUrl) return null;
  const data = await downloadPublicImage(imageUrl, resolver);
  // Retours du build 11 : ni bandeau, ni logo sur fond blanc (measureMainImage).
  return (await measureMainImage(data)) ? imageUrl : null;
}

// ---------------------------------------------------------------------------
// Mémoire (dans le processus : aucune colonne nouvelle), commune à la file et
// au pool des résultats : une tentative par résultat et par jour au plus.

const attempted = new Map<string, number>();

function recentlyAttempted(matchId: string, now: number): boolean {
  const at = attempted.get(matchId);
  if (at === undefined) return false;
  if (now - at < ATTEMPT_MEMORY_MS) return true;
  attempted.delete(matchId);
  return false;
}

function remember(matchId: string, now: number): void {
  attempted.set(matchId, now);
  while (attempted.size > ATTEMPT_MEMORY_MAX) {
    const oldest = attempted.keys().next().value;
    if (oldest === undefined) break;
    attempted.delete(oldest);
  }
}

// ---------------------------------------------------------------------------
// La file des pièces gardées ou achetées (MERCHANT_IMAGE_UPGRADE_ENABLED) :
// une lecture à la fois, ATTEMPTS_PER_MINUTE au plus ; une demande qui arrive
// pendant une lecture, ou quand la minute est pleine, attend son tour au lieu
// d'être abandonnée (retours du build 3).

interface QueuedPiece {
  fastify: FastifyInstance;
  log: FastifyBaseLogger;
  piece: { product_match_id: string; image_url: string };
  resolver?: Resolver;
}

const queue: QueuedPiece[] = [];
/** Résultats en file ou en cours de lecture : jamais deux fois. */
const pendingIds = new Set<string>();
let running = false;
let windowStart = 0;
let windowCount = 0;
let wakeTimer: ReturnType<typeof setTimeout> | null = null;

/** Pour les tests seulement : vide la mémoire, la file, le pool et les minuteurs. */
export function resetMerchantImageMemory(): void {
  attempted.clear();
  queue.length = 0;
  pendingIds.clear();
  running = false;
  windowStart = 0;
  windowCount = 0;
  if (wakeTimer) clearTimeout(wakeTimer);
  wakeTimer = null;
  resultJobs.length = 0;
  resultHosts.clear();
  resultActive = 0;
  resultWindowStart = 0;
  resultWindowCount = 0;
  galleryMemory.clear();
  galleryMemoryChars = 0;
  hostHealth.clear();
}

function minuteFull(now: number): boolean {
  if (now - windowStart >= 60_000) {
    windowStart = now;
    windowCount = 0;
  }
  return windowCount >= ATTEMPTS_PER_MINUTE;
}

interface MatchRow {
  id: string;
  image_url: string;
  image_hd_url: string | null;
  merchant_url: string | null;
}

async function readAndStore({ fastify, log, piece, resolver }: QueuedPiece): Promise<"skipped" | "none" | "written"> {
  const matchId = piece.product_match_id;
  try {
    remember(matchId, Date.now());
    const { data, error } = await fastify.supabaseAdmin
      .from("product_matches")
      .select("id, image_url, image_hd_url, merchant_url")
      .eq("id", matchId)
      .maybeSingle();
    const match = data as MatchRow | null;
    // Une photo personnelle (« Changer la photo ») n'est jamais remplacée : la
    // pièce doit montrer encore l'image de ce résultat (lib/pieceImages.ts).
    if (error || !match || match.image_hd_url || match.image_url !== piece.image_url || !isMerchantPage(match.merchant_url)) return "skipped";
    const found = await findMerchantImage(match.merchant_url, resolver, log, "kept");
    if (!found || found === match.image_url) return "none";
    const { error: writeError } = await fastify.supabaseAdmin
      .from("product_matches")
      .update({ image_hd_url: found })
      .eq("id", matchId)
      .is("image_hd_url", null);
    if (writeError) {
      log.warn({ code: writeError.code }, "Grande image de la boutique : écriture impossible");
      return "none";
    }
    // Pour l'essai du fondateur (SETUP.md) : combien d'images trouvées, sans adresse ni identifiant.
    log.info("Grande image de la boutique : trouvée et rangée");
    return "written";
  } catch (error) {
    // Jamais l'adresse dans le journal : seulement le code de la réponse.
    log.info({ status: error instanceof PublicImageError ? (error.status ?? null) : null }, "Grande image de la boutique : non trouvée");
    return "none";
  }
}

/** Lit une pièce maintenant (créneau pris), puis passe à la suivante de la file. */
async function runNow(item: QueuedPiece): Promise<"skipped" | "none" | "written"> {
  windowCount += 1;
  running = true;
  try {
    return await readAndStore(item);
  } finally {
    running = false;
    pendingIds.delete(item.piece.product_match_id);
    drainQueue();
  }
}

/** La suivante de la file, si rien ne tourne ; minute pleine : un minuteur
 * (unref : il ne retient jamais l'arrêt du serveur) la réveille à la minute
 * suivante. Interrupteur coupé entre-temps : la file est vidée sans rien lire. */
function drainQueue(): void {
  while (!running && queue.length > 0) {
    if (!merchantImageUpgradeEnabled()) {
      queue.length = 0;
      pendingIds.clear();
      return;
    }
    const now = Date.now();
    if (minuteFull(now)) {
      if (!wakeTimer) {
        wakeTimer = setTimeout(
          () => {
            wakeTimer = null;
            drainQueue();
          },
          Math.max(0, windowStart + 60_000 - now)
        );
        wakeTimer.unref?.();
      }
      return;
    }
    const next = queue.shift()!;
    if (recentlyAttempted(next.piece.product_match_id, now)) {
      pendingIds.delete(next.piece.product_match_id);
      continue;
    }
    void runNow(next).catch(() => undefined);
  }
}

/** Cherche et range la grande image du résultat d'une pièce gardée ou
 * achetée, si elle manque. `servedHdUrl` : l'image HD déjà servie pour cette
 * pièce (fetchHdImageUrls) ; rien à faire si elle existe. Lue tout de suite si
 * rien ne tourne (résultat de la lecture), sinon mise en file ("queued" ; au
 * plus MERCHANT_QUEUE_MAX demandes, au-delà ignorée : "skipped"). Ne rejette
 * jamais. */
export async function upgradeMerchantImage(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  piece: { product_match_id: string | null; image_url: string },
  servedHdUrl: string | null,
  resolver?: Resolver
): Promise<"off" | "skipped" | "queued" | "none" | "written"> {
  if (!merchantImageUpgradeEnabled()) return "off";
  const matchId = piece.product_match_id;
  if (!matchId || servedHdUrl) return "skipped";
  const now = Date.now();
  if (recentlyAttempted(matchId, now) || pendingIds.has(matchId)) return "skipped";
  const item: QueuedPiece = { fastify, log, piece: { product_match_id: matchId, image_url: piece.image_url }, resolver };
  if (running || queue.length > 0 || minuteFull(now)) {
    if (queue.length >= MERCHANT_QUEUE_MAX) return "skipped";
    queue.push(item);
    pendingIds.add(matchId);
    drainQueue();
    return "queued";
  }
  pendingIds.add(matchId);
  return runNow(item);
}

/** Lance la recherche sans l'attendre (après la réponse) : jamais un échec ni
 * une attente pour le membre. */
export function upgradeMerchantImageLater(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  piece: { product_match_id: string | null; image_url: string },
  servedHdUrl: string | null
): void {
  if (!merchantImageUpgradeEnabled() || !piece.product_match_id || servedHdUrl) return;
  setImmediate(() => {
    upgradeMerchantImage(fastify, log, piece, servedHdUrl).catch(() => undefined);
  });
}

/** Listes des Envies et du Vault : met en file les pièces de la page sans
 * grande image, rattachées à un résultat. Après la réponse ; ne rejette
 * jamais ; rien si l'interrupteur est éteint. Une seule lecture de la base
 * pour toute la page, qui écarte les photos personnelles (la pièce ne montre
 * plus l'image du résultat), les résultats déjà en HD et les pages qui ne
 * sont pas celles d'une boutique : seules les autres entrent dans la file. */
export function queueMerchantImages(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  pieces: readonly { product_match_id: string | null; image_url: string }[],
  hdUrls: readonly (string | null | undefined)[],
  resolver?: Resolver
): void {
  try {
    if (!merchantImageUpgradeEnabled()) return;
    const now = Date.now();
    const candidates = new Map<string, string>();
    pieces.forEach((piece, index) => {
      const matchId = piece.product_match_id;
      if (!matchId || hdUrls[index] || candidates.has(matchId) || pendingIds.has(matchId) || recentlyAttempted(matchId, now)) return;
      candidates.set(matchId, piece.image_url);
    });
    if (candidates.size === 0) return;
    setImmediate(() => {
      enqueueKeptPieces(fastify, log, candidates, resolver).catch(() => undefined);
    });
  } catch {
    // Jamais un échec de la liste.
  }
}

async function enqueueKeptPieces(fastify: FastifyInstance, log: FastifyBaseLogger, candidates: ReadonlyMap<string, string>, resolver?: Resolver): Promise<void> {
  const { data, error } = await fastify.supabaseAdmin
    .from("product_matches")
    .select("id, image_url, image_hd_url, merchant_url")
    .in("id", [...candidates.keys()]);
  if (error || !Array.isArray(data)) return;
  for (const match of data as MatchRow[]) {
    const imageUrl = candidates.get(match.id);
    if (imageUrl === undefined || match.image_hd_url || match.image_url !== imageUrl || !isMerchantPage(match.merchant_url)) continue;
    void upgradeMerchantImage(fastify, log, { product_match_id: match.id, image_url: imageUrl }, null, resolver).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Le pool des résultats d'une recherche (MERCHANT_IMAGE_RESULTS_ENABLED,
// retours du build 3, décision du fondateur) : à part de la file ci-dessus,
// un seul pour tout le serveur.

/** Les premières cartes d'une section, dans l'ordre affiché (reçu tel quel de routes/searches.ts). */
export const RESULT_IMAGES_PER_SECTION = 8;
/** Interrupteur des faits allumé (retours du build 5) : les 12 cartes
 * visibles avant « Voir plus ». */
export const RESULT_IMAGES_PER_SECTION_WITH_FACTS = 12;

/** Cartes lues par section : 8, ou 12 interrupteur des faits allumé. */
export function resultImagesPerSection(): number {
  return merchantPageFactsEnabled() ? RESULT_IMAGES_PER_SECTION_WITH_FACTS : RESULT_IMAGES_PER_SECTION;
}
/** Lectures en même temps au plus (toutes recherches confondues). */
export const RESULT_IMAGE_CONCURRENCY = 3;
/** Ce qui n'a pas commencé 16 s après le rangement est abandonné. */
export const RESULT_IMAGES_BUDGET_MS = 16_000;
/** Plafond de tout le serveur : au-delà, le reste est abandonné. */
export const RESULT_IMAGES_PER_MINUTE = 30;

/** L'interrupteur des résultats : seule la valeur exacte "true" l'allume (src/env.ts). */
export function merchantImageResultsEnabled(): boolean {
  return env.MERCHANT_IMAGE_RESULTS_ENABLED;
}

type ResultOutcome = "written" | "none" | "abandoned";

interface ResultJob {
  id: string;
  pageUrl: string;
  host: string;
  deadline: number;
  fastify: FastifyInstance;
  log: FastifyBaseLogger;
  resolver?: Resolver;
  done: (outcome: ResultOutcome) => void;
}

const resultJobs: ResultJob[] = [];
/** Boutiques (noms d'hôte) en cours de lecture : une seule lecture à la fois par boutique. */
const resultHosts = new Set<string>();
let resultActive = 0;
let resultWindowStart = 0;
let resultWindowCount = 0;

function takeResultSlot(now: number): boolean {
  if (now - resultWindowStart >= 60_000) {
    resultWindowStart = now;
    resultWindowCount = 0;
  }
  if (resultWindowCount >= RESULT_IMAGES_PER_MINUTE) return false;
  resultWindowCount += 1;
  return true;
}

async function readResult({ id, pageUrl, fastify, log, resolver }: ResultJob): Promise<ResultOutcome> {
  try {
    const found = await findMerchantImage(pageUrl, resolver, log, "pool");
    if (!found) {
      log.info({ status: null }, "Grande image des résultats : non trouvée");
      return "none";
    }
    // Seulement si la colonne est encore vide, et jamais la vignette elle-même.
    const { data, error } = await fastify.supabaseAdmin
      .from("product_matches")
      .update({ image_hd_url: found })
      .eq("id", id)
      .is("image_hd_url", null)
      .neq("image_url", found)
      .select("id");
    if (error) {
      log.warn({ code: error.code ?? null }, "Grande image des résultats : écriture impossible");
      return "none";
    }
    if (!Array.isArray(data) || data.length === 0) return "none";
    // Compteur seulement : ni adresse, ni identifiant.
    log.info("Grande image des résultats : trouvée et rangée");
    return "written";
  } catch (error) {
    log.info({ status: error instanceof PublicImageError ? (error.status ?? null) : null }, "Grande image des résultats : non trouvée");
    return "none";
  }
}

/** Démarre ce qui peut l'être : RESULT_IMAGE_CONCURRENCY lectures au plus,
 * une par boutique, avant la date limite de sa recherche, dans le plafond de
 * la minute (plein : tout ce qui attend est abandonné). */
function launchResultJobs(): void {
  while (resultActive < RESULT_IMAGE_CONCURRENCY && resultJobs.length > 0) {
    const now = Date.now();
    for (let index = resultJobs.length - 1; index >= 0; index--) {
      if (resultJobs[index]!.deadline <= now) resultJobs.splice(index, 1)[0]!.done("abandoned");
    }
    const index = resultJobs.findIndex((job) => !resultHosts.has(job.host));
    if (index < 0) return;
    if (!takeResultSlot(now)) {
      for (const job of resultJobs.splice(0)) job.done("abandoned");
      return;
    }
    const job = resultJobs.splice(index, 1)[0]!;
    resultActive += 1;
    resultHosts.add(job.host);
    remember(job.id, now);
    void readResult(job).then((outcome) => {
      resultActive = Math.max(0, resultActive - 1);
      resultHosts.delete(job.host);
      job.done(outcome);
      launchResultJobs();
    });
  }
}

/** Lit les pages des premières propositions et range leurs grandes images ;
 * rend les compteurs une fois tout fini ou abandonné. Ne rejette jamais. */
export function upgradeResultMerchantImages(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  rows: readonly { id: string; merchant_url: string | null }[],
  resolver?: Resolver
): Promise<Record<ResultOutcome, number>> {
  const counts: Record<ResultOutcome, number> = { written: 0, none: 0, abandoned: 0 };
  if (!merchantImageResultsEnabled()) return Promise.resolve(counts);
  const now = Date.now();
  const deadline = now + RESULT_IMAGES_BUDGET_MS;
  const picked: { id: string; pageUrl: string; host: string }[] = [];
  for (const row of rows.slice(0, resultImagesPerSection())) {
    if (!isMerchantPage(row.merchant_url) || recentlyAttempted(row.id, now)) continue;
    picked.push({ id: row.id, pageUrl: row.merchant_url, host: new URL(row.merchant_url).hostname.toLowerCase() });
  }
  if (picked.length === 0) return Promise.resolve(counts);
  return new Promise((resolve) => {
    let left = picked.length;
    const done = (outcome: ResultOutcome) => {
      counts[outcome] += 1;
      left -= 1;
      if (left === 0) resolve(counts);
    };
    for (const row of picked) resultJobs.push({ ...row, deadline, fastify, log, resolver, done });
    launchResultJobs();
  });
}

/** Résultats d'une recherche (MERCHANT_IMAGE_RESULTS_ENABLED) : les 8
 * premières cartes affichées d'une section "shopping" ou "words" qui vient
 * d'être rangée (`rows` dans l'ordre affiché ; une fonction : calculé
 * seulement interrupteur allumé, et jamais un échec du rangement). Après la
 * réponse ; ne rejette jamais. */
export function queueResultMerchantImages(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  rows: readonly { id: string; merchant_url: string | null }[] | (() => readonly { id: string; merchant_url: string | null }[]),
  resolver?: Resolver
): void {
  try {
    if (!merchantImageResultsEnabled()) return;
    const first = (typeof rows === "function" ? rows() : rows)
      .slice(0, resultImagesPerSection()).map((row) => ({ id: row.id, merchant_url: row.merchant_url }));
    if (first.length === 0) return;
    setImmediate(() => {
      upgradeResultMerchantImages(fastify, log, first, resolver)
        .then((counts) => {
          if (counts.abandoned > 0) log.info({ abandoned: counts.abandoned }, "Grande image des résultats : abandonnées (temps ou plafond)");
        })
        .catch(() => undefined);
    });
  } catch {
    // Jamais un échec du rangement.
  }
}
