// Dates, durées et prix selon la langue (lot 3). Une devise n'est jamais
// convertie : seul l'affichage change (« 120 € » / « €120 »).
// Imports relatifs : fichier testé par vitest.
import { alertCurrency } from "@monapp/shared-types";
import { keptNumberFormat, localDateText } from "./intl-cache";
import type { Locale } from "./preferences";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "./text-fit";

const INTL: Record<Locale, string> = { fr: "fr-FR", en: "en-US" };

export function formatLongDate(isoOrDay: string, locale: Locale): string {
  // « 2026-09-25 » seul est lu à midi pour ne jamais changer de jour selon le fuseau.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDay) ? new Date(`${isoOrDay}T12:00:00`) : new Date(isoOrDay);
  return firstOfMonth(localDateText(date, INTL[locale], { day: "numeric", month: "long", year: "numeric" }), locale);
}

/** « 1er novembre 2026 », jamais « 1 novembre 2026 ». */
export const firstOfMonth = (text: string, locale: Locale) => (locale === "fr" ? text.replace(/^1 /, "1er ") : text);

/** Date courte, mois abrégé : « 23 nov. 2026 » ; « Nov 23, 2026 ». Lue à midi,
 * comme formatLongDate (page look : prix et stock datés). */
export function formatShortDate(isoDay: string, locale: Locale): string {
  return firstOfMonth(localDateText(new Date(`${isoDay}T12:00:00`), INTL[locale], { day: "numeric", month: "short", year: "numeric" }), locale);
}

/** Jour et mois, sans l'année, pour une date proche : « 3 novembre », « 1er décembre » ;
 * « November 3 ». Lu à midi, comme formatLongDate, pour ne jamais changer de jour. */
export function formatDayMonth(isoDay: string, locale: Locale): string {
  const date = new Date(`${isoDay}T12:00:00`);
  const text = localDateText(date, INTL[locale], { day: "numeric", month: "long" });
  return locale === "fr" && date.getDate() === 1 ? text.replace(/^1 /, "1er ") : text;
}

/** Le mois d'une date, en toutes lettres : « novembre » ; « November ». Lu à midi. */
export function formatMonthName(isoDay: string, locale: Locale): string {
  return localDateText(new Date(`${isoDay}T12:00:00`), INTL[locale], { month: "long" });
}

/** Prix dans sa devise d'origine ; code devise inconnu : nombre suivi du code, séparés par une espace insécable
 * (glossaire des textes, 16 décembre 2026 : le code ne part jamais seul à la ligne). Essai du build 17 (1er janvier 2027) : la
 * recherche donne souvent un symbole (« € »), la page de la boutique un code (« EUR ») ; en anglais, le même écran montrait
 * « 2,950 € » et « €299 ». Le symbole est ramené à son code (la table commune des devises) ; « $ » seul, dont on ne sait pas
 * lequel c'est, garde son signe, devant le nombre en anglais. */
export function formatPrice(amount: number, currency: string | null, locale: Locale): string {
  const digits = { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 };
  const code = alertCurrency(currency, null);
  if (code) {
    try {
      return keptNumberFormat(INTL[locale], { style: "currency", currency: code, ...digits }).format(amount);
    } catch {
      // Code refusé par le moteur : repli ci-dessous.
    }
  }
  const number = keptNumberFormat(INTL[locale], digits).format(amount);
  return currency === "$" && locale === "en" ? `$${number}` : `${number}\u00a0${currency ?? ""}`.trim();
}

const AGO: Record<Locale, { now: string; min: (n: number) => string; hour: (n: number) => string; day: (n: number) => string }> = {
  // Nombre et unité liés par une espace insécable (« il y a 5 min » ne se coupe pas).
  fr: { now: "à l'instant", min: (n) => `il y a ${n}\u00a0min`, hour: (n) => `il y a ${n}\u00a0h`, day: (n) => `il y a ${n}\u00a0j` },
  en: { now: "just now", min: (n) => `${n} min ago`, hour: (n) => `${n} h ago`, day: (n) => (n === 1 ? "1 day ago" : `${n} days ago`) },
};

// Build 12, relecture finale du lot 7 : l'heure d'un temps écoulé (« il y a 5 min ») est donnée par l'écran (`now`).
// Point 74 des retours du build 12 : elle vient de l'horloge commune (lib/use-clock.ts, useNow), qui prévient
// l'affichage quand elle change ; plus d'heure relue seulement quand l'écran se redessine.

export function timeAgo(iso: string, locale: Locale, now: number = Date.now()): string {
  const words = AGO[locale];
  const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return words.now;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return words.min(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return words.hour(hours);
  return words.day(Math.floor(hours / 24));
}

/** Le même temps écoulé, en mots entiers, pour VoiceOver (analyse VoiceOver du 16 décembre 2026) : « il y a 3 j » se
 * lisait « trois j ». « il y a 3 jours », « il y a 1 heure » ; « 3 days ago », « 1 hour ago ». À poser en
 * `accessibilityLabel` du texte court, ou dans l'étiquette d'une ligne. */
const AGO_SPOKEN: Record<Locale, { now: string; unit: (n: number, unit: "minute" | "hour" | "day") => string }> = {
  fr: {
    now: "à l'instant",
    unit: (n, unit) => `il y a ${n} ${{ minute: "minute", hour: "heure", day: "jour" }[unit]}${n > 1 ? "s" : ""}`,
  },
  en: { now: "just now", unit: (n, unit) => `${n} ${unit}${n > 1 ? "s" : ""} ago` },
};

export function timeAgoSpoken(iso: string, locale: Locale, now: number = Date.now()): string {
  const words = AGO_SPOKEN[locale];
  const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return words.now;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return words.unit(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return words.unit(hours, "hour");
  return words.unit(Math.floor(hours / 24), "day");
}

const MONTHS: Record<Locale, string[]> = {
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** Retours du build 5 (prix lu sur le site, lib/shop-offer.ts) : l'heure de lecture, dite simplement, à l'heure de l'appareil : « aujourd'hui à 14 h 32 », « le 2 décembre à 9 h 05 » ;
 * « today at 2:32 pm », « on 2 December at 9:05 am ». Date illisible : null. */
export function formatReadAt(iso: string, locale: Locale, now: Date = new Date()): string | null {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  if (locale === "fr") {
    const time = `${date.getHours()} h ${minutes}`;
    const day = date.getDate() === 1 ? "1er" : String(date.getDate());
    return sameDay ? `aujourd'hui à ${time}` : `le ${day} ${MONTHS.fr[date.getMonth()]} à ${time}`;
  }
  const hours12 = date.getHours() % 12 === 0 ? 12 : date.getHours() % 12;
  const time = `${hours12}:${minutes} ${date.getHours() < 12 ? "am" : "pm"}`;
  return sameDay ? `today at ${time}` : `on ${date.getDate()} ${MONTHS.en[date.getMonth()]} at ${time}`;
}

/** Une date écrite dans une phrase ne se coupe pas en fin de ligne (« 14 déc. 2026 », « 1er novembre 2026 », « Nov 23,
 * 2026 ») : ses espaces deviennent insécables. Seulement à l'affichage ; aux tailles d'accessibilité (`fontScale`), rien :
 * une date entière ne tient plus sur une ligne. */
export function keepDatesTogether(text: string, fontScale: number): string {
  if (fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM) return text;
  return text.replace(/(\ble )?(\d{1,2}(?:er)?) (\p{L}+\.?) (\d{4})/gu, (date) => date.replace(/ /g, "\u00a0")).replace(/(\p{L}+) (\d{1,2}), (\d{4})/gu, "$1\u00a0$2,\u00a0$3");
}

/** Le texte d'un document : les guillemets, un nombre et son mot (« 30 jours »), une date restent d'un bloc. À l'affichage. */
export function keepDocumentTogether(text: string, fontScale: number): string {
  return keepDatesTogether(keepMarksTogether(text), fontScale)
    .replace(/(\d) (?=\p{L})/gu, "$1\u00a0")
    // « e-mail » jamais coupé à son trait d'union.
    .replace(/\be-mail/g, "e\u2011mail");
}

/** Texte écrit par un membre (bulle d'un message, citation) : la ponctuation haute et le signe d'une somme ne partent
 * jamais seuls à la ligne (relecture du lot 6, 18 décembre 2026 : « Elle existe en 38 / ? » ; croquis 59 : « 129 € »).
 * L'espace ordinaire avant « ? ! : ; » € % » et après « « » devient insécable. Seulement à l'affichage : le texte copié,
 * transféré ou envoyé reste celui du membre. */
export function keepMarksTogether(text: string): string {
  return text.replace(/ (?=[?!:;»€%])/g, "\u00a0").replace(/« /g, "«\u00a0");
}
