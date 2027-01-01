// Lecture d'une page de boutique, SANS réseau (retours du build 5, demandes 8,
// 10 et 11 : « je n'ai qu'une seule photo pour la pièce », « des sites qui
// sont dits sans prix, alors que quand je clique dessus, je vois bien qu'il y
// a un prix »). Une fonction pure : le texte HTML d'une page (déjà lu par
// lib/merchantImage.ts, 512 Ko au plus) et son adresse ; rend LE produit de la
// page, ses photos, son prix avec sa devise et sa disponibilité.
//
// « La même pièce seulement » : un seul produit est retenu. Blocs JSON-LD :
// nœuds Product / ProductGroup (aussi en adresse complète, aussi dans une
// liste de types), atteints seulement par le haut du bloc, un tableau,
// @graph ou mainEntity — jamais par itemListElement, isRelatedTo, isSimilarTo,
// offers ou review : un produit « voisin » n'est jamais visité. Un seul
// produit : c'est la pièce. Plusieurs : seulement celui dont l'adresse (url,
// @id, offers.url) est celle de la page ; aucun ou plusieurs : pas de produit
// (ni prix, ni stock ; pour les photos, seulement les og:image).
//
// Le prix : devise obligatoire (trois lettres, lue sur la page, jamais
// devinée) ; devises mêlées ou nombre ambigu (« 1.234 ») : rien ; plusieurs
// prix : le plus bas, marqué « à partir de » ; jamais un prix barré (prix de
// catalogue, ListPrice, StrikethroughPrice). Sources dans l'ordre : JSON-LD du
// produit retenu, puis balises product:price / og:price (page « produit » ou
// produit unique), puis microdonnées (exactement un itemtype Product).
//
// Lecture linéaire, même sur une page hostile : les expressions ne peuvent
// pas revenir en arrière sans fin ([^<>] dans les balises), les balises de
// plus de 4 Ko sont ignorées, les blocs JSON-LD jamais fermés arrêtent la
// lecture, les parcours sont bornés en nombre de nœuds.
import { isIP } from "node:net";
import { checkImageUrl } from "./publicImage.js";
import { type SizeRead, type SizedVariant, isSizeName, sizeLabel, sizesOfVariants } from "./shopSizes.js";

/** Adresses d'images gardées au plus par page (avant le garde-fou d'hôte). */
export const SHOP_PAGE_PHOTOS_MAX = 12;
/** Images candidates au plus pour l'image principale. */
export const SHOP_PAGE_MAIN_CANDIDATES_MAX = 3;
/** Prix accepté au plus (au-delà : lecture douteuse, rien). */
export const SHOP_PRICE_MAX = 1_000_000;
const MAX_URL_LENGTH = 2048;
/** Une vraie balise est bien plus courte : au-delà, elle est ignorée. */
const MAX_TAG_LENGTH = 4096;
const MAX_NODES = 2_000;

export type ShopPagePriceOutcome = "ok" | "none" | "ambiguous";
export type ShopPageStock = "in" | "out" | "unknown";
export type ShopPageSource = "jsonld" | "meta" | "microdata" | "shopify" | "none";

/** Le prix lu sur la page (toujours avec sa devise). */
export interface ShopPageOffer {
  price: number;
  /** Code de trois lettres, en capitales, lu sur la page. */
  currency: string;
  /** Plusieurs prix sur la page : `price` est le plus bas (« à partir de »). */
  from: boolean;
  /** Lu sur la page ; null : inconnu (précommande, rien de dit). */
  inStock: boolean | null;
}

export interface ShopPage {
  /** Produits trouvés : 0, 1, ou 2 pour « plusieurs ». */
  products: 0 | 1 | 2;
  /** Vrai si un produit a été retenu (un seul, ou celui de l'adresse de la page). */
  chosen: boolean;
  /** Le nom du produit retenu, tel que la page l'écrit pour les moteurs de
   * recherche ; null : aucun produit retenu, ou sans nom. */
  name: string | null;
  /** Les photos de la pièce : celles du produit retenu, puis les og:image ;
   * https, sans doublon (même photo en une autre taille comprise),
   * SHOP_PAGE_PHOTOS_MAX au plus ; jamais le logo déclaré par la page ni un
   * élément du site (retours du build 11, looksLikeSiteAsset). */
  photos: string[];
  /** Candidates pour l'image principale, dans l'ordre : première image du
   * produit retenu qui passe, og:image, twitter:image (3 au plus, sans
   * doublon) ; og:image et twitter:image seulement sur une page « produit »
   * et dans la famille des images du produit (retours du build 11,
   * mainImageCandidates). */
  mainCandidates: string[];
  offer: ShopPageOffer | null;
  price: ShopPagePriceOutcome;
  stock: ShopPageStock;
  /** D'où vient le prix (ou le stock) : la première source qui a répondu. */
  source: ShopPageSource;
  platform: "shopify" | null;
  /** Boutique Shopify et adresse en /products/<nom> : ce nom ; sinon null. */
  shopifyHandle: string | null;
  /** Les tailles de la pièce et leur disponibilité, lues dans les variantes
   * du produit retenu (lib/shopSizes.ts) ; null : rien de sûr. */
  sizes: SizeRead[] | null;
}

// ---------------------------------------------------------------------------
// Balises

const NAMED_ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", sol: "/", nbsp: " " };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

export function attributesOf(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  // Le nom ne commence qu'après un blanc ou un guillemet ((?<=…)) : il ne peut
  // pas redémarrer à chaque lettre d'une longue suite sans « = » (lecture linéaire).
  for (const match of tag.matchAll(/(?<=[\s"'/])([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    const name = match[1]!.toLowerCase();
    if (!attributes.has(name)) attributes.set(name, decodeEntities(match[2] ?? match[3] ?? match[4] ?? "").trim());
  }
  return attributes;
}

/** Toutes les valeurs des balises <meta> dont property ou name vaut l'un des
 * noms, dans l'ordre de la page. */
export function allMetaContents(html: string, names: readonly string[]): string[] {
  const values: string[] = [];
  // [^<>] et non [^>] : une balise jamais fermée s'arrête au « < » suivant,
  // la lecture reste linéaire même sur une page hostile.
  for (const tag of html.match(/<meta\b[^<>]*>/gi) ?? []) {
    if (tag.length > MAX_TAG_LENGTH) continue;
    const attributes = attributesOf(tag);
    const key = (attributes.get("property") ?? attributes.get("name") ?? attributes.get("itemprop") ?? "").toLowerCase();
    const content = attributes.get("content");
    if (names.includes(key) && content) values.push(content);
  }
  return values;
}

/** Contenu de la première balise <meta> trouvée, dans l'ordre des noms. */
export function metaContent(html: string, names: readonly string[]): string | null {
  for (const name of names) {
    const value = allMetaContents(html, [name])[0];
    if (value) return value;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Adresses

function siteOf(host: string): string {
  const lower = host.toLowerCase().replace(/\.$/, "");
  return lower.startsWith("www.") ? lower.slice(4) : lower;
}

function trimmedPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, "");
  return (path || "/").toLowerCase();
}

/** Vrai si `candidate` désigne la page `pageUrl` : même site (avec ou sans
 * « www. »), même chemin (au « / » final près ; un préfixe de langue comme
 * « /fr » toléré d'un côté), sans regarder la requête ni le fragment. */
export function samePage(candidate: string, pageUrl: string): boolean {
  let a: URL;
  let b: URL;
  try {
    b = new URL(pageUrl);
    a = new URL(candidate, b);
  } catch {
    return false;
  }
  if (siteOf(a.hostname) !== siteOf(b.hostname)) return false;
  const pa = trimmedPath(a.pathname);
  const pb = trimmedPath(b.pathname);
  if (pa === pb) return pa !== "/";
  const [shorter, longer] = pa.length < pb.length ? [pa, pb] : [pb, pa];
  // « /products/veste » dans « /fr/products/veste » ou « /collections/x/products/veste » :
  // seulement si le chemin court a au moins deux étapes (jamais « / » ni « /veste » seul).
  return shorter.split("/").filter(Boolean).length >= 2 && longer.endsWith(shorter);
}

/** Vrai si la page demandée a été redirigée vers une AUTRE page du même site
 * (produit retiré renvoyé vers un autre produit, une catégorie, l'accueil).
 * Faux pour la même page (samePage : www, « / » final, préfixe de langue,
 * requête), pour un même dernier élément de chemin (« /veste-a.html » →
 * « /fr/veste-a.html ») et pour un autre site (service de redirection). */
export function redirectedToOtherPage(requested: string, final: string): boolean {
  let a: URL;
  let b: URL;
  try {
    a = new URL(requested);
    b = new URL(final);
  } catch {
    return false;
  }
  if (siteOf(a.hostname) !== siteOf(b.hostname)) return false;
  if (samePage(final, requested)) return false;
  const last = (url: URL) => trimmedPath(url.pathname).split("/").pop() ?? "";
  return !(last(a).length >= 6 && last(a) === last(b));
}

/** La variante désignée par la page : même page ET même paramètre `variant`. */
function designatesVariant(candidate: string, pageUrl: string): boolean {
  try {
    const page = new URL(pageUrl);
    const wanted = page.searchParams.get("variant");
    if (!wanted) return false;
    const url = new URL(candidate, page);
    return url.searchParams.get("variant") === wanted && samePage(candidate, pageUrl);
  } catch {
    return false;
  }
}

/** Une adresse d'image rendue absolue et vérifiée : https, port standard
 * (checkImageUrl : jamais http, data:, ni localhost…), jamais une adresse IP
 * écrite en chiffres, sans fragment, 2 048 caractères au plus ; sinon null. */
export function checkedImageAddress(candidate: string, pageUrl: string): string | null {
  if (!candidate || candidate.length > MAX_URL_LENGTH) return null;
  try {
    const url = checkImageUrl(new URL(candidate.trim(), pageUrl).toString());
    if (isIP(url.hostname.replace(/^\[|\]$/g, ""))) return null;
    url.hash = "";
    const address = url.toString();
    return address.length <= MAX_URL_LENGTH ? address : null;
  } catch {
    return null;
  }
}

/** Paramètres de taille ou de version d'une adresse d'image (jamais ceux
 * qui désignent une autre image). */
const SIZE_PARAMS = new Set(["width", "height", "w", "h", "crop", "v", "quality", "q", "fit", "format", "fm", "auto", "dpr", "size", "sw", "sh", "wid", "hei", "qlt", "resize", "imwidth", "fmt"]);

/** La même photo en une autre taille a la même clé : nom d'hôte, chemin sans
 * le suffixe de taille de Shopify (« _600x », « _grande »), requête sans les
 * paramètres de taille. */
export function photoKey(address: string): string {
  try {
    const url = new URL(address);
    const path = url.pathname.replace(/_(?:\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_[a-z]+)?(?:@\dx)?(?=\.[a-z0-9]+$)/i, "");
    const rest = [...url.searchParams.entries()].filter(([key]) => !SIZE_PARAMS.has(key.toLowerCase())).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `${url.hostname.toLowerCase()}${path}${rest.length > 0 ? `?${new URLSearchParams(rest).toString()}` : ""}`;
  } catch {
    return address;
  }
}

/** Ajoute les adresses vérifiées de `candidates` à `into`, sans doublon
 * (clé photoKey), `max` au plus. */
function addPhotos(into: string[], keys: Set<string>, candidates: readonly string[], pageUrl: string, max: number): void {
  for (const candidate of candidates) {
    if (into.length >= max) return;
    const address = checkedImageAddress(candidate, pageUrl);
    if (!address) continue;
    const key = photoKey(address);
    if (keys.has(key)) continue;
    keys.add(key);
    into.push(address);
  }
}

/** Photos fusionnées (sans doublon, `max` au plus), dans l'ordre des listes. */
export function mergePhotos(lists: readonly (readonly string[])[], pageUrl: string, max = SHOP_PAGE_PHOTOS_MAX): string[] {
  const photos: string[] = [];
  const keys = new Set<string>();
  for (const list of lists) addPhotos(photos, keys, list, pageUrl, max);
  return photos;
}

/** Image sur l'hébergeur de Shopify (cdn.shopify.com, ou /cdn/shop/ du site) :
 * demandée en largeur 1 200 (nette sur un iPhone, sans l'original de
 * plusieurs Mo). Les autres adresses ne changent pas. */
export function shopifySized(address: string): string {
  try {
    const url = new URL(address);
    if (url.hostname.toLowerCase() !== "cdn.shopify.com" && !url.pathname.startsWith("/cdn/shop/")) return address;
    url.searchParams.delete("height");
    url.searchParams.delete("crop");
    url.searchParams.set("width", "1200");
    const sized = url.toString();
    return sized.length <= MAX_URL_LENGTH ? sized : address;
  } catch {
    return address;
  }
}

// ---------------------------------------------------------------------------
// JSON-LD

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Les blocs JSON-LD lisibles de la page. Seule la balise ouvrante passe par
 * l'expression ([^<>] : linéaire) ; la fin du bloc est cherchée dans html
 * lui-même (sans toLowerCase, qui peut changer la longueur du texte : « İ »),
 * les balises ouvrantes tombées dans un bloc déjà lu sont sautées, et la
 * boucle s'arrête dès qu'un bloc n'est jamais fermé. JSON invalide : bloc
 * ignoré. */
function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const close = /<\/script\s*>/gi;
  let resumeAt = 0;
  for (const match of html.matchAll(/<script\b[^<>]*type\s*=\s*["']?application\/ld\+json["']?[^<>]*>/gi)) {
    if (match.index < resumeAt) continue;
    const start = match.index + match[0].length;
    close.lastIndex = start;
    const closing = close.exec(html);
    if (!closing) break;
    resumeAt = close.lastIndex;
    const text = html.slice(start, closing.index);
    try {
      blocks.push(JSON.parse(text));
    } catch {
      // Retours à la ligne ou tabulations bruts dans une chaîne (gabarits
      // écrits à la main) : hors des chaînes, ces caractères ne sont que des
      // blancs, on les remplace donc par une espace et on réessaie une fois.
      try {
        blocks.push(JSON.parse(text.replace(/[\u0000-\u001F]/g, " ")));
      } catch {
        // Bloc suivant.
      }
    }
  }
  return blocks;
}

function typesOf(node: Node): string[] {
  const raw = node["@type"];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((type): type is string => typeof type === "string")
    .map((type) => type.trim().replace(/^https?:\/\/schema\.org\//i, "").replace(/^schema:/i, "").toLowerCase());
}

function isProductNode(node: Node): boolean {
  return typesOf(node).some((type) => type === "product" || type === "productgroup" || type === "individualproduct");
}

function isGroup(node: Node): boolean {
  return typesOf(node).includes("productgroup");
}

/** Tous les nœuds qui portent un @id, pour suivre les renvois ({"@id": …})
 * du même document. Parcours borné. */
function indexIds(blocks: readonly unknown[]): Map<string, Node> {
  const index = new Map<string, Node>();
  const stack: { value: unknown; depth: number }[] = blocks.map((value) => ({ value, depth: 0 }));
  for (let seen = 0; stack.length > 0 && seen < MAX_NODES; seen++) {
    const { value, depth } = stack.pop()!;
    if (depth > 12) continue;
    if (Array.isArray(value)) {
      for (const entry of value.slice(0, 200)) stack.push({ value: entry, depth: depth + 1 });
    } else if (isNode(value)) {
      const id = value["@id"];
      if (typeof id === "string" && Object.keys(value).length > 1 && !index.has(id)) index.set(id, value);
      for (const entry of Object.values(value)) if (entry && typeof entry === "object") stack.push({ value: entry, depth: depth + 1 });
    }
  }
  return index;
}

function resolver(index: Map<string, Node>) {
  return (value: unknown): unknown => {
    if (isNode(value) && typeof value["@id"] === "string" && Object.keys(value).length === 1) return index.get(value["@id"]) ?? value;
    return value;
  };
}

/** Les produits atteints par le haut d'un bloc, un tableau, @graph ou
 * mainEntity (jamais par une autre propriété : un produit voisin, une liste,
 * un avis ne sont pas visités). On ne descend pas dans un produit. */
function collectProducts(blocks: readonly unknown[], resolve: (value: unknown) => unknown): Node[] {
  const products: Node[] = [];
  const queue: unknown[] = [...blocks];
  for (let seen = 0; queue.length > 0 && seen < 200; seen++) {
    const node = resolve(queue.shift());
    if (Array.isArray(node)) queue.push(...node.slice(0, 200));
    else if (isNode(node)) {
      if (isProductNode(node)) {
        products.push(node);
        continue;
      }
      if (node["@graph"]) queue.push(node["@graph"]);
      if (node.mainEntity) queue.push(node.mainEntity);
    }
  }
  return products;
}

function listOf(value: unknown, resolve: (value: unknown) => unknown, max = 100): unknown[] {
  if (value == null) return [];
  return (Array.isArray(value) ? value.slice(0, max) : [value]).map(resolve);
}

function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim());
  return [];
}

/** Les images d'une valeur « image » : texte, tableau, ImageObject (url,
 * contentUrl), renvoi @id. */
function imagesOf(value: unknown, resolve: (value: unknown) => unknown): string[] {
  const images: string[] = [];
  for (const entry of listOf(value, resolve, 50)) {
    if (typeof entry === "string") {
      if (entry.trim()) images.push(entry.trim());
    } else if (isNode(entry)) {
      images.push(...stringsOf(entry.url).slice(0, 1), ...(entry.url ? [] : stringsOf(entry.contentUrl).slice(0, 1)));
    }
  }
  return images;
}

function variantsOf(group: Node, resolve: (value: unknown) => unknown): Node[] {
  return listOf(group.hasVariant, resolve, 200).filter(isNode);
}

function offersOf(node: Node, resolve: (value: unknown) => unknown): Node[] {
  return listOf(node.offers, resolve, 200).filter(isNode);
}

/** Les adresses qui désignent ce produit : url, @id, celles de ses offres
 * (et, pour un groupe, celles de ses variantes). */
function addressesOf(product: Node, resolve: (value: unknown) => unknown): string[] {
  const addresses = [...stringsOf(product.url), ...stringsOf(product["@id"])];
  for (const offer of offersOf(product, resolve)) addresses.push(...stringsOf(offer.url));
  if (isGroup(product)) {
    for (const variant of variantsOf(product, resolve)) {
      addresses.push(...stringsOf(variant.url), ...stringsOf(variant["@id"]));
      for (const offer of offersOf(variant, resolve)) addresses.push(...stringsOf(offer.url));
    }
  }
  return addresses;
}

/** Deux nœuds pour le même produit (même @id, même url, ou mêmes données) n'en font qu'un. */
function identityOf(product: Node, pageUrl: string): string {
  for (const address of [...stringsOf(product["@id"]), ...stringsOf(product.url)]) {
    try {
      const url = new URL(address, pageUrl);
      url.hash = "";
      return url.toString();
    } catch {
      // Adresse suivante.
    }
  }
  try {
    return JSON.stringify(product).slice(0, 20_000);
  } catch {
    return String(Math.random());
  }
}

/** Le produit de la page : un seul trouvé, ou le seul dont l'adresse est
 * celle de la page ; sinon aucun. */
function chooseProduct(products: Node[], pageUrl: string, resolve: (value: unknown) => unknown): { product: Node | null; count: 0 | 1 | 2 } {
  const unique = new Map<string, Node>();
  for (const product of products) {
    const identity = identityOf(product, pageUrl);
    if (!unique.has(identity)) unique.set(identity, product);
  }
  const list = [...unique.values()];
  if (list.length === 0) return { product: null, count: 0 };
  if (list.length === 1) return { product: list[0]!, count: 1 };
  const matching = list.filter((product) => addressesOf(product, resolve).some((address) => samePage(address, pageUrl)));
  return { product: matching.length === 1 ? matching[0]! : null, count: 2 };
}

/** La variante désignée par l'adresse de la page (paramètre `variant`), ou null. */
function designatedVariant(group: Node, pageUrl: string, resolve: (value: unknown) => unknown): Node | null {
  const designated = variantsOf(group, resolve).filter((variant) =>
    [...stringsOf(variant.url), ...offersOf(variant, resolve).flatMap((offer) => stringsOf(offer.url))].some((address) => designatesVariant(address, pageUrl))
  );
  return designated.length === 1 ? designated[0]! : null;
}

/** Les images de la pièce pour le produit retenu. Groupe : celles de la
 * variante désignée par la page, puis celles du groupe ; à défaut d'image du
 * groupe, celles de la première variante. */
function productImages(product: Node, pageUrl: string, resolve: (value: unknown) => unknown): string[] {
  if (!isGroup(product)) return imagesOf(product.image, resolve);
  const variant = designatedVariant(product, pageUrl, resolve);
  const own = imagesOf(product.image, resolve);
  const images = [...(variant ? imagesOf(variant.image, resolve) : []), ...own];
  if (images.length > 0) return images;
  const first = variantsOf(product, resolve)[0];
  return first ? imagesOf(first.image, resolve) : [];
}

// ---------------------------------------------------------------------------
// Prix et disponibilité

/** Un prix lu strictement : nombre, ou texte « 12 », « 12.5 », « 12,50 »,
 * « 1 234,50 », « 1,234.50 », « 1.234,50 ». Forme ambiguë (« 1.234 »,
 * « 1,234 »), négatif, hors bornes : "ambiguous". Vide ou zéro : null. */
export function parseShopPrice(raw: unknown): number | null | "ambiguous" {
  let value: number;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return "ambiguous";
    value = raw;
  } else if (typeof raw === "string") {
    const text = raw.trim().replace(/[  ]/g, " ");
    if (!text) return null;
    if (/^\d+$/.test(text)) value = Number(text);
    else if (/^\d+[.,]\d{1,2}$/.test(text)) value = Number(text.replace(",", "."));
    else if (/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(text)) value = Number(text.replace(/ /g, "").replace(",", "."));
    else if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(text) || /^\d{1,3}(?:,\d{3}){2,}$/.test(text)) value = Number(text.replace(/,/g, ""));
    else if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(text) || /^\d{1,3}(?:\.\d{3}){2,}$/.test(text)) value = Number(text.replace(/\./g, "").replace(",", "."));
    else return "ambiguous";
  } else return raw == null ? null : "ambiguous";
  if (value === 0) return null;
  if (!(value > 0) || value >= SHOP_PRICE_MAX) return "ambiguous";
  return Math.round(value * 100) / 100;
}

function currencyOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/** Disponibilité lue (schema.org ou balises) : "in", "out", "unknown"
 * (précommande, sur commande…) ou null (rien de dit). */
export function availabilityOf(raw: unknown): ShopPageStock | null {
  const value = stringsOf(raw)[0];
  if (!value) return null;
  const token = value.replace(/^https?:\/\/schema\.org\//i, "").replace(/^schema:/i, "").replace(/[\s_-]/g, "").toLowerCase();
  if (["instock", "limitedavailability", "onlineonly", "available"].includes(token)) return "in";
  if (["outofstock", "soldout", "discontinued", "oos", "unavailable"].includes(token)) return "out";
  return "unknown";
}

interface PriceEntry {
  low: number | null | "ambiguous";
  high: number | null | "ambiguous";
  currency: string | null;
  /** Une offre « agrégée » sans prix haut connu : plusieurs prix possibles. */
  several: boolean;
  stock: ShopPageStock | null;
}

const STRUCK_PRICE = /listprice|strikethroughprice|srp|msrp|invoiceprice|minimumadvertisedprice|regularprice|wasprice/i;

function offerEntries(offer: Node, resolve: (value: unknown) => unknown, into: PriceEntry[], depth = 0): void {
  if (depth > 2 || into.length > 400) return;
  const stock = availabilityOf(offer.availability);
  if (typesOf(offer).includes("aggregateoffer")) {
    const low = parseShopPrice(offer.lowPrice ?? offer.price);
    const high = parseShopPrice(offer.highPrice);
    const count = typeof offer.offerCount === "number" ? offer.offerCount : Number(offer.offerCount);
    into.push({ low, high, currency: currencyOf(offer.priceCurrency), several: high === null && !(count === 1), stock });
    for (const inner of listOf(offer.offers, resolve, 200).filter(isNode)) offerEntries(inner, resolve, into, depth + 1);
    return;
  }
  if (offer.price != null) {
    into.push({ low: parseShopPrice(offer.price), high: null, currency: currencyOf(offer.priceCurrency), several: false, stock });
    return;
  }
  const specs = listOf(offer.priceSpecification, resolve, 20).filter(isNode).filter((spec) => !STRUCK_PRICE.test(stringsOf(spec.priceType)[0] ?? ""));
  if (specs.length === 0) {
    into.push({ low: null, high: null, currency: currencyOf(offer.priceCurrency), several: false, stock });
    return;
  }
  for (const spec of specs) into.push({ low: parseShopPrice(spec.price), high: null, currency: currencyOf(spec.priceCurrency ?? offer.priceCurrency), several: false, stock });
}

/** Les offres à lire pour le produit retenu : variante désignée par la page
 * (sinon toutes les offres du produit et de ses variantes) ; pour un produit
 * simple dont une offre est désignée par la page, cette offre seule. */
function productEntries(product: Node, pageUrl: string, resolve: (value: unknown) => unknown): PriceEntry[] {
  const entries: PriceEntry[] = [];
  let offers: Node[];
  if (isGroup(product)) {
    const variant = designatedVariant(product, pageUrl, resolve);
    offers = variant ? offersOf(variant, resolve) : [];
    if (offers.length === 0) offers = [...offersOf(product, resolve), ...variantsOf(product, resolve).flatMap((v) => offersOf(v, resolve))];
  } else {
    offers = offersOf(product, resolve);
    const designated = offers.filter((offer) => stringsOf(offer.url).some((address) => designatesVariant(address, pageUrl)));
    if (designated.length === 1) offers = designated;
  }
  for (const offer of offers) offerEntries(offer, resolve, entries);
  return entries;
}

/** La taille d'une variante : `size` (texte, nombre, SizeSpecification), sinon
 * une propriété en plus nommée « taille ». */
function variantSize(variant: Node, resolve: (value: unknown) => unknown): string | null {
  const sizes = listOf(variant.size, resolve, 5).map((value) => sizeLabel(isNode(value) ? value.name : value));
  // Plusieurs tailles sur une même variante : on ne sait pas laquelle est en vente.
  if (sizes.length > 0) return sizes.length === 1 ? sizes[0]! : null;
  const extra = listOf(variant.additionalProperty, resolve, 50).filter(isNode).find((property) => isSizeName(property.name));
  return extra ? sizeLabel(extra.value) : null;
}

/** Les tailles du produit retenu : un groupe dont les variantes disent leur
 * taille et leur disponibilité. Un produit simple n'en donne pas. */
function productSizes(product: Node, pageUrl: string, resolve: (value: unknown) => unknown): SizeRead[] | null {
  if (!isGroup(product)) return null;
  const designated = designatedVariant(product, pageUrl, resolve);
  const variants: SizedVariant[] = [];
  for (const variant of variantsOf(product, resolve)) {
    const label = variantSize(variant, resolve);
    if (!label) continue;
    const stock = stockOf(offersOf(variant, resolve).map((offer) => ({ stock: availabilityOf(offer.availability) })));
    const other = [variant.color, variant.material, variant.pattern].map((value) => stringsOf(value).join("/").toLowerCase()).join("\n");
    variants.push({ label, inStock: stock === "in" ? true : stock === "out" ? false : null, other, designated: variant === designated });
  }
  return sizesOfVariants(variants);
}

function stockOf(entries: readonly { stock: ShopPageStock | null }[]): ShopPageStock {
  const said = entries.map((entry) => entry.stock).filter((stock): stock is ShopPageStock => stock !== null);
  if (said.includes("in")) return "in";
  if (said.length > 0 && said.every((stock) => stock === "out")) return "out";
  return "unknown";
}

/** Le prix tiré des entrées : devise obligatoire et unique ; le plus bas,
 * « à partir de » s'il y en a plusieurs ; rien au moindre doute. */
function priceOf(entries: readonly PriceEntry[]): { price: number; currency: string; from: boolean } | ShopPagePriceOutcome {
  const priced = entries.filter((entry) => entry.low !== null || entry.high !== null);
  if (priced.some((entry) => entry.low === "ambiguous" || entry.high === "ambiguous")) return "ambiguous";
  if (priced.length === 0) return "none";
  const currencies = new Set(priced.map((entry) => entry.currency));
  if (currencies.has(null)) return currencies.size === 1 ? "none" : "ambiguous";
  if (currencies.size !== 1) return "ambiguous";
  const values = priced.flatMap((entry) => [entry.low, entry.high]).filter((value): value is number => typeof value === "number");
  if (values.length === 0) return "none";
  const low = Math.min(...values);
  const high = Math.max(...values);
  return { price: low, currency: [...currencies][0]!, from: high !== low || priced.some((entry) => entry.several) };
}

// ---------------------------------------------------------------------------
// Balises et microdonnées

/** La seule valeur distincte d'une liste, ou null (aucune ou plusieurs). */
function single(values: readonly string[]): string | null | "several" {
  const distinct = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (distinct.length === 0) return null;
  return distinct.length === 1 ? distinct[0]! : "several";
}

function metaPrice(html: string): { entry: PriceEntry | null; stock: ShopPageStock | null } {
  const stock = single(allMetaContents(html, ["product:availability", "og:availability"]));
  const stockValue = stock && stock !== "several" ? availabilityOf(stock) : null;
  // Avec product:sale_price, product:price est le prix habituel (barré) :
  // seul le prix soldé est pris, et rien au moindre doute.
  const sale = single(allMetaContents(html, ["product:sale_price:amount", "og:sale_price:amount"]));
  if (sale !== null) {
    const saleCurrency = single(allMetaContents(html, ["product:sale_price:currency", "og:sale_price:currency"]));
    const currency = saleCurrency ?? single(allMetaContents(html, ["product:price:currency", "og:price:currency"]));
    if (sale === "several" || currency === "several") return { entry: { low: "ambiguous", high: null, currency: null, several: false, stock: stockValue }, stock: stockValue };
    return { entry: { low: parseShopPrice(sale), high: null, currency: currencyOf(currency), several: false, stock: stockValue }, stock: stockValue };
  }
  for (const prefix of ["product:price", "og:price"]) {
    const amount = single(allMetaContents(html, [`${prefix}:amount`]));
    if (amount === null) continue;
    const currency = single(allMetaContents(html, [`${prefix}:currency`]));
    if (amount === "several" || currency === "several") return { entry: { low: "ambiguous", high: null, currency: null, several: false, stock: stockValue }, stock: stockValue };
    return { entry: { low: parseShopPrice(amount), high: null, currency: currencyOf(currency), several: false, stock: stockValue }, stock: stockValue };
  }
  return { entry: null, stock: stockValue };
}

/** Vrai si la page ne porte qu'une offre en microdonnées, sans dire le type du
 * produit (certaines boutiques n'écrivent que celle de la pièce) ; jamais une
 * offre groupée ni une liste. */
function microdataLoneOffer(html: string): boolean {
  const types = html.match(/itemtype\s*=\s*["']?[^"'\s<>]*schema\.org\/(?:Offer|AggregateOffer|OfferCatalog|ItemList)(?![A-Za-z])/gi) ?? [];
  return types.length === 1 && /\/Offer$/i.test(types[0]!);
}

/** Microdonnées : seulement s'il y a exactement un itemtype Product dans la
 * page (ou aucun, et une seule offre), une seule valeur de price et une de
 * priceCurrency. */
function microdataPrice(html: string): { entry: PriceEntry | null; stock: ShopPageStock | null } {
  const products = microdataProducts(html);
  if (products > 1 || (products === 0 && !microdataLoneOffer(html))) return { entry: null, stock: null };
  const prices: string[] = [];
  const currencies: string[] = [];
  const stocks: string[] = [];
  const tags = /<[a-zA-Z][^<>]*>/g;
  for (const match of html.matchAll(tags)) {
    const tag = match[0];
    if (tag.length > MAX_TAG_LENGTH || !/itemprop/i.test(tag)) continue;
    const attributes = attributesOf(tag);
    const props = (attributes.get("itemprop") ?? "").split(/\s+/);
    const text = () => decodeEntities(html.slice(match.index + tag.length, match.index + tag.length + 64).split("<")[0] ?? "").trim();
    if (props.includes("price")) prices.push(attributes.get("content") ?? text());
    if (props.includes("pricecurrency") || props.includes("priceCurrency")) currencies.push(attributes.get("content") ?? text());
    if (props.includes("availability")) stocks.push(attributes.get("href") ?? attributes.get("content") ?? "");
  }
  const stock = single(stocks);
  const stockValue = stock && stock !== "several" ? availabilityOf(stock) : null;
  const price = single(prices);
  if (price === null) return { entry: null, stock: stockValue };
  const currency = single(currencies);
  if (price === "several" || currency === "several") return { entry: { low: "ambiguous", high: null, currency: null, several: false, stock: stockValue }, stock: stockValue };
  return { entry: { low: parseShopPrice(price), high: null, currency: currencyOf(currency), several: false, stock: stockValue }, stock: stockValue };
}

// ---------------------------------------------------------------------------
// Shopify

const SHOPIFY_MARK = /cdn\.shopify\.com|\bShopify\.(?:shop|theme|routes|locale)\b|\/cdn\/shop\/|shopify-digital-wallet/;

function shopifyHandleOf(pageUrl: string): string | null {
  try {
    const match = /\/products\/([A-Za-z0-9][A-Za-z0-9\-_.%]{0,199})\/?$/.exec(new URL(pageUrl).pathname);
    return match ? match[1]! : null;
  } catch {
    return null;
  }
}

/** Ce que Shopify écrit lui-même dans chaque page de produit, quel que soit l'habillage de la boutique : ses variantes,
 * chacune avec son prix ET sa devise (`"productVariants":[{"price":{"amount":169.0,"currencyCode":"EUR"},…}]`). */
const SHOPIFY_VARIANTS = '"productVariants":[';
/** Au-delà, la liste n'est pas lue (250 variantes en font environ 150 000). */
const SHOPIFY_VARIANTS_MAX = 400_000;

/** La liste qui commence à `start` (un crochet ouvert), jusqu'à son crochet fermé ; null : jamais refermée. */
function arrayFrom(text: string, start: number): unknown[] | null {
  const end = Math.min(text.length, start + SHOPIFY_VARIANTS_MAX);
  let depth = 0;
  let quoted = false;
  for (let at = start; at < end; at++) {
    const ch = text[at];
    if (quoted) {
      if (ch === "\\") at++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) {
      try {
        const list: unknown = JSON.parse(text.slice(start, at + 1));
        return Array.isArray(list) ? list : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Les prix des variantes de CETTE pièce (celle de l'adresse, `?variant=`, si elle y est). Essai du build 17 (31 décembre
 * 2026) : une boutique sans JSON-LD ni balise de prix l'écrit pourtant là. Une autre pièce, ou une variante sans devise :
 * rien. */
function shopifyVariantEntries(html: string, pageUrl: string, handle: string): PriceEntry[] {
  const at = html.indexOf(SHOPIFY_VARIANTS);
  const variants = at < 0 ? null : arrayFrom(html, at + SHOPIFY_VARIANTS.length - 1);
  if (!variants) return [];
  const own = variants.filter(isNode).filter((variant) => {
    const address = isNode(variant.product) ? checkedAddress(variant.product.url, pageUrl) : null;
    return address !== null && shopifyHandleOf(address)?.toLowerCase() === handle.toLowerCase();
  });
  const wanted = new URL(pageUrl).searchParams.get("variant");
  const designated = wanted ? own.filter((variant) => String(variant.id) === wanted) : [];
  return (designated.length === 1 ? designated : own).map(({ price }) => ({
    low: isNode(price) ? parseShopPrice(price.amount) : null,
    high: null,
    currency: isNode(price) ? currencyOf(price.currencyCode) : null,
    several: false,
    stock: null,
  }));
}

function checkedAddress(value: unknown, pageUrl: string): string | null {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return null;
  try {
    return new URL(value, pageUrl).toString();
  } catch {
    return null;
  }
}

/** L'adresse publique du produit Shopify (même hôte, /products/<nom>.js), ou null. */
export function shopifyProductJsonUrl(pageUrl: string, handle: string): string | null {
  try {
    const page = new URL(pageUrl);
    return `https://${page.host}/products/${handle}.js`;
  } catch {
    return null;
  }
}

/** Les images du fichier public d'un produit Shopify (/products/<nom>.js) :
 * la liste `images` (texte) puis `featured_image`. JAMAIS son prix (en
 * centimes, sans devise). JSON illisible : liste vide. */
export function readShopifyProductJson(text: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isNode(data)) return [];
  const images = stringsOf(data.images).slice(0, 50);
  const featured = typeof data.featured_image === "string" ? [data.featured_image] : [];
  return [...images, ...featured].map((image) => (image.startsWith("//") ? `https:${image}` : image));
}

// ---------------------------------------------------------------------------
// L'image principale : la photo de la pièce, jamais un élément du site
// (retours du build 11, captures 24 et 25 du fondateur : la grande image d'une
// basket, juste, puis remplacée un instant après par le logo blanc de la
// boutique, son nom et sa devise, lu sur sa page). Règle du
// fondateur : jamais remplacer une bonne image par une moins bonne. Une image
// lue sur la page n'est candidate que si elle est très probablement la photo
// du produit :
// - d'abord les images du produit décrit par la page (JSON-LD) ;
// - og:image et twitter:image seulement sur une page « produit » (produit
//   JSON-LD retenu, og:type produit, balises product:price, un seul produit en
//   microdonnées, page /products/ de Shopify) et, quand le produit a ses
//   propres images, seulement dans la MÊME FAMILLE d'adresses qu'elles
//   (imageFamily) ; jamais une og:image annoncée trop petite ou en bandeau ;
// - jamais une adresse qui désigne un élément du site (logo, marque,
//   bannière, favicon, icône, image d'attente, sprite, image « de partage »),
//   jamais un SVG ni une icône .ico, jamais le logo que la page déclare
//   elle-même (siteLogoKeys).
// La galerie (photos) écarte aussi les éléments du site et le logo déclaré ;
// les mots « de partage » n'y sont pas refusés (une og:image « -social » est
// souvent la photo du produit, montrée seulement en page suivante).

/** Plus petit côté d'une image principale (comme MERCHANT_IMAGE_MIN_SIDE, lib/merchantImage.ts). */
export const MAIN_IMAGE_MIN_SIDE = 400;
/** Rapport largeur/hauteur au plus d'une image principale en hauteur (portrait). */
export const MAIN_IMAGE_MAX_RATIO = 2.5;
/** Rapport largeur/hauteur au plus d'une image principale en largeur : la
 * photo d'une pièce est carrée ou en hauteur ; au-delà (16:9, 1,91:1 des
 * cartes de partage), c'est un bandeau ou une image « pour les réseaux
 * sociaux », souvent le logo de la boutique sur fond blanc. */
export const MAIN_IMAGE_MAX_LANDSCAPE = 1.7;

/** Éléments du site, refusés partout (image principale et galerie). */
const SITE_ASSET_WORDS = new Set(["favicon", "favicons", "sprite", "sprites", "placeholder", "placeholders", "noimage", "noimg", "nophoto", "nopicture", "spacer", "spinner", "loader"]);
/** Logo, marque, bannière, icône : refusés pour l'image principale (toutes
 * sources) et pour les og:image de la galerie. Un mot qui commence ou finit
 * par « logo » aussi (« sitelogo », « logowhite »). */
const LOGO_WORDS = new Set(["logo", "logos", "logotype", "logotipo", "icon", "icons", "banner", "banners", "brand", "brands", "branding", "watermark", "header", "footer", "badge", "badges", "emblem"]);
/** Images « de partage » : refusées pour l'image principale seulement. */
const SHARE_WORDS = new Set(["social", "share", "sharing", "opengraph", "og", "ogimage", "seo", "facebook", "fb", "twitter"]);
/** Formes composées : « no-image », « image_not_found », « coming-soon ». */
const SITE_ASSET_PHRASES = /(?:^|[^a-z])no[-_ ]?(?:image|img|photo|picture|foto)s?(?:[^a-z]|$)|image[-_ ]?not[-_ ]?(?:found|available)|coming[-_ ]?soon/;
/** Un dessin vectoriel ou une icône de navigateur, jamais une photo. */
const VECTOR_OR_ICON = /\.(?:svgz?|ico)$/;

/** Les mots d'une adresse d'image : chemin et requête (jamais le nom d'hôte),
 * en minuscules, coupés à chaque caractère qui n'est ni lettre ni chiffre. */
function addressWords(url: URL): { text: string; words: string[] } {
  let text = `${url.pathname} ${url.search}`.toLowerCase();
  try {
    text = decodeURIComponent(text);
  } catch {
    // Encodage cassé : le texte brut.
  }
  return { text, words: text.split(/[^a-z0-9]+/).filter(Boolean) };
}

export type ImageUse = "main" | "gallery" | "gallery-og";

/** Vrai si l'adresse désigne un élément du site plutôt que la photo d'une
 * pièce, pour cet usage : "main" (image principale : tous les mots),
 * "gallery-og" (og:image de la galerie : éléments du site et logos),
 * "gallery" (images du produit pour la galerie : éléments du site seulement).
 * Une adresse illisible est refusée. */
export function looksLikeSiteAsset(address: string, use: ImageUse): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return true;
  }
  if (VECTOR_OR_ICON.test(url.pathname.toLowerCase())) return true;
  const { text, words } = addressWords(url);
  if (SITE_ASSET_PHRASES.test(text)) return true;
  for (const word of words) {
    if (SITE_ASSET_WORDS.has(word)) return true;
    if (use === "gallery") continue;
    if (LOGO_WORDS.has(word) || word.startsWith("logo") || word.endsWith("logo")) return true;
    if (use === "main" && SHARE_WORDS.has(word)) return true;
  }
  return false;
}

/** La « famille » d'une adresse d'image : son hôte (sans « www. ») et ses deux
 * premiers dossiers, chiffres et longues empreintes effacés (« /12345-large/ »
 * et « /12346-large/ » sont de la même famille). Les photos d'un même
 * catalogue sont presque toujours de la même famille ; le logo, rangé ailleurs
 * (« /media/logo/… », « /static/… », un autre hôte), non. null : illisible. */
export function imageFamily(address: string): string | null {
  try {
    const url = new URL(address);
    const folders = url.pathname
      .split("/")
      .filter(Boolean)
      .slice(0, -1)
      .slice(0, 2)
      .map((folder) => folder.toLowerCase().replace(/[0-9a-f]{16,}/g, "#").replace(/\d+/g, "0"));
    return `${siteOf(url.hostname)}/${folders.join("/")}`;
  } catch {
    return null;
  }
}

/** Vrai si deux adresses d'images sont de la même famille (imageFamily). */
export function sameImageFamily(a: string, b: string): boolean {
  const family = imageFamily(a);
  return family !== null && family === imageFamily(b);
}

/** Types JSON-LD d'un site, d'une boutique ou d'une marque : leur `image` est leur logo. */
function isSiteNode(node: Node): boolean {
  return typesOf(node).some((type) => ["organization", "corporation", "onlinestore", "onlinebusiness", "localbusiness", "brand", "website"].includes(type) || type.endsWith("store"));
}

/** Les adresses d'une valeur image ou logo (texte, ImageObject, tableau), 20 au plus. */
function logoAddresses(value: unknown, resolve: (value: unknown) => unknown): string[] {
  return imagesOf(Array.isArray(value) ? value.slice(0, 20) : value, resolve);
}

/** Pour chercher le logo dans le HTML : un élément marqué « logo » (classe ou id). */
const LOGO_MARK = /logo/i;
/** Balises lues au plus pour trouver le logo (balises marquées « logo », <link>). */
const LOGO_TAGS_MAX = 12;
/** Caractères regardés après un élément marqué « logo » pour y trouver son <img>. */
const LOGO_IMG_WINDOW = 600;

/** L'adresse d'une balise <img> : src, sinon data-src, sinon la première de srcset. */
function imgAddress(tag: string): string | null {
  const attributes = attributesOf(tag);
  const srcset = (attributes.get("srcset") ?? attributes.get("data-srcset") ?? "").trim().split(/\s+/)[0];
  return attributes.get("src") || attributes.get("data-src") || srcset || null;
}

/** Les images que la page déclare comme son logo ou ses icônes, en clés
 * photoKey (même image en une autre taille comprise) : JSON-LD (la propriété
 * `logo` de n'importe quel nœud ; l'image d'une Organization, d'une boutique,
 * d'une marque ou du site), <link rel="icon" | "apple-touch-icon" |
 * "mask-icon">, <meta itemprop="logo"> et og:logo, l'image d'un élément marqué
 * « logo » par sa classe ou son id (sur l'image, ou juste autour : « <a
 * class="header__logo"><img …> »). Jamais d'après le texte de remplacement
 * (« Sweat à logo » est une pièce). Lecture bornée et linéaire. Pure. */
export function siteLogoKeys(html: string, pageUrl: string, blocks: readonly unknown[] = jsonLdBlocks(html)): Set<string> {
  const found: string[] = [];
  const resolve = resolver(indexIds(blocks));
  const stack: { value: unknown; depth: number }[] = blocks.map((value) => ({ value, depth: 0 }));
  for (let seen = 0; stack.length > 0 && seen < MAX_NODES; seen++) {
    const { value, depth } = stack.pop()!;
    if (depth > 12) continue;
    if (Array.isArray(value)) {
      for (const entry of value.slice(0, 200)) stack.push({ value: entry, depth: depth + 1 });
    } else if (isNode(value)) {
      if (value.logo != null) found.push(...logoAddresses(value.logo, resolve));
      if (isSiteNode(value) && value.image != null) found.push(...logoAddresses(value.image, resolve));
      for (const entry of Object.values(value)) if (entry && typeof entry === "object") stack.push({ value: entry, depth: depth + 1 });
    }
  }
  let links = 0;
  for (const tag of html.match(/<link\b[^<>]*>/gi) ?? []) {
    if (tag.length > MAX_TAG_LENGTH) continue;
    const attributes = attributesOf(tag);
    const rel = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attributes.get("href");
    if (!href || !rel.some((value) => value === "icon" || value === "mask-icon" || value.startsWith("apple-touch-icon"))) continue;
    found.push(href);
    if (++links >= LOGO_TAGS_MAX) break;
  }
  found.push(...allMetaContents(html, ["og:logo", "logo", "msapplication-tileimage"]).slice(0, LOGO_TAGS_MAX));
  let marked = 0;
  for (const match of html.matchAll(/<(?:img|a|div|span|p|h1|figure|picture|header)\b[^<>]*>/gi)) {
    const tag = match[0];
    if (tag.length > MAX_TAG_LENGTH || !LOGO_MARK.test(tag)) continue;
    const attributes = attributesOf(tag);
    if (!LOGO_MARK.test(`${attributes.get("class") ?? ""} ${attributes.get("id") ?? ""}`)) continue;
    if (/^<img\b/i.test(tag)) {
      const address = imgAddress(tag);
      if (address) found.push(address);
    } else {
      // L'image du logo est juste dans l'élément marqué (« <a class="logo"><img …> ») :
      // jamais au-delà de la première balise fermante (un logo dessiné en <svg> ne
      // fait pas prendre pour logo la photo qui le suit).
      const after = html.slice(match.index + tag.length, match.index + tag.length + LOGO_IMG_WINDOW).split(/<\/(?:a|div|span|p|h1|figure|picture|header|svg)\s*>/i)[0]!;
      const img = /<img\b[^<>]*>/i.exec(after);
      const address = img && img[0].length <= MAX_TAG_LENGTH ? imgAddress(img[0]) : null;
      if (address) found.push(address);
    }
    if (++marked >= LOGO_TAGS_MAX) break;
  }
  const keys = new Set<string>();
  for (const candidate of found) {
    const address = checkedImageAddress(candidate, pageUrl);
    if (address) keys.add(photoKey(address));
  }
  return keys;
}

/** Nombre de produits en microdonnées (itemtype Product, ProductGroup ou IndividualProduct). */
function microdataProducts(html: string): number {
  return (html.match(/itemtype\s*=\s*["']?[^"'\s<>]*schema\.org\/(?:Product|ProductGroup|IndividualProduct)(?![A-Za-z])/gi) ?? []).length;
}

/** Vrai si la page se dit page « produit » : og:type produit, balises du prix
 * ou de la disponibilité d'un produit, ou un seul produit en microdonnées. */
function markedAsProductPage(html: string, ogType: string): boolean {
  if (ogType.includes("product")) return true;
  if (allMetaContents(html, ["product:price:amount", "og:price:amount", "product:sale_price:amount", "product:retailer_item_id", "product:availability", "og:availability"]).length > 0) return true;
  return microdataProducts(html) === 1;
}

/** Vrai si une og:image annoncée avec sa taille (og:image:width/height) est
 * trop petite ou en bandeau pour être l'image principale ; faux si la taille
 * n'est pas annoncée. */
function declaredTooSmallOrWide(html: string): boolean {
  const width = Number(metaContent(html, ["og:image:width"]));
  const height = Number(metaContent(html, ["og:image:height"]));
  if (!(width > 0) || !(height > 0)) return false;
  return Math.min(width, height) < MAIN_IMAGE_MIN_SIDE || width / height > MAIN_IMAGE_MAX_LANDSCAPE || height / width > MAIN_IMAGE_MAX_RATIO;
}

/** Les candidates pour l'image principale (voir plus haut), dans l'ordre :
 * la première image du produit qui passe, puis og:image, puis twitter:image ;
 * SHOP_PAGE_MAIN_CANDIDATES_MAX au plus, sans doublon. Pure. */
function mainImageCandidates(
  page: { html: string; pageUrl: string; ownImages: readonly string[]; ogImages: readonly string[]; twitter: string | null; productPage: boolean; logos: ReadonlySet<string> }
): string[] {
  const { html, pageUrl, logos } = page;
  const usable = (candidate: string): string | null => {
    const address = checkedImageAddress(candidate, pageUrl);
    if (!address || logos.has(photoKey(address)) || looksLikeSiteAsset(address, "main")) return null;
    return address;
  };
  const own = page.ownImages.map(usable).filter((address): address is string => address !== null);
  const families = new Set(own.map(imageFamily));
  // Les balises de partage : seulement sur une page « produit », et dans la
  // famille des images du produit quand il en a.
  const shared = (candidate: string | undefined): string[] => {
    if (!candidate || !page.productPage) return [];
    const address = usable(candidate);
    if (!address || (own.length > 0 && !families.has(imageFamily(address)))) return [];
    return [address];
  };
  const og = declaredTooSmallOrWide(html) ? [] : shared(page.ogImages[0]);
  return mergePhotos([own.slice(0, 1), og, shared(page.twitter ?? undefined)], pageUrl, SHOP_PAGE_MAIN_CANDIDATES_MAX);
}

// ---------------------------------------------------------------------------
// La page entière

/** Lit une page de boutique (texte HTML et adresse finale). Pure. */
export function extractShopPage(html: string, pageUrl: string): ShopPage {
  const blocks = jsonLdBlocks(html);
  const resolve = resolver(indexIds(blocks));
  const { product, count } = chooseProduct(collectProducts(blocks, resolve), pageUrl, resolve);
  const ogType = (metaContent(html, ["og:type"]) ?? "").toLowerCase();
  const platform = SHOPIFY_MARK.test(html) ? "shopify" : null;
  const shopifyHandle = platform ? shopifyHandleOf(pageUrl) : null;

  const ogImages = allMetaContents(html, ["og:image:secure_url", "og:image", "og:image:url"]);
  const twitter = metaContent(html, ["twitter:image", "twitter:image:src"]);
  const ownImages = product ? productImages(product, pageUrl, resolve) : [];
  // Retours du build 11 : jamais le logo déclaré par la page, ni un élément du site.
  const logos = siteLogoKeys(html, pageUrl, blocks);
  const notLogo = (use: ImageUse) => (candidates: readonly string[]) =>
    candidates.filter((candidate) => {
      const address = checkedImageAddress(candidate, pageUrl);
      return address !== null && !logos.has(photoKey(address)) && !looksLikeSiteAsset(address, use);
    });
  const photos = mergePhotos([notLogo("gallery")(ownImages), notLogo("gallery-og")(ogImages)], pageUrl);
  const productPage = product !== null || shopifyHandle !== null || markedAsProductPage(html, ogType);
  const mainCandidates = mainImageCandidates({ html, pageUrl, ownImages, ogImages, twitter, productPage, logos });

  // Le prix : la première source qui répond (un doute arrête tout : rien).
  let source: ShopPageSource = "none";
  let outcome: ShopPagePriceOutcome = "none";
  let offer: ShopPageOffer | null = null;
  let stock: ShopPageStock = "unknown";
  const sources: [ShopPageSource, () => { entries: PriceEntry[]; stock: ShopPageStock | null }][] = [
    ["jsonld", () => {
      const entries = product ? productEntries(product, pageUrl, resolve) : [];
      return { entries, stock: entries.length > 0 ? stockOf(entries) : null };
    }],
    ["meta", () => {
      if (!ogType.includes("product") && !product) return { entries: [], stock: null };
      const { entry, stock: said } = metaPrice(html);
      return { entries: entry ? [entry] : [], stock: said };
    }],
    ["microdata", () => {
      const { entry, stock: said } = microdataPrice(html);
      return { entries: entry ? [entry] : [], stock: said };
    }],
    ["shopify", () => ({ entries: shopifyHandle ? shopifyVariantEntries(html, pageUrl, shopifyHandle) : [], stock: null })],
  ];
  for (const [name, read] of sources) {
    const { entries, stock: said } = read();
    const price = priceOf(entries);
    if (typeof price === "object") {
      source = name;
      outcome = "ok";
      // Shopify ne dit pas ici si la pièce est disponible : ce que les balises en ont dit reste.
      stock = said ?? (name === "shopify" ? stock : "unknown");
      offer = { ...price, inStock: stock === "in" ? true : stock === "out" ? false : null };
      break;
    }
    if (price === "ambiguous") {
      source = name;
      outcome = "ambiguous";
      stock = said ?? "unknown";
      break;
    }
    if (said && said !== "unknown" && stock === "unknown") {
      stock = said;
      if (source === "none") source = name;
    }
  }

  return {
    products: count,
    chosen: product !== null,
    name: product ? (stringsOf(product.name)[0] ?? null) : null,
    photos,
    mainCandidates,
    offer,
    price: outcome,
    stock,
    source,
    platform,
    shopifyHandle,
    sizes: product ? productSizes(product, pageUrl, resolve) : null,
  };
}
