// Vidéo et miroir de l'essayage : ce qu'une erreur veut dire, ce qu'on en dit au membre et ce qu'il peut faire. Mêmes règles que
// lib/tryon-flow.ts : un code connu a sa phrase ; un code inconnu garde celle du serveur, déjà dans la langue de l'app ; les
// messages sont calculés à l'affichage, jamais gardés.
// Logique pure, testée (tests/tryon-live-flow.test.ts). Imports relatifs : fichier lu par vitest.
import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { tryonText } from "../i18n/tryon";
import { tryonLiveText } from "../i18n/tryon-live";
import type { LiveOwnCode } from "../i18n/tryon-live-fr";
import type { TryonServerCode } from "../i18n/tryon-fr";
import { ApiError } from "./api-error";
import type { Locale } from "./preferences";
import { failureOf, type TryonFailure } from "./tryon-flow";
import { noneLeftText, returnDay } from "./tryon-left";
import { allowanceOf, type NewCabinMode } from "./tryon-modes";

/** Relire l'état de la vidéo : toutes les 4 s (le serveur demande 3 à 5 s). */
export const VIDEO_POLL_MS = 4_000;
/** Signe de vie du direct : dès la connexion, puis toutes les 5 s. */
export const LIVE_BEAT_MS = 5_000;
const LONGEST_WAIT_MS = 30_000;

/** `status` : le code HTTP (null sans réponse) ; `retryAfterSeconds` : l'attente demandée par un 429. */
export type LiveFailure = TryonFailure & { status: number | null; retryAfterSeconds: number | null };

/** Lit une erreur de lib/tryon-live-api.ts. null : abandonné par l'écran lui-même, il n'y a rien à dire. */
export function liveFailureOf(error: unknown): LiveFailure | null {
  // Par leur nom : lib/tryon-live-api.ts emporte la configuration réseau, ce fichier reste pur.
  const name = error instanceof Error ? error.name : "";
  if (name === "LiveCancelledError") return null;
  if (name === "LiveTimeoutError") return { kind: "no_answer", status: null, retryAfterSeconds: null };
  const failure = failureOf(error);
  return error instanceof ApiError ? { ...failure, status: error.status, retryAfterSeconds: error.retryAfterSeconds } : { ...failure, status: null, retryAfterSeconds: null };
}

/** L'échec annoncé par le suivi d'une vidéo (« failed ») : même forme qu'un refus. */
export function jobFailure(error: string, message: string | null): LiveFailure {
  return { kind: "server", code: error, message, status: null, retryAfterSeconds: null };
}

/** Pendant l'attente de la vidéo : un accroc qui passe (réseau, serveur occupé, trop de demandes). On redemande, sans rien
 * montrer ; tout autre refus est définitif. */
export function isPassing(failure: LiveFailure): boolean {
  if (failure.kind !== "server") return true;
  if (failure.code === "feature_disabled") return false;
  return failure.status === 429 || (failure.status !== null && failure.status >= 500);
}

/** L'attente avant de redemander : celle du serveur (429), sinon de plus en plus longue. `attempt` : 1 au premier accroc. */
export function waitBeforeRetry(failure: LiveFailure, attempt: number): number {
  if (failure.retryAfterSeconds !== null) return Math.max(VIDEO_POLL_MS, failure.retryAfterSeconds * 1000);
  return Math.min(LONGEST_WAIT_MS, VIDEO_POLL_MS * 2 ** Math.max(0, Math.min(attempt, 5) - 1));
}

/** Après ce refus, le statut est à relire (refreshTryonStatus) : le droit, l'accord ou le compteur affiché n'est plus le bon. */
export function liveNeedsStatus(failure: LiveFailure): boolean {
  if (failure.kind !== "server") return true;
  return ["feature_disabled", "tryon_age_required", "tryon_minor", "tryon_consent_required", "tryon_consent_outdated", "tryon_not_included", "tryon_quota_exhausted"].includes(failure.code);
}

/** Ce que le membre peut faire. `retry` : renvoyer la même chose ; `restart` : se filmer ou allumer à nouveau ; `piece` :
 * choisir une autre pièce ; `later` : rien pour l'instant ; `status` : le statut relu décide (accord, formule, compteur). */
export type LiveAction = "retry" | "restart" | "piece" | "later" | "status";

export interface LiveFailureView {
  title: string;
  message: string;
  action: LiveAction;
}

const ACTIONS: Partial<Record<string, LiveAction>> = {
  tryon_not_found: "restart",
  tryon_not_included: "status",
  tryon_video_invalid: "restart",
  tryon_video_duration: "restart",
  tryon_video_failed: "restart",
  tryon_live_ended: "restart",
  tryon_live_unreported: "later",
  tryon_moderation_blocked: "piece",
  tryon_item_not_found: "piece",
  tryon_item_not_eligible: "piece",
  tryon_item_not_wearable: "piece",
  tryon_image_unreadable: "piece",
  file_too_large: "restart",
  tryon_quota_exhausted: "status",
  tryon_consent_required: "status",
  tryon_consent_outdated: "status",
  tryon_age_required: "status",
  tryon_minor: "status",
  feature_disabled: "status",
  tryon_budget_reached: "later",
  tryon_rate_limited: "later",
  rate_limited: "later",
};

const own = (codes: object, code: string): boolean => Object.prototype.hasOwnProperty.call(codes, code);

function messageOf(mode: NewCabinMode, failure: LiveFailure, status: TryonStatus, member: MembershipStatus | null, locale: Locale): string {
  const video = mode === "video";
  const text = tryonLiveText;
  if (failure.kind === "offline") return tryonText.fallback.offline;
  if (failure.kind === "no_answer") return video ? text.videoErrors.noAnswer : text.mirrorErrors.noAnswer;
  if (failure.kind === "unexpected") return video ? text.videoErrors.generic : text.mirrorErrors.generic;
  switch (failure.code) {
    case "file_too_large":
      return text.videoErrors.tooLarge;
    case "tryon_attest_required":
      return video ? text.videoErrors.attest : text.mirrorErrors.attest;
    case "tryon_image_unreadable":
      return video ? text.videoErrors.unreadable : text.mirrorErrors.unreadable;
    case "tryon_quota_exhausted": {
      const allowance = allowanceOf(status, mode);
      return allowance ? noneLeftText(mode, allowance, returnDay(status, member, locale)) : text.none[video ? "videos" : "time"];
    }
    // Plusieurs limites partagent ce code (par heure, par jour, pour tout le service) : le message du serveur dit laquelle.
    case "tryon_rate_limited":
      return failure.message ?? tryonText.errors.tryon_rate_limited;
  }
  if (own(text.errors, failure.code)) return text.errors[failure.code as LiveOwnCode];
  if (own(tryonText.errors, failure.code)) return tryonText.errors[failure.code as TryonServerCode];
  return failure.message ?? (video ? text.videoErrors.generic : text.mirrorErrors.generic);
}

/** Le refus, dans la langue de l'app, et ce qu'il laisse faire. */
export function liveFailureView(mode: NewCabinMode, failure: LiveFailure, status: TryonStatus, member: MembershipStatus | null, locale: Locale): LiveFailureView {
  const message = messageOf(mode, failure, status, member, locale);
  // Session finie : lib/session-expiry.ts ramène à la connexion, il n'y a rien à refaire ici.
  const action = failure.kind !== "server" ? "retry" : failure.status === 401 ? "later" : (ACTIONS[failure.code] ?? "retry");
  return { title: tryonLiveText.failed[mode], message, action };
}
