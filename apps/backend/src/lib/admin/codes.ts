// Un essai de connexion ou de code, compté dans la base AVANT d'être vérifié :
// mille essais lancés ensemble n'en font que cinq. Cinq refusés, connexion et
// gestes comptés ensemble : tout se ferme 30 minutes et l'alerte part.
import type { FastifyInstance } from "fastify";
import { fiveCodesAlert, sendAdminAlert } from "./alerts.js";
import { alertTarget } from "./config.js";
import { forgetLive, revoke } from "./identity.js";
import { beginAttempt, failAttempt, undoAttempt, type Actor } from "./store.js";

/** Réponse retenue après un refus, pour que sa durée ne dise pas si le mot de
 * passe était juste. Remis à zéro par les tests. */
export const REFUSAL = { minimumMs: 1_500 };
const LOCK_MS = 30 * 60_000;
let lastLockAlertAt = 0;

export type AttemptAnswer = { kind: "right" } | { kind: "wrong" | "used"; left: number } | { kind: "locked" | "stopped" };

/** Tests seulement. */
export function resetLockAlert(): void {
  lastLockAlertAt = 0;
}

/** Tout est fermé : chez Supabase aussi, et le fondateur est prévenu, une fois par frein. */
export function closedByCodes(fastify: FastifyInstance, actor: Actor, now = Date.now()): void {
  revoke(fastify, "global");
  forgetLive();
  if (now - lastLockAlertAt < LOCK_MS) return;
  lastLockAlertAt = now;
  const target = alertTarget();
  if (target) void sendAdminAlert(fastify, target, fiveCodesAlert(actor.device, actor.country, now));
}

export async function countedAttempt(
  fastify: FastifyInstance,
  options: {
    /** « connexion », « installation » ou le nom du geste : pour le journal. */
    action: string;
    actor: Actor;
    codeHash: string | null;
    evenStopped?: boolean;
    check: () => Promise<boolean>;
  }
): Promise<AttemptAnswer> {
  const startedAt = Date.now();
  const { action, actor, codeHash } = options;
  const begun = await beginAttempt(fastify, codeHash, options.evenStopped);
  if (begun === "stopped") return { kind: "stopped" };
  if (begun === "locked") {
    closedByCodes(fastify, actor);
    return { kind: "locked" };
  }
  if (begun === "ok") {
    let right: boolean;
    try {
      right = await options.check();
    } catch (error) {
      // Supabase ou la base muets : rien n'a été vérifié, l'essai ne compte pas.
      await undoAttempt(fastify, codeHash).catch(() => undefined);
      throw error;
    }
    if (right) return { kind: "right" };
  }
  const failed = await failAttempt(fastify, action, actor);
  if (failed.locked) closedByCodes(fastify, actor);
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, startedAt + REFUSAL.minimumMs - Date.now())));
  return failed.locked ? { kind: "locked" } : { kind: begun === "used" ? "used" : "wrong", left: failed.left_count };
}
