// Vitesse (31 décembre 2026) : fabriquer un formateur (Intl.NumberFormat, Intl.DateTimeFormat) coûte bien plus cher que
// s'en servir, et chaque prix, chaque date en refabriquait un à chaque affichage. Ici, chacun est fabriqué une seule fois
// par langue et par réglages (la devise en fait partie), puis gardé. Les textes sont exactement les mêmes.
// Imports relatifs, aucun import de React Native : fichier testé par vitest.

const numbers = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

/** Le formateur de nombres de ces réglages : `keptNumberFormat(l, o).format(n)` écrit ce qu'écrit `n.toLocaleString(l, o)`.
 * Des réglages refusés par le moteur (une devise inconnue de lui) lèvent la même erreur, à chaque appel : rien n'est gardé. */
export function keptNumberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(options);
  let format = numbers.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numbers.set(key, format);
  }
  return format;
}

/** Le formateur de dates de ces réglages. `timeZone` est obligatoire : sans lui, un formateur gardé resterait à l'heure du
 * pays où il a été fabriqué. Pour une date à l'heure de l'appareil : localDateText. */
export function keptDateFormat(locale: string, options: Intl.DateTimeFormatOptions & { timeZone: string }): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(options);
  let format = dates.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dates.set(key, format);
  }
  return format;
}

/** Les morceaux d'une date sans l'heure : les seuls que localDateText sait écrire. */
type DayOptions = Pick<Intl.DateTimeFormatOptions, "weekday" | "day" | "month" | "year">;

/** Le texte de `date.toLocaleDateString(locale, options)`, à l'heure de l'appareil.
 * L'appareil peut changer de fuseau pendant que l'app est ouverte (un voyage) : le jour est donc lu sur l'appareil à chaque
 * appel, puis écrit par un formateur réglé une fois pour toutes sur UTC, à midi de ce même jour. Aucun fuseau n'est gardé.
 * Date illisible (« Invalid Date ») ou moteur sans UTC : l'appel d'origine, tel quel. */
export function localDateText(date: Date, locale: string, options: DayOptions): string {
  const noon = new Date(Date.UTC(2000, 0, 1, 12));
  noon.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  if (Number.isFinite(noon.getTime())) {
    try {
      return keptDateFormat(locale, { ...options, timeZone: "UTC" }).format(noon);
    } catch {
      // Repli ci-dessous.
    }
  }
  return date.toLocaleDateString(locale, options);
}
