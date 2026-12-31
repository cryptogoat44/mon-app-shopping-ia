// Alertes prix et stock (lot 2, migration 0036 ; nouvelle version, 0041) :
// ce que les routes demandent à la base — les réglages « Alertes prix et
// stock » et « Aider les autres membres », le suivi de chaque envie
// (wish_tracking), la cloche et son seuil (wish_watches) et les signalements
// « Plus disponible ». Sans 0041 (wishAlertsSchema.ts), rien de tout cela
// n'est lu ni écrit : chaque fonction se tait ou répond « indisponible ».
//
// Le suivi d'une envie est créé par trackNewWish, appelée par CHAQUE chemin
// qui crée une envie (POST /api/wishlist, « Garder » une envie d'un ami ;
// tests/alertesPrixChemins.test.ts vérifie qu'aucun chemin ne l'oublie), puis,
// pour les envies d'avant, par le script de rattrapage
// (scripts/rattraper-suivi-envies-dev.ts) ou à la première lecture de leur cloche.
// - L'empreinte « même pièce » vient du lien de la boutique (lib/alertKeys.ts) ;
//   la base n'en garde que l'empreinte (plus aucun nom de boutique sur le
//   suivi : l'hôte de la boutique est déjà dans l'empreinte).
// - Dernier prix vu de départ : celui que le SERVEUR a rangé pour la
//   proposition d'origine (product_matches), daté de sa recherche, jamais
//   celui envoyé par l'app. Sans proposition (envie à la main, « Garder »),
//   devise inconnue, ou proposition rangée avant le 4 novembre 2026 (elle a
//   pu recevoir « EUR » par défaut quand la devise manquait) : aucun.
// - Baisse de prix (0041) : un seuil choisi par le membre sur la cloche
//   (« Prévenez-moi si le prix passe sous… »), pré-rempli avec le dernier prix
//   vu dans son pays et sa devise ; sans prix connu, le premier prix vu le
//   devient. Une alerte seulement quand un prix passe sous le seuil (la base
//   le retient : une alerte par passage).
// - La cloche dit le dernier état de stock connu, en direct (décision du
//   fondateur : savoir tout de suite qu'une pièce revient est le but) ; jamais
//   qui a cherché, acheté ou signalé la pièce (personne n'est gardé avec le
//   suivi ni avec une alerte).
// Garde-fous (migrations 0040 et 0041) :
// - le pays du membre (sa recherche, à la création de l'envie) est gardé sur
//   le suivi : le seuil n'est fixé et comparé qu'avec les observations de ce
//   pays et de sa devise ;
// - « Je l'ai achetée » marque achetées toutes les envies du membre de la
//   même pièce (markPurchase) — et ne sert à rien d'autre (aucune comparaison
//   avec les envies des autres membres) ; la pièce retirée du Vault, elles ne
//   le sont plus, sauf si une autre pièce du Vault est la même (forgetPurchase) ;
// - « Plus disponible » ne touche les envies des autres qu'une fois la pièce
//   signalée par 3 membres différents d'affilée depuis le même pays
//   (wish_stock_report : le pays de la recherche part avec le signalement) ;
// - le stock se compare pays par pays, comme les prix : un suivi sans pays
//   prend celui de la recherche en cours quand la personne règle sa cloche ;
// - « Aider les autres membres » coupé : ses recherches et ses signalements
//   ne servent qu'à ses propres envies (la base lit ce réglage).
// Journal : des codes, jamais un compte, un titre ni une adresse.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { alertCurrency, COUNTRY_CURRENCIES, SEARCH_COUNTRIES, WISH_ALERT_RULES, STOCK_STATES, type KeptMatchAlert, type WishAlertNews, type WishAlertState, type WishAlertsStatus } from "@monapp/shared-types";
import { ALERT_KEY_VERSION, trackingKeyOf, type TrackingKey } from "./alertKeys.js";
import { keptMatchIds } from "./keptPieces.js";
import { forgetAlertsOnlyDevices, pushAvailable } from "./push.js";
import { chunks, readAll } from "./pagedReads.js";
import { DatabaseReadError, parseDbRows } from "./validation.js";
import { wishAlertsReady } from "./wishAlertsSchema.js";

export { wishAlertsReady } from "./wishAlertsSchema.js";

type Db = FastifyInstance;

/** Écriture impossible (le message ne dit jamais rien de la personne). */
export class WishAlertsStoreError extends Error {}

/** Le jour (heure de Paris) d'un instant, « AAAA-MM-JJ » ; null s'il est illisible. */
export function parisDay(value: string | Date): string | null {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

// ---- Réglages « Alertes prix et stock » et « Aider les autres membres » ----

// help_others (0041) absent d'une ligne lue : son défaut, allumé.
const SETTINGS_ROW = z.object({ price_alerts_enabled: z.boolean(), help_others: z.boolean().nullable().optional() });

async function readAlertSettings(fastify: Db, userId: string): Promise<{ enabled: boolean; helpOthers: boolean }> {
  const { data, error } = await fastify.supabaseAdmin.from("profiles").select("price_alerts_enabled, help_others").eq("id", userId).maybeSingle();
  if (error) throw new DatabaseReadError("Réglages des alertes illisibles");
  const row = SETTINGS_ROW.safeParse(data);
  // Illisible : les valeurs par défaut (alertes coupées, aide allumée).
  return row.success ? { enabled: row.data.price_alerts_enabled, helpOthers: row.data.help_others ?? true } : { enabled: false, helpOthers: true };
}

/** L'état des alertes pour cette personne. Sans 0041 : tout faux (l'app cache tout). */
export async function wishAlertsStatus(fastify: Db, userId: string): Promise<WishAlertsStatus> {
  if (!(await wishAlertsReady(fastify))) return { available: false, enabled: false, helpOthers: true, push: false };
  const [settings, push] = await Promise.all([readAlertSettings(fastify, userId), pushAvailable(fastify)]);
  return { available: true, enabled: settings.enabled, helpOthers: settings.helpOthers, push };
}

/** Ce que la personne change dans les réglages des alertes (au moins un). */
export interface AlertSettingsChoice {
  enabled?: boolean;
  helpOthers?: boolean;
}

/** Enregistre les réglages. « Alertes prix et stock » coupé : les appareils
 * gardés pour les seules alertes (notifications des messages coupées, et
 * aucune sorte d'activité allumée, migration 0051) sont oubliés — un appareil
 * ne reste enregistré que tant que les messages, les alertes OU une sorte
 * d'activité sont allumés. « Aider les autres membres » ne touche qu'à ce que
 * ses recherches et ses signalements font pour les autres (la base le lit). */
export async function saveWishAlertSettings(fastify: Db, userId: string, choice: AlertSettingsChoice): Promise<void> {
  const values = {
    ...(choice.enabled !== undefined ? { price_alerts_enabled: choice.enabled } : {}),
    ...(choice.helpOthers !== undefined ? { help_others: choice.helpOthers } : {}),
  };
  if (Object.keys(values).length === 0) return;
  const { error } = await fastify.supabaseAdmin
    .from("profiles")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", userId);
  if (error) throw new WishAlertsStoreError("Réglages des alertes non enregistrés");
  if (choice.enabled !== false) return;
  try {
    await forgetAlertsOnlyDevices(fastify, userId);
  } catch {
    throw new WishAlertsStoreError("Appareils des seules alertes non oubliés");
  }
}

/** Allume ou coupe l'interrupteur « Alertes prix et stock ». */
export async function setWishAlertsEnabled(fastify: Db, userId: string, enabled: boolean): Promise<void> {
  await saveWishAlertSettings(fastify, userId, { enabled });
}

// ---- Suivi d'une envie (wish_tracking) ----

/** Une envie qui vient d'être créée (ou une ancienne, au rattrapage). */
export interface WishForTracking {
  id: string;
  userId: string;
  merchantUrl: string | null;
  merchantName: string | null;
  productMatchId: string | null;
}

const MATCH_REFERENCE_ROW = z.object({
  price_min: z.union([z.string(), z.number()]).nullable(),
  currency: z.string().nullable(),
  merchant_name: z.string().nullable(),
  created_at: z.string(),
});

/** Le dernier prix vu de départ (celui de la proposition d'origine), dans le
 * pays et la devise du membre : il pré-remplit le seuil de la cloche. */
interface LastSeen {
  last_price: number;
  last_currency: string;
  last_country: string;
  last_seen_on: string;
}

/** Avant cet instant (le 4 novembre 2026, minuit à Paris : lendemain de la
 * mise en ligne de 2e258d9), une proposition sans devise était rangée avec
 * « EUR » par défaut : son prix ne sert jamais de dernier prix vu. */
export const RELIABLE_MATCH_CURRENCY_SINCE = "2026-11-03T23:00:00Z";

/** La proposition d'origine telle que le serveur l'a rangée : son prix (s'il
 * est sûr, et dans la devise du pays de la personne) et le nom de sa
 * boutique. `country` : pays de la recherche de la personne (lib/locale.ts) ;
 * null (rattrapage, envie d'avant 0036) : aucun prix. */
async function readOriginMatch(fastify: Db, matchId: string, country: string | null): Promise<{ lastSeen: LastSeen | null; merchantName: string | null } | null> {
  const { data, error } = await fastify.supabaseAdmin.from("product_matches").select("price_min, currency, merchant_name, created_at").eq("id", matchId).maybeSingle();
  if (error) throw new DatabaseReadError("Proposition d'origine illisible");
  const row = MATCH_REFERENCE_ROW.safeParse(data);
  if (!row.success) return null;
  const price = row.data.price_min === null ? null : Number(row.data.price_min);
  const currency = alertCurrency(row.data.currency, country);
  const day = parisDay(row.data.created_at);
  const reliable = Date.parse(row.data.created_at) >= Date.parse(RELIABLE_MATCH_CURRENCY_SINCE);
  const local = country !== null && currency !== null && COUNTRY_CURRENCIES[country] === currency;
  const usable = reliable && local && price !== null && Number.isFinite(price) && price > 0 && currency !== null && country !== null && day !== null;
  return {
    lastSeen: usable ? { last_price: Math.round(price * 100) / 100, last_currency: currency, last_country: country, last_seen_on: day } : null,
    merchantName: row.data.merchant_name,
  };
}

/** Un pays de recherche pris en charge par les alertes (lib/locale.ts,
 * SEARCH_COUNTRIES), sinon null : le pays d'un signalement « Plus
 * disponible » (0041 : les séries se comptent pays par pays), celui gardé sur
 * le suivi d'une envie. */
export function alertSearchCountry(country: string | null): string | null {
  return country !== null && (SEARCH_COUNTRIES as readonly string[]).includes(country) ? country : null;
}
const memberCountry = alertSearchCountry;

/** La ligne de suivi d'une envie (sans écrire). `country` : le pays de la
 * recherche de la personne, gardé sur le suivi (member_country, 0040) ; null
 * (rattrapage, envie d'avant 0036) : aucun, la première observation avec un
 * prix donnera le sien. */
export async function trackingRowFor(fastify: Db, wish: WishForTracking, country: string | null): Promise<Record<string, unknown>> {
  const origin = wish.productMatchId ? await readOriginMatch(fastify, wish.productMatchId, country) : null;
  const key = trackingKeyOf(wish.merchantUrl, origin?.merchantName ?? wish.merchantName);
  const member = memberCountry(country);
  return {
    wishlist_item_id: wish.id,
    user_id: wish.userId,
    match_key_hash: key?.hash ?? null,
    key_version: ALERT_KEY_VERSION,
    // Plus de nom de boutique sur le suivi (0041) : l'empreinte du lien
    // contient déjà l'hôte de la boutique. Le nom gardé pour une envie créée
    // à la main vient du domaine du lien (« boutique-essai.example »,
    // « stories.com ») et ne ressemble pas toujours à celui que Google affiche
    // (« Boutique Essai », « & Other Stories ») : le comparer faisait manquer
    // toutes les observations de ces envies. Écrit à null, rattrapage compris.
    merchant_key: null,
    ...(member ? { member_country: member } : {}),
    ...(key && origin?.lastSeen ? origin.lastSeen : {}),
  };
}

/** Crée le suivi d'une nouvelle envie (une seule fois : déjà là, rien ne
 * change). Ne lève jamais d'erreur et ne fait jamais échouer la création de
 * l'envie : un échec est journalisé (code seulement), le rattrapage s'en chargera. */
export async function trackNewWish(fastify: Db, log: FastifyBaseLogger, wish: WishForTracking, country: string | null): Promise<void> {
  try {
    if (!(await wishAlertsReady(fastify))) return;
    const row = await trackingRowFor(fastify, wish, country);
    const { error } = await fastify.supabaseAdmin.from("wish_tracking").insert(row);
    // Déjà suivie (envie déjà gardée, deux demandes simultanées) : rien à faire.
    if (error && error.code !== "23505") log.warn({ code: error.code ?? null }, "Alertes prix : suivi de l'envie non créé");
  } catch (error) {
    log.warn({ code: error instanceof Error ? error.name : null }, "Alertes prix : suivi de l'envie non créé");
  }
}

const WISH_ROW = z.object({
  id: z.guid(),
  user_id: z.guid(),
  merchant_url: z.string().nullable(),
  merchant_name: z.string().nullable(),
  product_match_id: z.guid().nullable(),
});

/** L'envie de la personne (null : inexistante ou d'une autre personne). */
export async function readOwnWish(fastify: Db, userId: string, wishId: string): Promise<WishForTracking | null> {
  const { data, error } = await fastify.supabaseAdmin
    .from("wishlist_items")
    .select("id, user_id, merchant_url, merchant_name, product_match_id")
    .eq("id", wishId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new DatabaseReadError("Envie illisible");
  const row = WISH_ROW.safeParse(data);
  if (!row.success) return null;
  return { id: row.data.id, userId: row.data.user_id, merchantUrl: row.data.merchant_url, merchantName: row.data.merchant_name, productMatchId: row.data.product_match_id };
}

const AMOUNT = z.union([z.number(), z.string()]).transform((value) => Number(value));

const TRACKING_ROW = z.object({
  wishlist_item_id: z.guid(),
  match_key_hash: z.string().nullable(),
  merchant_key: z.string().nullable(),
  stock_state: z.enum(STOCK_STATES),
  // Migration 0040 : le jour où la personne a acheté cette pièce (même empreinte).
  bought_on: z.string().nullable(),
  // Le pays du membre, et le dernier prix vu dans ce pays (pré-remplit le seuil).
  member_country: z.string().nullable(),
  last_price: AMOUNT.nullable(),
  last_currency: z.string().nullable(),
  last_country: z.string().nullable(),
});
type TrackingRow = z.infer<typeof TRACKING_ROW>;
const TRACKING_COLUMNS = "wishlist_item_id, match_key_hash, merchant_key, stock_state, bought_on, member_country, last_price, last_currency, last_country";

async function readTracking(fastify: Db, userId: string, wishId: string): Promise<TrackingRow | null> {
  const rows = parseDbRows(
    z.array(TRACKING_ROW),
    await fastify.supabaseAdmin.from("wish_tracking").select(TRACKING_COLUMNS).eq("user_id", userId).eq("wishlist_item_id", wishId).limit(1),
    "Suivi d'une envie"
  );
  return rows[0] ?? null;
}

/** Le suivi d'une envie de la personne, créé s'il manque. null : l'envie
 * n'existe pas pour elle. Créé ici, c'est une envie d'avant 0036 (ou dont le
 * suivi n'a pas pu être créé) : comme au rattrapage, aucun prix de départ —
 * le pays de sa recherche n'est connu nulle part, et sa proposition d'origine
 * a pu ranger une devise par défaut. Le choix de qui passe en premier (le
 * rattrapage ou la fiche de l'envie) ne change donc rien. */
export async function ensureTracking(fastify: Db, log: FastifyBaseLogger, userId: string, wishId: string): Promise<TrackingRow | null> {
  const found = await readTracking(fastify, userId, wishId);
  if (found) return found;
  const wish = await readOwnWish(fastify, userId, wishId);
  if (!wish) return null;
  await trackNewWish(fastify, log, wish, null);
  return (
    (await readTracking(fastify, userId, wishId)) ?? {
      wishlist_item_id: wishId,
      match_key_hash: null,
      merchant_key: null,
      stock_state: "unknown",
      bought_on: null,
      member_country: null,
      last_price: null,
      last_currency: null,
      last_country: null,
    }
  );
}

/** Parmi ces envies de la personne, celles dont la proposition d'origine est
 * dans son Vault (règle de 0036) : aucune alerte ne part pour elles
 * (wish_observe, wish_alerts_claim), la cloche est donc cachée. Lecture
 * impossible : aucune (la cloche reste, comme avant). Les envies de la même
 * pièce achetée depuis un autre résultat sont, elles, notées sur leur suivi
 * (bought_on, 0040 ; isBought). */
async function boughtWishIds(fastify: Db, userId: string, wishIds: readonly string[]): Promise<Set<string>> {
  const matchByWish = new Map<string, string>();
  for (const part of chunks(wishIds)) {
    const { data, error } = await fastify.supabaseAdmin.from("wishlist_items").select("id, product_match_id").eq("user_id", userId).in("id", part);
    const rows = z.array(z.object({ id: z.string(), product_match_id: z.string().nullable() })).safeParse(data);
    if (error || !rows.success) return new Set();
    for (const row of rows.data) if (row.product_match_id) matchByWish.set(row.id, row.product_match_id);
  }
  if (matchByWish.size === 0) return new Set();
  const bought = new Set(await keptMatchIds(fastify, "vault_items", userId, [...new Set(matchByWish.values())]));
  return new Set([...matchByWish].filter(([, matchId]) => bought.has(matchId)).map(([wishId]) => wishId));
}

/** La pièce de cette envie est-elle dans le Vault de la personne ? (même
 * proposition, ou même pièce achetée depuis un autre résultat : bought_on) */
export async function wishBought(fastify: Db, userId: string, wishId: string): Promise<boolean> {
  const tracking = await readTracking(fastify, userId, wishId);
  if (tracking?.bought_on) return true;
  return (await boughtWishIds(fastify, userId, [wishId])).has(wishId);
}

// ---- Cloche (wish_watches) ----

const WATCH_ROW = z.object({
  wishlist_item_id: z.guid(),
  notify_price_drop: z.boolean(),
  notify_restock: z.boolean(),
  notify_sold_out: z.boolean(),
  // Migration 0041 : le seuil de la baisse de prix.
  target_price: AMOUNT.nullable(),
  target_currency: z.string().nullable(),
  target_country: z.string().nullable(),
  // Faux par défaut dans la base (une cloche sans baisse de prix ne l'écrit pas).
  below_target: z.boolean().nullable(),
});
type WatchRow = z.infer<typeof WATCH_ROW>;
const WATCH_COLUMNS = "wishlist_item_id, notify_price_drop, notify_restock, notify_sold_out, target_price, target_currency, target_country, below_target";

/** Le pays des prix du membre pour cette envie : celui de sa recherche
 * (member_country), sinon celui du dernier prix vu, sinon `fallback` (le pays
 * de la recherche en cours, s'il est pris en charge). */
function alertCountry(tracking: Pick<TrackingRow, "member_country" | "last_country"> | null, fallback: string | null = null): string | null {
  return memberCountry(tracking?.member_country ?? null) ?? memberCountry(tracking?.last_country ?? null) ?? memberCountry(fallback);
}

/** Le dernier prix vu dans le pays et la devise du membre, ou null. */
function lastSeenPrice(tracking: TrackingRow | null, country: string | null): { price: number; currency: string } | null {
  if (!tracking || country === null || tracking.last_price === null || !Number.isFinite(tracking.last_price)) return null;
  const currency = COUNTRY_CURRENCIES[country] ?? null;
  if (tracking.last_country !== country || currency === null || tracking.last_currency !== currency) return null;
  return { price: tracking.last_price, currency };
}

/** `requestCountry` : le pays de la recherche en cours, pour un suivi qui
 * n'en connaît aucun (la devise du seuil est alors celle de ce pays, comme à
 * l'enregistrement de la cloche, qui le gardera sur le suivi). */
function toState(wishId: string, tracking: TrackingRow | null, watch: WatchRow | null, bought: boolean, requestCountry: string | null = null): WishAlertState {
  const country = alertCountry(tracking, requestCountry);
  const last = lastSeenPrice(tracking, country);
  return {
    wishlistItemId: wishId,
    trackable: Boolean(tracking?.match_key_hash),
    bought,
    priceDrop: watch?.notify_price_drop ?? false,
    restock: watch?.notify_restock ?? false,
    soldOut: watch?.notify_sold_out ?? false,
    stock: tracking?.stock_state ?? "unknown",
    targetPrice: watch?.target_price ?? null,
    targetCurrency: watch?.target_currency ?? (country !== null ? (COUNTRY_CURRENCIES[country] ?? null) : null),
    lastPrice: last?.price ?? null,
    lastCurrency: last?.currency ?? null,
  };
}

async function readWatch(fastify: Db, userId: string, wishId: string): Promise<WatchRow | null> {
  const rows = parseDbRows(
    z.array(WATCH_ROW),
    await fastify.supabaseAdmin.from("wish_watches").select(WATCH_COLUMNS).eq("user_id", userId).eq("wishlist_item_id", wishId).limit(1),
    "Cloche d'une envie"
  );
  return rows[0] ?? null;
}

/** La cloche d'une envie de la personne (son suivi créé s'il manque) ; null :
 * envie introuvable. `requestCountry` : le pays de la recherche en cours. */
export async function readWishAlertState(fastify: Db, log: FastifyBaseLogger, userId: string, wishId: string, requestCountry: string | null = null): Promise<WishAlertState | null> {
  const tracking = await ensureTracking(fastify, log, userId, wishId);
  if (!tracking) return null;
  const [watch, boughtByMatch] = await Promise.all([readWatch(fastify, userId, wishId), boughtWishIds(fastify, userId, [wishId])]);
  return toState(wishId, tracking, watch, Boolean(tracking.bought_on) || boughtByMatch.has(wishId), requestCountry);
}

/** Au plus ce nombre d'envies dans GET /api/alerts/wishes. */
export const MAX_ALERT_STATES = 1000;

/** La cloche de chacune des envies suivies de la personne (envies avec un
 * suivi ou une cloche). `requestCountry` : le pays de la recherche en cours. */
export async function readWishAlertStates(fastify: Db, userId: string, requestCountry: string | null = null): Promise<WishAlertState[]> {
  const [trackings, watches] = await Promise.all([
    fastify.supabaseAdmin
      .from("wish_tracking")
      .select(TRACKING_COLUMNS)
      .eq("user_id", userId)
      .order("wishlist_item_id", { ascending: true })
      .limit(MAX_ALERT_STATES)
      .then((result) => parseDbRows(z.array(TRACKING_ROW), result, "Suivi des envies")),
    fastify.supabaseAdmin
      .from("wish_watches")
      .select(WATCH_COLUMNS)
      .eq("user_id", userId)
      .order("wishlist_item_id", { ascending: true })
      .limit(MAX_ALERT_STATES)
      .then((result) => parseDbRows(z.array(WATCH_ROW), result, "Cloches des envies")),
  ]);
  const trackingById = new Map(trackings.map((row) => [row.wishlist_item_id, row]));
  const watchById = new Map(watches.map((row) => [row.wishlist_item_id, row]));
  const ids = [...new Set([...trackingById.keys(), ...watchById.keys()])].sort().slice(0, MAX_ALERT_STATES);
  const bought = await boughtWishIds(fastify, userId, ids.filter((id) => trackingById.get(id)?.match_key_hash));
  return ids.map((id) => {
    const tracking = trackingById.get(id) ?? null;
    return toState(id, tracking, watchById.get(id) ?? null, Boolean(tracking?.bought_on) || bought.has(id), requestCountry);
  });
}

/** La cloche de chacune des propositions `matchIds` que la personne garde (une recherche relue, GET /api/searches/:id) :
 * une lecture seule, qui ne crée aucun suivi. `boughtMatchIds` : celles déjà dans son Vault, que la route vient de lire.
 * Sans pièce gardée ou sans les alertes : rien n'est lu. */
export async function readKeptMatchAlerts(
  fastify: Db,
  userId: string,
  matchIds: readonly string[],
  boughtMatchIds: readonly string[],
  requestCountry: string | null = null
): Promise<KeptMatchAlert[]> {
  if (matchIds.length === 0 || !(await wishAlertsReady(fastify))) return [];
  const states: KeptMatchAlert[] = [];
  for (const part of chunks(matchIds)) {
    const wishes = parseDbRows(
      z.array(z.object({ id: z.guid(), product_match_id: z.guid() })),
      await fastify.supabaseAdmin.from("wishlist_items").select("id, product_match_id").eq("user_id", userId).in("product_match_id", part),
      "Envies d'une recherche"
    );
    const ids = wishes.map((row) => row.id);
    if (ids.length === 0) continue;
    const [trackings, watches] = await Promise.all([
      fastify.supabaseAdmin
        .from("wish_tracking")
        .select(TRACKING_COLUMNS)
        .eq("user_id", userId)
        .in("wishlist_item_id", ids)
        .then((result) => parseDbRows(z.array(TRACKING_ROW), result, "Suivi des envies d'une recherche")),
      fastify.supabaseAdmin
        .from("wish_watches")
        .select(WATCH_COLUMNS)
        .eq("user_id", userId)
        .in("wishlist_item_id", ids)
        .then((result) => parseDbRows(z.array(WATCH_ROW), result, "Cloches des envies d'une recherche")),
    ]);
    const trackingById = new Map(trackings.map((row) => [row.wishlist_item_id, row]));
    const watchById = new Map(watches.map((row) => [row.wishlist_item_id, row]));
    for (const { id, product_match_id: matchId } of wishes) {
      const tracking = trackingById.get(id) ?? null;
      const bought = Boolean(tracking?.bought_on) || boughtMatchIds.includes(matchId);
      states.push({ ...toState(id, tracking, watchById.get(id) ?? null, bought, requestCountry), productMatchId: matchId });
    }
  }
  return states;
}

/** Ce que la personne a choisi sur la cloche d'une envie. `targetPrice` : le
 * seuil de la baisse de prix (absent : inchangé, ou pré-rempli s'il n'y en a
 * pas encore ; null : le dernier prix vu, ou le premier qui sera vu). */
export interface WatchChoice {
  priceDrop: boolean;
  restock: boolean;
  soldOut: boolean;
  targetPrice?: number | null;
}

/** Seuil impossible à enregistrer : le pays ou la devise du membre n'est pas connu. */
export class WishTargetUnknownCurrencyError extends Error {}

type TargetValues = { target_price: number | null; target_currency: string | null; target_country: string | null; below_target: boolean };

/** Le seuil à écrire, ou null : inchangé. Pré-rempli avec le dernier prix vu
 * (pays et devise du membre) quand la personne n'en donne pas ; sans prix
 * connu, aucun (le premier prix vu le deviendra, wish_observe). below_target
 * dit si le dernier prix vu est déjà sous le seuil : l'alerte ne part qu'au
 * prochain passage sous lui. */
function targetValues(choice: WatchChoice, existing: WatchRow | null, tracking: TrackingRow | null, requestCountry: string | null): TargetValues | null {
  if (!choice.priceDrop) return null;
  if (choice.targetPrice === undefined && existing?.target_price != null) return null;
  const country = alertCountry(tracking, requestCountry);
  const last = lastSeenPrice(tracking, country);
  const price = typeof choice.targetPrice === "number" ? Math.round(choice.targetPrice * 100) / 100 : (last?.price ?? null);
  if (price === null) return { target_price: null, target_currency: null, target_country: null, below_target: false };
  const currency = country !== null ? (COUNTRY_CURRENCIES[country] ?? null) : null;
  if (country === null || currency === null) throw new WishTargetUnknownCurrencyError("Seuil : pays ou devise inconnus");
  return { target_price: price, target_currency: currency, target_country: country, below_target: last !== null && Math.round(last.price * 100) < Math.round(price * 100) };
}

/** Enregistre la cloche (et son seuil) ; tout coupé : la cloche est retirée.
 * `tracking` : le suivi de l'envie ; `requestCountry` : le pays de la
 * recherche en cours, pour un suivi qui n'en connaît aucun : il est alors
 * gardé sur le suivi (member_country) dans le même enregistrement, pour que
 * les prix et le stock de ce pays soient ceux comparés ensuite (wish_observe). */
export async function saveWatch(fastify: Db, userId: string, wishId: string, choice: WatchChoice, tracking: TrackingRow | null = null, requestCountry: string | null = null): Promise<void> {
  const db = fastify.supabaseAdmin;
  if (!choice.priceDrop && !choice.restock && !choice.soldOut) {
    const { error } = await db.from("wish_watches").delete().eq("user_id", userId).eq("wishlist_item_id", wishId);
    if (error) throw new WishAlertsStoreError("Cloche non retirée");
    return;
  }
  const existing = await readWatch(fastify, userId, wishId);
  const target = targetValues(choice, existing, tracking, requestCountry);
  const pinned = alertCountry(tracking) === null ? memberCountry(requestCountry) : null;
  if (tracking && pinned !== null) {
    const { error } = await db.from("wish_tracking").update({ member_country: pinned }).eq("user_id", userId).eq("wishlist_item_id", wishId).is("member_country", null);
    if (error) throw new WishAlertsStoreError("Pays du suivi non enregistré");
  }
  const values = {
    notify_price_drop: choice.priceDrop,
    notify_restock: choice.restock,
    notify_sold_out: choice.soldOut,
    ...(target ?? {}),
    updated_at: new Date().toISOString(),
  };
  const refresh = async (): Promise<boolean> => {
    const updated = await db.from("wish_watches").update(values).eq("user_id", userId).eq("wishlist_item_id", wishId).select("wishlist_item_id");
    if (updated.error) throw new WishAlertsStoreError("Cloche non mise à jour");
    return parseDbRows(z.array(z.object({ wishlist_item_id: z.string() })), updated, "Cloche mise à jour").length > 0;
  };
  if (await refresh()) return;
  const inserted = await db.from("wish_watches").insert({ wishlist_item_id: wishId, user_id: userId, ...values });
  // Deux demandes simultanées : la base n'en garde qu'une.
  if (inserted.error?.code === "23505" && (await refresh())) return;
  if (inserted.error) throw new WishAlertsStoreError("Cloche non enregistrée");
}

// ---- Nouveautés dans l'app (lot « alertes visibles ») ----
// Les alertes de la personne des 30 derniers jours, montrées en tête de ses
// Envies. Une simple lecture : rien n'est écrit (ce qui est « vu » est gardé
// sur l'appareil). L'expiration du 3e jour (wish_alerts_claim) ne fait que
// passer l'alerte « expirée » pour l'ENVOI : la ligne reste jusqu'à la purge
// des 30 jours, et l'app la montre. Seules les siennes (user_id), seulement
// baisse de prix et retour en stock (« Épuisé » est caché dans l'app), jamais
// une alerte périmée, désactivée ou limitée ; et seulement si elle est encore
// vraie aujourd'hui, comme la revérification de l'envoi : cloche de cette
// sorte allumée, pièce pas achetée, prix toujours sous le seuil et pièce pas
// épuisée (baisse ; le seuil renvoyé est celui d'aujourd'hui, pas celui du
// jour de l'alerte), pièce en stock (retour). Une seule ligne par envie et par
// sorte (la plus récente). Ainsi la mention « Baisse de prix » de la grille et
// le bandeau ne se contredisent jamais.

/** Au plus ce nombre de nouveautés renvoyées. */
export const MAX_WISH_ALERT_NEWS = 20;
/** Au plus ce nombre d'alertes lues avant le tri (bornée). */
const NEWS_READ_LIMIT = 200;
/** États montrés : en attente, envoyée, expirée (envoi seulement). */
const NEWS_STATUSES = ["pending", "sent", "expired"] as const;
const NEWS_KINDS = ["price_drop", "restock"] as const;

const NEWS_EVENT_ROW = z.object({
  id: z.guid(),
  wishlist_item_id: z.guid(),
  kind: z.enum(NEWS_KINDS),
  old_price: AMOUNT.nullable(),
  new_price: AMOUNT.nullable(),
  currency: z.string().nullable(),
  created_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
// Croquis 44 (16 décembre 2026) : la proposition d'origine de l'Envie (colonne qui existe depuis le lot 5), lue en même
// temps, pour la mention « baisse de prix » des cases de « Récemment spottées ». Aucune migration.
const NEWS_WISH_ROW = z.object({ id: z.guid(), title: z.string(), merchant_name: z.string().nullable(), product_match_id: z.string().nullable().optional() });
const NEWS_TRACKING_ROW = z.object({ wishlist_item_id: z.guid(), stock_state: z.enum(STOCK_STATES), bought_on: z.string().nullable() });
const NEWS_WATCH_ROW = z.object({
  wishlist_item_id: z.guid(),
  notify_price_drop: z.boolean(),
  notify_restock: z.boolean(),
  below_target: z.boolean().nullable(),
  target_price: AMOUNT.nullable(),
  target_currency: z.string().nullable(),
});

/** Le jour (Paris) `days` jours avant `today` (« AAAA-MM-JJ »). */
function daysBefore(today: string, days: number): string {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** Les nouveautés de la personne (au plus MAX_WISH_ALERT_NEWS, les plus
 * récentes d'abord). Sans 0041 : aucune. `now` : pour les tests seulement. */
export async function readWishAlertNews(fastify: Db, userId: string, now: Date = new Date()): Promise<WishAlertNews[]> {
  if (!(await wishAlertsReady(fastify))) return [];
  const today = parisDay(now);
  if (today === null) return [];
  const db = fastify.supabaseAdmin;
  const events = parseDbRows(
    z.array(NEWS_EVENT_ROW),
    await db
      .from("wish_alert_events")
      .select("id, wishlist_item_id, kind, old_price, new_price, currency, created_on")
      .eq("user_id", userId)
      .in("kind", [...NEWS_KINDS])
      .in("status", [...NEWS_STATUSES])
      .gte("created_on", daysBefore(today, WISH_ALERT_RULES.retentionDays))
      .order("created_on", { ascending: false })
      .order("id", { ascending: false })
      .limit(NEWS_READ_LIMIT),
    "Nouveautés des envies"
  );
  // La plus récente par envie et par sorte.
  const latest = new Map<string, z.infer<typeof NEWS_EVENT_ROW>>();
  for (const event of events) {
    if (event.created_on > today) continue;
    const key = `${event.wishlist_item_id}:${event.kind}`;
    if (!latest.has(key)) latest.set(key, event);
  }
  const ids = [...new Set([...latest.values()].map((event) => event.wishlist_item_id))];
  if (ids.length === 0) return [];
  const [wishes, trackings, watches, boughtByMatch] = await Promise.all([
    db.from("wishlist_items").select("id, title, merchant_name, product_match_id").eq("user_id", userId).in("id", ids).then((result) => parseDbRows(z.array(NEWS_WISH_ROW), result, "Envies des nouveautés")),
    db.from("wish_tracking").select("wishlist_item_id, stock_state, bought_on").eq("user_id", userId).in("wishlist_item_id", ids).then((result) => parseDbRows(z.array(NEWS_TRACKING_ROW), result, "Suivi des nouveautés")),
    db.from("wish_watches").select("wishlist_item_id, notify_price_drop, notify_restock, below_target, target_price, target_currency").eq("user_id", userId).in("wishlist_item_id", ids).then((result) => parseDbRows(z.array(NEWS_WATCH_ROW), result, "Cloches des nouveautés")),
    boughtWishIds(fastify, userId, ids),
  ]);
  const wishById = new Map(wishes.map((row) => [row.id, row]));
  const trackingById = new Map(trackings.map((row) => [row.wishlist_item_id, row]));
  const watchById = new Map(watches.map((row) => [row.wishlist_item_id, row]));
  const news: WishAlertNews[] = [];
  for (const event of latest.values()) {
    const wish = wishById.get(event.wishlist_item_id);
    const tracking = trackingById.get(event.wishlist_item_id);
    const watch = watchById.get(event.wishlist_item_id);
    if (!wish || !tracking || !watch || tracking.bought_on || boughtByMatch.has(event.wishlist_item_id)) continue;
    if (event.kind === "price_drop") {
      const priced = event.old_price !== null && event.new_price !== null && event.currency !== null && /^[A-Z]{3}$/.test(event.currency) && event.new_price < event.old_price;
      if (!priced || !watch.notify_price_drop || watch.below_target !== true || tracking.stock_state === "sold_out") continue;
      // L'écart se mesure avec le seuil d'AUJOURD'HUI (celui de la cloche),
      // pas celui du jour de l'alerte : seuil changé depuis, même devise et
      // prix vu toujours dessous, sinon la ligne n'est pas montrée.
      const threshold = watch.target_price;
      if (threshold === null || !(threshold > 0) || watch.target_currency !== event.currency || Math.round(event.new_price! * 100) >= Math.round(threshold * 100)) continue;
    } else if (!watch.notify_restock || tracking.stock_state !== "in_stock") {
      continue;
    }
    news.push({
      id: event.id,
      wishlistItemId: event.wishlist_item_id,
      kind: event.kind,
      title: wish.title,
      merchantName: wish.merchant_name,
      price: event.kind === "price_drop" ? event.new_price : null,
      threshold: event.kind === "price_drop" ? watch.target_price : null,
      currency: event.kind === "price_drop" ? event.currency : null,
      seenOn: event.created_on,
      productMatchId: wish.product_match_id ?? null,
    });
    if (news.length >= MAX_WISH_ALERT_NEWS) break;
  }
  return news;
}

// ---- « Plus disponible » (stock_reports) ----

const REPORT_ROWS = z.array(z.object({ allowed: z.boolean(), matched: z.number().int().nonnegative() })).length(1);

/** Signalement « Plus disponible » d'une pièce (son empreinte) par la
 * personne, depuis le pays de sa recherche (`country` : un pays pris en
 * charge, sinon null). Le signalement garde son auteur et ce pays, dans sa
 * propre table (limite du jour, série, export, effacé à 30 jours), jamais lié
 * à une alerte. Ses envies de la même pièce passent « épuisée » ; celles des
 * autres membres de ce pays seulement une fois la pièce signalée par 3
 * membres différents d'affilée depuis ce pays, qui aident les autres (0041) ;
 * sans pays, il ne compte dans aucune série ; « Aider les autres membres »
 * coupé : seulement les siennes, et il ne compte pas (la base lit le
 * réglage). « limited » : 20 signalements déjà aujourd'hui (heure de Paris). */
export async function reportSoldOut(fastify: Db, userId: string, key: Pick<TrackingKey, "hash" | "merchant">, country: string | null): Promise<"reported" | "limited"> {
  const { data, error } = await fastify.supabaseAdmin.rpc("wish_stock_report", {
    p_user_id: userId,
    p_key: key.hash,
    p_merchant: key.merchant,
    p_daily_cap: WISH_ALERT_RULES.stockReportsPerDay,
    p_country: alertSearchCountry(country),
  });
  if (error) throw new WishAlertsStoreError("Signalement « Plus disponible » non enregistré");
  const parsed = REPORT_ROWS.safeParse(data);
  if (!parsed.success) throw new WishAlertsStoreError("Signalement « Plus disponible » : réponse illisible");
  return parsed.data[0]!.allowed ? "reported" : "limited";
}

// ---- « Je l'ai achetée » : toutes les envies de la même pièce (0040) ----

const MATCH_KEY_ROW = z.object({ id: z.guid(), merchant_url: z.string().nullable(), merchant_name: z.string().nullable() });

async function setBought(fastify: Db, userId: string, key: Pick<TrackingKey, "hash" | "merchant">, bought: boolean): Promise<void> {
  const { error } = await fastify.supabaseAdmin.rpc("wish_mark_bought", { p_user_id: userId, p_key: key.hash, p_merchant: key.merchant, p_bought: bought });
  if (error) throw new WishAlertsStoreError("Envies achetées non notées");
}

/** « Je l'ai achetée » sur une proposition : toutes les envies de la personne
 * de la même pièce (même empreinte, même boutique quand les deux en ont une)
 * sont notées achetées — plus aucune alerte pour elles, cloche cachée. C'est
 * tout : un achat ne sert jamais aux alertes des autres membres (0041). Ne
 * lève jamais d'erreur ; false : rien n'a pu être noté. Sans les alertes
 * (0041 absente) : rien à noter. */
export async function markPurchase(fastify: Db, log: FastifyBaseLogger, userId: string, match: { merchantUrl: string | null; merchantName: string | null }): Promise<boolean> {
  try {
    if (!(await wishAlertsReady(fastify))) return true;
    const key = trackingKeyOf(match.merchantUrl, match.merchantName);
    if (!key) return true;
    await setBought(fastify, userId, key, true);
    return true;
  } catch (error) {
    log.warn({ code: error instanceof Error ? error.name : null }, "Alertes prix : envies achetées non notées");
    return false;
  }
}

/** La pièce d'une proposition a quitté le Vault : les envies de la personne de
 * la même pièce ne sont plus « achetées », sauf si une autre pièce de son
 * Vault a la même empreinte. Ne lève jamais d'erreur (journalisé, code seulement). */
export async function forgetPurchase(fastify: Db, log: FastifyBaseLogger, userId: string, matchId: string): Promise<void> {
  try {
    if (!(await wishAlertsReady(fastify))) return;
    const db = fastify.supabaseAdmin;
    const removed = parseDbRows(z.array(MATCH_KEY_ROW), await db.from("product_matches").select("id, merchant_url, merchant_name").eq("id", matchId).limit(1), "Proposition retirée du Vault")[0];
    const key = removed ? trackingKeyOf(removed.merchant_url, removed.merchant_name) : null;
    if (!key) return;
    const kept = parseDbRows(
      z.array(z.object({ product_match_id: z.guid() })),
      await db.from("vault_items").select("product_match_id").eq("user_id", userId).not("product_match_id", "is", null).limit(MAX_ALERT_STATES),
      "Pièces du Vault"
    );
    const matchIds = [...new Set(kept.map((row) => row.product_match_id))];
    for (const part of chunks(matchIds)) {
      const rows = parseDbRows(z.array(MATCH_KEY_ROW), await db.from("product_matches").select("id, merchant_url, merchant_name").in("id", part), "Propositions du Vault");
      if (rows.some((row) => trackingKeyOf(row.merchant_url, row.merchant_name)?.hash === key.hash)) return;
    }
    await setBought(fastify, userId, key, false);
  } catch (error) {
    log.warn({ code: error instanceof Error ? error.name : null }, "Alertes prix : envies achetées non remises");
  }
}

// ---- Rattrapage des envies d'avant 0036 (scripts/rattraper-suivi-envies-dev.ts) ----

const BACKFILL_WISH_ROW = WISH_ROW;
const BACKFILL_TRACKING_ROWS = z.array(z.object({ wishlist_item_id: z.guid(), key_version: z.number().int() }));

/** Bilan du rattrapage : des nombres. */
export interface BackfillSummary {
  scanned: number;
  created: number;
  updated: number;
  unchanged: number;
}

/** Crée le suivi des envies qui n'en ont pas, et recalcule l'empreinte de
 * celles dont la version est plus ancienne (ALERT_KEY_VERSION : 2 depuis
 * 0041, le lien normalisé de la boutique). Rejouable sans effet. Les envies
 * sont lues page après page (lib/pagedReads.ts). */
const BACKFILL_LOCALE_ROWS = z.array(z.object({ id: z.string(), locale: z.string().nullable() }));

export async function backfillWishTracking(fastify: Db): Promise<BackfillSummary> {
  const db = fastify.supabaseAdmin;
  const wishes = (
    await readAll<unknown>("Envies à suivre", () => db.from("wishlist_items").select("id, user_id, merchant_url, merchant_name, product_match_id", { count: "exact" }), [
      "created_at",
      "id",
    ])
  ).map((raw) => {
    const row = BACKFILL_WISH_ROW.parse(raw);
    return { id: row.id, userId: row.user_id, merchantUrl: row.merchant_url, merchantName: row.merchant_name, productMatchId: row.product_match_id };
  });
  const summary: BackfillSummary = { scanned: wishes.length, created: 0, updated: 0, unchanged: 0 };
  for (const part of chunks(wishes)) {
    const existing = parseDbRows(
      BACKFILL_TRACKING_ROWS,
      await db.from("wish_tracking").select("wishlist_item_id, key_version").in("wishlist_item_id", part.map((wish) => wish.id)),
      "Suivi déjà là"
    );
    const versions = new Map(existing.map((row) => [row.wishlist_item_id, row.key_version]));
    // Pays du membre (lot « durcissement des alertes ») : en français, la
    // recherche se fait toujours en France ; en anglais, la région n'est pas
    // connue ici (aucun pays, règle d'avant 0040).
    const locales = new Map(
      parseDbRows(
        BACKFILL_LOCALE_ROWS,
        await db.from("profiles").select("id, locale").in("id", [...new Set(part.map((wish) => wish.userId))]),
        "Langue des membres"
      ).map((row) => [row.id, row.locale])
    );
    for (const wish of part) {
      const version = versions.get(wish.id);
      if (version !== undefined && version >= ALERT_KEY_VERSION) {
        summary.unchanged += 1;
        continue;
      }
      const row = await trackingRowFor(fastify, wish, locales.get(wish.userId) === "fr" ? "fr" : null);
      if (version === undefined) {
        const { error } = await db.from("wish_tracking").insert(row);
        if (error && error.code !== "23505") throw new WishAlertsStoreError("Suivi d'une envie non créé");
        if (error) summary.unchanged += 1;
        else summary.created += 1;
      } else {
        const { error } = await db
          .from("wish_tracking")
          .update({ match_key_hash: row.match_key_hash, merchant_key: row.merchant_key, key_version: row.key_version, updated_at: new Date().toISOString() })
          .eq("wishlist_item_id", wish.id);
        if (error) throw new WishAlertsStoreError("Clé d'une envie non recalculée");
        summary.updated += 1;
      }
    }
  }
  return summary;
}
