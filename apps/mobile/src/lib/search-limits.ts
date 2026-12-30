// Lot limites annoncées (2026-11-03) : les limites de recherche dites AVANT
// l'effort — Spotter en pause, part du jour épuisée, dernières recherches —
// à partir du compteur lu sans rien réserver (GET /api/searches/capacity),
// et précisées dans les messages de limite (le chiffre, l'heure de reprise).
// Lecture échouée ou illisible : rien n'est annoncé, rien n'est bloqué.
// Imports relatifs : fichier testé par vitest.
import type { MemberFormulaName, SearchCapacityStatus, SearchMonthlyQuota } from "@monapp/shared-types";
import { t } from "../i18n";
import { formatDayMonth } from "./format";
import type { Locale } from "./preferences";
import { capacityMonthTip, monthlyQuotaCopy, startsMonth, type CapacityFailReason } from "./spot-capacity";

/** Le reste n'est annoncé qu'à 3 ou moins : un compteur toujours affiché
 * rappellerait la rareté à chaque visite. */
export const LOW_REMAINING = 3;

/** Lot quotas : la part du mois n'est annoncée qu'à 20 ou moins (pas en permanence). */
export const MONTH_LOW_REMAINING = 20;

/** Un compteur plus récent que 20 s n'est pas relu (onglets ouverts tour à tour). */
export const FRESH_MS = 20_000;

const DAY_MS = 24 * 3_600_000;

export type LimitsNotice =
  | { kind: "paused"; reason: "day" | "month"; reopensAt: string }
  | { kind: "used_up"; limit: number; resetsAt: string }
  | { kind: "low"; remaining: number }
  // Lot quotas (0053) : la part du mois épuisée (jusqu'à la date du serveur), ou bientôt. `until` : cette date, quand ce
  // n'est pas un 1er (la part repart à la date de chaque membre) ; « ce mois-ci » serait alors faux.
  | { kind: "month_used_up"; limit: number; resetsOn: string }
  | { kind: "month_low"; remaining: number; until?: string }
  // Formules (lib/month-searches.ts) : le compteur d'un compte gratuit, toujours là ; `today` : la part du jour, si elle
  // est plus petite et presque finie.
  | { kind: "counter"; remaining: number; today: number | null }
  // Formules : un abonné au-delà de la limite du jour. Une pause, jamais « vos N recherches » : on les lui dit illimitées.
  | { kind: "day_pause"; resetsAt: string };

/** Le reste du mois, avec la date du serveur quand elle n'est pas un 1er. */
function monthLow(month: SearchMonthlyQuota): LimitsNotice {
  return { kind: "month_low", remaining: month.remaining, ...(startsMonth(month.resetsOn) ? {} : { until: month.resetsOn }) };
}

/** Ce qu'il faut annoncer maintenant, d'après le dernier compteur lu ; null :
 * rien (compteur inconnu, reste confortable, ou reprise déjà passée). La part
 * du mois, quand le serveur l'envoie : épuisée, elle passe avant la part du
 * jour ; à 20 ou moins, une ligne discrète, sauf si la part du jour, plus
 * petite, est déjà annoncée. */
export function limitsNotice(status: SearchCapacityStatus | null, now: number): LimitsNotice | null {
  if (!status) return null;
  const { service, user } = status;
  if (service.status === "paused" && Date.parse(service.reopensAt) > now) return { kind: "paused", reason: service.reason, reopensAt: service.reopensAt };
  const month = status.monthlyQuota && Date.parse(status.monthlyQuota.resetsAt) > now ? status.monthlyQuota : null;
  if (month && month.remaining === 0) return { kind: "month_used_up", limit: month.limit, resetsOn: month.resetsOn };
  // Minuit est passé depuis la lecture : la part est repartie de zéro.
  if (Date.parse(user.resetsAt) <= now) return null;
  if (user.remaining === 0) return { kind: "used_up", limit: user.limit, resetsAt: user.resetsAt };
  if (service.status !== "open") return null;
  const today = status.remainingToday;
  const low = month !== null && month.remaining <= MONTH_LOW_REMAINING;
  if (today >= 1 && today <= LOW_REMAINING && !(low && month.remaining <= today)) return { kind: "low", remaining: today };
  if (low) return monthLow(month);
  return null;
}

/** « Lancer » ne peut pas aboutir (Spotter en pause, part du jour ou du mois épuisée) : le serveur refuserait. */
export function blocksLaunch(notice: LimitsNotice | null): boolean {
  return notice?.kind === "paused" || notice?.kind === "used_up" || notice?.kind === "month_used_up" || notice?.kind === "day_pause";
}

/** Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : sur l'écran où l'on
 * entoure la pièce, le nombre de recherches restantes est TOUJOURS dit avant « Spotter cette pièce » (l'accueil garde la
 * règle des 3 ou moins, LOW_REMAINING : il n'y rappelle pas la rareté à chaque visite). La part du jour, ou celle du mois
 * quand elle est plus petite ; une ligne discrète. null : compteur inconnu ou périmé, Spotter en pause, part épuisée
 * (l'encadré de limitsNotice le dit alors, au-dessus de l'image). */
export function remainingNotice(status: SearchCapacityStatus | null, now: number): LimitsNotice | null {
  const notice = limitsNotice(status, now);
  if (!status || blocksLaunch(notice)) return null;
  if (isQuietNotice(notice)) return notice;
  if (status.service.status !== "open" || Date.parse(status.user.resetsAt) <= now) return null;
  const today = status.remainingToday;
  const month = status.monthlyQuota && Date.parse(status.monthlyQuota.resetsAt) > now ? status.monthlyQuota : null;
  if (month && month.remaining >= 1 && month.remaining < today) return monthLow(month);
  return today >= 1 ? { kind: "low", remaining: today } : null;
}

/** Une ligne discrète (le reste), plutôt qu'un encadré. */
export function isQuietNotice(notice: LimitsNotice | null): boolean {
  return notice?.kind === "low" || notice?.kind === "month_low" || notice?.kind === "counter";
}

/** Prochain instant où l'annonce change d'elle-même (minuit, renouvellement, retour de la part du mois) ; null : aucun. */
export function nextBoundary(status: SearchCapacityStatus | null, now: number): number | null {
  if (!status) return null;
  const instants = [status.user.resetsAt, status.service.status === "paused" ? status.service.reopensAt : null, status.monthlyQuota?.resetsAt ?? null];
  const future = instants.map((instant) => (instant ? Date.parse(instant) : Number.NaN)).filter((ms) => ms > now);
  return future.length > 0 ? Math.min(...future) : null;
}

// ---- Heure de reprise, à l'heure de l'appareil ----

export interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** Date et heure d'un instant sur une horloge locale. */
export type LocalClock = (ms: number) => LocalTime;

/** L'horloge de l'appareil : minuit à Paris devient 18 h à New York. */
export const deviceClock: LocalClock = (ms) => {
  const date = new Date(ms);
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: date.getHours(), minute: date.getMinutes() };
};

export type ReopenWhen =
  | { kind: "midnight" }
  | { kind: "time"; time: string }
  | { kind: "tomorrow"; time: string }
  | { kind: "date"; date: string }
  | { kind: "dateTime"; date: string; time: string };

const pad = (value: number) => String(value).padStart(2, "0");

/** « 18 h », « 8 h 30 » ; « 6 PM », « 8:30 AM ». */
export function formatHour(hour: number, minute: number, locale: Locale): string {
  if (locale === "fr") return minute === 0 ? `${hour} h` : `${hour} h ${pad(minute)}`;
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}${minute === 0 ? "" : `:${pad(minute)}`} ${hour < 12 ? "AM" : "PM"}`;
}

/** Quand la reprise tombe, vue d'ici : « minuit » cette nuit, une heure
 * aujourd'hui ou demain, sinon le jour (et l'heure, si ce n'est pas minuit). */
export function reopenWhen(instant: string, now: number, locale: Locale, clock: LocalClock = deviceClock): ReopenWhen {
  const at = clock(Date.parse(instant));
  const today = clock(now);
  const days = Math.round((Date.UTC(at.year, at.month - 1, at.day) - Date.UTC(today.year, today.month - 1, today.day)) / DAY_MS);
  const time = formatHour(at.hour, at.minute, locale);
  const date = formatDayMonth(`${at.year}-${pad(at.month)}-${pad(at.day)}`, locale);
  if (at.hour === 0 && at.minute === 0) return days <= 1 ? { kind: "midnight" } : { kind: "date", date };
  if (days <= 0) return { kind: "time", time };
  if (days === 1) return { kind: "tomorrow", time };
  return { kind: "dateTime", date, time };
}

type WhenWords = (typeof t)["searchLimits"]["until"];

function phrase(when: ReopenWhen, words: WhenWords): string {
  switch (when.kind) {
    case "midnight":
      return words.midnight;
    case "time":
      return words.time(when.time);
    case "tomorrow":
      return words.tomorrow(when.time);
    case "date":
      return words.date(when.date);
    case "dateTime":
      return words.dateTime(when.date, when.time);
  }
}

/** « Réessayez à partir de minuit. » */
function retryFrom(instant: string, now: number, locale: Locale, clock: LocalClock): string {
  return t.searchLimits.retryFrom(phrase(reopenWhen(instant, now, locale, clock), t.searchLimits.from));
}

/** La pause du jour d'un abonné : jusqu'à quand, et pourquoi. */
function dayPause(resetsAt: string, now: number, locale: Locale, clock: LocalClock): [string, string] {
  const words = t.searchLimits.month;
  return [words.pausedToday(phrase(reopenWhen(resetsAt, now, locale, clock), t.searchLimits.until)), words.pause];
}

/** Texte d'une annonce : un titre, et pour une pause ou une part épuisée, de quoi savoir quand revenir. */
export function noticeText(notice: LimitsNotice, now: number, locale: Locale, clock: LocalClock = deviceClock): { title: string; body: string | null } {
  switch (notice.kind) {
    case "paused": {
      const title = t.searchLimits.pausedTitle(phrase(reopenWhen(notice.reopensAt, now, locale, clock), t.searchLimits.until));
      // Les mots du fondateur pour ces plafonds (lot 4 quater) ; le mois redit le jour exact de la reprise.
      const body = notice.reason === "day" ? t.result.capacityDayTitle : `${t.result.capacityMonthTitle} ${retryFrom(notice.reopensAt, now, locale, clock)}`;
      return { title, body };
    }
    case "used_up":
      return { title: t.searchLimits.usedUpTitle(notice.limit), body: retryFrom(notice.resetsAt, now, locale, clock) };
    case "day_pause": {
      const [title, body] = dayPause(notice.resetsAt, now, locale, clock);
      return { title, body };
    }
    case "low":
      return { title: t.searchLimits.remaining(notice.remaining), body: null };
    case "month_used_up": {
      const [title, body] = monthlyQuotaCopy(notice.limit, notice.resetsOn, locale);
      return { title, body };
    }
    case "month_low":
      return { title: notice.until ? t.monthlyQuota.remainingUntil(notice.remaining, formatDayMonth(notice.until, locale)) : t.monthlyQuota.remaining(notice.remaining), body: null };
    case "counter":
      return { title: t.searchLimits.month.counter(notice.remaining), body: null };
  }
}

/** Messages de limite (écran Résultat, « Que cherchez-vous ? ») : le chiffre
 * de la part et l'heure de reprise quand le dernier compteur lu les donne,
 * sinon les textes d'avant. Le mois garde sa date, donnée par le refus.
 * `formula` : celle du membre ; null, un serveur sans formules, tous les textes d'avant. */
export function capacityCopy(
  reason: CapacityFailReason,
  resumesOn: string | null | undefined,
  known: SearchCapacityStatus | null,
  now: number,
  locale: Locale,
  clock: LocalClock = deviceClock,
  formula: MemberFormulaName | null = null
): [string, string] {
  const resetsAt = known && Date.parse(known.user.resetsAt) > now ? known.user.resetsAt : null;
  const retry = resetsAt ? retryFrom(resetsAt, now, locale, clock) : null;
  switch (reason) {
    case "capacity_user":
      if (resetsAt && formula !== null && formula !== "gratuit") return dayPause(resetsAt, now, locale, clock);
      return [known ? t.searchLimits.usedUpTitle(known.user.limit) : t.result.capacityUserTitle, retry ?? t.result.capacityUserTip];
    case "capacity_day":
      return [t.result.capacityDayTitle, retry ?? t.result.capacityDayTip];
    case "capacity_month":
      return [t.result.capacityMonthTitle, capacityMonthTip(resumesOn, locale)];
    case "capacity_user_month":
      return monthlyQuotaCopy(known?.monthlyQuota?.limit ?? null, resumesOn ?? known?.monthlyQuota?.resetsOn ?? null, locale, formula !== null);
  }
}

// ---- Compteur partagé : une lecture pour l'accueil et le cadrage ----

const launchListeners = new Set<() => void>();

/** Une recherche part (photo, vidéo, vos mots) : le compteur lu avant est périmé. */
export function searchLaunched(): void {
  for (const listener of launchListeners) listener();
}

export function onSearchLaunched(listener: () => void): () => void {
  launchListeners.add(listener);
  return () => launchListeners.delete(listener);
}

export interface LimitsStore {
  /** Dernier compteur lu pour ce compte ; null : jamais lu, illisible, ou lu pour un autre compte. */
  current(owner: string | null): SearchCapacityStatus | null;
  /** Dernier compteur lu (messages de limite, juste après un lancement de ce compte). */
  latest(): SearchCapacityStatus | null;
  /** Relit le compteur, sauf lecture de moins de 20 s (ou en cours) et aucune reprise passée depuis. */
  refresh(owner: string | null, force?: boolean): Promise<void>;
  /** La prochaine visite relira le compteur (une recherche vient de partir). */
  markStale(): void;
  subscribe(listener: () => void): () => void;
}

function boundaryPassed(status: SearchCapacityStatus | null, now: number): boolean {
  if (!status) return false;
  return (
    Date.parse(status.user.resetsAt) <= now ||
    (status.service.status === "paused" && Date.parse(status.service.reopensAt) <= now) ||
    (status.monthlyQuota != null && Date.parse(status.monthlyQuota.resetsAt) <= now)
  );
}

export function createLimitsStore(read: () => Promise<SearchCapacityStatus | null>, now: () => number = Date.now): LimitsStore {
  let owner: string | null = null;
  let status: SearchCapacityStatus | null = null;
  let lastAttempt = Number.NEGATIVE_INFINITY;
  // Change avec le compte : une lecture partie pour un autre compte est ignorée.
  let generation = 0;
  let inFlight: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function publish(next: SearchCapacityStatus | null) {
    if (next === status) return;
    status = next;
    for (const listener of listeners) listener();
  }

  return {
    current: (who) => (who !== null && who === owner ? status : null),
    latest: () => status,
    markStale: () => {
      lastAttempt = Number.NEGATIVE_INFINITY;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh(who, force = false) {
      if (who === null) return Promise.resolve();
      if (who !== owner) {
        owner = who;
        generation += 1;
        lastAttempt = Number.NEGATIVE_INFINITY;
        inFlight = null;
        publish(null);
      }
      if (inFlight) return inFlight;
      const at = now();
      if (!force && at - lastAttempt < FRESH_MS && !boundaryPassed(status, at)) return Promise.resolve();
      lastAttempt = at;
      const mine = generation;
      const request = read()
        .catch(() => null)
        .then((next) => {
          if (mine !== generation) return;
          inFlight = null;
          // Illisible ou en échec : rien d'annoncé, rien de bloqué (jamais l'ancien compteur).
          publish(next);
        });
      inFlight = request;
      return request;
    },
  };
}
