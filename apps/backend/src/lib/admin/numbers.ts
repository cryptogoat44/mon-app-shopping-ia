// Les nombres du premier écran et des e-mails du jour. Rien d'un membre.
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { breakerState, readJudgedSearches } from "../searchBreaker.js";
import type { AdminNumbers } from "./store.js";

/** « Signaler » promet un examen sous 24 heures. */
export const REPORT_PROMISE_HOURS = 24;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** Heures qui restent avant la fin des 24 heures promises ; négatif : dépassé. */
export function reportHoursLeft(oldestReport: string | null, now: number): number | null {
  if (!oldestReport) return null;
  const left = REPORT_PROMISE_HOURS - (now - Date.parse(oldestReport)) / HOUR_MS;
  return left >= 0 ? Math.floor(left) : -Math.ceil(-left);
}

/** Au rythme des sept derniers jours, le nombre de jours avant que le plafond du
 * mois ferme la recherche ; null : elle tiendra jusqu'au prochain cycle. */
export function searchClosesInDays(numbers: Pick<AdminNumbers, "month_calls" | "week_calls" | "week_days" | "next_renewal">, monthlyCap: number, now: number): number | null {
  if (numbers.month_calls >= monthlyCap) return 0;
  // Moins d'un jour de recul ne fait pas un rythme.
  const perDay = numbers.week_calls / Math.max(numbers.week_days, 1);
  if (perDay <= 0) return null;
  const days = (monthlyCap - numbers.month_calls) / perDay;
  return now + days * DAY_MS < Date.parse(`${numbers.next_renewal}T00:00:00Z`) ? Math.floor(days) : null;
}

/** ok ; paused : le disjoncteur, 15 minutes ; daily_cap et monthly_cap : plafond
 * atteint ; unknown : illisible. */
export type SearchState = "ok" | "paused" | "daily_cap" | "monthly_cap" | "unknown";

export async function searchState(fastify: FastifyInstance, numbers: AdminNumbers, now: number): Promise<SearchState> {
  if (numbers.month_calls >= env.SERPAPI_MONTHLY_CAP) return "monthly_cap";
  if (numbers.day_calls >= env.SERPAPI_DAILY_CAP) return "daily_cap";
  try {
    return breakerState(await readJudgedSearches(fastify, "image", now), now).open ? "paused" : "ok";
  } catch {
    return "unknown";
  }
}

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/** L'e-mail de 8 h : des nombres seulement. */
export function morningLines(numbers: AdminNumbers, now: number): string[] {
  const lines: string[] = [];
  const left = reportHoursLeft(numbers.oldest_report, now);
  if (numbers.reports > 0 && left !== null) {
    const delay = left >= 0 ? `il reste ${plural(left, "heure", "heures")}` : `les 24 heures promises sont dépassées de ${plural(-left, "heure", "heures")}`;
    lines.push(`${plural(numbers.reports, "signalement", "signalements")} à traiter ; pour le plus ancien, ${delay}.`);
  }
  const closes = searchClosesInDays(numbers, env.SERPAPI_MONTHLY_CAP, now);
  if (closes === 0) lines.push("La recherche atteint son plafond du mois aujourd'hui.");
  else if (closes !== null) lines.push(`Au rythme de la semaine, la recherche fermera dans ${plural(closes, "jour", "jours")}.`);
  return lines.length > 0 ? lines : ["Rien ne vous attend."];
}

/** À 19 h : un signalement passera-t-il ses 24 heures avant demain, 8 h ? */
export function eveningLines(numbers: AdminNumbers, now: number): string[] | null {
  const left = reportHoursLeft(numbers.oldest_report, now);
  if (left === null || left >= 13) return null;
  return left >= 0
    ? [`Un signalement attend depuis ${plural(REPORT_PROMISE_HOURS - left, "heure", "heures")} : les 24 heures promises finissent avant demain matin.`]
    : [`Un signalement attend toujours : les 24 heures promises sont dépassées de ${plural(-left, "heure", "heures")}.`];
}
