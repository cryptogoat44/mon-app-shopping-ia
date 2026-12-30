// Affiliation, réseau Awin : les achats qu'il signale, relus toutes les heures
// pour rendre leur bonus aux membres qui ont activé leurs récompenses
// (rewards.ts). Les 3 derniers jours à chaque passage, le reste des 31 derniers
// jours une fois par jour : Awin peut signaler un achat en retard.
//
// Source (30 décembre 2026) : help.awin.com/apidocs/returns-a-list-of-
// transactions-for-a-given-publisher : dates « 2026-12-30T11:00:00 », fuseau à
// part, 31 jours au plus par appel. ⚠️ Lue par extraits, jamais essayée avec un
// vrai compte : chaque champ est vérifié ici, et ce qui n'est pas clair ne
// donne rien. scripts/verifier-affiliation.ts montre ce qu'Awin répond.
//
// Un achat donne un bonus s'il porte une référence de récompense et un numéro,
// et si Awin le dit en attente ou accepté (jamais refusé ni effacé). Refusé
// plus tard : le bonus reste (décision du fondateur).
//
// Une COMMANDE, un bonus : une boutique peut signaler chaque article à part.
// Les lignes d'une même commande (même référence de récompense, même boutique,
// même numéro de commande) comptent une fois. Sans numéro de commande : celles
// signalées dans la même minute. La base n'en garde qu'une empreinte : ni la
// boutique, ni le numéro de la commande, ni le montant (jamais lu).
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { formulasReady } from "../formulas/formula.js";
import { AwinError, askAwin, type AwinAccount, type AwinTools } from "./awinApi.js";
import { REWARD_REF, giveBonuses, resetRewards } from "./rewards.js";

const DAY_MS = 24 * 60 * 60_000;
export const AWIN_SALES_MS = 60 * 60_000;
export const AWIN_SALES_RECENT_MS = 3 * DAY_MS;
export const AWIN_SALES_OLDEST_MS = 31 * DAY_MS;
/** Cette réponse peut être longue à préparer chez Awin. */
const TIMEOUT_MS = 60_000;
const NETWORK = "awin";
const COUNTED = new Set(["pending", "approved"]);

const NUMBER = z.union([z.number().int().positive(), z.string().trim().regex(/^\d{1,30}$/)]).transform(String);
const SALE = z.object({
  id: NUMBER,
  advertiserId: NUMBER,
  commissionStatus: z.string(),
  clickRefs: z.object({ clickRef: z.string().nullish() }).nullish(),
  orderRef: z.union([z.string(), z.number()]).nullish(),
  transactionDate: z.string().nullish(),
});

export interface AwinSale {
  /** La référence de récompense, ou null (lien d'une page, autre source). */
  reference: string | null;
  /** En attente ou accepté. */
  counted: boolean;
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
  const number = String(sale.orderRef ?? "").trim();
  const minute = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.exec(sale.transactionDate ?? "")?.[0];
  const line = number ? ["order", number] : minute ? ["minute", minute] : ["id", sale.id];
  return {
    reference: REWARD_REF.test(click) ? click : null,
    counted: COUNTED.has(sale.commissionStatus.trim().toLowerCase()),
    numbered: number !== "",
    order: createHash("sha256").update(JSON.stringify([click, sale.advertiserId, ...line])).digest("hex"),
  };
}

const awinDate = (at: number) => encodeURIComponent(new Date(at).toISOString().slice(0, 19));

/** Les achats signalés entre deux instants, 31 jours au plus (lève AwinError si Awin refuse). */
async function salesBetween(account: AwinAccount, from: number, to: number, tools: AwinTools): Promise<(AwinSale | null)[]> {
  const rows = await askAwin(account, `transactions/?startDate=${awinDate(from)}&endDate=${awinDate(to)}&timezone=UTC&dateType=transaction`, tools, TIMEOUT_MS);
  if (!Array.isArray(rows)) throw new Error("Réponse d'Awin illisible");
  return rows.map(readAwinSale);
}

/** Les achats des 3 derniers jours, ou ceux d'avant (jusqu'à 31 jours) : deux périodes qui se suivent. */
export function readAwinSales(account: AwinAccount, period: "recent" | "older", tools: AwinTools = {}): Promise<(AwinSale | null)[]> {
  const now = (tools.now ?? Date.now)();
  return period === "recent" ? salesBetween(account, now - AWIN_SALES_RECENT_MS, now, tools) : salesBetween(account, now - AWIN_SALES_OLDEST_MS, now - AWIN_SALES_RECENT_MS, tools);
}

type Server = Pick<FastifyInstance, "supabaseAdmin" | "log">;

async function reward(fastify: Server, account: AwinAccount, period: "recent" | "older", tools: AwinTools): Promise<void> {
  const sales = await readAwinSales(account, period, tools);
  const orders = new Map<string, string>();
  for (const sale of sales) if (sale?.counted && sale.reference) orders.set(sale.order, sale.reference);
  const bonuses = await giveBonuses(fastify, NETWORK, orders);
  fastify.log.info(
    { period, read: sales.length, unclear: sales.filter((sale) => sale === null).length, orders: orders.size, ...bonuses },
    "Récompenses : achats Awin relus"
  );
}

let running: Promise<void> | null = null;
let olderReadAt: number | null = null;

async function pass(fastify: Server, account: AwinAccount, tools: AwinTools): Promise<void> {
  if (!(await formulasReady(fastify))) return;
  await reward(fastify, account, "recent", tools);
  const now = (tools.now ?? Date.now)();
  if (olderReadAt !== null && now - olderReadAt < DAY_MS) return;
  await reward(fastify, account, "older", tools);
  olderReadAt = now;
}

/** Un passage (awin.ts, toutes les heures). Sans 0063 : rien n'est demandé à Awin. En panne : le suivant
 * reprend les mêmes jours, et la base refuse de donner deux fois. */
export function refreshAwinSales(fastify: Server, account: AwinAccount, tools: AwinTools = {}): Promise<void> {
  running ??= pass(fastify, account, tools)
    .catch((error: unknown) => {
      fastify.log.warn({ status: error instanceof AwinError ? error.status : null, name: error instanceof Error ? error.name : null }, "Récompenses : achats Awin non relus, nouvel essai dans une heure");
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Tests seulement. */
export async function resetAwinSales(): Promise<void> {
  while (running) await running;
  olderReadAt = null;
  resetRewards();
}
