// L'arrêt d'urgence, demandé par l'adresse de la fiche rouge (routes/adminArret.ts).
// Il ne sait que fermer : le site, toutes les sessions, et il allume le mode
// absence. Rouvrir se fait dans Supabase, à la main (admin_state.site_open).
import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sendAdminAlert, stopAlert } from "./alerts.js";
import { alertTarget, stopHash } from "./config.js";
import { forgetLive, revoke } from "./identity.js";
import { setStoppedInMemory } from "./stopFlag.js";
import { stopEverything } from "./store.js";

/** Sans I, O, 0 ni 1 : rien ne se confond une fois imprimé. */
export const STOP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const STOP_SECRET_LENGTH = 25;

const RETRY_MS = 30_000;
/** Un même arrêt demandé plusieurs fois ne prévient qu'une fois par dix minutes. */
const ALERT_EVERY_MS = 10 * 60_000;
let retry: NodeJS.Timeout | null = null;
let lastAlertAt = 0;

/** Le secret tel qu'il a été imprimé, minuscules, tirets et espaces pardonnés. */
export function normalizeStopSecret(value: string): string | null {
  const secret = value.toUpperCase().replace(/[\s-]/g, "");
  return secret.length === STOP_SECRET_LENGTH && [...secret].every((letter) => STOP_ALPHABET.includes(letter)) ? secret : null;
}

export const stopSecretHash = (secret: string) => createHash("sha256").update(secret).digest("hex");

export function isStopSecret(value: string): boolean {
  const expected = stopHash();
  const secret = normalizeStopSecret(value);
  return expected !== null && secret !== null && timingSafeEqual(Buffer.from(stopSecretHash(secret), "hex"), Buffer.from(expected, "hex"));
}

/** Tests seulement. */
export function resetStop(): void {
  if (retry) clearTimeout(retry);
  retry = null;
  lastAlertAt = 0;
  setStoppedInMemory(false);
}

async function writeStop(fastify: FastifyInstance): Promise<boolean> {
  try {
    await stopEverything(fastify);
    // La base le sait : c'est elle qui décide de la suite, réouverture comprise.
    setStoppedInMemory(false);
    return true;
  } catch {
    return false;
  }
}

function retryLater(fastify: FastifyInstance): void {
  if (retry) return;
  retry = setTimeout(() => {
    retry = null;
    void writeStop(fastify).then((written) => {
      if (!written) retryLater(fastify);
    });
  }, RETRY_MS);
  retry.unref?.();
}

/** Ferme tout. « closed » : écrit dans la base ; « closed_for_now » : la base ne
 * répond pas, ce serveur ferme de mémoire et réessaie toutes les 30 secondes. */
export async function emergencyStop(fastify: FastifyInstance, now = Date.now()): Promise<"closed" | "closed_for_now"> {
  setStoppedInMemory(true);
  revoke(fastify, "global");
  forgetLive();
  const written = await writeStop(fastify);
  if (!written) retryLater(fastify);
  if (now - lastAlertAt >= ALERT_EVERY_MS) {
    lastAlertAt = now;
    fastify.log.warn("Administration : arrêt d'urgence demandé");
    const target = alertTarget();
    if (target) void sendAdminAlert(fastify, target, stopAlert(now));
  }
  return written ? "closed" : "closed_for_now";
}
