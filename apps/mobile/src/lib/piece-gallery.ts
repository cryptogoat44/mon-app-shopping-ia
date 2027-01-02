// Galerie de photos d'une pièce (retours du build 4, demande 7 du fondateur,
// capture 13 : « regarder, en balayant à droite, quelles sont les autres
// images du site […] qu'elle n'ait pas à rentrer dans chaque site ») : la
// logique sans écran de components/piece-gallery.tsx, testée à part
// (tests/galerie-piece.test.ts). Imports relatifs ou de paquets : fichier lu
// par vitest.
//
// Les photos viennent de la route GET /api/product-matches/:id/photos (lot
// « galerie serveur », interrupteur MERCHANT_GALLERY_ENABLED du serveur,
// éteint par défaut : la route répond alors une liste vide, sans rien lire).
// L'app n'a rien d'autre à savoir : liste vide, panne, 404 (serveur plus
// ancien) → aucune galerie, en silence, la grande image d'avant.
import { PRODUCT_MATCH_PHOTOS_MAX, type ShopImage, type ShopOffer, type ShopSizes } from "@monapp/shared-types";
import { readShopImage, readShopOffer, readShopSizes } from "./shop-offer";

/** Interrupteur de l'app : à `false`, l'écran est exactement celui d'avant ce lot (la tuile seule) et la route n'est
 * jamais appelée. */
export const PIECE_GALLERY: boolean = true;

/** Une photo de la galerie dont le plus grand côté fait moins que cela (pixels) est retirée (même règle que la
 * grande image du serveur, merchantImage.ts). */
export const GALLERY_MIN_SIDE = 400;
/** Forme de bannière (grand côté / petit côté au-delà) : retirée. */
export const GALLERY_MAX_RATIO = 2.5;
/** Pièces dont la réponse est gardée en mémoire de l'app (jamais sur l'appareil) : une seule demande par pièce. */
export const GALLERY_MEMORY_MAX = 100;
/** Longueur maximale d'une adresse acceptée (comme le serveur). */
const URL_MAX = 2048;

/** La page d'une galerie : l'image déjà affichée (toujours la première), ou une photo reçue. */
export type GalleryPage = { kind: "shown" } | { kind: "photo"; url: string };
/** Ce que le téléphone a vu d'une photo en la chargeant : bonne, ou retirée (ne se charge pas, trop petite, bannière). */
export type PhotoVerdict = "ok" | "refused";
export type PhotoVerdicts = ReadonlyMap<string, PhotoVerdict>;
/** La photo en cours : son identité (pageId) et sa place, pour la retrouver quand la liste change. */
export type GalleryPosition = { key: string; id: string; index: number };

/** Identité stable d'une page (clé de la liste) : la première ne change jamais, même d'une pièce à l'autre. */
export function pageId(page: GalleryPage): string {
  return page.kind === "shown" ? "shown" : page.url;
}

/** La clé d'une demande : null quand rien ne doit partir (interrupteur de l'app éteint, proposition sans résultat
 * enregistré). La grande image (imageHdUrl) fait partie de la clé : quand elle arrive après coup (relecture), une
 * seconde demande ouvre son hôte au garde-fou du serveur (servie par sa mémoire, sans relire la page). */
export function galleryRequestKey(matchId: string | null | undefined, imageHdUrl: string | null | undefined, enabled: boolean = PIECE_GALLERY): string | null {
  if (!enabled || !matchId) return null;
  return `${matchId}\n${imageHdUrl ?? ""}`;
}

/** Paramètres de taille d'une adresse d'image (Shopify, CDN d'images) : la même photo en une autre taille. */
const SIZE_PARAMS = new Set(["width", "height", "w", "h", "crop", "quality", "q", "format"]);

/** Clé de comparaison d'une photo (assemblage 5, relecture galerie-app tour 1) : origine + chemin + requête sans les
 * paramètres de taille, fragment retiré — la même photo en plusieurs tailles (…/veste.jpg?v=1700 et
 * …/veste.jpg?v=1700&width=1920) est un doublon. Sert seulement à comparer : l'adresse d'origine reste celle chargée. */
export function photoKey(url: string): string {
  const fragment = url.indexOf("#");
  const whole = fragment === -1 ? url : url.slice(0, fragment);
  const mark = whole.indexOf("?");
  if (mark === -1) return whole;
  const kept = whole
    .slice(mark + 1)
    .split("&")
    .filter((part) => {
      if (part === "") return false;
      const name = part.split("=")[0]!;
      let decoded = name;
      try {
        decoded = decodeURIComponent(name);
      } catch {
        // Nom mal encodé : comparé tel quel.
      }
      return !SIZE_PARAMS.has(decoded.toLowerCase());
    });
  return kept.length === 0 ? whole.slice(0, mark) : `${whole.slice(0, mark)}?${kept.join("&")}`;
}

/** La réponse de la route, revérifiée (jamais de confiance aveugle dans le réseau) : des adresses https, sans
 * doublon (même photo en une autre taille comprise : photoKey), PRODUCT_MATCH_PHOTOS_MAX au plus. Toute autre forme : aucune photo. */
export function readPhotosResponse(body: unknown): string[] {
  if (!body || typeof body !== "object") return [];
  const photos = (body as { photos?: unknown }).photos;
  if (!Array.isArray(photos)) return [];
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const value of photos) {
    if (typeof value !== "string" || value.length > URL_MAX || !value.startsWith("https://")) continue;
    const key = photoKey(value);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(value);
    if (kept.length >= PRODUCT_MATCH_PHOTOS_MAX) break;
  }
  return kept;
}

/** Les pages : l'image déjà affichée d'abord, puis les photos reçues sans elle (ni sa vignette, ni la même en une
 * autre taille : photoKey), sans doublon, sans
 * les photos retirées ; PRODUCT_MATCH_PHOTOS_MAX pages au plus. */
export function galleryPages(shown: { hdUri?: string | null; fallbackUri: string }, received: readonly string[], verdicts: PhotoVerdicts): GalleryPage[] {
  const pages: GalleryPage[] = [{ kind: "shown" }];
  const seen = new Set<string>([photoKey(shown.fallbackUri)]);
  if (shown.hdUri) seen.add(photoKey(shown.hdUri));
  for (const url of received) {
    if (pages.length >= PRODUCT_MATCH_PHOTOS_MAX) break;
    const key = photoKey(url);
    if (seen.has(key) || verdicts.get(url) === "refused") continue;
    seen.add(key);
    pages.push({ kind: "photo", url });
  }
  return pages;
}

/** Ce que le chargement d'une photo dit d'elle : null (elle ne se charge pas), moins de 400 px de grand côté, ou une
 * bannière (rapport de plus de 2,5) → retirée. */
export function photoVerdict(size: { width: number; height: number } | null): PhotoVerdict {
  if (!size || !(size.width > 0) || !(size.height > 0)) return "refused";
  const long = Math.max(size.width, size.height);
  const short = Math.min(size.width, size.height);
  if (long < GALLERY_MIN_SIDE) return "refused";
  if (long / short > GALLERY_MAX_RATIO) return "refused";
  return "ok";
}

/** Une galerie (points, balayage) seulement à partir de deux photos, et quand la suivante de l'image affichée s'est
 * bien chargée : jamais de points qui apparaissent pour disparaître aussitôt. Sinon, la grande image d'avant. */
export function galleryShown(pages: readonly GalleryPage[], verdicts: PhotoVerdicts): boolean {
  const second = pages[1];
  return pages.length >= 2 && second !== undefined && second.kind === "photo" && verdicts.get(second.url) === "ok";
}

/** Place valable entre 0 et count − 1. */
function clamp(index: number, count: number): number {
  if (count <= 0 || !Number.isFinite(index)) return 0;
  return Math.min(Math.max(Math.round(index), 0), count - 1);
}

/** La photo en cours, d'après la liste du moment : la même photo si elle y est encore (une photo retirée avant elle
 * ne la change pas) ; retirée elle-même, celle qui prend sa place (ou la dernière). Pas de galerie : la première. */
export function resolveCurrent(pages: readonly GalleryPage[], shown: boolean, position: GalleryPosition): number {
  if (!shown) return 0;
  const found = pages.findIndex((page) => pageId(page) === position.id);
  return found >= 0 ? found : clamp(position.index, pages.length);
}

/** Position de départ d'une pièce (une autre pièce choisie : retour à la première photo). */
export function firstPosition(key: string): GalleryPosition {
  return { key, id: "shown", index: 0 };
}

/** Les photos à charger maintenant pour savoir si elles sont bonnes : seulement celle qu'on regarde et la suivante
 * (la boutique ne voit une demande que pour ce que le membre regarde), jamais l'image déjà affichée, jamais deux fois. */
export function photosToCheck(pages: readonly GalleryPage[], current: number, verdicts: PhotoVerdicts): string[] {
  const urls: string[] = [];
  for (const index of [current, current + 1]) {
    const page = pages[index];
    if (page?.kind === "photo" && !verdicts.has(page.url)) urls.push(page.url);
  }
  return urls;
}

/** Une page dessine sa photo : la première toujours (elle ne se recharge jamais) ; une autre seulement bonne et
 * voisine de la photo en cours (elle-même, la précédente déjà vue, la suivante). */
export function pageDrawn(pages: readonly GalleryPage[], index: number, current: number, verdicts: PhotoVerdicts): boolean {
  const page = pages[index];
  if (!page) return false;
  if (page.kind === "shown") return true;
  return verdicts.get(page.url) === "ok" && Math.abs(index - current) <= 1;
}

/** Retours du build 5 : la réponse entière de la route — les photos (readPhotosResponse), et, interrupteur
 * MERCHANT_PAGE_FACTS_ENABLED du serveur allumé, le prix lu sur la page (`offer`, proposition sans prix seulement) et
 * l'image principale vérifiée par notre serveur (`image`). Champ absent ou illisible : null (le build 5). */
export interface PhotoFacts {
  photos: string[];
  offer: ShopOffer | null;
  image: ShopImage | null;
  /** Les tailles de la pièce et leur disponibilité, quand la boutique les dit (27 décembre 2026) ; absentes sinon. */
  sizes?: ShopSizes;
}

export function readPhotoFacts(body: unknown): PhotoFacts {
  const raw = body && typeof body === "object" ? (body as { offer?: unknown; image?: unknown; sizes?: unknown }) : {};
  const sizes = readShopSizes(raw.sizes);
  return { photos: readPhotosResponse(body), offer: readShopOffer(raw.offer), image: readShopImage(raw.image), ...(sizes ? { sizes } : {}) };
}

/** Image principale vérifiée par le serveur à essayer en grand : seulement si elle n'est ni l'image déjà affichée ni sa
 * vignette (même photo en une autre taille comprise, photoKey). Interrupteur de l'app (SHARP_HERO_IMAGE) à faux : jamais. */
export function sharpHeroCandidate(image: ShopImage | null, shown: { hdUri?: string | null; fallbackUri: string }, enabled: boolean = SHARP_HERO_IMAGE): string | null {
  if (!enabled || !image) return null;
  const key = photoKey(image.url);
  if (key === photoKey(shown.fallbackUri) || (shown.hdUri && key === photoKey(shown.hdUri))) return null;
  return image.url;
}

/** Interrupteur de l'app : à `false`, l'image principale vérifiée par le serveur n'est jamais prise (la grande image du
 * build 5). */
export const SHARP_HERO_IMAGE: boolean = true;

/** Une seule demande par pièce (et par grande image) : les réponses sont gardées en mémoire de l'app (jamais sur
 * l'appareil), une demande en cours est partagée. Seule une vraie réponse est gardée : une panne (null) pourra être
 * redemandée si la pièce est choisie de nouveau. */
export function createPhotoAsker<T = string[]>(fetcher: (matchId: string) => Promise<T | null>, max: number = GALLERY_MEMORY_MAX) {
  const answered = new Map<string, T>();
  const pending = new Map<string, Promise<T | null>>();
  return (key: string, matchId: string): Promise<T | null> => {
    const known = answered.get(key);
    if (known) return Promise.resolve(Array.isArray(known) ? ([...known] as T) : known);
    const running = pending.get(key);
    if (running) return running;
    const request = fetcher(matchId)
      .catch(() => null)
      .then((photos) => {
        pending.delete(key);
        if (photos) rememberBounded(answered, key, photos, max);
        return photos;
      });
    pending.set(key, request);
    return request;
  };
}

/** Mémoire bornée (les plus anciennes oubliées d'abord). */
export function rememberBounded<V>(memory: Map<string, V>, key: string, value: V, max: number = GALLERY_MEMORY_MAX): void {
  memory.delete(key);
  memory.set(key, value);
  while (memory.size > max) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}
