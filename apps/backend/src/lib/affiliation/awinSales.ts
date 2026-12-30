// Affiliation, réseau Awin : les achats qu'il signale, relus toutes les 10
// minutes pour ajouter la pièce achetée à Mes achats (purchases.ts) et, si
// PURCHASE_REWARDS_ENABLED est allumé (éteint par défaut), pour rendre leur
// bonus aux membres (rewards.ts).
// Les 3 derniers jours à chaque passage, le reste des 31 derniers jours une
// fois par jour : Awin peut signaler un achat en retard. Une fois par jour
// aussi, les réponses données par les boutiques ces 31 derniers jours, même à
// un achat de plusieurs mois : acceptée, la vente est « vérifiée » ; refusée ou
// retournée, sa mention s'en va. Un seul appel, et un mois de panne ne perd
// aucune réponse.
//
// Entre deux passages, une relecture peut être DEMANDÉE (askForAwinSales) :
// Awin prévient d'un achat (routes/awinNotifications.ts), ou un membre revient
// d'une boutique partenaire (routes/reportedPurchases.ts). Toutes les demandes
// arrivées ensemble n'en font qu'une, une toutes les 30 secondes au plus. Les
// 10 minutes restent le filet : une demande perdue ne perd aucun achat.
//
// Source (30 décembre 2026) : help.awin.com/apidocs/returns-a-list-of-
// transactions-for-a-given-publisher : dates « 2026-12-30T11:00:00 », fuseau à
// part, 31 jours au plus par appel. ⚠️ Lue par extraits, jamais essayée avec un
// vrai compte : chaque champ est vérifié ici, et ce qui n'est pas clair ne
// donne rien. scripts/verifier-affiliation.ts montre ce qu'Awin répond.
//
// Récompenses allumées, un achat donne un bonus s'il porte une référence de récompense et un numéro,
// et si Awin le dit en attente ou accepté (jamais refusé ni effacé). Refusé
// plus tard : le bonus reste (décision du fondateur).
//
// Une COMMANDE, un bonus : une boutique peut signaler chaque article à part.
// Les lignes d'une même commande (même référence de récompense, même boutique,
// même numéro de commande) comptent une fois. Sans numéro de commande : celles
// signalées dans la même minute. La base n'en garde qu'une empreinte : ni la
// boutique, ni le numéro de la commande, ni le montant (comparé au prix de la
// pièce, puis oublié).
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { formulasReady } from "../formulas/formula.js";
import { env } from "../../env.js";
import { AwinError, askAwin, awinAccount, type AwinAccount, type AwinTools } from "./awinApi.js";
import { announcePurchases } from "./purchaseNotice.js";
import { answeredPurchases, purchasesReady, reportPurchases, type ReportedOrder } from "./purchases.js";
import { REWARD_REF, giveBonuses, resetRewards } from "./rewards.js";

const DAY_MS = 24 * 60 * 60_000;
export const AWIN_SALES_MS = 10 * 60_000;
/** Entre deux relectures demandées, au moins ce temps : Awin accepte 20 appels par minute, tous usages confondus. */
export const AWIN_SALES_ASKED_GAP_MS = 30_000;
export const AWIN_SALES_RECENT_MS = 3 * DAY_MS;
export const AWIN_SALES_OLDEST_MS = 31 * DAY_MS;
/** Cette réponse peut être longue à préparer chez Awin. */
const TIMEOUT_MS = 60_000;
const NETWORK = "awin";
const ACCEPTED = "approved";
const COUNTED = new Set(["pending", ACCEPTED]);

const NUMBER = z.union([z.number().int().positive(), z.string().trim().regex(/^\d{1,30}$/)]).transform(String);
const SALE = z.object({
  id: NUMBER,
  advertiserId: NUMBER,
  commissionStatus: z.string(),
  clickRefs: z.object({ clickRef: z.string().nullish(), clickRef2: z.string().nullish() }).nullish(),
  orderRef: z.union([z.string(), z.number()]).nullish(),
  transactionDate: z.string().nullish(),
  // Illisible : le reste de la ligne compte quand même.
  saleAmount: z.object({ amount: z.coerce.number(), currency: z.string() }).nullish().catch(null),
});

export interface AwinSale {
  /** La référence de récompense, ou null (lien d'une page, autre source). */
  reference: string | null;
  /** La référence de la pièce ouverte (pieceReference.ts), ou null. */
  piece: string | null;
  /** Le montant de cette ligne, pour le comparer au prix de la pièce ; jamais gardé ni montré. */
  amount: { value: number; currency: string } | null;
  /** En attente ou accepté. */
  counted: boolean;
  /** Accepté pour de bon par la boutique. */
  accepted: boolean;
  /** Awin a-t-il donné le numéro de la commande ? */
  numbered: boolean;
  /** L'empreinte de la commande : la même pour toutes ses lignes. */
  order: string;
}

/** Un achat signalé ; null : une ligne qui n'est pas claire, donc rien. */
export function readAwinSale(row: unknown): AwinSale | null {
  const parsed = SALE.safeParse(row);
  if (!parsed.success) return null;
  const sale = parsed.data;
  const click = sale.clickRefs?.clickRef?.trim().toLowerCase() ?? "";
  const piece = sale.clickRefs?.clickRef2?.trim().toLowerCase() ?? "";
  const number = String(sale.orderRef ?? "").trim();
  const minute = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.exec(sale.transactionDate ?? "")?.[0];
  const status = sale.commissionStatus.trim().toLowerCase();
  const line = number ? ["order", number] : minute ? ["minute", minute] : ["id", sale.id];
  return {
    reference: REWARD_REF.test(click) ? click : null,
    piece: REWARD_REF.test(piece) ? piece : null,
    amount: sale.saleAmount && Number.isFinite(sale.saleAmount.amount) ? { value: sale.saleAmount.amount, currency: sale.saleAmount.currency.trim().toUpperCase() } : null,
    counted: COUNTED.has(status),
    accepted: status === ACCEPTED,
    numbered: number !== "",
    order: createHash("sha256").update(JSON.stringify([click, sale.advertiserId, ...line])).digest("hex"),
  };
}

const awinDate = (at: number) => encodeURIComponent(new Date(at).toISOString().slice(0, 19));

/** Les achats signalés entre deux instants, 31 jours au plus (lève AwinError si Awin refuse). */
async function salesBetween(account: AwinAccount, from: number, to: number, tools: AwinTools, dateType: "transaction" | "validation" = "transaction"): Promise<(AwinSale | null)[]> {
  const rows = await askAwin(account, `transactions/?startDate=${awinDate(from)}&endDate=${awinDate(to)}&timezone=UTC&dateType=${dateType}`, tools, TIMEOUT_MS);
  if (!Array.isArray(rows)) throw new Error("Réponse d'Awin illisible");
  return rows.map(readAwinSale);
}

/** Les achats des 3 derniers jours, ou ceux d'avant (jusqu'à 31 jours) : deux périodes qui se suivent. */
export function readAwinSales(account: AwinAccount, period: "recent" | "older", tools: AwinTools = {}): Promise<(AwinSale | null)[]> {
  const now = (tools.now ?? Date.now)();
  return period === "recent" ? salesBetween(account, now - AWIN_SALES_RECENT_MS, now, tools) : salesBetween(account, now - AWIN_SALES_OLDEST_MS, now - AWIN_SALES_RECENT_MS, tools);
}

type Server = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Les commandes dont la pièce est connue, lignes réunies : les montants s'ajoutent (null : un montant illisible, ou plusieurs monnaies). */
export function ordersWithPiece(sales: readonly (AwinSale | null)[]): ReportedOrder[] {
  const orders = new Map<string, ReportedOrder>();
  for (const sale of sales) {
    if (!sale?.counted || !sale.reference || !sale.piece) continue;
    const order = orders.get(sale.order);
    if (!order) orders.set(sale.order, { order: sale.order, reference: sale.reference, piece: sale.piece, amount: sale.amount?.value ?? null, currency: sale.amount?.currency ?? null });
    else if (order.amount === null || sale.amount === null || sale.amount.currency !== order.currency) order.amount = null;
    else order.amount += sale.amount.value;
  }
  return [...orders.values()];
}

/** Les commandes dont plus aucune ligne ne compte : refusées, annulées ou retournées. */
export function lostOrders(sales: readonly (AwinSale | null)[]): string[] {
  const read = sales.flatMap((sale) => (sale?.reference ? [sale] : []));
  const kept = new Set(read.filter((sale) => sale.counted).map((sale) => sale.order));
  return [...new Set(read.map((sale) => sale.order))].filter((order) => !kept.has(order));
}

/** Les commandes acceptées : au moins une ligne l'est, et plus aucune n'attend. */
export function acceptedOrders(sales: readonly (AwinSale | null)[]): string[] {
  const counted = sales.flatMap((sale) => (sale?.reference && sale.counted ? [sale] : []));
  const waiting = new Set(counted.filter((sale) => !sale.accepted).map((sale) => sale.order));
  return [...new Set(counted.map((sale) => sale.order))].filter((order) => !waiting.has(order));
}

/** La pièce achetée et sa mention (migrations 0068 et 0071) ; puis ses membres prévenus (purchaseNotice.ts). `answers` :
 * seulement les réponses des boutiques à des achats déjà notés. Une panne ici ne retient jamais un bonus. */
async function notePurchases(fastify: Server, sales: readonly (AwinSale | null)[], only: "all" | "answers" = "all"): Promise<void> {
  if (!(await purchasesReady(fastify))) return;
  const waiting = new Set<string>();
  try {
    const counts = only === "all" ? await reportPurchases(fastify, NETWORK, ordersWithPiece(sales), (member) => waiting.add(member)) : null;
    const accepted = await answeredPurchases(fastify, "purchase_accept", NETWORK, acceptedOrders(sales));
    const withdrawn = await answeredPurchases(fastify, "purchase_withdraw", NETWORK, lostOrders(sales));
    if (accepted + withdrawn > 0 || (counts && counts.noted + counts.failed > 0)) fastify.log.info({ ...counts, accepted, withdrawn }, "Achats signalés : pièces notées");
  } catch (error) {
    fastify.log.warn({ name: error instanceof Error ? error.name : null }, "Achats signalés : base illisible, nouvel essai au prochain passage");
  }
  await announcePurchases(fastify, [...waiting]);
}

async function reward(fastify: Server, account: AwinAccount, period: "recent" | "older", tools: AwinTools): Promise<void> {
  const sales = await readAwinSales(account, period, tools);
  const orders = new Map<string, string>();
  for (const sale of sales) if (sale?.counted && sale.reference) orders.set(sale.order, sale.reference);
  const bonuses = env.PURCHASE_REWARDS_ENABLED ? await giveBonuses(fastify, NETWORK, orders) : null;
  fastify.log.info(
    { period, read: sales.length, unclear: sales.filter((sale) => sale === null).length, orders: orders.size, ...bonuses },
    "Achats Awin relus"
  );
  await notePurchases(fastify, sales);
}

let running: Promise<void> | null = null;
let startedAt = -Infinity;
let olderReadAt: number | null = null;
/** Une relecture demandée, pas encore commencée. */
let asked: NodeJS.Timeout | null = null;

async function pass(fastify: Server, account: AwinAccount, tools: AwinTools): Promise<void> {
  if (!(await formulasReady(fastify))) return;
  await reward(fastify, account, "recent", tools);
  const now = (tools.now ?? Date.now)();
  if (olderReadAt !== null && now - olderReadAt < DAY_MS) return;
  await reward(fastify, account, "older", tools);
  if (await purchasesReady(fastify)) await notePurchases(fastify, await salesBetween(account, now - AWIN_SALES_OLDEST_MS, now, tools, "validation"), "answers");
  olderReadAt = now;
}

/** Un passage (awin.ts, toutes les 10 minutes). Sans 0063 : rien n'est demandé à Awin. En panne : le suivant
 * reprend les mêmes jours, et la base refuse de donner deux fois. */
export function refreshAwinSales(fastify: Server, account: AwinAccount, tools: AwinTools = {}): Promise<void> {
  if (!running) startedAt = (tools.now ?? Date.now)();
  running ??= pass(fastify, account, tools)
    .catch((error: unknown) => {
      fastify.log.warn({ status: error instanceof AwinError ? error.status : null, name: error instanceof Error ? error.name : null }, "Récompenses : achats Awin non relus, nouvel essai dans 10 minutes");
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Demande une relecture, sans l'attendre : elle commence tout de suite, ou 30 secondes après le début de la précédente ;
 * jamais pendant un passage en cours, dont la lecture a pu précéder l'achat. Rend le temps d'ici son début ; null : rien
 * n'est relu (affiliation éteinte, ou compte Awin absent). */
export function askForAwinSales(fastify: Server, tools: AwinTools = {}): number | null {
  const account = env.AFFILIATE_ENABLED ? awinAccount() : null;
  if (!account) return null;
  const now = (tools.now ?? Date.now)();
  // Au plus l'écart entier : une horloge qui recule ne retient rien.
  const wait = Math.min(Math.max(startedAt + AWIN_SALES_ASKED_GAP_MS - now, 0), AWIN_SALES_ASKED_GAP_MS);
  if (asked) return wait;
  const start = async () => {
    while (running) await running;
    asked = null;
    await refreshAwinSales(fastify, account, tools);
  };
  asked = setTimeout(() => void start(), wait);
  asked.unref?.();
  return wait;
}

/** Tests seulement. */
export async function resetAwinSales(): Promise<void> {
  if (asked) clearTimeout(asked);
  asked = null;
  while (running) await running;
  startedAt = -Infinity;
  olderReadAt = null;
  resetRewards();
}
