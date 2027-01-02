// Les liens des premières propositions, vérifiés avant de les montrer
// (décision du fondateur du 30 décembre 2026 : « quand je clique sur le lien,
// ce n'est pas le bon […] je veux tomber sur le bon site qui renvoie la bonne
// photo […] des sites qui permettent l'achat »).
//
// INTERRUPTEUR RESULT_LINK_CHECK_ENABLED, ALLUMÉ par défaut depuis la décision
// écrite du fondateur du 31 décembre 2026 (seule la valeur exacte "false" le
// coupe, src/env.ts) : coupé, rien n'est lu, rien ne change.
//
// Allumé : juste après la réponse de Google, avant d'enregistrer les
// propositions, notre serveur ouvre la page des LINK_CHECK_FIRST premières,
// toutes en même temps (une à la fois par boutique), et attend
// LINK_CHECK_WAIT_MS au plus. Une page reconnue mauvaise à ce moment-là passe à
// la fin de la liste ; une page de gros quitte la liste. Ce qui n'a pas répondu
// à temps finit d'être lu après la réponse et comptera à la prochaine
// ouverture : l'ordre ne change jamais sous le doigt du membre.
//
// Une page est mauvaise seulement quand c'est sûr :
// - « gone » : la boutique répond 404 ou 410, ou la page dit elle-même « page
//   introuvable » sans aucun produit ;
// - « elsewhere » : elle renvoie vers son accueil ou une page de liste (jamais
//   quand elle change aussi de langue ou de pays : elle nous a peut-être
//   seulement renvoyés chez elle, notre serveur n'étant pas en France) ;
// - « other_piece » : le produit de la page a un autre nom ET toutes ses photos
//   lues sont différentes de celle de la proposition (lib/photoPrint.ts) ; plus
//   exigeant quand la page est peut-être une traduction ;
// - « wholesale » : elle ne vend qu'en quantité, ou qu'aux professionnels
//   (lib/wholesalePage.ts).
// Une page reconnue mauvaise ne donne plus rien à la proposition : ni son prix,
// ni ses photos, ni ses tailles (lib/searchRows.ts, routes/productMatches.ts),
// qui seraient ceux d'une autre pièce ; elle ne compte plus dans le verdict
// (lib/verdict.ts) et n'est plus la vignette de l'historique
// (lib/keptPieces.ts, sauf une pièce gardée).
//
// Tout le reste ne change rien. Une boutique qui refuse les robots (401, 403,
// 429…), qui est en panne ou trop lente garde sa place : elle n'est ni
// contournée, ni punie.
//
// La même lecture remplit la mémoire de 24 h de la page (lib/merchantImage.ts,
// interrupteurs de la galerie et des faits) : photos, prix, stock et tailles
// sont donc prêts quand le membre regarde la pièce, sans seconde lecture.
//
// Garde-fous : le robots.txt de la boutique est lu d'abord (une fois par jour)
// et respecté ; puis ceux de lib/merchantImage.ts (https, adresses publiques, 6 s,
// 512 Ko, robot honnête, boutique qui refuse mise en pause), 60 pages par
// minute pour tout le serveur, 12 par boutique. La boutique ne reçoit rien du
// membre. Mémoire du processus seulement : l'adresse d'une page et un mot de la
// liste ci-dessus, les règles du robots.txt. Journal : des nombres seulement. Aucun appel payant, aucune
// IA, aucune colonne.
import type { FastifyBaseLogger } from "fastify";
import { env } from "../env.js";
import { referenceTokens, sameToken, titleTokens } from "./lightSort.js";
import { isListingPage } from "./listingPage.js";
import {
  GALLERY_MEMORY_MS,
  failedGalleryPage,
  failureMemoryMs,
  galleryOfPage,
  isMerchantPage,
  merchantGalleryEnabled,
  merchantPageFactsEnabled,
  pageReadFailure,
  readShopPage,
  rememberGallery,
} from "./merchantImage.js";
import { CLEARLY_DIFFERENT, photoPrint, printDistance } from "./photoPrint.js";
import { downloadPublicImage, type Resolver } from "./publicImage.js";
import { ROBOTS_REFUSE_ALL, fetchRobots, robotsAllow, type RobotsRules } from "./robotsTxt.js";
import { extractShopPage, metaContent, redirectedToOtherPage, type ShopPage } from "./shopPage.js";
import { isWholesalePage, visibleText } from "./wholesalePage.js";

export type LinkIssue = "gone" | "elsewhere" | "other_piece" | "wholesale";

/** Propositions vérifiées, dans l'ordre affiché. */
export const LINK_CHECK_FIRST = 8;
/** Attente au plus avant de montrer les résultats. */
export const LINK_CHECK_WAIT_MS = 2_000;
/** Pages lues au plus par minute, pour tout le serveur. */
export const LINK_READS_PER_MINUTE = 60;
/** … et par boutique. */
export const LINK_HOST_READS_PER_MINUTE = 12;
/** Photos de la page comparées au plus à celle de la proposition. */
export const LINK_PHOTOS_COMPARED = 4;
const LINK_MEMORY_MAX = 5_000;
const ROBOTS_MEMORY_MAX = 1_000;
/** Un robots.txt illisible (panne, refus) est redemandé après ce délai. */
const ROBOTS_FAILURE_MS = 15 * 60_000;

/** Une proposition dont on vérifie le lien. */
export interface CheckedLink {
  merchantUrl: string;
  productName: string;
  imageUrl: string;
}

/** L'interrupteur : seule la valeur exacte "false" le coupe (src/env.ts). */
export function resultLinkCheckEnabled(): boolean {
  return env.RESULT_LINK_CHECK_ENABLED;
}

// ---------------------------------------------------------------------------
// Ce qu'on sait d'une page (mémoire du processus)

const known = new Map<string, { issue: LinkIssue | null; at: number; ttl: number }>();
const inProgress = new Set<string>();
const robots = new Map<string, { rules: RobotsRules; at: number; ttl: number }>();
let windowStart = 0;
let windowCount = 0;
let hostCounts = new Map<string, number>();

/** Pour les tests seulement. */
export function resetResultLinks(): void {
  known.clear();
  inProgress.clear();
  robots.clear();
  windowStart = 0;
  windowCount = 0;
  hostCounts = new Map();
}

function knownEntry(pageUrl: string, now: number): { issue: LinkIssue | null } | null {
  const entry = known.get(pageUrl);
  if (!entry) return null;
  if (now - entry.at < entry.ttl) return entry;
  known.delete(pageUrl);
  return null;
}

/** Note ce qu'une page est (exportée pour les tests de l'ordre affiché). */
export function rememberLink(pageUrl: string, issue: LinkIssue | null, ttl = GALLERY_MEMORY_MS, now = Date.now()): void {
  known.delete(pageUrl);
  known.set(pageUrl, { issue, at: now, ttl });
  while (known.size > LINK_MEMORY_MAX) known.delete(known.keys().next().value!);
}

/** Le défaut connu de cette page, ou null (bonne, inconnue, interrupteur éteint). Aucune lecture. */
export function linkIssue(pageUrl: string | null | undefined, now = Date.now()): LinkIssue | null {
  if (!pageUrl || !resultLinkCheckEnabled()) return null;
  return knownEntry(pageUrl, now)?.issue ?? null;
}

/** Les liens reconnus mauvais à la fin, l'ordre reçu gardé de chaque côté. Rien n'est retiré. */
export function badLinksLast<T>(items: readonly T[], linkOf: (item: T) => string): T[] {
  const bad = items.map((item) => linkIssue(linkOf(item)) !== null);
  if (!bad.includes(true)) return [...items];
  return [...items.filter((_, index) => !bad[index]), ...items.filter((_, index) => bad[index])];
}

// ---------------------------------------------------------------------------
// Les règles (pures)

const LANGUAGE = /^[a-z]{2}(?:[-_][a-z]{2})?$/;

/** Les segments de langue ou de pays en tête du chemin, puis les autres. */
function splitPath(url: URL): { language: string; rest: string[] } {
  const segments = url.pathname.toLowerCase().split("/").filter(Boolean);
  let count = 0;
  while (count < 2 && count < segments.length && LANGUAGE.test(segments[count]!)) count += 1;
  return { language: segments.slice(0, count).join("/"), rest: segments.slice(count) };
}

/** La boutique nous a-t-elle renvoyés vers son accueil ou une page de liste ?
 * Faux quand la langue ou le pays change aussi (« /fr/… », « us.boutique… »). */
export function sentToHomeOrList(requested: string, final: string): boolean {
  let from: URL;
  let to: URL;
  try {
    from = new URL(requested);
    to = new URL(final);
  } catch {
    return false;
  }
  const host = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");
  if (host(from) !== host(to)) return false;
  const start = splitPath(from);
  const end = splitPath(to);
  if (start.rest.length === 0 || (end.language !== "" && end.language !== start.language)) return false;
  return end.rest.length === 0 || isListingPage(final);
}

// « 404 » seul peut être le numéro d'un modèle : il lui faut « erreur », « page »… ou rien d'autre.
const MISSING_TITLE = /^(?:(?:error|erreur|fehler) ?:? ?404\b|404 ?(?:$|[-–|:·!,.]|(?:not|page|error|erreur)\b))|\b(?:page (?:introuvable|non trouvee|not found|does not exist)|cette page n.existe (?:pas|plus)|seite nicht gefunden|pagina no encontrada|pagina non trovata|(?:product|item) (?:not found|no longer (?:available|exists))|(?:produit|article) introuvable)\b/;

/** La page dit-elle elle-même qu'elle n'existe plus ? Son titre seulement, et
 * jamais quand un produit y est décrit. */
export function saysMissing(html: string, shop: Pick<ShopPage, "products" | "offer">): boolean {
  if (shop.products !== 0 || shop.offer !== null) return false;
  const title = /<title\b[^<>]*>([^<]{1,300})<\/title/i.exec(html);
  return title !== null && MISSING_TITLE.test(visibleText(title[1]!).trim());
}

/** Les mots qui nomment vraiment une pièce : 3 signes au moins. */
function nameWords(text: string): string[] {
  return [...new Set(titleTokens(text).filter((word) => word.length >= 3))];
}

// Mots communs à presque tout : pour qui est la pièce, et la charpente des adresses. Ils ne nomment pas une pièce.
const COMMON_WORDS = new Set(["femme", "femmes", "homme", "hommes", "women", "womens", "woman", "mens", "pour", "with", "avec"]);
const ADDRESS_WORDS = new Set(["products", "product", "produit", "produits", "collections", "collection", "shop", "boutique", "html", "item", "items", "article", "articles", "fiche", "catalog", "catalogue", "store"]);

/** Combien de ces mots sont aussi dans les autres. */
function commonWords(words: readonly string[], others: readonly string[]): number {
  return words.filter((word) => others.some((other) => sameToken(word, other))).length;
}

/** Le produit de la page porte-t-il un AUTRE nom que la proposition ?
 * - même adresse : aucun mot en commun, ni avec le nom de la page ni entre la
 *   proposition et l'adresse (une page traduite garde souvent son adresse) ;
 * - renvoyée ailleurs dans la même boutique (`away`) : moins de la moitié des
 *   mots en commun. */
export function namesAnotherPiece(title: string, pageName: string | null, requested: string, away: boolean): boolean {
  if (!pageName) return false;
  const wanted = nameWords(title);
  const found = nameWords(pageName);
  if (wanted.length < 2 || found.length === 0) return false;
  const common = commonWords(found, wanted);
  if (away) return common / Math.min(wanted.length, found.length) < 0.5;
  if (common > 0) return false;
  let address: string[];
  try {
    address = referenceTokens(decodeURIComponent(new URL(requested).pathname)).filter((word) => word.length >= 4);
  } catch {
    return false;
  }
  return commonWords(address, wanted) === 0;
}

/** La même question, quand la page est écrite dans la langue de la recherche :
 * plus aucune traduction ne peut expliquer un autre nom. Un tiers des mots en
 * commun au plus (« vernis », « cuir »… se retrouvent d'une pièce à l'autre),
 * et l'adresse nomme, en mots, une autre pièce. Le nom de la boutique et
 * « femme », « homme »… ne comptent pas. Essai sur de vraies boutiques,
 * 31 décembre 2026 : deux sur trois passaient au travers de l'autre règle. */
export function namesAnotherPieceSameLanguage(title: string, pageName: string | null, requested: string): boolean {
  if (!pageName) return false;
  let address: string[];
  let ignored: Set<string>;
  try {
    const url = new URL(requested);
    ignored = new Set([...COMMON_WORDS, ...url.hostname.toLowerCase().split(/[.-]/)]);
    address = referenceTokens(decodeURIComponent(url.pathname)).filter((word) => word.length >= 3 && !/\d/.test(word) && !ignored.has(word) && !ADDRESS_WORDS.has(word));
  } catch {
    return false;
  }
  const naming = (text: string) => nameWords(text).filter((word) => !ignored.has(word));
  const wanted = naming(title);
  const found = naming(pageName);
  if (wanted.length < 2 || found.length < 2 || address.length === 0 || commonWords(address, wanted) > 0) return false;
  return commonWords(found, wanted) / Math.min(wanted.length, found.length) <= 1 / 3;
}

/** La langue écrite par la page (« fr »), ou null. */
export function pageLanguage(html: string): string | null {
  return /<html\b[^<>]{0,1000}?\slang\s*=\s*["']?([a-z]{2})\b/i.exec(html)?.[1]?.toLowerCase() ?? null;
}

// ---------------------------------------------------------------------------
// La vérification d'une page

/** Aucune des photos lues de la page n'est celle de la proposition ? Il en faut
 * au moins `needed` lisibles. */
async function showsOtherPhotos(thumbnail: string, photos: readonly string[], needed: number, resolver?: Resolver): Promise<boolean> {
  if (photos.length === 0) return false;
  const wanted = await downloadPublicImage(thumbnail, resolver).then(photoPrint).catch(() => null);
  if (!wanted) return false;
  let different = 0;
  for (const photo of photos.slice(0, LINK_PHOTOS_COMPARED)) {
    const print = await downloadPublicImage(photo, resolver).then(photoPrint).catch(() => null);
    if (!print) continue;
    if (printDistance(wanted, print) <= CLEARLY_DIFFERENT) return false;
    different += 1;
  }
  return different >= needed;
}

async function readIssue(link: CheckedLink, log: FastifyBaseLogger, language?: string, resolver?: Resolver): Promise<{ issue: LinkIssue | null; ttl: number }> {
  const started = Date.now();
  const keepsPages = merchantGalleryEnabled() || merchantPageFactsEnabled();
  let read: Awaited<ReturnType<typeof readShopPage>>;
  try {
    read = await readShopPage(link.merchantUrl, "link", log, resolver);
  } catch (error) {
    const { outcome, status } = pageReadFailure(error, Date.now() - started);
    const ttl = failureMemoryMs(outcome);
    if (keepsPages) rememberGallery(link.merchantUrl, failedGalleryPage(), Date.now(), ttl);
    return { issue: status === 404 || status === 410 ? "gone" : null, ttl };
  }
  const { page, shop } = read;
  if (keepsPages) rememberGallery(link.merchantUrl, galleryOfPage(link.merchantUrl, page, shop));
  const found = (issue: LinkIssue | null) => ({ issue, ttl: GALLERY_MEMORY_MS });
  const away = redirectedToOtherPage(link.merchantUrl, page.url);
  if (away && sentToHomeOrList(link.merchantUrl, page.url)) return found("elsewhere");
  // Renvoyée ailleurs : readShopPage a effacé ce qu'elle décrit (ce n'est pas la pièce) ; relu ici pour comparer.
  const shown = away ? extractShopPage(page.html, page.url) : shop;
  if (saysMissing(page.html, shown)) return found("gone");
  if (isWholesalePage(page.html, shown.offer !== null)) return found("wholesale");
  // Le nom de la pièce : celui du produit décrit ; sinon, sur une page qui donne un prix, le titre qu'elle se donne pour être partagée.
  const pageName = shown.name ?? (shown.offer !== null ? metaContent(page.html, ["og:title"]) : null);
  const sameLanguage = !away && language !== undefined && pageLanguage(page.html) === language;
  if (sameLanguage && namesAnotherPieceSameLanguage(link.productName, pageName, link.merchantUrl) && (await showsOtherPhotos(link.imageUrl, shown.photos, 1, resolver))) return found("other_piece");
  if (namesAnotherPiece(link.productName, pageName, link.merchantUrl, away) && (await showsOtherPhotos(link.imageUrl, shown.photos, away ? 1 : 2, resolver))) return found("other_piece");
  return found(null);
}

function hostOf(pageUrl: string): string {
  return new URL(pageUrl).hostname.toLowerCase();
}

function takeRead(host: string, now: number): boolean {
  if (now - windowStart >= 60_000) {
    windowStart = now;
    windowCount = 0;
    hostCounts = new Map();
  }
  const count = hostCounts.get(host) ?? 0;
  if (windowCount >= LINK_READS_PER_MINUTE || count >= LINK_HOST_READS_PER_MINUTE) return false;
  windowCount += 1;
  hostCounts.set(host, count + 1);
  return true;
}

/** Les règles du robots.txt de la boutique, gardées un jour. Illisible : rien n'est permis, un quart d'heure. */
async function robotsOf(host: string, pageUrl: string, resolver?: Resolver): Promise<{ rules: RobotsRules; ttl: number }> {
  const kept = robots.get(host);
  if (kept && Date.now() - kept.at < kept.ttl) return kept;
  const rules = await fetchRobots(pageUrl, resolver);
  const entry = { rules, at: Date.now(), ttl: rules === ROBOTS_REFUSE_ALL ? ROBOTS_FAILURE_MS : GALLERY_MEMORY_MS };
  robots.delete(host);
  robots.set(host, entry);
  while (robots.size > ROBOTS_MEMORY_MAX) robots.delete(robots.keys().next().value!);
  return entry;
}

/** Lit les pages pas encore connues, une à la fois par boutique. Ne rejette jamais. */
async function readLinks(links: readonly CheckedLink[], log: FastifyBaseLogger, language?: string, resolver?: Resolver): Promise<void> {
  const byHost = new Map<string, CheckedLink[]>();
  for (const link of links) byHost.set(hostOf(link.merchantUrl), [...(byHost.get(hostOf(link.merchantUrl)) ?? []), link]);
  await Promise.all(
    [...byHost].map(async ([host, list]) => {
      for (const link of list) inProgress.add(link.merchantUrl);
      for (const link of list) {
        try {
          if (!takeRead(host, Date.now())) continue;
          const site = await robotsOf(host, link.merchantUrl, resolver);
          const { issue, ttl } = robotsAllow(site.rules, link.merchantUrl) ? await readIssue(link, log, language, resolver) : { issue: null, ttl: site.ttl };
          rememberLink(link.merchantUrl, issue, ttl);
        } catch {
          // Jamais un échec de la recherche : la proposition garde sa place.
        } finally {
          inProgress.delete(link.merchantUrl);
        }
      }
    })
  );
}

/** Les premières propositions dont la page est lisible et encore inconnue. */
function linksToRead(links: readonly CheckedLink[], now = Date.now()): CheckedLink[] {
  const seen = new Set<string>();
  return links
    .filter((link) => isMerchantPage(link.merchantUrl))
    .slice(0, LINK_CHECK_FIRST)
    .filter((link) => {
      if (seen.has(link.merchantUrl) || inProgress.has(link.merchantUrl) || knownEntry(link.merchantUrl, now)) return false;
      seen.add(link.merchantUrl);
      return true;
    });
}

/** Juste avant d'enregistrer des propositions : les premières pages sont lues
 * (`waitMs` au plus, le reste finit après la réponse), puis les pages de gros
 * sont retirées (sauf s'il ne restait rien) et les liens reconnus mauvais
 * passent à la fin. `changed` : la liste rendue n'est plus celle reçue.
 * `language` : la langue de la recherche (namesAnotherPieceSameLanguage).
 * Interrupteur éteint : la liste reçue. Ne rejette jamais. */
export async function withCheckedLinks<T extends CheckedLink>(
  matches: readonly T[],
  log: FastifyBaseLogger,
  options: { waitMs?: number; language?: string; resolver?: Resolver } = {}
): Promise<{ matches: T[]; changed: boolean }> {
  if (!resultLinkCheckEnabled() || matches.length === 0) return { matches: [...matches], changed: false };
  const started = Date.now();
  const toRead = linksToRead(matches);
  if (toRead.length > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, options.waitMs ?? LINK_CHECK_WAIT_MS);
    });
    await Promise.race([readLinks(toRead, log, options.language, options.resolver), waited]);
    clearTimeout(timer);
  }
  const issues = matches.map((match) => linkIssue(match.merchantUrl));
  const sold = matches.filter((_, index) => issues[index] !== "wholesale");
  const ordered = badLinksLast(sold.length > 0 ? sold : matches, (match) => match.merchantUrl);
  const count = (issue: LinkIssue) => issues.filter((found) => found === issue).length;
  log.info(
    { read: toRead.length, late: toRead.filter((link) => !knownEntry(link.merchantUrl, Date.now())).length, gone: count("gone"), elsewhere: count("elsewhere"), otherPiece: count("other_piece"), wholesale: count("wholesale"), ms: Date.now() - started },
    "Liens des premières propositions"
  );
  return { matches: ordered, changed: ordered.length !== matches.length || ordered.some((match, index) => match !== matches[index]) };
}

/** À la relecture d'une recherche, sans rien faire attendre : les premières
 * pages encore inconnues sont lues, pour la prochaine ouverture. */
export function queueLinkChecks(matches: readonly CheckedLink[], log: FastifyBaseLogger, language?: string): void {
  if (!resultLinkCheckEnabled()) return;
  const toRead = linksToRead(matches);
  if (toRead.length > 0) setImmediate(() => void readLinks(toRead, log, language));
}
