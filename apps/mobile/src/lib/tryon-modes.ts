// Les façons d'essayer dans la cabine (croquis validés par le fondateur le 30 décembre 2026) : « Photo · Vidéo · Miroir ».
// Un mode n'existe que si le serveur le propose (`video`, `live` dans GET /api/tryon/status) ET si l'app installée sait le
// faire (lib/tryon-native.ts) ; sinon rien n'est montré, et rien de natif n'est même regardé. `available: false` : proposé,
// mais pas compris dans la formule du membre : le mode se montre, avec une invitation.
// L'accord est le même pour la vidéo et le miroir (« L'accord est demandé une seule fois, pour la vidéo et le miroir ») : le
// serveur le donne deux fois, une par mode, et n'en garde qu'un.
// Logique pure, testée (tests/tryon-modes.test.ts). Imports relatifs : fichier lu par vitest.
import type { MembershipStatus, TryonConsentState, TryonStatus, TryonVideoStatus } from "@monapp/shared-types";
import { TRYON_LIVE_CONSENT_TEXT_VERSION } from "../i18n/tryon-live-fr";
import { stepForStatus } from "./tryon-flow";
import { tryonStatus, updateTryonStatus } from "./tryon-status";

export type CabinMode = "photo" | "video" | "miroir";
/** Les deux modes de cette livraison. */
export type NewCabinMode = Exclude<CabinMode, "photo">;

/** Le droit du membre à un mode : `limit` et `remaining` en vidéos, ou en SECONDES de miroir. */
export type TryonAllowance = TryonVideoStatus;

export function allowanceOf(status: TryonStatus, mode: NewCabinMode): TryonAllowance | null {
  if (!status.enabled) return null;
  return (mode === "video" ? status.video : status.live) ?? null;
}

/** Les modes à montrer, dans l'ordre du croquis. `present` n'est appelé que pour un mode que le serveur propose. */
export function offeredModes(status: TryonStatus, present: (mode: NewCabinMode) => boolean): CabinMode[] {
  const added = (["video", "miroir"] as const).filter((mode) => allowanceOf(status, mode) !== null && present(mode));
  return ["photo", ...added];
}

/** « Essayer » ouvre-t-il la cabine, ou d'abord la feuille du premier essayage ? L'accord de la photo ne conditionne ni la vidéo
 * ni le miroir, qui ont le leur : s'il ne manque que lui, et que l'un des deux est proposé, la cabine s'ouvre, et la photo le
 * demande à son premier geste. L'âge, lui, vaut pour tous. */
export function opensOnCabin(status: TryonStatus, present: (mode: NewCabinMode) => boolean): boolean {
  const { step } = stepForStatus(status);
  return step === "photo" || ((step === "consent" || step === "consent_reload") && offeredModes(status, present).length > 1);
}

/** Ce que le mode montre d'abord. `not_included` : pas dans la formule ; `none_left` : tout est utilisé, jusqu'à la date de
 * retour ; `consent` : l'accord sera demandé au premier départ ; `update` : le serveur demande un texte plus récent que celui
 * de cette app ; `ready` : rien ne manque. */
export type ModeAccess = "not_included" | "none_left" | "consent" | "update" | "ready";

export function modeAccess(allowance: TryonAllowance): ModeAccess {
  if (!allowance.available) return "not_included";
  if (allowance.remaining <= 0) return "none_left";
  if (!allowance.consent.required) return "ready";
  return allowance.consent.version === TRYON_LIVE_CONSENT_TEXT_VERSION ? "consent" : "update";
}

/** Une autre formule en donnerait-elle plus ? Seulement parmi celles en vente (GET /api/membership) ; inconnu : non. */
export function higherFormulaGives(mode: NewCabinMode, allowance: TryonAllowance, member: MembershipStatus | null): boolean {
  if (!member) return false;
  return member.offers.some((offer) => offer.formula !== member.formula && (mode === "video" ? offer.videos : offer.liveMinutes * 60) > allowance.limit);
}

// ---- L'état partagé suit une réponse du serveur, sans relire le statut ----

/** L'accord propre à la vidéo et au miroir ; null quand le serveur ne propose ni l'un ni l'autre. */
export function liveConsent(status: TryonStatus): TryonConsentState | null {
  return status.enabled ? ((status.video ?? status.live)?.consent ?? null) : null;
}

/** L'accord donné ou retiré vaut pour les deux modes. */
export function applyLiveConsent(consent: TryonConsentState): void {
  const status = tryonStatus();
  if (!status.enabled) return;
  updateTryonStatus({ ...(status.video ? { video: { ...status.video, consent } } : {}), ...(status.live ? { live: { ...status.live, consent } } : {}) });
}

/** Ce qui reste après un essai : des vidéos, ou des secondes (`remainingSeconds` de la fin d'un direct). */
export function applyRemaining(mode: NewCabinMode, remaining: number): void {
  const status = tryonStatus();
  const allowance = allowanceOf(status, mode);
  if (!allowance) return;
  const next = { ...allowance, remaining: Math.max(0, Math.floor(remaining)) };
  updateTryonStatus(mode === "video" ? { video: next } : { live: next });
}

// ---- Le mode choisi reste le même tant que l'app est ouverte, pour ce compte ----

let chosen: { userId: string | null; mode: CabinMode } | null = null;

export function rememberMode(userId: string | null, mode: CabinMode): void {
  chosen = { userId, mode };
}

/** Le mode où la cabine s'ouvre : celui demandé, sinon le dernier choisi, s'il est encore proposé ; sinon « Photo ». */
export function modeToOpen(offered: readonly CabinMode[], userId: string | null, asked?: CabinMode): CabinMode {
  const wanted = asked ?? (chosen?.userId === userId ? chosen.mode : "photo");
  return offered.includes(wanted) ? wanted : "photo";
}
