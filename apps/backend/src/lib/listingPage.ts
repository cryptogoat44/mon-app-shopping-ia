// Page de liste reconnue avec CERTITUDE (défaut signalé par le fondateur le
// 30 décembre 2026 : « parfois le lien qu'on a retenu ne renvoie pas vers la
// pièce directement » ; dans sa vidéo, la page « 552 annonces » d'une
// référence de montre au lieu de la montre). Une telle page montre d'autres
// pièces à chaque visite : elle ne passe plus pour la pièce elle-même.
// - Résultats (lib/searchRows.ts) : rangée après toutes les vraies pages de
//   sa section, sans prix (celui d'une liste est « à partir de », et pour une
//   autre pièce), donc jamais « meilleure offre » ni prix de référence ;
// - « Garder » (routes/wishlist.ts) : la vraie page de la même pièce, quand
//   la même recherche en a une (lib/keptLink.ts) ;
// - alertes (lib/alertKeys.ts) : jamais d'empreinte.
// Dans le doute, rien ne change : tout ce qui porte un signe de page de pièce
// (« /products/ », « .html », un long numéro…) n'est PAS une liste ici, et un
// paramètre seul (« ?page= », « ?q= ») ne prouve rien. La règle des alertes
// (alertKeys.ts, listingPath) est plus large : elle ne coûte qu'une alerte.
// Sans aucun appel : l'adresse seule. Imports relatifs, logique pure, testée.
import { isGoogleLink, siteOf } from "../services/matchFilters.js";

/** Pages de recherche : un segment entier du chemin (repris par alertKeys.ts). */
export const SEARCH_SEGMENTS: ReadonlySet<string> = new Set(["search", "recherche", "suche", "buscar", "busqueda", "ricerca", "zoeken", "catalogsearch"]);
/** Segments d'une page de pièce (repris par alertKeys.ts). */
export const PRODUCT_SEGMENTS: ReadonlySet<string> = new Set(["products", "product", "produit", "produits", "p", "dp", "item", "items", "article", "artikel", "producto", "prodotto"]);

/** Un site dont la forme des adresses est connue : `piece`, la page d'une
 * pièce (elle l'emporte toujours) ; `list`, une page de liste. Les deux se
 * lisent sur le chemin en minuscules, sans le segment de langue de tête. */
interface KnownSite {
  piece: RegExp;
  list: RegExp;
}

// Formes relevées le 30 décembre 2026 dans des documentations publiques qui
// citent ces adresses (jamais en lisant les sites) :
// - Chrono24 : annonce « --id123.htm » ; modèle « --mod2.htm » ; marque
//   « /rolex/index.htm » ; recherche « /search/index.htm » ; référence
//   « /rolex/ref-….htm » (la forme de la vidéo du fondateur, sans source) ;
// - Vestiaire Collective : pièce « …-62617435.shtml » ; « /women-bags/… » et
//   « /men-shoes/… » sans « .shtml » : une catégorie ou une marque ;
// - Vinted : pièce « /items/123-… » ; « /catalog » et « /catalog/1904-… » ;
// - eBay : pièce « /itm/… » ; « /sch/ » (recherche) et « /b/ » (catégorie) ;
// - Etsy : pièce « /listing/123/… » ; « /search », « /market/ » et « /c/ » ;
// - Grailed : pièce « /listings/123-… » ; « /shop » ;
// - AliExpress : pièce « /item/123.html » ; recherche « /w/wholesale-….html »
//   (le mot « wholesale » y est écrit même pour une vente à l'unité) ;
// - The RealReal : pièce « /products/… » ; « /products » seul (recherche).
const KNOWN_SITES: ReadonlyMap<string, KnownSite> = new Map([
  ["chrono24", { piece: /--id\d+\.htm$/, list: /(?:--mod\d+|\/index|\/ref-[^/]+)\.htm$/ }],
  ["vestiairecollective", { piece: /\.shtml$/, list: /^\/(?:search|(?:women|men|kids)-[^/]+)(?:\/|$)/ }],
  ["vinted", { piece: /\/items?\//, list: /^\/catalog(?:\/|$)/ }],
  ["ebay", { piece: /\/(?:itm|p)\//, list: /^\/(?:sch|b)\// }],
  ["etsy", { piece: /\/listing\//, list: /^\/(?:search(?:\/|$)|market\/|c\/)/ }],
  ["grailed", { piece: /\/listings\/\d/, list: /^\/shop(?:\/|$)/ }],
  ["aliexpress", { piece: /\/item\//, list: /^\/(?:w\/wholesale-|wholesale(?:\/|$))/ }],
  ["therealreal", { piece: /\/products\/./, list: /^\/products\/?$/ }],
]);

// Une collection ou une catégorie, quand son nom termine l'adresse :
// « /collections/robes » (Shopify), « /category/robes ». Pas « /collection/ »
// ni « /catalogue/ » au singulier : des marques y rangent leurs pièces.
const ENDING_CATEGORY = new Set(["collections", "category", "categories"]);
// Les catégories de WooCommerce, à n'importe quelle profondeur.
const SHOP_CATEGORY = new Set(["product-category", "categorie-produit"]);
// La page 47 d'une liste : « /les-nouveautes-page-47.html », « /robes/page/2 »
// (essai du build 17, 1er janvier 2027 : en deuxième place d'une vraie recherche).
const NUMBERED_PAGE = /(?:^|[-_/])page[-_/]?\d{1,4}(?:\.[a-z]{3,5})?$/;
// Le rayon d'une marque : « /marques-femme/<marque>/chaussures-femme/bottines »
// (même essai) — un segment qui annonce des marques, et un rayon au pluriel en
// dernier. Le rayon seul (« /femme/vestes ») laisse un doute : rien ne change.
const FOR_WHOM = "(?:-(?:femmes?|hommes?|enfants?|filles?|garcons?|women|men|kids|girls|boys))?";
const BRANDS_SEGMENT = new RegExp(`^(?:marques|brands|designers|createurs)${FOR_WHOM}$`);
const RAYONS =
  "vetements|robes|jupes|pantalons|jeans|shorts|combinaisons|manteaux|vestes|blousons|doudounes|pulls|gilets|sweats|chemises|chemisiers|tops|chaussures|bottines|bottes|baskets|sandales|escarpins|mocassins|sacs|sacs-a-main|pochettes|portefeuilles|ceintures|foulards|echarpes|chapeaux|lunettes|montres|bijoux|colliers|bagues|accessoires|" +
  "clothing|clothes|dresses|skirts|trousers|pants|jumpsuits|coats|jackets|sweaters|knitwear|shirts|blouses|shoes|boots|ankle-boots|sneakers|sandals|heels|pumps|loafers|bags|handbags|clutches|wallets|belts|scarves|hats|sunglasses|watches|jewelry|jewellery|necklaces|rings|accessories";
const RAYON_SEGMENT = new RegExp(`^(?:${RAYONS})${FOR_WHOM}$`);
// Un numéro de pièce : 5 chiffres de suite (« 2024 » est une année).
const LONG_NUMBER = /\d{5}/;
const FILE_ENDING = /\.[a-z]{2,5}$/;
const LANGUAGE = /^[a-z]{2}(?:[-_][a-z]{2})?$/;

/** Le chemin en minuscules, sans barre finale ni segments de langue de tête (« /fr/ », « /fr-fr/ », « /fr/fr/ »). */
function segmentsOf(pathname: string): string[] {
  const segments = pathname.toLowerCase().split("/").filter(Boolean);
  let start = 0;
  while (start < 2 && start < segments.length - 1 && LANGUAGE.test(segments[start]!)) start += 1;
  return segments.slice(start);
}

/** Cette adresse est-elle, à coup sûr, une page de liste (recherche, modèle,
 * marque, catégorie) et non la page d'une pièce ? Faux dans le doute, pour une
 * adresse illisible et pour une page de Google (elle montre bien la pièce). */
export function isListingPage(link: string | null | undefined): boolean {
  if (!link) return false;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (isGoogleLink(link)) return false;
  const segments = segmentsOf(url.pathname);
  const path = `/${segments.join("/")}`;
  const site = KNOWN_SITES.get(siteOf(url.hostname).name);
  // Un site connu : sa forme seule, jamais les règles générales.
  if (site) return !site.piece.test(path) && site.list.test(path);
  const last = segments.at(-1);
  if (last === undefined) return false;
  if (segments.some((segment) => PRODUCT_SEGMENTS.has(segment)) || LONG_NUMBER.test(path)) return false;
  if (NUMBERED_PAGE.test(path)) return true;
  if (FILE_ENDING.test(last)) return false;
  if (RAYON_SEGMENT.test(last) && segments.slice(0, -1).some((segment) => BRANDS_SEGMENT.test(segment))) return true;
  if (segments.some((segment) => SEARCH_SEGMENTS.has(segment) || SHOP_CATEGORY.has(segment))) return true;
  return segments.length >= 2 && ENDING_CATEGORY.has(segments.at(-2)!);
}

/** Les pages de liste à la fin, l'ordre reçu gardé de chaque côté ; sans
 * aucune page de liste, la liste reçue telle quelle. Rien n'est retiré. */
export function listingsLast<T>(items: readonly T[], linkOf: (item: T) => string): T[] {
  const listing = items.map((item) => isListingPage(linkOf(item)));
  if (!listing.includes(true)) return [...items];
  return [...items.filter((_, index) => !listing[index]), ...items.filter((_, index) => listing[index])];
}
