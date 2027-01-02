// Statistiques sur les pièces (demande du fondateur, 30 décembre 2026,
// migrations 0066 et 0076). Le serveur note, dans les routes qui existent déjà
// et une fois l'action réussie, ce que dit la case « pièces qui plaisent » et
// rien de plus : recherche, clic vers une boutique, Envie ajoutée ou retirée,
// achat signalé. Pas l'essayage : le texte accepté n'en parle pas.
//
// INTERRUPTEUR : USAGE_STATS_ENABLED (src/env.ts), éteint par défaut. Éteint,
// sans les migrations 0066 et 0076, ou sans l'accord du membre donné sur SA case
// (consent.ts) : rien n'est noté.
//
// Noté : le jour (Paris), l'action, la pièce, sa marque, sa catégorie, son
// prix, le pays réglé sur le téléphone. Dans les pays de
// listes/paysReglementes.ts (les États-Unis) : rien, même avec l'accord. JAMAIS : l'heure, les mots cherchés, une
// photo, une vidéo, la boutique, l'écran, l'appareil, l'adresse IP. Une ligne
// par membre, par jour, par action et par pièce.
//
// Jamais attendu par la réponse, jamais une erreur pour le membre : au plus
// USAGE_PENDING_MAX écritures en même temps (les suivantes sont abandonnées) ;
// journal : l'action et le code de la base, jamais un membre ni une pièce.
import { z } from "zod";
import { USAGE_TRENDS_CONSENT_VERSIONS } from "@monapp/shared-types";
import { env } from "../../env.js";
import { storedCountry, usageStatsClosedIn } from "../memberCountry.js";
import { parisDay } from "../wishAlerts.js";
import { resetUsageStatsChoices, forgetUsageStatsChoice, usageStatsAgreed } from "./consent.js";
import { neverRecorded } from "./neverRecorded.js";
import { pieceFacts, type UsagePiece } from "./pieceFacts.js";
import { resetUsageStatsProbe, usageStatsSchemaState, type UsageDatabase } from "./schema.js";

export type UsageKind = "recherche" | "clic_boutique" | "envie_ajoutee" | "envie_retiree" | "achat";

/** Conservation du détail par membre, en mois : 3, et non plus 12 (avis de
 * l'avocat, 30 décembre 2026, point 15). La même durée est écrite dans l'accord
 * montré au membre, la politique de confidentialité et l'export de ses données :
 * la changer ici demande de les changer tous. Les tendances d'un mois sont
 * calculées à partir du 4 du mois suivant (night.ts), donc bien avant que son
 * premier jour ne s'efface : près de deux mois de marge pour un serveur endormi. */
export const USAGE_RETENTION_MONTHS = 3;
/** Écritures en même temps, au plus. */
export const USAGE_PENDING_MAX = 20;
/** Une écriture qui dure plus longtemps rend sa place. */
const WRITE_TIMEOUT_MS = 10_000;
/** Essais pour effacer le détail d'un membre qui retire son accord. */
const FORGET_ATTEMPTS = 3;
const FORGET_RETRY_MS = 2_000;

/** La pièce : une proposition (relue dans la base), ou ce que dit déjà la réponse. */
export type UsagePieceSource = { matchId: string } | UsagePiece;

export interface UsageAction {
  userId: string;
  kind: UsageKind;
  /** statsCountry(request), lib/memberCountry.ts ; false : pays où rien n'est noté. */
  country: string | null | false;
  piece: UsagePieceSource | null;
  /** Achat seulement. */
  source?: "membre" | "reseau";
  /** Jour de l'action, « AAAA-MM-JJ » (Paris). Par défaut : aujourd'hui. */
  day?: string;
}

const MATCH_ROW = z.object({ product_name: z.string(), merchant_url: z.string().nullable(), price_min: z.union([z.number(), z.string()]).nullable(), currency: z.string().nullable() });

const pending = new Set<Promise<void>>();

/** Une tâche de fond, sans jamais d'erreur qui remonte ni place gardée au-delà du délai. */
function inBackground(fastify: UsageDatabase, what: string, work: () => Promise<void>): void {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new UsageStatsError("délai dépassé")), WRITE_TIMEOUT_MS);
    timer.unref?.();
  });
  const task: Promise<void> = Promise.race([Promise.resolve().then(work), late])
    .catch((error: unknown) => {
      fastify.log.warn({ action: what, code: error instanceof UsageStatsError ? error.code : null }, "Statistiques d'usage : une ligne n'a pas été notée");
    })
    .finally(() => {
      clearTimeout(timer);
      pending.delete(task);
    });
  pending.add(task);
}

class UsageStatsError extends Error {
  constructor(readonly code: string | null) {
    super("Statistiques d'usage");
  }
}

async function readPiece(fastify: UsageDatabase, source: UsagePieceSource | null): Promise<UsagePiece | null> {
  if (source === null || !("matchId" in source)) return source;
  const { data, error } = await fastify.supabaseAdmin.from("product_matches").select("product_name, merchant_url, price_min, currency").eq("id", source.matchId).maybeSingle();
  if (error) throw new UsageStatsError(error.code ?? null);
  const row = MATCH_ROW.safeParse(data);
  return row.success ? { name: row.data.product_name, merchantUrl: row.data.merchant_url, price: row.data.price_min, currency: row.data.currency } : null;
}

async function write(fastify: UsageDatabase, action: UsageAction, day: string): Promise<void> {
  const { country } = action;
  if (country === false || (await usageStatsSchemaState(fastify)) !== "ready") return;
  if (!(await usageStatsAgreed(fastify, action.userId))) return;
  // Le pays du compte aussi (site compris). Un achat signalé par un réseau arrive sans pays : inconnu, il n'est pas noté.
  const account = await storedCountry(fastify, action.userId);
  if (account === null ? action.source === "reseau" : usageStatsClosedIn([account])) return;
  const piece = await readPiece(fastify, action.piece);
  const facts = pieceFacts(piece, country);
  // Une pièce trop intime, ou dont on doute, ne laisse aucune ligne (neverRecorded.ts). Une action sans pièce, elle,
  // ne dit rien d'autre que son jour (achat d'un réseau, envie sans boutique).
  if (action.piece !== null && (piece === null || neverRecorded(piece, facts))) return;
  const { error } = await fastify.supabaseAdmin.rpc("usage_event_record", {
    p_user_id: action.userId,
    p_versions: [...USAGE_TRENDS_CONSENT_VERSIONS],
    p_kind: action.kind,
    p_day: day,
    p_piece_key: facts.key,
    p_piece_name: facts.name,
    p_brand: facts.brand,
    p_category: facts.category,
    p_price: facts.price,
    p_currency: facts.currency,
    p_country: country,
    p_source: action.source ?? null,
    p_months: USAGE_RETENTION_MONTHS,
  });
  if (error) throw new UsageStatsError(error.code ?? null);
}

/** Note une action réussie. Rend la main tout de suite, ne lève jamais d'erreur. */
export function recordUsage(fastify: UsageDatabase, action: UsageAction): void {
  if (!env.USAGE_STATS_ENABLED || action.country === false || pending.size >= USAGE_PENDING_MAX) return;
  const day = action.day ?? parisDay(new Date());
  if (day === null) return;
  inBackground(fastify, action.kind, () => write(fastify, action, day));
}

/** Une envie (ligne de wishlist_items) ajoutée ou retirée par le membre. La
 * fiche de la proposition d'origine d'abord ; sinon (envie d'un ami, pièce d'une
 * vidéo) ce que l'envie a recopié de la boutique. Sans boutique : aucune pièce
 * (un titre seul peut avoir été tapé par le membre). */
export function recordWishUsage(
  fastify: UsageDatabase,
  userId: string,
  kind: "envie_ajoutee" | "envie_retiree",
  country: string | null | false,
  wish: { product_match_id: string | null; title: string; merchant_url: string | null; price_min: number | string | null; currency: string | null }
): void {
  const copied = wish.merchant_url === null ? null : { name: wish.title, merchantUrl: wish.merchant_url, price: wish.price_min, currency: wish.currency };
  const piece = wish.product_match_id ? { matchId: wish.product_match_id } : copied;
  recordUsage(fastify, { userId, kind, country, piece });
}

/** Achat signalé par le réseau d'une boutique : le jour de l'achat seulement,
 * car le réseau ne dit pas quelle pièce. `at` : l'instant de l'achat. */
export function recordNetworkPurchaseUsage(fastify: UsageDatabase, purchase: { userId: string; at: string | Date }): void {
  const day = parisDay(purchase.at);
  if (day === null) return;
  recordUsage(fastify, { userId: purchase.userId, kind: "achat", country: null, piece: null, source: "reseau", day });
}

// ---- Effacer ----
// QUEL QUE SOIT l'interrupteur, comme l'essayage virtuel (lib/tryon/purge.ts) :
// la durée promise et le retrait de l'accord tiennent même une fois les
// statistiques éteintes. Sans 0066 et 0076 : rien.

/** Jour de la dernière purge complète réussie. */
let purgedOn: string | null = null;

const later = (ms: number) => new Promise<void>((resolve) => void setTimeout(resolve, ms).unref?.());

/** « Pièces qui plaisent » refusée ou retirée : plus rien n'est noté, et tout le détail du membre est effacé. Un
 * effacement qui échoue est refait, puis rattrapé par la purge suivante. */
export function forgetUsage(fastify: UsageDatabase, userId: string, retryMs: number = FORGET_RETRY_MS): void {
  forgetUsageStatsChoice(userId);
  purgedOn = null;
  const task: Promise<void> = (async () => {
    let code: string | null = null;
    for (let attempt = 1; attempt <= FORGET_ATTEMPTS; attempt += 1) {
      if (attempt > 1) await later(retryMs);
      try {
        const state = await usageStatsSchemaState(fastify);
        if (state === "absent") return;
        const { error } = await fastify.supabaseAdmin.rpc("usage_events_forget", { p_user_id: userId });
        if (!error) return;
        code = error.code ?? null;
      } catch {
        code = null;
      }
    }
    fastify.log.warn({ code }, "Statistiques d'usage : détail non effacé après un retrait, rattrapé à la prochaine purge");
  })().finally(() => pending.delete(task));
  pending.add(task);
}

/** Le détail de plus de USAGE_RETENTION_MONTHS mois, et celui des membres sans
 * accord. Une fois par jour et par serveur : le détail est daté au jour. Ne
 * lève jamais d'erreur. */
export async function purgeUsageEvents(fastify: UsageDatabase, now: Date = new Date()): Promise<void> {
  const today = parisDay(now);
  if (today === null || purgedOn === today) return;
  try {
    if ((await usageStatsSchemaState(fastify)) !== "ready") return;
    const { error } = await fastify.supabaseAdmin.rpc("usage_events_purge", { p_months: USAGE_RETENTION_MONTHS, p_versions: [...USAGE_TRENDS_CONSENT_VERSIONS] });
    if (error) fastify.log.warn({ code: error.code ?? null }, "Statistiques d'usage : purge impossible");
    else purgedOn = today;
  } catch {
    fastify.log.warn({ code: null }, "Statistiques d'usage : purge impossible");
  }
}

/** Tests seulement : attend la fin des écritures. */
export async function waitForUsageStats(): Promise<void> {
  while (pending.size > 0) await Promise.allSettled([...pending]);
}

/** Tests seulement : oublie tout ce qui est en mémoire. */
export function resetUsageStats(): void {
  purgedOn = null;
  resetUsageStatsChoices();
  resetUsageStatsProbe();
}
