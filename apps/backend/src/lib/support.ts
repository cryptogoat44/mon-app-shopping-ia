// « Nous écrire » (étape 2 du site d'administration, migration 0078) : un membre
// écrit à l'équipe dans l'app, le fondateur répond dans « Retours », la réponse
// revient dans l'app. Un compte suspendu peut écrire : il conteste ainsi une
// décision. Les limites (une minute, cinq par jour, 30 jours) sont dans la base.
//
// Ici : le formulaire est-il ouvert, le texte nettoyé, les réponses parties
// annoncées (jamais leur texte), et l'effacement au bout de 30 jours et de 12
// mois, interrupteur éteint compris : la durée promise tient quand même.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SUPPORT_PUSH_DATA, type SupportDetails } from "@monapp/shared-types";
import { env } from "../env.js";
import { BRAND } from "./brand.js";
import { pushAvailable, sendPush } from "./push.js";
import { SCHEMA_UNKNOWN_RETRY_MS, schemaAbsent, type SchemaState } from "./schemaState.js";
import { parseDbRows } from "./validation.js";

type Db = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Le temps d'« Annuler » : la réponse part dix secondes après l'envoi. */
export const REPLY_DELAY_SECONDS = 10;
/** Le délai que vise le fondateur, jamais promis au membre ; une demande sur ses données a un mois (due_at, dans la base). */
export const REPLY_GOAL_HOURS = 72;
export const MUTE_DAYS = 30;

// ---- Ouvert ? ----

const SCHEMA_RETRY_MS = 5 * 60_000;
let known: { state: SchemaState; at: number } | null = null;

/** La base a-t-elle 0078 ? Présente : mémorisé ; absente : relu au bout de 5 minutes ; illisible : de 30 secondes. */
export async function supportSchemaState(fastify: Db, now: () => number = Date.now): Promise<SchemaState> {
  if (known && (known.state === "ready" || now() - known.at < (known.state === "absent" ? SCHEMA_RETRY_MS : SCHEMA_UNKNOWN_RETRY_MS))) return known.state;
  let state: SchemaState = "unknown";
  try {
    const { error } = await fastify.supabaseAdmin.from("support_mutes").select("user_id").limit(1);
    state = !error ? "ready" : schemaAbsent(error) ? "absent" : "unknown";
  } catch {
    // Base injoignable : inconnue.
  }
  known = { state, at: now() };
  return state;
}

/** Sans le site d'administration, personne ne lirait les messages : fermé. */
export const supportEnabled = (): boolean => env.SUPPORT_FORM_ENABLED && env.ADMIN_SITE_ENABLED;

export async function supportOpen(fastify: Db): Promise<boolean> {
  return supportEnabled() && (await supportSchemaState(fastify)) === "ready";
}

// ---- Le texte ----

/** Sans caractère invisible ni qui inverse le sens de lecture : ce que le
 * fondateur lit est ce qui a été écrit. Le liant des emojis composés reste. */
export function cleanWritten(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/(?![\n\u200D])[\p{Cc}\p{Cf}\p{Cs}\p{Co}]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const fitting = (pattern: RegExp) =>
  z
    .string()
    .transform((value) => value.trim())
    .refine((value) => pattern.test(value))
    .nullable()
    .catch(null);

/** Un détail inattendu est oublié : il n'empêche jamais d'écrire. */
export const supportDetailsSchema: z.ZodType<SupportDetails> = z
  .object({
    version: fitting(/^\d{1,4}(\.\d{1,4}){1,3}( \(\d{1,6}\))?$/),
    device: fitting(/^[\p{L}\p{N} ,.()'-]{1,60}$/u),
    screen: fitting(/^[a-z…/ >-]{1,120}$/),
    errorCode: fitting(/^[0-9a-z_ ]{1,60}$/),
    errorAt: z.iso.datetime({ offset: true }).nullable().catch(null),
  })
  .catch({ version: null, device: null, screen: null, errorCode: null, errorAt: null });

// ---- Les réponses parties ----

export const REPLY_PUSH_TEXT = { fr: `${BRAND} vous a répondu.`, en: `${BRAND} replied to you.` } as const;
const DEPARTURES = z.array(z.object({ user_id: z.guid(), language: z.enum(["fr", "en"]) }));

/** Annonce les réponses parties depuis le dernier passage, une fois chacune. Ne lève jamais d'erreur. */
export async function announceReplies(fastify: Db): Promise<void> {
  try {
    if ((await supportSchemaState(fastify)) !== "ready") return;
    const members = parseDbRows(DEPARTURES, await fastify.supabaseAdmin.rpc("support_departures"), "Réponses parties");
    if (members.length === 0 || !(await pushAvailable(fastify))) return;
    for (const { user_id, language } of members) await sendPush(fastify, fastify.log, user_id, { kind: "support", body: REPLY_PUSH_TEXT[language], data: SUPPORT_PUSH_DATA });
  } catch (error) {
    fastify.log.warn({ errorName: error instanceof Error ? error.name : null }, "Retours : réponse non annoncée");
  }
}

/** Juste après le départ d'une réponse qui vient d'être écrite. */
export function announceSoon(fastify: Db): void {
  setTimeout(() => void announceReplies(fastify), REPLY_DELAY_SECONDS * 1_000 + 500).unref?.();
}

// ---- L'horloge ----

const TICK_MS = 10 * 60_000;
const PURGE_EVERY_MS = 6 * 60 * 60_000;
let timer: ReturnType<typeof setInterval> | null = null;
let purgedAt = -Infinity;

/** Les départs manqués pendant un redémarrage, et l'effacement. */
export async function supportTick(fastify: Db, now = Date.now()): Promise<void> {
  await announceReplies(fastify);
  if (now - purgedAt < PURGE_EVERY_MS) return;
  try {
    if ((await supportSchemaState(fastify)) !== "ready") return;
    const { error } = await fastify.supabaseAdmin.rpc("support_purge");
    if (error) fastify.log.warn({ code: error.code ?? null }, "Retours : purge impossible");
    else purgedAt = now;
  } catch {
    fastify.log.warn("Retours : purge impossible");
  }
}

export function startSupport(fastify: Db): boolean {
  if (timer) return false;
  timer = setInterval(() => void supportTick(fastify), TICK_MS);
  timer.unref?.();
  void supportTick(fastify);
  return true;
}

/** Tests seulement. */
export function resetSupport(): void {
  if (timer) clearInterval(timer);
  timer = null;
  known = null;
  purgedAt = -Infinity;
}
