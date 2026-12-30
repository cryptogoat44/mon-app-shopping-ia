// Vérification des prix la nuit (décision du fondateur, 30 décembre 2026).
// Jusque-là, une alerte ne naissait que si un membre cherchait la même pièce.
// Ici, chaque nuit, le serveur relit une fois la page publique de la boutique
// des Envies dont la cloche est allumée (baisse de prix ou retour en stock) et
// compare le prix et le stock lus avec ce que le membre a choisi, par le même
// chemin que les recherches (wish_observe, lib/wishObserve.ts). Aucun service
// payant, aucune migration, aucune lecture de TikTok ni d'Instagram.
//
// INTERRUPTEUR : NIGHT_PRICE_CHECK_ENABLED (src/env.ts), éteint par défaut.
// Éteint : aucune horloge, aucune lecture, rien ne change.
//
// Déroulé (heure de Paris) :
// - 3 h à 7 h : les pages sont lues une à la fois, lentement (2 s entre deux
//   pages, 20 s au moins entre deux pages d'une même boutique, ou plus si elle
//   le demande), 1 500 pages au plus par nuit dont 100 par boutique ; les
//   Envies vues il y a le plus longtemps d'abord, celles des membres qui
//   reçoivent les alertes avant les autres. Une page partagée par plusieurs
//   membres n'est lue qu'une fois ;
// - une alerte née la nuit attend 9 h (lib/wishAlertsSend.ts, heures calmes) ;
// - 9 h à 22 h : un passage d'envoi toutes les 5 minutes, pour que les alertes
//   de la nuit partent même si personne n'ouvre l'app.
// Mémoire : wish_tracking.last_seen_on (le jour, déjà dans la base). Une envie
// déjà vue aujourd'hui n'est pas relue, même après un redémarrage.
//
// Dans le doute, rien (au pire une alerte manquée, jamais une fausse) :
// - la page d'arrivée doit être exactement celle du lien gardé (même
//   empreinte) : un produit retiré renvoie souvent vers un autre ;
// - ni prix ni stock sans un prix dans la devise du pays du membre (la page
//   montrée est peut-être celle d'un autre pays) ;
// - un prix « à partir de » ne compte pas : ce n'est pas forcément sa taille ;
// - un prix cinq fois plus bas que le dernier vu ne compte pas (lecture
//   douteuse : acompte, mensualité, accessoire) ;
// - « en stock » ne contredit jamais un signalement « Plus disponible » : la
//   page annonce souvent « en stock » dès qu'une seule taille reste.
//
// Respect des boutiques : robots.txt (lib/robotsTxt.ts), identité honnête du
// robot, pause de 6 h après un refus (lib/merchantImage.ts), boutique laissée
// jusqu'au lendemain après 3 échecs. Vie privée : la boutique ne reçoit que
// l'adresse de sa propre page, jamais rien du membre ; journal : des nombres.
//
// Un seul serveur tourne aujourd'hui. Avec deux, chaque page serait lue deux
// fois, sans alerte en double (la base ne crée jamais deux fois la même).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { isCountryCurrency, STOCK_STATES } from "@monapp/shared-types";
import { env } from "../env.js";
import { alertKeyHash, alertKeyString } from "./alertKeys.js";
import { hostPaused, isMerchantPage, readShopPage } from "./merchantImage.js";
import { chunks, readAll } from "./pagedReads.js";
import { fetchRobots, robotsAllow, type RobotsRules } from "./robotsTxt.js";
import type { ShopPage } from "./shopPage.js";
import { parseDbRows } from "./validation.js";
import { alertSearchCountry, parisDay } from "./wishAlerts.js";
import { alertsWaitForMorning, parisHour, scheduleWishAlertsFlush } from "./wishAlertsSend.js";
import { wishAlertsReady } from "./wishAlertsSchema.js";
import { observeShopPage } from "./wishObserve.js";

/** Les pages sont lues de 3 h à 7 h (Paris). */
export const NIGHT_FROM_HOUR = 3;
export const NIGHT_UNTIL_HOUR = 7;
/** L'horloge : toutes les 5 minutes. */
export const NIGHT_TICK_MS = 5 * 60_000;
export const NIGHT_PAGES_MAX = 1_500;
export const NIGHT_PAGES_PER_SHOP = 100;
/** Entre deux pages, toutes boutiques confondues. */
export const NIGHT_PAGE_GAP_MS = 2_000;
/** Entre deux pages d'une même boutique (plus si son robots.txt le demande). */
export const NIGHT_SHOP_GAP_MS = 20_000;
export const NIGHT_SHOP_GAP_MAX_MS = 10 * 60_000;
/** Échecs avant de laisser une boutique tranquille jusqu'au lendemain. */
export const NIGHT_SHOP_FAILURES = 3;
/** Un prix plus bas que cette part du dernier prix vu est une lecture douteuse. */
export const NIGHT_PRICE_FLOOR = 0.2;
const MISSES_MAX = 10_000;

/** Une envie à vérifier. */
export interface NightWish {
  ownerId: string;
  country: string;
  /** Empreinte du lien de la boutique (celle du suivi). */
  key: string;
  url: string;
  merchantName: string | null;
  /** Le membre reçoit les alertes (Réglages). */
  alerts: boolean;
  lastSeenOn: string | null;
  lastPrice: number | null;
  lastCurrency: string | null;
  /** Notée épuisée : par la boutique, par trois membres, ou par lui seul. */
  soldOutBy: "shop" | "members" | "reported" | null;
}

/** Une page à lire, et les envies qu'elle concerne. */
export interface NightPage {
  key: string;
  url: string;
  host: string;
  wishes: NightWish[];
}

/** Bilan d'une nuit : des nombres. */
export interface NightSummary {
  wishes: number;
  pages: number;
  read: number;
  /** Pages lues qui ont donné un prix ou un stock sûr. */
  useful: number;
  robotsRefused: number;
  shopRefused: number;
  failed: number;
  matched: number;
  events: number;
  /** Pages laissées pour la nuit suivante. */
  left: number;
}

const WATCH_ROWS = z.array(z.object({ wishlist_item_id: z.guid(), notify_price_drop: z.boolean(), notify_restock: z.boolean() }));
const TRACKING_ROWS = z.array(
  z.object({
    wishlist_item_id: z.guid(),
    user_id: z.guid(),
    match_key_hash: z.string().nullable(),
    member_country: z.string().nullable(),
    last_country: z.string().nullable(),
    last_price: z.union([z.string(), z.number()]).nullable(),
    last_currency: z.string().nullable(),
    last_seen_on: z.string().nullable(),
    stock_state: z.enum(STOCK_STATES),
    sold_out_source: z.enum(["shop", "members", "reported"]).nullable(),
    bought_on: z.string().nullable(),
  })
);
const WISH_ROWS = z.array(z.object({ id: z.guid(), merchant_url: z.string().nullable(), merchant_name: z.string().nullable() }));
const PROFILE_ROWS = z.array(z.object({ id: z.guid(), price_alerts_enabled: z.boolean() }));

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

/** Les envies à vérifier cette nuit : cloche allumée, pas achetées, pas
 * encore vues aujourd'hui, avec le lien d'une boutique et un pays pris en
 * charge. Lève une erreur si une lecture est incomplète (réessayée ensuite). */
export async function readNightWishes(fastify: Pick<FastifyInstance, "supabaseAdmin">, today: string): Promise<NightWish[]> {
  const db = fastify.supabaseAdmin;
  const watches = WATCH_ROWS.parse(
    await readAll<unknown>("Cloches", () => db.from("wish_watches").select("wishlist_item_id, notify_price_drop, notify_restock", { count: "exact" }), ["wishlist_item_id"])
  );
  const wanted = watches.filter((watch) => watch.notify_price_drop || watch.notify_restock).map((watch) => watch.wishlist_item_id);
  const wishes: NightWish[] = [];
  for (const ids of chunks(wanted)) {
    const trackings = parseDbRows(
      TRACKING_ROWS,
      await db
        .from("wish_tracking")
        .select("wishlist_item_id, user_id, match_key_hash, member_country, last_country, last_price, last_currency, last_seen_on, stock_state, sold_out_source, bought_on")
        .in("wishlist_item_id", ids),
      "Suivi des envies"
    ).filter((row) => row.match_key_hash !== null && row.bought_on === null && (row.last_seen_on === null || row.last_seen_on < today));
    if (trackings.length === 0) continue;
    const [items, profiles] = await Promise.all([
      db
        .from("wishlist_items")
        .select("id, merchant_url, merchant_name")
        .in("id", trackings.map((row) => row.wishlist_item_id))
        .then((result) => parseDbRows(WISH_ROWS, result, "Envies")),
      db
        .from("profiles")
        .select("id, price_alerts_enabled")
        .in("id", [...new Set(trackings.map((row) => row.user_id))])
        .then((result) => parseDbRows(PROFILE_ROWS, result, "Réglages des alertes")),
    ]);
    const itemById = new Map(items.map((item) => [item.id, item]));
    const alertsById = new Map(profiles.map((profile) => [profile.id, profile.price_alerts_enabled]));
    for (const row of trackings) {
      const item = itemById.get(row.wishlist_item_id);
      const country = alertSearchCountry(row.member_country ?? row.last_country);
      const url = item?.merchant_url ?? null;
      if (!item || !country || !isMerchantPage(url)) continue;
      // Le lien a changé depuis le suivi, ou n'a plus d'empreinte : rien.
      const key = alertKeyString(url, item.merchant_name);
      if (key === null || alertKeyHash(key) !== row.match_key_hash) continue;
      wishes.push({
        ownerId: row.user_id,
        country,
        key: row.match_key_hash,
        url,
        merchantName: item.merchant_name,
        alerts: alertsById.get(row.user_id) ?? false,
        lastSeenOn: row.last_seen_on,
        lastPrice: row.last_price === null ? null : Number(row.last_price),
        lastCurrency: row.last_currency,
        soldOutBy: row.stock_state === "sold_out" ? row.sold_out_source : null,
      });
    }
  }
  return wishes;
}

/** Les pages de la nuit, dans l'ordre : membres qui reçoivent les alertes
 * d'abord, pages qui n'ont rien donné les dernières fois à la fin, puis la vue
 * la plus ancienne. Pure. */
export function planNight(wishes: readonly NightWish[], misses: ReadonlyMap<string, number> = new Map()): { pages: NightPage[]; left: number } {
  const byKey = new Map<string, NightPage>();
  for (const wish of wishes) {
    const page = byKey.get(wish.key);
    if (page) page.wishes.push(wish);
    else byKey.set(wish.key, { key: wish.key, url: wish.url, host: hostOf(wish.url), wishes: [wish] });
  }
  const oldest = (page: NightPage) => page.wishes.reduce((min, wish) => ((wish.lastSeenOn ?? "") < min ? (wish.lastSeenOn ?? "") : min), "9999");
  const ranked = [...byKey.values()]
    .map((page) => ({ page, quiet: page.wishes.some((wish) => wish.alerts) ? 0 : 1, misses: misses.get(page.key) ?? 0, seen: oldest(page) }))
    .sort((a, b) => a.quiet - b.quiet || a.misses - b.misses || (a.seen < b.seen ? -1 : a.seen > b.seen ? 1 : 0) || (a.page.key < b.page.key ? -1 : 1));
  const perHost = new Map<string, number>();
  const pages: NightPage[] = [];
  for (const { page } of ranked) {
    const count = perHost.get(page.host) ?? 0;
    if (pages.length >= NIGHT_PAGES_MAX || count >= NIGHT_PAGES_PER_SHOP) continue;
    perHost.set(page.host, count + 1);
    pages.push(page);
  }
  return { pages, left: byKey.size - pages.length };
}

/** Ce que la page lue dit à cette envie : un prix sûr, un stock sûr, ou null.
 * Pure. `others` : toutes les envies de la même page. */
export function nightReading(
  wish: NightWish,
  finalUrl: string,
  shop: Pick<ShopPage, "offer">,
  others: readonly NightWish[]
): { price: number | null; currency: string; inStock?: boolean } | null {
  const arrived = alertKeyString(finalUrl, null);
  if (arrived === null || alertKeyHash(arrived) !== wish.key) return null;
  const offer = shop.offer;
  if (!offer || isCountryCurrency(offer.currency, wish.country) !== true) return null;
  const doubtful = wish.lastPrice !== null && wish.lastCurrency === offer.currency && offer.price < wish.lastPrice * NIGHT_PRICE_FLOOR;
  const price = offer.from || doubtful ? null : offer.price;
  // « En stock » : dit seulement si la rupture venait de la boutique, ou si
  // aucun membre de ce pays n'a signalé la pièce.
  const reported = others.some((other) => other.country === wish.country && (other.soldOutBy === "members" || other.soldOutBy === "reported"));
  const inStock = offer.inStock === true && wish.soldOutBy !== "shop" && reported ? null : offer.inStock;
  if (price === null && inStock === null) return null;
  return { price, currency: offer.currency, ...(inStock === null ? {} : { inStock }) };
}

/** Ce dont la nuit a besoin du dehors (remplacé dans les tests). */
export interface NightTools {
  now: () => Date;
  wait: (ms: number) => Promise<void>;
  readPage: (url: string) => Promise<{ url: string; shop: Pick<ShopPage, "offer"> }>;
  robots: (url: string) => Promise<RobotsRules>;
}

const REAL_TOOLS: NightTools = {
  now: () => new Date(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref()),
  readPage: async (url) => {
    const { page, shop } = await readShopPage(url, "kept", null);
    return { url: page.url, shop };
  },
  robots: (url) => fetchRobots(url),
};

/** Pages qui n'ont rien donné, nuit après nuit (mémoire du serveur : elles
 * passent après les autres). */
const misses = new Map<string, number>();

function noteResult(key: string, useful: boolean): void {
  if (useful) {
    misses.delete(key);
    return;
  }
  if (misses.size >= MISSES_MAX && !misses.has(key)) misses.clear();
  misses.set(key, (misses.get(key) ?? 0) + 1);
}

function inNight(date: Date): boolean {
  const hour = parisHour(date);
  return hour >= NIGHT_FROM_HOUR && hour < NIGHT_UNTIL_HOUR;
}

/** La boutique elle-même avait annoncé la rupture, et annonce maintenant le
 * retour : un signalement du membre ne doit plus empêcher SON alerte (0041 ne
 * prévient jamais l'auteur d'une série en cours, pour qu'il ne soit pas son
 * propre témoin ; ici, le témoin est la boutique). */
async function closeOwnReports(fastify: FastifyInstance, wish: NightWish): Promise<void> {
  const { error } = await fastify.supabaseAdmin
    .from("stock_reports")
    .update({ in_streak: false })
    .eq("user_id", wish.ownerId)
    .eq("match_key_hash", wish.key)
    .eq("country", wish.country)
    .eq("in_streak", true);
  if (error) fastify.log.warn({ code: error.code ?? null }, "Alertes prix : série de signalements non close");
}

/** Une nuit : lit les pages, une à la fois, jusqu'à la fin de la liste ou
 * jusqu'à 7 h. Null : les alertes ne sont pas prêtes (base sans 0041). */
export async function runNightPrices(fastify: FastifyInstance, tools: NightTools = REAL_TOOLS): Promise<NightSummary | null> {
  if (!(await wishAlertsReady(fastify))) return null;
  const today = parisDay(tools.now())!;
  const wishes = await readNightWishes(fastify, today);
  const plan = planNight(wishes, misses);
  const summary: NightSummary = { wishes: wishes.length, pages: plan.pages.length, read: 0, useful: 0, robotsRefused: 0, shopRefused: 0, failed: 0, matched: 0, events: 0, left: plan.left };
  let waiting = plan.pages;
  const readyAt = new Map<string, number>();
  const robots = new Map<string, RobotsRules>();
  const failures = new Map<string, number>();
  const leave = (host: string) => {
    const kept = waiting.filter((page) => page.host !== host);
    const dropped = waiting.length - kept.length;
    waiting = kept;
    return dropped;
  };

  while (waiting.length > 0) {
    if (!inNight(tools.now())) {
      summary.left += waiting.length;
      break;
    }
    const now = tools.now().getTime();
    const index = waiting.findIndex((page) => (readyAt.get(page.host) ?? 0) <= now);
    if (index < 0) {
      // Toutes les boutiques restantes viennent d'être lues : on patiente.
      await tools.wait(Math.max(100, Math.min(...waiting.map((page) => readyAt.get(page.host) ?? 0)) - now));
      continue;
    }
    const [page] = waiting.splice(index, 1) as [NightPage];
    if (hostPaused(page.host, now)) {
      summary.shopRefused += 1 + leave(page.host);
      continue;
    }
    let rules = robots.get(page.host);
    if (!rules) {
      rules = await tools.robots(page.url);
      robots.set(page.host, rules);
    }
    if (!robotsAllow(rules, page.url)) {
      summary.robotsRefused += 1;
      continue;
    }
    let useful = false;
    try {
      const read = await tools.readPage(page.url);
      failures.delete(page.host);
      summary.read += 1;
      useful = await observePage(fastify, page, read, summary);
      if (useful) summary.useful += 1;
    } catch {
      summary.failed += 1;
      const count = (failures.get(page.host) ?? 0) + 1;
      failures.set(page.host, count);
      if (count >= NIGHT_SHOP_FAILURES) summary.failed += leave(page.host);
    }
    noteResult(page.key, useful);
    const gap = Math.min(NIGHT_SHOP_GAP_MAX_MS, Math.max(NIGHT_SHOP_GAP_MS, (rules.delay ?? 0) * 1000));
    readyAt.set(page.host, tools.now().getTime() + gap);
    if (waiting.length > 0) await tools.wait(NIGHT_PAGE_GAP_MS);
  }
  fastify.log.info(summary, "Alertes prix : vérification de la nuit");
  return summary;
}

/** Compare la page lue avec chacune des envies qui la suivent ; vrai si elle a donné un prix ou un stock sûr. */
async function observePage(fastify: FastifyInstance, page: NightPage, read: { url: string; shop: Pick<ShopPage, "offer"> }, summary: NightSummary): Promise<boolean> {
  let useful = false;
  const done = new Set<string>();
  for (const wish of page.wishes) {
    // La base regarde une seule envie par membre et par pièce.
    const who = `${wish.ownerId} ${wish.country}`;
    if (done.has(who)) continue;
    done.add(who);
    const reading = nightReading(wish, read.url, read.shop, page.wishes);
    if (!reading) continue;
    if (reading.inStock === true && wish.soldOutBy === "shop") await closeOwnReports(fastify, wish);
    const answer = await observeShopPage(fastify, {
      row: { merchantUrl: wish.url, merchantName: wish.merchantName, priceValue: reading.price, currency: reading.currency, ...(reading.inStock === undefined ? {} : { inStock: reading.inStock }) },
      country: wish.country,
      ownerId: wish.ownerId,
    });
    if (!answer) continue;
    useful = true;
    summary.matched += answer.matched;
    summary.events += answer.events;
  }
  return useful;
}

// ---- L'horloge ----

let timer: ReturnType<typeof setInterval> | null = null;
let running: Promise<void> | null = null;
let doneOn: string | null = null;

/** Un battement de l'horloge : la nuit, une vérification par nuit ; le jour,
 * un passage d'envoi (au plus un par minute, jamais attendu). */
export function nightTick(fastify: FastifyInstance, tools: NightTools = REAL_TOOLS): void {
  const now = tools.now();
  if (!alertsWaitForMorning(now)) {
    scheduleWishAlertsFlush(fastify);
    return;
  }
  const today = parisDay(now);
  if (!inNight(now) || running || doneOn === today) return;
  running = runNightPrices(fastify, tools)
    .then((summary) => {
      if (summary) doneOn = today;
    })
    .catch((error: unknown) => {
      // Réessayée au battement suivant.
      fastify.log.warn({ code: error instanceof Error ? error.name : null }, "Alertes prix : vérification de la nuit impossible");
    })
    .finally(() => {
      running = null;
    });
}

/** Démarre l'horloge (server.ts). Interrupteur éteint : rien. */
export function startNightPrices(fastify: FastifyInstance, everyMs: number = NIGHT_TICK_MS): boolean {
  if (!env.NIGHT_PRICE_CHECK_ENABLED || timer) return false;
  timer = setInterval(() => nightTick(fastify), everyMs);
  timer.unref?.();
  return true;
}

/** Tests seulement : arrête l'horloge et oublie la nuit. */
export async function resetNightPrices(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  while (running) await running;
  doneOn = null;
  misses.clear();
}
