// Affiliation : les récompenses (décision du fondateur, 30 décembre 2026). Dire
// oui aux liens affiliés, c'est ACTIVER SES RÉCOMPENSES : chaque achat signalé
// par le réseau ajoute des recherches (et des essais photo pour un compte
// gratuit) à la période en cours. Les nombres se règlent dans formula_settings,
// jamais ici (migration 0063, fonction grant_purchase_bonus).
//
// Pour savoir à qui rendre un bonus, les liens d'un membre qui a dit oui
// portent une référence tirée au hasard, à lui seul, renouvelée chaque mois
// (heure de Paris). Elle ne dit rien de lui au réseau : seule notre base sait à
// qui elle est (reward_refs, gardée 13 mois, effacée avec le compte ou dès que
// le membre retire son accord : eraseReferences). Sans 0063
// ou base en panne : l'empreinte de la page, comme avant (programmes.ts).
//
// Un bonus ne se retire jamais, et une commande n'en donne qu'un : la base
// refuse la deuxième fois. Elle ne garde ni la boutique ni le montant. Au-delà
// du plafond d'achats récompensés par période (bonus_orders_max, vide au
// départ : aucun), la commande est notée sans rien ajouter.
// Le journal : des nombres, jamais un membre ni une référence.
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { formulasReady } from "../formulas/formula.js";
import { quotaSettings } from "../memberQuotas.js";
import { chunks } from "../pagedReads.js";
import { schemaAbsent } from "../schemaState.js";

type Database = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Une référence de récompense : 32 caractères au hasard. */
export const REWARD_REF = /^[a-f0-9]{32}$/;

const MEMBERS_MAX = 5_000;
const UNIQUE_VIOLATION = "23505";
const PARIS_MONTH = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" });

const REFS = z.array(z.object({ ref: z.string().regex(REWARD_REF) }));
const OWNERS = z.array(z.object({ ref: z.string(), user_id: z.string() }));
const GIVEN = z.array(z.object({ order_ref: z.string() }));
const GRANTED = z.array(z.object({ granted: z.boolean() })).length(1);

/** La base n'a pas répondu comme prévu : son code, rien d'autre. */
class RewardsDatabaseError extends Error {
  constructor(readonly code: string | null) {
    super("Récompenses : base illisible");
  }
}

const known = new Map<string, { month: string; ref: string }>();
const asked = new Map<string, Promise<string>>();

async function storedReference(fastify: Database, userId: string, month: string): Promise<string | null> {
  const { data, error } = await fastify.supabaseAdmin.from("reward_refs").select("ref").eq("user_id", userId).eq("month", month).limit(1);
  const rows = REFS.safeParse(data);
  if (error || !rows.success) throw new RewardsDatabaseError(error?.code ?? null);
  return rows.data[0]?.ref ?? null;
}

async function readOrCreate(fastify: Database, userId: string, month: string): Promise<string> {
  const stored = await storedReference(fastify, userId, month);
  if (stored) return stored;
  const ref = randomBytes(16).toString("hex");
  const { error } = await fastify.supabaseAdmin.from("reward_refs").insert({ ref, user_id: userId, month });
  if (!error) return ref;
  // Un autre serveur l'a créée au même instant : c'est la sienne qui compte.
  const other = error.code === UNIQUE_VIOLATION ? await storedReference(fastify, userId, month) : null;
  if (!other) throw new RewardsDatabaseError(error.code ?? null);
  return other;
}

/** La référence du mois d'un membre QUI A DIT OUI (à vérifier avant : consent.ts), créée à la première
 * demande puis gardée en mémoire. null : 0063 absente ou base en panne, le lien garde l'empreinte de la page. */
export async function rewardReference(fastify: Database, userId: string, now: number = Date.now()): Promise<string | null> {
  const month = PARIS_MONTH.format(now);
  const cached = known.get(userId);
  if (cached?.month === month) return cached.ref;
  try {
    if (!(await formulasReady(fastify))) return null;
    const key = `${userId} ${month}`;
    // Plusieurs réponses en même temps : une seule demande à la base.
    let answer = asked.get(key);
    if (!answer) {
      answer = readOrCreate(fastify, userId, month).finally(() => asked.delete(key));
      asked.set(key, answer);
    }
    const ref = await answer;
    if (known.size >= MEMBERS_MAX) known.clear();
    known.set(userId, { month, ref });
    return ref;
  } catch (error) {
    fastify.log.warn({ code: error instanceof RewardsDatabaseError ? error.code : null }, "Récompenses : référence du mois illisible, le lien ne la porte pas");
    return null;
  }
}

/** À qui sont ces références ? Celles d'un compte supprimé n'y sont pas. Lève une erreur si la base ne répond pas. */
export async function ownersOf(fastify: Database, refs: readonly string[]): Promise<Map<string, string>> {
  const { data, error } = await fastify.supabaseAdmin.from("reward_refs").select("ref, user_id").in("ref", [...new Set(refs)]);
  const rows = OWNERS.safeParse(data);
  if (error || !rows.success) throw new RewardsDatabaseError(error?.code ?? null);
  return new Map(rows.data.map((row) => [row.ref, row.user_id]));
}

/** Accord refusé ou retiré : toutes les références du membre sont effacées, avec les achats signalés qu'il n'a pas encore
 * vus. Un achat signalé ensuite n'est plus à personne : ni pièce, ni récompense, ni mention. Ce qu'il a déjà reçu reste.
 * false : la base n'a pas répondu, rien n'est sûr, à redemander. */
export async function eraseReferences(fastify: Database, userId: string): Promise<boolean> {
  known.delete(userId);
  const refs = await fastify.supabaseAdmin.from("reward_refs").delete().eq("user_id", userId);
  const purchases = await fastify.supabaseAdmin.from("reported_purchases").delete().eq("user_id", userId).in("state", ["ready", "to_confirm"]);
  const failed = [refs.error, purchases.error].find((error) => error && !schemaAbsent(error));
  if (failed) fastify.log.error({ code: failed.code }, "Affiliation : références d'un membre non effacées");
  return !failed;
}

/** Ce qu'a donné un passage : des nombres, pour le journal. */
export interface BonusCounts {
  given: number;
  /** Commandes déjà récompensées. */
  already: number;
  /** Références que la base ne connaît pas (compte supprimé, autre serveur). */
  unknown: number;
  failed: number;
}

/** Donne un bonus par commande (`orders` : numéro de la commande → référence du lien), une seule fois
 * quel que soit le nombre de passages. Lève une erreur si la base ne se laisse pas lire ; à n'appeler qu'avec 0063. */
export async function giveBonuses(fastify: Database, network: string, orders: ReadonlyMap<string, string>): Promise<BonusCounts> {
  const counts: BonusCounts = { given: 0, already: 0, unknown: 0, failed: 0 };
  const db = fastify.supabaseAdmin;
  for (const batch of chunks([...orders])) {
    const given = await db.from("purchase_bonuses").select("order_ref").eq("network", network).in("order_ref", batch.map(([order]) => order));
    const givenRows = GIVEN.safeParse(given.data);
    if (given.error || !givenRows.success) throw new RewardsDatabaseError(given.error?.code ?? null);
    const done = new Set(givenRows.data.map((row) => row.order_ref));
    counts.already += done.size;
    const left = batch.filter(([order]) => !done.has(order));
    if (left.length === 0) continue;

    const memberOf = await ownersOf(fastify, left.map(([, ref]) => ref));
    for (const [order, ref] of left) {
      const member = memberOf.get(ref);
      if (member === undefined) {
        counts.unknown += 1;
        continue;
      }
      const { data, error } = await db.rpc("grant_purchase_bonus", { p_user_id: member, p_network: network, p_order_ref: order, p_subscriptions: quotaSettings().subscriptionsEnabled });
      const result = GRANTED.safeParse(data);
      if (error || !result.success) counts.failed += 1;
      else if (result.data[0]!.granted) counts.given += 1;
      else counts.already += 1;
    }
  }
  return counts;
}

/** Tests seulement. */
export function resetRewards(): void {
  known.clear();
  asked.clear();
}
