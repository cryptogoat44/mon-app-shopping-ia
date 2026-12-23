// Nouveautés des Envies (lot « alertes visibles ») : la logique sans écran,
// testée à part (tests/alertes-visibles.test.ts). Imports relatifs : fichier
// testé par vitest.
//
// Règles :
// - le serveur (GET /api/alerts/news) donne vos alertes des 30 derniers
//   jours encore vraies aujourd'hui : baisse de prix (prix vu, votre seuil) et
//   retour en stock, une ligne par Envie et par sorte ; rien sans les alertes
//   sur le serveur, ou avec un serveur plus ancien (route inconnue) ;
// - « vu » est noté seulement sur l'appareil, par compte (AsyncStorage dans
//   l'app, localStorage sur le site), comme les autres marques de l'app : les
//   identifiants des alertes déjà montrées, rien d'autre ; rien n'est envoyé
//   au serveur ;
// - une nouveauté devient « vue » dès que le bandeau l'a affichée ; il reste
//   affiché tant que vos Envies restent ouvertes (onglet Envies du Profil),
//   puis disparaît ; la pastille de l'onglet Envies dit qu'il reste du non-vu ;
// - chaque ligne dit le prix vu, son jour et sa boutique (jamais
//   « promotion » ni prix barré) ; l'écart est celui avec VOTRE seuil, pas un
//   « ancien prix » ;
// - la mention « Baisse de prix » de la grille (lib/wish-alerts.ts) dit l'état
//   d'aujourd'hui ; le bandeau, ce qui est arrivé et quand : le serveur ne
//   garde que les nouveautés encore vraies, donc jamais de contradiction.
import type { WishAlertNews } from "@monapp/shared-types";
import { t } from "../i18n";
import { track } from "./analytics";
import { formatDayMonth, formatPrice } from "./format";
import type { Locale } from "./preferences";
import { recentDayCompact } from "./recent-searches";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function amountOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** Une nouveauté telle que le serveur la renvoie, ou null si elle est
 * illisible (elle n'est alors pas montrée). Une baisse doit avoir son prix,
 * son seuil (plus haut) et sa devise. */
export function readNewsItem(body: unknown): WishAlertNews | null {
  if (typeof body !== "object" || body === null) return null;
  const fields = body as Record<string, unknown>;
  const { id, wishlistItemId, kind, title, merchantName, seenOn } = fields;
  if (typeof id !== "string" || !UUID.test(id) || typeof wishlistItemId !== "string" || !UUID.test(wishlistItemId)) return null;
  if (kind !== "price_drop" && kind !== "restock") return null;
  if (typeof title !== "string" || title.trim() === "" || typeof seenOn !== "string" || !DAY.test(seenOn)) return null;
  const merchant = typeof merchantName === "string" && merchantName.trim() !== "" ? merchantName : null;
  // Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : la proposition d'origine de
  // l'Envie, seulement quand le serveur (récent) la donne lisible ; elle sert à la mention « −20 % » des cases de
  // « Récemment spottées ». Absente : la nouveauté a exactement la forme d'avant.
  const origin = typeof fields.productMatchId === "string" && UUID.test(fields.productMatchId) ? { productMatchId: fields.productMatchId } : {};
  if (kind === "restock") return { id, wishlistItemId, kind, title, merchantName: merchant, price: null, threshold: null, currency: null, seenOn, ...origin };
  const price = amountOrNull(fields.price);
  const threshold = amountOrNull(fields.threshold);
  const currency = typeof fields.currency === "string" && /^[A-Z]{3}$/.test(fields.currency) ? fields.currency : null;
  if (price === null || threshold === null || currency === null || Math.round(price * 100) >= Math.round(threshold * 100)) return null;
  return { id, wishlistItemId, kind, title, merchantName: merchant, price, threshold, currency, seenOn, ...origin };
}

/** GET /api/alerts/news : les nouveautés lisibles, sans doublon. */
export function readNewsList(body: unknown): WishAlertNews[] {
  const items = typeof body === "object" && body !== null ? (body as Record<string, unknown>).items : null;
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const news: WishAlertNews[] = [];
  for (const item of items) {
    const read = readNewsItem(item);
    if (!read || seen.has(read.id)) continue;
    seen.add(read.id);
    news.push(read);
  }
  return news;
}

/** La ligne d'une nouveauté, dans la langue de l'app : toujours le prix vu,
 * son jour et sa boutique (si elle est connue). */
export function newsLine(item: WishAlertNews, locale: Locale): string {
  const day = formatDayMonth(item.seenOn, locale);
  if (item.kind === "restock") return t.wishAlerts.newsRestock(item.title, day, item.merchantName);
  const currency = item.currency ?? "";
  const gap = Math.round(((item.threshold ?? 0) - (item.price ?? 0)) * 100) / 100;
  return t.wishAlerts.newsPriceDrop(item.title, formatPrice(item.price ?? 0, currency, locale), formatPrice(gap, currency, locale), day, item.merchantName);
}

/** La même nouveauté sous le nom de la pièce (version 6) : la phrase d'Activité (« 245 €, 15 % sous votre seuil de
 * 289 € »), puis le jour et la boutique (« 14 déc., Les Ateliers du Marais »). */
export function newsDetail(item: WishAlertNews, locale: Locale, now: Date = new Date()): { change: string; meta: string } {
  // À midi : le même jour dans tous les fuseaux.
  const day = recentDayCompact(`${item.seenOn}T12:00:00`, locale, now);
  const meta = item.merchantName ? `${day}, ${item.merchantName}` : day;
  if (item.kind === "restock") return { change: t.wishAlerts.newsRestockShort, meta };
  const currency = item.currency ?? "";
  return { change: t.wishAlerts.dropChange(formatPrice(item.threshold ?? 0, currency, locale), formatPrice(item.price ?? 0, currency, locale), dropPercent(item)), meta };
}

/** Ce que le bandeau montre : les nouveautés pas encore vues, et celles déjà
 * affichées pendant cette visite (`shown`), dans l'ordre du serveur. */
export function bannerItems(items: readonly WishAlertNews[], seen: ReadonlySet<string>, shown: ReadonlySet<string>): WishAlertNews[] {
  return items.filter((item) => !seen.has(item.id) || shown.has(item.id));
}

/** Les nouveautés pas encore vues (la pastille, et celles à marquer vues). */
export function unseenItems(items: readonly WishAlertNews[], seen: ReadonlySet<string>): WishAlertNews[] {
  return items.filter((item) => !seen.has(item.id));
}

// ---- Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) ----
// Les baisses de prix arrivent aussi dans Activité (section « Baisses de prix », pastille sur la cloche) ; toute
// nouveauté pas encore vue met une pastille sur Profil, qui s'ouvre alors sur les Envies. Mêmes données que le bandeau
// (GET /api/alerts/news), la même mémoire « vu » de l'appareil : rien de plus n'est envoyé ni gardé.

/** Les baisses de prix lisibles (prix, seuil, devise), dans l'ordre du serveur : la section d'Activité. */
export function priceDrops(items: readonly WishAlertNews[]): WishAlertNews[] {
  return items.filter((item) => item.kind === "price_drop" && item.price !== null && item.threshold !== null && item.currency !== null);
}

/** Il reste une baisse de prix pas encore vue : la pastille de la cloche (Activité). */
export function hasUnseenDrops(items: readonly WishAlertNews[], seen: ReadonlySet<string>): boolean {
  return unseenItems(priceDrops(items), seen).length > 0;
}

/** L'écart avec VOTRE seuil, en pour cent arrondi (« −15 % ») ; rien sous 1 %. */
export function dropPercent(item: Pick<WishAlertNews, "price" | "threshold">): number | null {
  if (item.price === null || item.threshold === null || !(item.threshold > 0)) return null;
  const percent = Math.round(((item.threshold - item.price) / item.threshold) * 100);
  return percent >= 1 ? percent : null;
}

/** Le jour d'une nouveauté (« AAAA-MM-JJ ») par rapport à aujourd'hui : « Aujourd'hui », « Hier », sinon « 3 décembre ». */
export function newsDay(seenOn: string, today: string, locale: Locale): string {
  const days = (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${seenOn}T12:00:00Z`)) / 86_400_000;
  if (days === 0) return t.wishAlerts.newsToday;
  if (days === 1) return t.wishAlerts.newsYesterday;
  return formatDayMonth(seenOn, locale);
}

/** Une ligne de la section « Baisses de prix » d'Activité : le prix passé de votre seuil au prix vu (« 375 € → 319 €
 * (−15 %) »), la boutique et le jour ; et ce que lit VoiceOver (le prix vu d'abord, sous votre seuil). */
export function dropRow(item: WishAlertNews, today: string, locale: Locale): { change: string; meta: string; label: string } {
  const currency = item.currency ?? "";
  const price = formatPrice(item.price ?? 0, currency, locale);
  const threshold = formatPrice(item.threshold ?? 0, currency, locale);
  const day = newsDay(item.seenOn, today, locale);
  return {
    change: t.wishAlerts.dropChange(threshold, price, dropPercent(item)),
    meta: t.wishAlerts.dropMeta(item.merchantName, day),
    label: t.wishAlerts.dropLabel(item.title, price, threshold, item.merchantName, day),
  };
}

// ---- Statistiques (catalogue fermé : jamais la pièce, la boutique, le prix ni le jour) ----

/** « news_banner_shown » : le bandeau affiche `count` nouveautés pas encore vues. */
export function trackNewsShown(count: number): void {
  if (count > 0) track("news_banner_shown", { count });
}

/** « news_line_opened » : une ligne du bandeau touchée ; sa sorte seulement. */
export function trackNewsOpened(item: Pick<WishAlertNews, "kind">): void {
  track("news_line_opened", { kind: item.kind });
}

// ---- La mémoire de l'appareil ----

/** Au plus ce nombre d'identifiants gardés (les plus récents) : bien plus que
 * les nouveautés de 30 jours que le serveur peut renvoyer. */
export const SEEN_MAX = 200;

/** Clé du stockage, par compte. */
export function seenNewsKey(userId: string): string {
  return `spotto.nouveautes-vues.${userId}`;
}

/** Les identifiants gardés ; rien, ou une valeur illisible : aucun. */
export function readSeen(raw: string | null): string[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string" && UUID.test(id)).slice(-SEEN_MAX);
}

/** `seen` avec `ids` en plus, à la fin, sans doublon, borné à SEEN_MAX. */
export function withSeen(seen: readonly string[], ids: readonly string[]): string[] {
  const added = ids.filter((id, index) => !seen.includes(id) && ids.indexOf(id) === index);
  return [...seen, ...added].slice(-SEEN_MAX);
}

/** Ce qu'il faut du stockage (AsyncStorage dans l'app, localStorage sur le site). */
export interface SeenStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Les nouveautés déjà vues par ce compte sur cet appareil ; stockage
 * illisible : aucune (le bandeau les remontre, rien de plus). */
export async function loadSeenNews(store: SeenStore, userId: string): Promise<string[]> {
  try {
    return readSeen(await store.getItem(seenNewsKey(userId)));
  } catch {
    return [];
  }
}

/** Note ces nouveautés vues (relit d'abord : un autre écran a pu en noter).
 * Rend la liste gardée ; stockage impossible : null. */
export async function markNewsSeen(store: SeenStore, userId: string, ids: readonly string[]): Promise<string[] | null> {
  try {
    const key = seenNewsKey(userId);
    const next = withSeen(readSeen(await store.getItem(key)), ids);
    await store.setItem(key, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}
