// Les nombres du premier écran et des e-mails du jour. Rien d'un membre.
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { breakerState, readJudgedSearches } from "../searchBreaker.js";
import { REPLY_GOAL_HOURS, supportEnabled } from "../support.js";
import type { AdminNumbers } from "./store.js";

/** « Signaler » promet un examen sous 24 heures. */
export const REPORT_PROMISE_HOURS = 24;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** Heures qui restent avant la fin des 24 heures promises ; négatif : dépassé. */
export function reportHoursLeft(oldestReport: string | null, now: number): number | null {
  return oldestReport ? hoursUntil(Date.parse(oldestReport) + REPORT_PROMISE_HOURS * HOUR_MS, now) : null;
}

/** Heures avant la fin des 3 jours visés ; négatif : dépassé. */
export const messageHoursLeft = (oldest: string | null, now: number): number | null => (oldest ? hoursUntil(Date.parse(oldest) + REPLY_GOAL_HOURS * HOUR_MS, now) : null);

/** Ce que montre « Aujourd'hui ». null : « Pas encore en service » (migration
 * absente, ou formulaire éteint sans rien en attente), jamais un zéro inventé. */
export function waitingView({ waiting }: Pick<AdminNumbers, "waiting">, now: number) {
  if (!waiting || (!supportEnabled() && waiting.messages + waiting.data === 0)) return { messages: null, dataRequests: null };
  return {
    messages: { count: waiting.messages, oldest: waiting.oldest_message, hoursLeft: messageHoursLeft(waiting.oldest_message, now) },
    dataRequests: { count: waiting.data, due: waiting.data_due, hoursLeft: removalHoursLeft(waiting.data_due, now) },
  };
}

/** Heures avant la fin des 48 heures d'une demande de retrait (migration 0073) ; négatif : dépassé. */
export const removalHoursLeft = (due: string | null, now: number): number | null => (due ? hoursUntil(Date.parse(due), now) : null);

function hoursUntil(end: number, now: number): number {
  const left = (end - now) / HOUR_MS;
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

const delayOf = (left: number, delay: string) => (left >= 0 ? `il reste ${plural(left, "heure", "heures")}` : `${delay} sont dépassées de ${plural(-left, "heure", "heures")}`);

/** Un délai de plusieurs jours : en jours, puis en heures le dernier. */
const dayDelay = (left: number, over: string) => (left < 0 ? over : left < 48 ? `il reste ${plural(left, "heure", "heures")}` : `il reste ${Math.floor(left / 24)} jours`);

/** L'e-mail de 8 h : des nombres seulement. */
export function morningLines(numbers: AdminNumbers, now: number): string[] {
  const lines: string[] = [];
  const removal = removalHoursLeft(numbers.removal_due, now);
  if (removal !== null) lines.push(`${plural(numbers.removals, "demande", "demandes")} de retrait d'image ; pour la plus urgente, ${delayOf(removal, "les 48 heures")}.`);
  const left = reportHoursLeft(numbers.oldest_report, now);
  if (numbers.reports > 0 && left !== null) {
    lines.push(`${plural(numbers.reports, "signalement", "signalements")} à traiter ; pour le plus ancien, ${delayOf(left, "les 24 heures promises")}.`);
  }
  const { waiting } = numbers;
  if (waiting?.data_due) lines.push(`${waiting.data > 1 ? `${waiting.data} membres demandent leurs données` : "1 membre demande ses données"} ; pour la plus ancienne, ${dayDelay(removalHoursLeft(waiting.data_due, now)!, "le mois prévu par la loi est dépassé")}.`);
  if (waiting?.oldest_message) lines.push(`${plural(waiting.messages, "message", "messages")} sans réponse ; pour le plus ancien, ${dayDelay(messageHoursLeft(waiting.oldest_message, now)!, "les 3 jours visés sont dépassés")}.`);
  const closes = searchClosesInDays(numbers, env.SERPAPI_MONTHLY_CAP, now);
  if (closes === 0) lines.push("La recherche atteint son plafond du mois aujourd'hui.");
  else if (closes !== null) lines.push(`Au rythme de la semaine, la recherche fermera dans ${plural(closes, "jour", "jours")}.`);
  return lines.length > 0 ? lines : ["Rien ne vous attend."];
}

/** À 19 h : un délai (signalement, 24 heures ; retrait d'image, 48 heures ;
 * message, 3 jours ; données, un mois) finit-il avant demain, 8 h ? */
export function eveningLines(numbers: AdminNumbers, now: number): string[] | null {
  const lines: string[] = [];
  const removal = removalHoursLeft(numbers.removal_due, now);
  if (removal !== null && removal < 13) lines.push(`Une demande de retrait d'image attend : ${removal >= 0 ? "ses 48 heures finissent avant demain matin" : delayOf(removal, "les 48 heures")}.`);
  const left = reportHoursLeft(numbers.oldest_report, now);
  if (left !== null && left < 13) {
    lines.push(
      left >= 0
        ? `Un signalement attend depuis ${plural(REPORT_PROMISE_HOURS - left, "heure", "heures")} : les 24 heures promises finissent avant demain matin.`
        : `Un signalement attend toujours : ${delayOf(left, "les 24 heures promises")}.`
    );
  }
  const data = removalHoursLeft(numbers.waiting?.data_due ?? null, now);
  if (data !== null && data < 13) lines.push(`Un membre attend ses données : le mois prévu par la loi ${data >= 0 ? "finit avant demain matin" : "est dépassé"}.`);
  const message = messageHoursLeft(numbers.waiting?.oldest_message ?? null, now);
  if (message !== null && message < 13) lines.push(`Un message attend une réponse : les 3 jours visés ${message >= 0 ? "finissent avant demain matin" : "sont dépassés"}.`);
  return lines.length > 0 ? lines : null;
}
