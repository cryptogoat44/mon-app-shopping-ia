// Ce qu'il reste de vidéos et de miroir, en toutes lettres (demande du fondateur, 30 décembre 2026 : « des compteurs affichés
// pour tous les quotas visibles »). Les nombres viennent toujours du serveur ; ici, seulement leur écriture.
// Logique pure, testée (tests/tryon-left.test.ts). Imports relatifs : fichier lu par vitest.
import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { tryonLiveText } from "../i18n/tryon-live";
import { formatDayMonth } from "./format";
import type { Locale } from "./preferences";
import { resetDay } from "./tryon-flow";
import type { NewCabinMode, TryonAllowance } from "./tryon-modes";

const NBSP = "\u00a0";

function parts(seconds: number): { minutes: number; rest: number } {
  const whole = Math.max(0, Math.floor(seconds));
  return { minutes: Math.floor(whole / 60), rest: whole % 60 };
}

/** « 21 min 40 s », « 30 min », « 45 s ». Les mêmes signes dans les deux langues. */
export function formatSeconds(seconds: number): string {
  const { minutes, rest } = parts(seconds);
  return [minutes > 0 ? `${minutes}${NBSP}min` : null, rest > 0 || minutes === 0 ? `${rest}${NBSP}s` : null].filter(Boolean).join(NBSP);
}

/** L'heure qui file, pendant le direct et l'enregistrement : « 21:40 », « 0:10 ». */
export function clock(seconds: number): string {
  const { minutes, rest } = parts(seconds);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** Lu par VoiceOver : « 21 minutes et 40 secondes ». */
export function spokenSeconds(seconds: number): string {
  const { minutes, rest } = parts(seconds);
  return tryonLiveText.left.spoken(minutes, rest);
}

/** À droite de la pièce : « 24 restantes », « 21 min 40 s restantes ». */
export function leftText(mode: NewCabinMode, allowance: TryonAllowance): string {
  const { left } = tryonLiveText;
  return mode === "video" ? left.videos(allowance.remaining) : left.time(formatSeconds(allowance.remaining), allowance.remaining);
}

/** Avec la limite : « 12 vidéos sur 30 », « 21 min 40 s sur 30 min ». */
export function leftOfText(mode: NewCabinMode, allowance: TryonAllowance): string {
  const { left } = tryonLiveText;
  return mode === "video" ? left.videosOf(allowance.remaining, allowance.limit) : left.timeOf(formatSeconds(allowance.remaining), formatSeconds(allowance.limit));
}

/** Le jour où tout repart (« 14 janvier ») : celui de la formule du membre (GET /api/membership), sinon celui du statut de
 * l'essayage ; les deux viennent du serveur, jamais supposés. null : inconnu. */
export function returnDay(status: TryonStatus, member: MembershipStatus | null, locale: Locale): string | null {
  if (member) return formatDayMonth(member.resetsOn, locale);
  return status.enabled ? resetDay(status.remaining.nextReset, locale) : null;
}

/** Plus rien : « Vos 30 vidéos reviennent le 14 janvier. » ; sans date lisible, la phrase sans date. */
export function noneLeftText(mode: NewCabinMode, allowance: TryonAllowance, day: string | null): string {
  const { none } = tryonLiveText;
  if (mode === "video") return day ? none.videosOn(allowance.limit, day) : none.videos;
  return day ? none.timeOn(formatSeconds(allowance.limit), day) : none.time;
}
