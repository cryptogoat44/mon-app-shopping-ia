// Le compte des essais photo d'un membre, tenu par la base de deux façons :
// - sans la migration 0063 : le mois civil et les essais offerts de 0042,
//   exactement comme avant (lib/tryon/store.ts) ;
// - avec 0063 : la formule du membre, sur son mois glissant
//   (lib/tryon/storeV2.ts). Pour l'app installée, la réponse garde sa forme :
//   `free` dit ce qu'il reste du quota (bonus d'achat compris), `bonus` les
//   essais offerts (0042), pris ensuite.
// La route (routes/tryon.ts) choisit une fois par essai : un essai réservé
// d'une façon se termine de la même.
import type { FastifyInstance } from "fastify";
import type { TryonRemaining } from "@monapp/shared-types";
import type { TryonAlertKind } from "./alerts.js";
import { nextMonthStart } from "./calendar.js";
import { TRYON_CONSENT_VERSION, type TryonConfig } from "./config.js";
import type { TryonFailureCode } from "./failures.js";
import { completeTry, CREDITS_PER_TRY, failTry, MAX_TRIES_IN_FLIGHT, readRemaining, reserveTry, type ReservationStatus } from "./store.js";
import { finishV2, readFormulaRemaining, reserveV2, type FormulaRemaining, type V2Refusal } from "./storeV2.js";

type Db = FastifyInstance["supabaseAdmin"];
/** Comme 0042 : un essai resté en cours est refermé au bout de 3 minutes. */
const PHOTO_HOLD_SECONDS = 180;

/** `estimate` : ce qu'il reste après cet essai, si le décompte ne peut pas être lu. */
export type PhotoReservation = { status: "reserved"; eventId: string; estimate: TryonRemaining } | { status: Exclude<ReservationStatus, "reserved"> | V2Refusal };

export interface PhotoCompletion {
  /** Pris sur le gratuit ou sur l'offert (0042), sur la formule du membre (0063) ; null : pas décompté. */
  quotaSource: "free" | "bonus" | "formula" | null;
  remaining: TryonRemaining;
  newAlerts: TryonAlertKind[];
}

export interface PhotoLedger {
  remaining(): Promise<TryonRemaining>;
  reserve(itemId: string): Promise<PhotoReservation>;
  /** Essai réussi ; null si la base ne le connaît plus (jamais compté deux fois). */
  succeed(reservation: { eventId: string; estimate: TryonRemaining }, creditsUsed: number, durationMs: number): Promise<PhotoCompletion | null>;
  /** Essai échoué ; les alertes du budget qui viennent d'apparaître. */
  fail(eventId: string, code: TryonFailureCode, durationMs: number, creditsBilled: number): Promise<TryonAlertKind[]>;
}

/** Sans 0063. `config` : celui du membre (tryonQuotaFor, routes/tryon.ts). */
export function monthlyLedger(db: Db, userId: string, config: TryonConfig, monthlyLimit: number | null, now: () => Date): PhotoLedger {
  const shown = (left: { free: number; bonus: number }): TryonRemaining => ({
    free: left.free,
    bonus: left.bonus,
    nextReset: nextMonthStart(now(), config.timeZone).toISOString(),
    monthlyLimit,
  });
  return {
    remaining: async () => shown(await readRemaining(db, userId, config)),
    reserve: async (itemId) => {
      const reservation = await reserveTry(db, userId, itemId, config);
      if (reservation.status !== "reserved") return reservation;
      // Pris sur le gratuit s'il en restait, sinon sur l'offert.
      const { free, bonus } = reservation;
      return { status: "reserved", eventId: reservation.eventId, estimate: shown(free > 0 ? { free: free - 1, bonus } : { free: 0, bonus: Math.max(bonus - 1, 0) }) };
    },
    succeed: async ({ eventId }, creditsUsed, durationMs) => {
      const completion = await completeTry(db, eventId, userId, creditsUsed, durationMs, config);
      if (completion.status === "not_found") return null;
      return { quotaSource: completion.quotaSource, remaining: shown(completion), newAlerts: completion.newAlerts };
    },
    fail: async (eventId, code, durationMs, creditsBilled) => (await failTry(db, eventId, userId, code, durationMs, creditsBilled, config)).newAlerts,
  };
}

function photosShown(left: FormulaRemaining): TryonRemaining {
  return { free: left.photos.left, bonus: left.photos.offered, nextReset: left.periodEnd.toISOString(), monthlyLimit: left.photos.limit };
}

/** Avec 0063 : quotas, période et bonus d'achat de la formule du membre. */
export function formulaLedger(db: Db, userId: string, config: TryonConfig, rules: { subscriptions: boolean; requireAdult: boolean }, now: () => Date): PhotoLedger {
  const spend = { budgetUsd: config.monthlyBudgetUsd, alertThreshold: config.alertThreshold, timeZone: config.timeZone };
  const remaining = async () => photosShown(await readFormulaRemaining(db, userId, rules.subscriptions));
  return {
    remaining,
    reserve: async (itemId) => {
      const reservation = await reserveV2(db, {
        userId,
        itemId,
        mode: "photo",
        ...rules,
        consentVersion: TRYON_CONSENT_VERSION,
        seconds: null,
        priceUsd: config.pricePerCreditUsd * CREDITS_PER_TRY,
        budgetUsd: config.monthlyBudgetUsd,
        maxInFlight: MAX_TRIES_IN_FLIGHT,
        holdSeconds: PHOTO_HOLD_SECONDS,
        timeZone: config.timeZone,
      });
      if (reservation.status !== "reserved") return reservation;
      // Essais offerts : inconnus ici ; seule une lecture manquée après l'essai montre ce 0.
      const estimate = { free: reservation.leftAfter, bonus: 0, nextReset: nextMonthStart(now(), config.timeZone).toISOString() };
      return { status: "reserved", eventId: reservation.eventId, estimate };
    },
    succeed: async ({ eventId, estimate }, creditsUsed, durationMs) => {
      const finished = await finishV2(db, { eventId, userId, failure: null, credits: creditsUsed, costUsd: creditsUsed * config.pricePerCreditUsd, seconds: null, durationMs, ...spend });
      if (finished.status === "not_found") return null;
      // Décompté : une lecture manquée ensuite ne fait pas échouer l'essai.
      return { quotaSource: finished.counted ? "formula" : null, remaining: await remaining().catch(() => estimate), newAlerts: finished.newAlerts };
    },
    fail: async (eventId, code, durationMs, creditsBilled) =>
      (await finishV2(db, { eventId, userId, failure: code, credits: creditsBilled, costUsd: creditsBilled * config.pricePerCreditUsd, seconds: null, durationMs, ...spend })).newAlerts,
  };
}
