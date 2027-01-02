// Affiliation : l'achat qui s'ajoute tout seul (30 décembre 2026, demande du
// fondateur : « on doit vérifier si l'achat est véritablement un vrai achat »).
// La seule preuve est la boutique elle-même : un achat signalé par le réseau,
// avec la référence de la pièce ouverte (pieceReference.ts).
//
// - Le montant est comparé au prix de la pièce, puis oublié : jamais gardé en
//   base, jamais dans le journal. Proche : c'est elle, sans rien demander.
//   Bien plus haut (un panier) ou bien plus bas (autre chose, de grosses
//   soldes) : l'app demande d'abord. De même si le membre a ouvert une autre
//   pièce de cette boutique : le réseau ne rend que la dernière ouverte.
// - Une mention seulement si le montant a pu payer la pièce. Vente en attente
//   chez le réseau : « Achat signalé par la boutique ». Acceptée pour de bon,
//   même des semaines après : « Achat vérifié ». Refusée, annulée ou
//   retournée : plus aucune mention, la pièce reste.
// - Rien n'entre dans Mes achats ici : la pièce entre quand le membre ouvre
//   l'app, et lui seul la voit tant qu'il ne l'a pas montrée (un cadeau).
//
// Sans les migrations 0068 et 0071 : rien de tout cela, l'app pose sa question.
// Le journal : des nombres, jamais un membre, une pièce ni un montant.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ReportedPurchase } from "@monapp/shared-types";
import { siteOf } from "../../services/matchFilters.js";
import { chunks } from "../pagedReads.js";
import { SCHEMA_UNKNOWN_RETRY_MS, functionAbsent, type SchemaState } from "../schemaState.js";
import { samePage } from "../shopPage.js";
import { ownersOf } from "./rewards.js";
import { matchOfReference } from "./pieceReference.js";

type Database = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Le montant signalé, comparé au prix de la pièce. Une boutique signale
 * souvent hors taxes (÷ 1,2) et après remise ; la livraison peut s'ajouter.
 * ⚠️ À régler avec les premiers vrais achats. */
export const SAME_PIECE_FROM = 0.6;
export const SAME_PIECE_TO = 1.25;

const SCHEMA_RETRY_MS = 5 * 60_000;
let known: { state: SchemaState; at: number } | null = null;

/** La base a-t-elle 0068 et 0071 ? Présente : mémorisé ; absente : relu au bout de 5 minutes ; illisible : de 30 secondes. */
export async function purchasesSchemaState(fastify: Database, now: () => number = Date.now): Promise<SchemaState> {
  if (known && (known.state === "ready" || now() - known.at < (known.state === "absent" ? SCHEMA_RETRY_MS : SCHEMA_UNKNOWN_RETRY_MS))) return known.state;
  let state: SchemaState = "unknown";
  try {
    const { data, error } = await fastify.supabaseAdmin.rpc("reported_purchases_version");
    state = !error && typeof data === "number" && data >= 2 ? "ready" : (!error && data === 1) || functionAbsent(error) ? "absent" : "unknown";
  } catch {
    // Base injoignable : inconnue.
  }
  known = { state, at: now() };
  return state;
}

export const purchasesReady = async (fastify: Database) => (await purchasesSchemaState(fastify)) === "ready";

/** Tests seulement. */
export function resetPurchasesProbe(): void {
  known = null;
}

/** Une commande signalée, toutes ses lignes réunies. */
export interface ReportedOrder {
  /** L'empreinte de la commande (awinSales.ts). */
  order: string;
  /** La référence du mois du membre, et celle de la pièce ouverte. */
  reference: string;
  piece: string;
  /** null : illisible, ou plusieurs monnaies. */
  amount: number | null;
  currency: string | null;
}

/** `sure` : c'est bien cette pièce, sans rien demander. `proves` : l'achat a pu la payer (une mention). */
export function judgeSale(price: number | null, priceCurrency: string | null, amount: number | null, currency: string | null): { sure: boolean; proves: boolean } {
  if (price === null || amount === null || !(price > 0) || !(amount > 0) || !currency || currency.toUpperCase() !== priceCurrency?.toUpperCase()) return { sure: false, proves: false };
  const ratio = amount / price;
  return { sure: ratio >= SAME_PIECE_FROM && ratio <= SAME_PIECE_TO, proves: ratio >= SAME_PIECE_FROM };
}

const KNOWN = z.array(z.object({ order_ref: z.string() }));
// numeric : un nombre, ou un texte selon le pilote de la base.
const PRICE = z.union([z.number(), z.string()]).nullable().transform((price) => (price === null || price === "" || !Number.isFinite(Number(price)) ? null : Number(price)));
const MATCHES = z.array(z.object({ id: z.string(), price_min: PRICE, currency: z.string().nullable(), merchant_url: z.string() }));
const OPENED = z.array(z.object({ affiliate_links: z.object({ product_matches: z.object({ merchant_url: z.string() }) }) }));
const STATE = z.string().nullable();

class PurchasesDatabaseError extends Error {
  constructor(readonly code: string | null) {
    super("Achats signalés : base illisible");
  }
}

/** Aussi loin qu'un achat peut être relu (awinSales.ts). */
const OPENED_SINCE_MS = 31 * 24 * 3_600_000;
const OPENED_MAX = 200;

function shopOf(url: string): string | null {
  return URL.canParse(url) ? siteOf(new URL(url).hostname).domain : null;
}

/** Le membre a-t-il ouvert, ce dernier mois, une autre pièce de la même boutique ? Illisible : oui (l'app demande). */
async function otherPieceOpened(fastify: Database, member: string, page: string): Promise<boolean> {
  const { data, error } = await fastify.supabaseAdmin
    .from("affiliate_clicks")
    .select("affiliate_links!inner(product_matches!inner(merchant_url))")
    .eq("user_id", member)
    .gte("clicked_at", new Date(Date.now() - OPENED_SINCE_MS).toISOString())
    .order("clicked_at", { ascending: false })
    .limit(OPENED_MAX);
  const rows = OPENED.safeParse(data);
  if (error || !rows.success) return true;
  const shop = shopOf(page);
  return rows.data.some(({ affiliate_links: { product_matches: opened } }) => shopOf(opened.merchant_url) === shop && !samePage(opened.merchant_url, page));
}

/** Ce qu'a donné un passage : des nombres, pour le journal. */
export interface PurchaseCounts {
  noted: number;
  /** Déjà notées. */
  already: number;
  /** Compte supprimé, recherche effacée ou pièce d'un autre membre. */
  unknown: number;
  failed: number;
}

/** Note chaque commande une seule fois, quel que soit le nombre de passages. `waits` : ce membre a un achat qui
 * l'attend dans l'app, dit une fois par achat (jamais pour une pièce déjà dans Mes achats). Lève une erreur si la base
 * ne se laisse pas lire ; à n'appeler qu'avec 0068 et 0071. */
export async function reportPurchases(fastify: Database, network: string, orders: readonly ReportedOrder[], waits: (member: string) => void = () => {}): Promise<PurchaseCounts> {
  const counts: PurchaseCounts = { noted: 0, already: 0, unknown: 0, failed: 0 };
  const db = fastify.supabaseAdmin;
  for (const batch of chunks([...orders])) {
    const noted = await db.from("reported_purchases").select("order_ref").eq("network", network).in("order_ref", batch.map(({ order }) => order));
    const notedRows = KNOWN.safeParse(noted.data);
    if (noted.error || !notedRows.success) throw new PurchasesDatabaseError(noted.error?.code ?? null);
    const done = new Set(notedRows.data.map((row) => row.order_ref));
    counts.already += done.size;
    const left = batch.filter(({ order }) => !done.has(order)).map((order) => ({ ...order, matchId: matchOfReference(order.piece, order.reference) }));
    if (left.length === 0) continue;

    const owners = await ownersOf(fastify, left.map(({ reference }) => reference));
    const matches = await db.from("product_matches").select("id, price_min, currency, merchant_url").in("id", [...new Set(left.flatMap(({ matchId }) => matchId ?? []))]);
    const matchRows = MATCHES.safeParse(matches.data);
    if (matches.error || !matchRows.success) throw new PurchasesDatabaseError(matches.error?.code ?? null);
    const pieces = new Map(matchRows.data.map((row) => [row.id, row]));
    for (const { order, reference, matchId, amount, currency } of left) {
      const member = owners.get(reference);
      const piece = matchId === null ? undefined : pieces.get(matchId);
      if (member === undefined || piece === undefined) {
        counts.unknown += 1;
        continue;
      }
      const { sure, proves } = judgeSale(piece.price_min, piece.currency, amount, currency);
      const alone = sure && !(await otherPieceOpened(fastify, member, piece.merchant_url));
      const { data, error } = await db.rpc("purchase_report", { p_user_id: member, p_network: network, p_order_ref: order, p_match_id: piece.id, p_sure: alone, p_proves: proves });
      const state = STATE.safeParse(data);
      if (error || !state.success) counts.failed += 1;
      // Rien de noté : la pièce vient de la recherche d'un autre membre (la base le vérifie).
      else if (state.data === null) counts.unknown += 1;
      else {
        counts.noted += 1;
        if (state.data === "ready" || state.data === "to_confirm") waits(member);
      }
    }
  }
  return counts;
}

/** La réponse des boutiques : `purchase_accept` (acceptées) ou `purchase_withdraw` (refusées, annulées ou retournées). Rend
 * combien de commandes ont changé depuis le passage d'avant. */
export async function answeredPurchases(fastify: Database, answer: "purchase_accept" | "purchase_withdraw", network: string, orders: readonly string[]): Promise<number> {
  let changed = 0;
  for (const batch of chunks([...orders])) {
    const { data, error } = await fastify.supabaseAdmin.rpc(answer, { p_network: network, p_order_refs: batch });
    if (error || typeof data !== "number") throw new PurchasesDatabaseError(error?.code ?? null);
    changed += data;
  }
  return changed;
}

const WAITING_MAX = 5;
const WAITING = z.array(
  z.object({
    id: z.string(),
    state: z.enum(["ready", "to_confirm"]),
    network: z.string(),
    order_ref: z.string(),
    proves: z.boolean(),
    accepted: z.boolean(),
    product_matches: z.object({ id: z.string(), product_name: z.string(), image_url: z.string(), image_hd_url: z.string().nullable(), merchant_name: z.string().nullable(), merchant_url: z.string() }).nullable(),
  })
);

/** Un achat signalé qui attend le membre, avec sa pièce. */
export interface WaitingPurchase {
  shown: ReportedPurchase;
  merchantUrl: string;
  /** La mention, une fois ajoutée : acceptée par la boutique, ou seulement signalée ; aucune des deux : l'achat ne la prouve pas. */
  verified: boolean;
  reported: boolean;
  /** Sa commande : le réseau, et l'empreinte. */
  order: { network: string; ref: string };
}

/** Les achats signalés d'un membre qui attendent, du plus ancien au plus récent (5 au plus). Base illisible : aucun. */
export async function waitingPurchases(fastify: Database, userId: string, id: string | null = null): Promise<WaitingPurchase[]> {
  let query = fastify.supabaseAdmin
    .from("reported_purchases")
    .select("id, state, network, order_ref, proves, accepted, product_matches(id, product_name, image_url, image_hd_url, merchant_name, merchant_url)")
    .eq("user_id", userId)
    .in("state", ["ready", "to_confirm"]);
  if (id !== null) query = query.eq("id", id);
  const { data, error } = await query.order("reported_at", { ascending: true }).limit(WAITING_MAX);
  const rows = WAITING.safeParse(data);
  if (error || !rows.success) {
    fastify.log.warn({ code: error?.code ?? null }, "Achats signalés illisibles");
    return [];
  }
  return rows.data.flatMap(({ id: purchaseId, state, network, order_ref: ref, proves, accepted, product_matches: piece }) =>
    piece === null
      ? []
      : [
          {
            shown: { id: purchaseId, sure: state === "ready", matchId: piece.id, title: piece.product_name, imageUrl: piece.image_url, imageHdUrl: piece.image_hd_url, merchantName: piece.merchant_name },
            merchantUrl: piece.merchant_url,
            verified: proves && accepted,
            reported: proves && !accepted,
            order: { network, ref },
          },
        ]
  );
}

const BONUS = z.array(z.object({ searches: z.number().int().min(0), photos: z.number().int().min(0) })).max(1);

/** La récompense donnée pour cette commande (rewards.ts, juste avant que l'achat soit noté) ; null : aucune, plafond
 * atteint, ou base illisible. L'app n'annonce que ce qui est rendu ici. */
export async function bonusOfOrder(fastify: Database, userId: string, order: WaitingPurchase["order"]): Promise<{ searches: number; photos: number } | null> {
  const { data, error } = await fastify.supabaseAdmin.from("purchase_bonuses").select("searches, photos").eq("user_id", userId).eq("network", order.network).eq("order_ref", order.ref).limit(1);
  const rows = BONUS.safeParse(data);
  if (error || !rows.success) {
    fastify.log.warn({ code: error?.code ?? null }, "Achats signalés : récompense illisible");
    return null;
  }
  const bonus = rows.data[0];
  return bonus && bonus.searches + bonus.photos > 0 ? { searches: bonus.searches, photos: bonus.photos } : null;
}
