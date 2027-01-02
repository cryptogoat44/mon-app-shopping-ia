// « Cette image est-elle celle d'un essai de ce membre ? » (migration 0064) :
// la seule porte par laquelle l'image d'un essai peut entrer quelque part dans
// Spotto (un message aujourd'hui, une publication du fil demain).
// Quand un essai réussit, le serveur note l'empreinte SHA-256 de l'image qu'il
// rend (tryon_events.result_sha256), jamais l'image. Quand le membre l'envoie,
// l'app renvoie les octets reçus, tels quels : le serveur refait l'empreinte
// et la cherche parmi les essais réussis de CE membre dans les dernières 24
// heures. Une photo libre, une image retouchée, l'essai d'un autre membre ou
// un essai plus ancien : refusés, sans dire lequel des quatre.
import { createHash } from "node:crypto";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { TryonStoreError } from "./store.js";

type Db = FastifyInstance["supabaseAdmin"];

/** Durée pendant laquelle l'image d'un essai peut être envoyée. */
export const OWN_RESULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** L'empreinte d'une image : les mêmes octets donnent toujours la même. */
export function resultFingerprint(image: Buffer): string {
  return createHash("sha256").update(image).digest("hex");
}

/** Note l'empreinte de l'image rendue par un essai réussi. Au mieux : une base
 * sans 0064, ou en panne, ne change rien à l'essai (l'image ne pourra
 * seulement pas être envoyée à un ami). Ne lève jamais d'erreur. */
export async function rememberOwnResult(db: Db, log: FastifyBaseLogger, eventId: string, userId: string, image: Buffer): Promise<void> {
  try {
    const { error } = await db.from("tryon_events").update({ result_sha256: resultFingerprint(image) }).eq("id", eventId).eq("user_id", userId).eq("status", "succeeded");
    if (error) log.warn({ code: error.code ?? null }, "Essayage : empreinte de l'image non notée");
  } catch {
    log.warn({ code: null }, "Essayage : empreinte de l'image non notée");
  }
}

const EVENT_ROWS = z.array(z.object({ id: z.guid(), item_id: z.guid() }));

/** L'essai réussi de `userId` dont cette image est exactement le résultat, dans
 * les dernières 24 heures, et les pièces essayées (dans l'ordre ; une seule
 * pour l'essayage photo). Sinon null. Base illisible : TryonStoreError. */
export async function findOwnResult(db: Db, userId: string, image: Buffer, now: number = Date.now()): Promise<{ eventId: string; itemIds: string[] } | null> {
  const { data, error } = await db
    .from("tryon_events")
    .select("id, item_id")
    .eq("user_id", userId)
    .eq("status", "succeeded")
    .eq("result_sha256", resultFingerprint(image))
    .gt("finished_at", new Date(now - OWN_RESULT_MAX_AGE_MS).toISOString())
    .limit(1);
  const rows = EVENT_ROWS.safeParse(data);
  if (error || !rows.success) throw new TryonStoreError("recherche de l'essai d'une image", error?.code);
  const event = rows.data[0];
  return event ? { eventId: event.id, itemIds: [event.item_id] } : null;
}

/** Vide les empreintes qui ne servent plus (essais de plus de 24 heures). */
export async function forgetOldFingerprints(db: Db, now: number = Date.now()): Promise<void> {
  const { error } = await db
    .from("tryon_events")
    .update({ result_sha256: null })
    .not("result_sha256", "is", null)
    .lt("finished_at", new Date(now - OWN_RESULT_MAX_AGE_MS).toISOString());
  if (error) throw new TryonStoreError("effacement des empreintes passées", error.code);
}
