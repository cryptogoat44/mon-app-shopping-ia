// Demandes de retrait d'une image (« Prêt pour les États-Unis », 30 décembre
// 2026, migration 0073) : une image intime montrée sans accord, « je suis sur
// cette image », ou une œuvre reprise sans permission. Ouvertes à tous, sans
// compte. Chacune a un numéro de suivi et 48 heures pour une réponse ; le
// retrait (removal_take_down, dans la base) masque aussi toutes les copies
// identiques du fichier.
//
// Ici : le numéro, les alertes au fondateur (à l'arrivée, puis 24 h et 6 h
// avant la fin du délai, puis une fois passé), et l'effacement du nom, de
// l'adresse et de la description un an après la réponse. Sans 0073 : rien.
import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { REMOVAL_KINDS, type RemovalKind } from "@monapp/shared-types";
import { raiseAlert } from "./alerts.js";
import { FILES_WAIT_MS, settleModerationFiles } from "./moderationFiles.js";
import { schemaAbsent } from "./schemaState.js";
import { parseDbRows } from "./validation.js";

type RemovalsDatabase = Pick<FastifyInstance, "supabaseAdmin" | "log">;

const HOUR_MS = 60 * 60_000;
/** Un an après la réponse, on ne sait plus qui a demandé ni où était l'image. */
export const REMOVAL_CONTACT_DAYS = 365;
const TICK_MS = 10 * 60_000;

/** Sans 0 ni O, 1 ni I : le numéro se recopie à la main, ou se dicte. */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const REFERENCE = /^[2-9A-HJ-NP-Z]{12}$/;

export function newReference(): string {
  const letters = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]!).join("");
  return grouped(letters);
}
const grouped = (letters: string) => letters.replace(/(.{4})(?=.)/g, "$1-");

/** Le numéro tel qu'il est gardé, quelle que soit la façon de le taper ; null : pas un numéro. */
export function cleanReference(typed: string): string | null {
  const letters = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return REFERENCE.test(letters) ? grouped(letters) : null;
}

const ASKED: Record<RemovalKind, string> = {
  intimate: "Image intime montrée sans accord",
  pictured: "« Je suis sur cette image »",
  copyright: "Droit d'auteur",
};

/** Prévient le fondateur tout de suite : le motif, jamais qui demande ni où est l'image. */
export function alertRemovalAsked(fastify: RemovalsDatabase, kind: RemovalKind): void {
  raiseAlert(fastify.log, { kind: "retrait_demande", message: `Demande de retrait : ${ASKED[kind]}. 48 heures pour répondre`, tags: { motif: kind } });
}

const STEPS = [
  { step: "depasse", hours: 0, text: "le délai de 48 heures est passé" },
  { step: "6h", hours: 6, text: "moins de 6 heures pour répondre" },
  { step: "24h", hours: 24, text: "moins de 24 heures pour répondre" },
] as const;

const DUE_ROWS = z.array(z.object({ id: z.guid(), kind: z.enum(REMOVAL_KINDS), due_at: z.string() }));

/** Un passage : les rappels, puis les effacements. Ne lève jamais d'erreur. */
export async function watchRemovals(fastify: RemovalsDatabase, now = Date.now()): Promise<void> {
  try {
    const db = fastify.supabaseAdmin;
    const soon = await db
      .from("removal_requests")
      .select("id, kind, due_at")
      .eq("state", "open")
      .lte("due_at", new Date(now + 24 * HOUR_MS).toISOString())
      .order("due_at")
      .limit(100);
    if (schemaAbsent(soon.error)) return;
    for (const row of parseDbRows(DUE_ROWS, soon, "Demandes de retrait")) {
      const left = Date.parse(row.due_at) - now;
      const due = STEPS.find((one) => left <= one.hours * HOUR_MS)!;
      raiseAlert(
        fastify.log,
        {
          kind: "retrait_delai",
          message: `Demande de retrait sans réponse : ${due.text}`,
          tags: { motif: row.kind, etape: due.step },
          onceKey: `retrait_delai:${row.id}:${due.step}`,
          onceMs: 30 * 24 * HOUR_MS,
        },
        now
      );
    }
    const erased = await db
      .from("removal_requests")
      .update({ location: null, work: null, contact_name: null, contact_email: null, erased_at: new Date(now).toISOString() })
      .neq("state", "open")
      .is("erased_at", null)
      .lte("handled_at", new Date(now - REMOVAL_CONTACT_DAYS * 24 * HOUR_MS).toISOString());
    if (erased.error) throw new Error("Coordonnées non effacées");
  } catch (error) {
    fastify.log.error({ error }, "Demandes de retrait : passage interrompu, repris dans dix minutes");
  }
}

/** Après un retrait : les fichiers quittent leur adresse publique (FILES_WAIT_MS
 * au plus ; la suite après la réponse). En reste-t-il un ? Base muette : oui. */
export async function filesStillPublic(fastify: RemovalsDatabase, waitMs: number = FILES_WAIT_MS): Promise<boolean> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([settleModerationFiles(fastify), new Promise<void>((resolve) => (timeout = setTimeout(resolve, waitMs)))]);
  clearTimeout(timeout);
  const left = await fastify.supabaseAdmin.from("moderation_files").select("id").eq("state", "pending").limit(1);
  return left.error !== null || ((left.data as unknown[] | null) ?? []).length > 0;
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startRemovals(fastify: RemovalsDatabase, everyMs: number = TICK_MS): boolean {
  if (timer) return false;
  timer = setInterval(() => void watchRemovals(fastify), everyMs);
  timer.unref?.();
  void watchRemovals(fastify);
  return true;
}

/** Tests seulement. */
export function stopRemovals(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
