// Alertes prix et stock (lot 2, migration 0036 ; nouvelle version, 0041) :
// l'envoi, sans tâche de fond (sauf la vérification de nuit, si elle est
// allumée : voir « Heures calmes »). Une alerte est due dès sa création par une
// observation (lib/wishObserve.ts) : décision du fondateur, le membre doit le
// savoir « à la seconde près ». Le passage d'envoi part donc JUSTE APRÈS
// l'observation qui l'a créée (sendWishAlertsNow), en arrière-plan après la
// réponse de la recherche — jamais en la ralentissant, toujours détaché de
// la requête qui l'a déclenché (journal racine, aucun compte : rien ne relie
// une alerte au membre qui a cherché). La notification ne dit jamais qui a
// cherché ou signalé la pièce : la base ne le garde nulle part.
//
// Les alertes restées en attente (pas d'appareil, notifications coupées,
// 5 déjà envoyées ce jour) partent par le passage déclenché par les routes
// fréquentes des membres connectés (fil, notifications, messages,
// préparation d'une recherche, Envies : scheduleWishAlertsFlush), au plus une
// fois par minute et par serveur. Un passage, par lots bornés, toujours par
// le même chemin atomique (deux serveurs n'envoient jamais la même alerte) :
// 1. wish_alerts_claim, dans la base, d'un bloc : expire les alertes le 3e
//    jour après leur création, désactive celles dont l'interrupteur ou la
//    cloche est coupé, revérifie chaque alerte (périmée si la baisse ou le
//    stock a disparu), garde pour le lendemain celles d'une personne qui en a
//    déjà reçu 5 ce jour de Paris, efface l'heure de toute réservation échue,
//    et réserve les autres ;
// 2. notifications coupées sur le serveur (PUSH_ENABLED) : seulement l'étape
//    d'entretien ; les alertes restent en attente et expireront ;
// 3. une notification par personne, générique, en « vous » : ni titre, ni
//    boutique, ni prix (« Baisse de prix sur l'une de vos Envies » ;
//    plusieurs envies : « Plusieurs de vos Envies ont du nouveau ») ; ses
//    données : l'identifiant de l'envie seulement (rien pour la notification
//    groupée), l'app charge tout le reste depuis le serveur. Juste avant de
//    la demander à Expo, ses alertes sont notées « peut-être envoyées »
//    (wish_alerts_mark_pushing) ;
// 4. acceptée par Expo : « envoyée » (wish_alerts_mark_sent, retenté 3 fois ;
//    la base ne garde que le jour d'envoi et efface la réservation). Refusée
//    par Expo, ou aucun appareil : la réservation est rendue
//    (wish_alerts_release) et l'alerte sera retentée, dans ses 3 jours. Issue
//    inconnue (délai dépassé, réponse illisible) ou envoi impossible à noter :
//    rien n'est rendu, et le passage suivant la note « envoyée »
//    (wish_alerts_claim) — jamais deux fois la même notification, au pire une
//    alerte perdue ;
// 5. une réservation laissée (envoi incertain, non noté, réservation non
//    rendue, passage interrompu) : un passage de ménage est prévu 16 minutes
//    après (scheduleLeaseCleanup), et un autre 16 minutes après le démarrage
//    du serveur ; la base efface alors l'heure exacte de toute réservation
//    échue, que l'alerte soit reprise ou non (point 6 : 15 minutes au plus).
// Heures calmes : quand le serveur vérifie les prix la nuit
// (NIGHT_PRICE_CHECK_ENABLED, lib/nightPrices.ts), aucune alerte ne part entre
// 22 h et 9 h (Paris), quelle que soit son origine : elle attend le matin, dans
// ses 3 jours. Éteint : les alertes partent à toute heure, comme avant.
// Journal racine : des nombres seulement, jamais un compte, une envie, un titre ni un prix.
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { WISH_ALERT_KINDS, type WishAlertKind } from "@monapp/shared-types";
import { env } from "../env.js";
import { pushAvailable, sendPush } from "./push.js";
import { wishAlertsReady } from "./wishAlertsSchema.js";

/** Au plus un passage d'envoi par minute et par serveur. */
export const FLUSH_INTERVAL_MS = 60_000;
/** Alertes réservées au plus par passage. */
export const FLUSH_BATCH = 50;
/** Heures calmes, heure de Paris : de 22 h à 9 h. */
export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 9;

/** L'heure qu'il est à Paris (0 à 23). */
export function parisHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(now));
}

/** Les alertes attendent-elles le matin ? Seulement quand le serveur vérifie les prix la nuit. */
export function alertsWaitForMorning(now: Date = new Date()): boolean {
  if (!env.NIGHT_PRICE_CHECK_ENABLED) return false;
  const hour = parisHour(now);
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}
/** Alertes et signalements effacés au plus par purge (chaque table). */
export const PURGE_BATCH = 500;
/** Essais pour noter un envoi (une panne passagère ne fait jamais renvoyer). */
export const MARK_SENT_ATTEMPTS = 3;
/** Un passage de ménage un peu après la durée d'une réservation (15 minutes). */
export const LEASE_CLEANUP_DELAY_MS = 16 * 60_000;

/** Ce que la base renvoie d'une alerte réservée (0041) : l'alerte, sa
 * sorte, l'envie et la langue de la personne, rien d'autre. */
const CLAIM_ROWS = z.array(
  z.object({
    event_id: z.guid(),
    user_id: z.guid(),
    wishlist_item_id: z.guid(),
    kind: z.enum(WISH_ALERT_KINDS),
    locale: z.string().nullable(),
  })
);

/** Une alerte réservée, prête à partir. */
export type ClaimedAlert = z.infer<typeof CLAIM_ROWS>[number];

/** Les alertes d'une même personne : une seule notification. */
export interface RecipientAlerts {
  userId: string;
  locale: "fr" | "en";
  alerts: ClaimedAlert[];
}

/** Regroupe les alertes réservées par personne, dans l'ordre de la file. */
export function groupByRecipient(alerts: readonly ClaimedAlert[]): RecipientAlerts[] {
  const groups = new Map<string, RecipientAlerts>();
  for (const alert of alerts) {
    const group = groups.get(alert.user_id);
    if (group) group.alerts.push(alert);
    else groups.set(alert.user_id, { userId: alert.user_id, locale: alert.locale === "en" ? "en" : "fr", alerts: [alert] });
  }
  return [...groups.values()];
}

/** Les textes des notifications : génériques, en « vous », sans titre, ni
 * boutique, ni prix (la fiche de l'envie, chargée depuis le serveur, dit le reste). */
export const ALERT_PUSH_TEXTS: Record<"fr" | "en", Record<WishAlertKind | "grouped", string>> = {
  fr: {
    price_drop: "Baisse de prix sur l'une de vos Envies",
    restock: "L'une de vos Envies est de nouveau disponible",
    sold_out: "L'une de vos Envies n'est plus disponible",
    grouped: "Plusieurs de vos Envies ont du nouveau",
  },
  en: {
    price_drop: "Price drop on one of your Wishes",
    restock: "One of your Wishes is available again",
    sold_out: "One of your Wishes is no longer available",
    grouped: "Several of your Wishes have news",
  },
};

/** Le texte et les données de la notification d'une personne. Une seule
 * envie : le texte de sa sorte (baisse d'abord, s'il y en a deux), et
 * `{ wishlistItemId }` (toucher ouvre sa fiche). Plusieurs envies :
 * « Plusieurs de vos Envies ont du nouveau », sans aucune donnée (toucher
 * ouvre vos Envies). Rien d'autre, jamais. */
export function alertPushContent(group: RecipientAlerts): { body: string; data: Record<string, string> } {
  const texts = ALERT_PUSH_TEXTS[group.locale];
  const items = [...new Set(group.alerts.map((alert) => alert.wishlist_item_id))];
  if (items.length === 1) {
    const first = group.alerts.find((alert) => alert.kind === "price_drop") ?? group.alerts[0]!;
    return { body: texts[first.kind], data: { wishlistItemId: items[0]! } };
  }
  return { body: texts.grouped, data: {} };
}

/** Bilan d'un passage : des nombres. `uncertain` : peut-être envoyées, jamais renvoyées. */
export interface FlushSummary {
  claimed: number;
  recipients: number;
  sent: number;
  released: number;
  uncertain: number;
  push: boolean;
}

const EMPTY: FlushSummary = { claimed: 0, recipients: 0, sent: 0, released: 0, uncertain: 0, push: false };

/** Note les alertes « envoyées », en réessayant une panne passagère ; faux
 * si rien n'a pu être noté (elles le seront au passage suivant). */
async function markSent(fastify: FastifyInstance, log: FastifyBaseLogger, ids: string[]): Promise<boolean> {
  let code: string | null = null;
  for (let attempt = 1; attempt <= MARK_SENT_ATTEMPTS; attempt += 1) {
    const marked = await fastify.supabaseAdmin.rpc("wish_alerts_mark_sent", { p_ids: ids }).then(
      (result) => result.error,
      () => ({ code: null })
    );
    if (!marked) return true;
    code = marked.code ?? null;
  }
  log.warn({ code, alerts: ids.length }, "Alertes prix : envoi non noté (il le sera au passage suivant, jamais renvoyé)");
  return false;
}

/** Un passage d'envoi. Ne lève jamais d'erreur vers l'appelant (scheduleWishAlertsFlush) ; testée à part. */
export async function flushWishAlerts(fastify: FastifyInstance, log: FastifyBaseLogger = fastify.log): Promise<FlushSummary> {
  if (!(await wishAlertsReady(fastify))) return EMPTY;
  // La nuit : seulement l'étape d'entretien, comme quand les notifications sont coupées.
  const push = !alertsWaitForMorning() && (await pushAvailable(fastify));
  const db = fastify.supabaseAdmin;
  const { data, error } = await db.rpc("wish_alerts_claim", { p_limit: push ? FLUSH_BATCH : 0 });
  if (error) {
    log.warn({ code: error.code ?? null }, "Alertes prix : file illisible");
    return { ...EMPTY, push };
  }
  if (!push) return EMPTY;
  const parsed = CLAIM_ROWS.safeParse(data ?? []);
  if (!parsed.success) {
    log.warn({ code: null }, "Alertes prix : alertes réservées illisibles");
    return { ...EMPTY, push };
  }
  const groups = groupByRecipient(parsed.data);
  const sent: string[] = [];
  const released: string[] = [];
  const uncertain: string[] = [];
  for (const group of groups) {
    const ids = group.alerts.map((alert) => alert.event_id);
    // Noté avant la demande à Expo : sans cette marque, rien ne part.
    const pushing = await db.rpc("wish_alerts_mark_pushing", { p_ids: ids }).then(
      (result) => !result.error && typeof result.data === "number" && result.data === ids.length,
      () => false
    );
    if (!pushing) {
      released.push(...ids);
      continue;
    }
    try {
      const content = alertPushContent(group);
      const outcome = await sendPush(fastify, log, group.userId, { kind: "wish_alert", body: content.body, data: content.data });
      if (outcome.delivered > 0) sent.push(...ids);
      else if (outcome.uncertain) uncertain.push(...ids);
      else released.push(...ids);
    } catch {
      // Erreur avant la demande à Expo (appareils illisibles) : rien n'est parti.
      released.push(...ids);
    }
  }
  const marked = sent.length > 0 ? await markSent(fastify, log, sent) : true;
  let freedOk = true;
  if (released.length > 0) {
    const freed = await db.rpc("wish_alerts_release", { p_ids: released }).then(
      (result) => result.error,
      () => ({ code: null })
    );
    freedOk = !freed;
    if (freed) log.warn({ code: freed.code ?? null }, "Alertes prix : réservation non rendue (effacée au prochain passage, dans 16 minutes au plus)");
  }
  // Une réservation reste (envoi incertain, non noté, réservation non rendue) :
  // un passage de ménage est prévu juste après sa fin, sans attendre un membre.
  if (uncertain.length > 0 || !marked || !freedOk) scheduleLeaseCleanup(fastify);
  const summary = { claimed: parsed.data.length, recipients: groups.length, sent: sent.length, released: released.length, uncertain: uncertain.length, push };
  if (summary.claimed > 0) log.info(summary, "Alertes prix : passage d'envoi");
  return summary;
}

// ---- Déclenchement par les routes fréquentes ----

/** Routes des membres connectés qui déclenchent un passage (au plus un par minute). */
export const FLUSH_ROUTES: ReadonlySet<string> = new Set([
  "POST /api/searches/prepare",
  "GET /api/feed",
  "GET /api/notifications",
  "GET /api/notifications/unread-count",
  "GET /api/messages/status",
  "GET /api/wishlist",
]);

let lastFlushAt = 0;
let running: Promise<void> | null = null;
/** Une alerte est née pendant un passage : un autre passage suit aussitôt. */
let again = false;

function startFlush(fastify: FastifyInstance, now: number): void {
  lastFlushAt = now;
  running = flushWishAlerts(fastify)
    .then(() => undefined)
    .catch((error: unknown) => {
      fastify.log.warn({ code: error instanceof Error ? error.name : null }, "Alertes prix : passage d'envoi impossible");
      // Interrompu en route : des réservations ont pu rester.
      scheduleLeaseCleanup(fastify);
    })
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        startFlush(fastify, Date.now());
      }
    });
}

/** Lance un passage d'envoi si le dernier date de plus d'une minute, sans
 * jamais l'attendre ni échouer. */
export function scheduleWishAlertsFlush(fastify: FastifyInstance, now: number = Date.now()): void {
  if (running || now - lastFlushAt < FLUSH_INTERVAL_MS) return;
  startFlush(fastify, now);
}

/** Une observation vient de créer des alertes : un passage d'envoi tout de
 * suite, sans attendre la minute (si un passage est en cours, un autre le
 * suit dès sa fin). Jamais attendu, jamais d'erreur : à appeler après la
 * réponse. Le même chemin atomique que les autres passages (wish_alerts_claim). */
export function sendWishAlertsNow(fastify: FastifyInstance): void {
  if (running) {
    again = true;
    return;
  }
  startFlush(fastify, Date.now());
}

/** Crochet « onResponse » de l'app : après la réponse d'une route fréquente
 * d'un membre connecté, réussie, un passage d'envoi (au plus un par minute). */
export async function flushAfterResponse(fastify: FastifyInstance, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!request.user || reply.statusCode >= 400) return;
  if (!FLUSH_ROUTES.has(`${request.method} ${request.routeOptions?.url ?? ""}`)) return;
  scheduleWishAlertsFlush(fastify);
}

/** Tests seulement : attend le passage en cours (et ceux qui le suivent). */
export async function waitForWishAlertsFlush(): Promise<void> {
  while (running) await running;
}

// ---- Ménage des réservations (point 6 : une heure exacte 15 minutes au plus) ----

let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
let cleanupDueAt = 0;

/** Un passage de la file dans `delayMs` (16 minutes par défaut), sans
 * retenir le serveur (unref) et sans attendre qu'un membre se connecte : il
 * efface les réservations échues (wish_alerts_claim, étapes 0 et 0 bis).
 * Prévu après un passage qui a laissé une réservation (envoi incertain, non
 * noté, réservation non rendue, passage interrompu) et au démarrage du serveur
 * (server.ts : un arrêt brutal a pu en laisser). Un seul en attente, repoussé
 * à la fin de la dernière réservation laissée. */
export function scheduleLeaseCleanup(fastify: FastifyInstance, delayMs: number = LEASE_CLEANUP_DELAY_MS): void {
  const dueAt = Date.now() + delayMs;
  if (cleanupTimer && cleanupDueAt >= dueAt) return;
  if (cleanupTimer) clearTimeout(cleanupTimer);
  cleanupDueAt = dueAt;
  cleanupTimer = setTimeout(() => {
    cleanupTimer = null;
    cleanupDueAt = 0;
    sendWishAlertsNow(fastify);
  }, delayMs);
  cleanupTimer.unref?.();
}

/** Tests seulement : un passage de ménage est-il prévu ? */
export function leaseCleanupPending(): boolean {
  return cleanupTimer !== null;
}

/** Tests seulement : attend le passage en cours, oublie le dernier et le ménage prévu. */
export async function resetWishAlertsFlush(): Promise<void> {
  while (running) await running;
  again = false;
  lastFlushAt = 0;
  if (cleanupTimer) clearTimeout(cleanupTimer);
  cleanupTimer = null;
  cleanupDueAt = 0;
}

// ---- Purge (30 jours) ----

/** Efface les alertes et les signalements de plus de 30 jours, par lots
 * bornés, à côté de la purge du cache des recherches. Ne lève jamais d'erreur. */
export async function purgeWishAlerts(fastify: FastifyInstance, log: FastifyBaseLogger): Promise<void> {
  try {
    if (!(await wishAlertsReady(fastify))) return;
    const { error } = await fastify.supabaseAdmin.rpc("wish_alerts_purge", { p_limit: PURGE_BATCH });
    if (error) log.warn({ code: error.code ?? null }, "Alertes prix : purge impossible");
  } catch {
    log.warn({ code: null }, "Alertes prix : purge impossible");
  }
}
