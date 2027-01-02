import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDayMonth, formatLongDate, formatMonthName, formatPrice, formatShortDate } from "../src/lib/format";
import { keptDateFormat, keptNumberFormat, localDateText } from "../src/lib/intl-cache";
import { dayOf } from "../src/lib/look-page";
import { conversationTime, conversationTimeSpoken, messageMenuDate } from "../src/lib/message-thread";
import type { Locale } from "../src/lib/preferences";
import { recentDayCompact, recentDayLabel, recentDayShort } from "../src/lib/recent-searches";
import { parisDay } from "../src/lib/tryon-flow";

// Vitesse (31 décembre 2026) : les formateurs de nombres et de dates sont fabriqués une fois et gardés (lib/intl-cache.ts).
// Rien ne doit changer à l'écran : chaque texte est comparé ici à celui de l'appel d'avant, recopié tel quel (`avant`).

const LOCALES: Locale[] = ["fr", "en"];
const INTL: Record<Locale, string> = { fr: "fr-FR", en: "en-US" };
const first = (text: string, locale: Locale) => (locale === "fr" ? text.replace(/^1 /, "1er ") : text);

/** Le code d'avant ce lot, mot pour mot. */
const avant = {
  formatLongDate(isoOrDay: string, locale: Locale): string {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDay) ? new Date(`${isoOrDay}T12:00:00`) : new Date(isoOrDay);
    return first(date.toLocaleDateString(INTL[locale], { day: "numeric", month: "long", year: "numeric" }), locale);
  },
  formatShortDate(isoDay: string, locale: Locale): string {
    return first(new Date(`${isoDay}T12:00:00`).toLocaleDateString(INTL[locale], { day: "numeric", month: "short", year: "numeric" }), locale);
  },
  formatDayMonth(isoDay: string, locale: Locale): string {
    const date = new Date(`${isoDay}T12:00:00`);
    const text = date.toLocaleDateString(INTL[locale], { day: "numeric", month: "long" });
    return locale === "fr" && date.getDate() === 1 ? text.replace(/^1 /, "1er ") : text;
  },
  formatMonthName(isoDay: string, locale: Locale): string {
    return new Date(`${isoDay}T12:00:00`).toLocaleDateString(INTL[locale], { month: "long" });
  },
  formatPrice(amount: number, currency: string | null, locale: Locale): string {
    const digits = { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 };
    if (currency && /^[A-Z]{3}$/.test(currency)) {
      try {
        return new Intl.NumberFormat(INTL[locale], { style: "currency", currency, ...digits }).format(amount);
      } catch {
        // Code refusé par le moteur : repli ci-dessous.
      }
    }
    return `${amount.toLocaleString(INTL[locale], digits)}\u00a0${currency ?? ""}`.trim();
  },
  dayOf(iso: string): string {
    const date = new Date(Date.parse(iso));
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  },
  parisDay(date: Date): string {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  },
};

/** Toutes les façons d'écrire une date dans l'app (format, recent-searches, message-thread). */
const FORMS: Pick<Intl.DateTimeFormatOptions, "weekday" | "day" | "month" | "year">[] = [
  { day: "numeric", month: "long", year: "numeric" },
  { day: "numeric", month: "short", year: "numeric" },
  { day: "numeric", month: "long" },
  { day: "numeric", month: "short" },
  { month: "long" },
  { weekday: "long" },
  { weekday: "short" },
  { weekday: "long", day: "numeric", month: "long" },
  { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  { weekday: "short", day: "numeric", month: "short" },
  { weekday: "short", day: "numeric", month: "short", year: "numeric" },
];

/** Des fuseaux des deux côtés de la ligne de date, avec ou sans heure d'été, à la demi-heure et au quart d'heure. */
const ZONES = ["Europe/Paris", "Africa/Lagos", "UTC", "America/New_York", "America/Los_Angeles", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Calcutta", "Asia/Katmandu", "Australia/Lord_Howe", "America/St_Johns", "Pacific/Apia"];

/** Toutes les 20 h 07 sur plus de deux ans (toutes les heures y passent : minuits, changements d'heure, 1er du mois, année
 * bissextile), et des dates lointaines. */
const INSTANTS: Date[] = [
  ...Array.from({ length: 900 }, (_, i) => new Date(Date.UTC(2026, 11, 1) + i * (20 * 60 + 7) * 60_000)),
  ...["1969-12-31T23:59:59Z", "1970-01-01T00:00:00Z", "1999-12-31T23:30:00Z", "2000-02-29T12:00:00Z", "2011-12-30T09:00:00Z", "2024-02-29T23:59:00Z", "2100-03-01T00:00:00Z", "0099-06-15T12:00:00Z", "9999-12-31T23:59:59Z"].map((iso) => new Date(iso)),
];

const zoneAtStart = process.env.TZ;
afterEach(() => {
  if (zoneAtStart === undefined) delete process.env.TZ;
  else process.env.TZ = zoneAtStart;
  vi.restoreAllMocks();
});

describe("les prix : le même texte qu'avant", () => {
  const amounts = [0, -0, 1, 5, 9.9, 9.99, 9.999, 0.005, 0.1 + 0.2, 12.345, 19.995, 99.95, 100, 129, 999, 999.5, 1000, 1234.5, 12345, 123456.78, 1e6, 1234567.891, 1e15, 1e21, -5, -1234.56, Number.NaN, Number.POSITIVE_INFINITY];
  for (let i = 0; i < 200; i += 1) amounts.push(i * 7.13, i * 53);

  it("dans toutes les devises connues du moteur, en français et en anglais, deux fois de suite", () => {
    const currencies = [...Intl.supportedValuesOf("currency"), "ZZZ", "QQQ"];
    expect(currencies.length).toBeGreaterThan(100);
    const spread = [0, 1, 9.99, 19.995, 129, 1234.5, 1234567.891, -5];
    let compared = 0;
    for (let turn = 0; turn < 2; turn += 1) {
      for (const locale of LOCALES) {
        for (const currency of currencies) {
          for (const amount of spread) {
            expect(formatPrice(amount, currency, locale), `${amount} ${currency} ${locale}`).toBe(avant.formatPrice(amount, currency, locale));
            compared += 1;
          }
        }
        if (turn === 0) for (const currency of ["EUR", "USD", "JPY"]) for (const amount of amounts) expect(formatPrice(amount, currency, locale)).toBe(avant.formatPrice(amount, currency, locale));
      }
    }
    expect(compared).toBe(2 * 2 * currencies.length * spread.length);
  });

  it("sans devise, ou avec un code qui n'en est pas un", () => {
    for (const locale of LOCALES) for (const currency of [null, "", "eur", "EURO", "E1R"]) for (const amount of amounts) expect(formatPrice(amount, currency, locale)).toBe(avant.formatPrice(amount, currency, locale));
    expect(formatPrice(1234.5, "€", "fr")).toBe("1\u202f234,50\u00a0€");
  });

  // Second essai du build 17 (1er janvier 2027) : en anglais, « 2,950 € » (le symbole de la recherche) et « €299 » (le code lu sur
  // la page de la boutique) se côtoyaient sur le même écran.
  it("un symbole (« € », « £ », « US$ ») s'écrit comme son code ; « $ » seul garde son signe, devant le nombre en anglais", () => {
    for (const locale of LOCALES) for (const [mark, code] of [["€", "EUR"], ["£", "GBP"], ["US$", "USD"], ["€  ", "EUR"]] as const) for (const amount of amounts) expect(formatPrice(amount, mark, locale)).toBe(formatPrice(amount, code, locale));
    expect(formatPrice(2950, "€", "en")).toBe("€2,950");
    expect(formatPrice(120, "$", "en")).toBe("$120");
    expect(formatPrice(120, "$", "fr")).toBe("120\u00a0$");
  });

  it("devise refusée par le moteur : le nombre suivi du code, à chaque appel, et les autres devises intactes", () => {
    const RealFormat = Intl.NumberFormat;
    vi.spyOn(Intl, "NumberFormat").mockImplementation(function (this: unknown, ...args: ConstructorParameters<typeof Intl.NumberFormat>) {
      if (args[1]?.currency === "XQZ") throw new RangeError("Invalid currency code");
      return new RealFormat(...args);
    } as never);
    for (let turn = 0; turn < 3; turn += 1) {
      expect(formatPrice(1234.5, "XQZ", "fr")).toBe("1\u202f234,50\u00a0XQZ");
      expect(formatPrice(1234, "XQZ", "en")).toBe("1,234\u00a0XQZ");
      expect(formatPrice(12, "EUR", "fr")).toBe("12\u00a0€");
      expect(() => keptNumberFormat("fr-FR", { style: "currency", currency: "XQZ" })).toThrow(RangeError);
    }
  });

  it("un seul formateur par langue, devise et nombre de décimales ; jamais un de plus", () => {
    const made = vi.spyOn(Intl, "NumberFormat");
    for (let i = 0; i < 500; i += 1) for (const locale of LOCALES) formatPrice(i % 2 ? i : i + 0.5, "SEK", locale);
    expect(made.mock.calls.length).toBeLessThanOrEqual(4);
    expect(keptNumberFormat("fr-FR", { style: "currency", currency: "SEK" })).toBe(keptNumberFormat("fr-FR", { style: "currency", currency: "SEK" }));
    expect(keptNumberFormat("fr-FR", { style: "currency", currency: "SEK" })).not.toBe(keptNumberFormat("fr-FR", { style: "currency", currency: "NOK" }));
    expect(keptNumberFormat("fr-FR", { maximumFractionDigits: 2 })).not.toBe(keptNumberFormat("fr-FR", { maximumFractionDigits: 0 }));
    expect(keptNumberFormat("fr-FR", {})).not.toBe(keptNumberFormat("en-US", {}));
  });
});

describe("les dates : le même texte qu'avant, à l'heure de l'appareil", () => {
  it("toutes les formes, dans tous les fuseaux, l'un après l'autre (l'appareil change de fuseau, app ouverte)", { timeout: 60_000 }, () => {
    const seen = new Set<string>();
    for (const zone of [...ZONES, ...ZONES]) {
      process.env.TZ = zone;
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone, zone).toBe(zone);
      seen.add(new Date(Date.UTC(2027, 6, 14, 22, 30)).toString().slice(0, 24));
      for (const locale of LOCALES) {
        for (const form of FORMS) {
          // Le formateur de référence est refait dans chaque fuseau : c'est ce que faisait toLocaleDateString.
          const reference = new Intl.DateTimeFormat(INTL[locale], form);
          for (const date of INSTANTS) {
            const text = localDateText(date, INTL[locale], form);
            if (text !== reference.format(date)) expect.unreachable(`${zone} ${date.toISOString()} ${JSON.stringify(form)} : ${text}`);
          }
        }
      }
    }
    // Le fuseau a vraiment changé d'un tour à l'autre (sinon, ce test ne prouverait rien).
    expect(seen.size).toBeGreaterThan(8);
  });

  it("Paris puis Lagos : la même heure en hiver, pas en été ; le jour suit l'appareil, jamais le fuseau d'avant", () => {
    const summerNight = new Date("2027-07-14T22:30:00Z");
    process.env.TZ = "Europe/Paris";
    expect(localDateText(new Date("2027-01-10T12:00:00Z"), "fr-FR", { day: "numeric", month: "long" })).toBe("10 janvier");
    expect(localDateText(summerNight, "fr-FR", { day: "numeric", month: "long" })).toBe("15 juillet");
    process.env.TZ = "Africa/Lagos";
    expect(localDateText(summerNight, "fr-FR", { day: "numeric", month: "long" })).toBe("14 juillet");
  });

  it("les fonctions de l'app : un jour, une date, un mois ; dates illisibles comprises", () => {
    const days = Array.from({ length: 400 }, (_, i) => new Date(Date.UTC(2026, 9, 20) + i * 86_400_000).toISOString().slice(0, 10));
    for (const zone of ["Europe/Paris", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      for (const locale of LOCALES) {
        for (const day of [...days, "", "n'importe quoi", "2026-13-45", "undefined"]) {
          expect(formatLongDate(day, locale)).toBe(avant.formatLongDate(day, locale));
          expect(formatShortDate(day, locale)).toBe(avant.formatShortDate(day, locale));
          expect(formatDayMonth(day, locale)).toBe(avant.formatDayMonth(day, locale));
          expect(formatMonthName(day, locale)).toBe(avant.formatMonthName(day, locale));
        }
        for (const date of INSTANTS) expect(formatLongDate(date.toISOString(), locale)).toBe(avant.formatLongDate(date.toISOString(), locale));
      }
    }
    expect(formatLongDate("illisible", "fr")).toBe("Invalid Date");
    expect(formatShortDate("2026-11-01", "fr")).toBe("1er nov. 2026");
  });

  it("l'historique et les messages : les mêmes mots, avec ou sans l'année", () => {
    process.env.TZ = "Europe/Paris";
    const now = new Date("2027-01-15T10:00:00Z");
    const written = (date: Date, locale: Locale, form: Intl.DateTimeFormatOptions) => date.toLocaleDateString(INTL[locale], form);
    for (const locale of LOCALES) {
      for (let back = 8; back < 500; back += 1) {
        const date = new Date(now.getTime() - back * 86_400_000);
        const iso = date.toISOString();
        const year = date.getFullYear() === 2027 ? {} : { year: "numeric" as const };
        const anyFirst = (text: string) => (locale === "fr" && date.getDate() === 1 ? text.replace(/(^| )1 /, "$11er ") : text);
        const long = anyFirst(written(date, locale, { weekday: "long", day: "numeric", month: "long", ...year }));
        const short = anyFirst(written(date, locale, { weekday: "short", day: "numeric", month: "short", ...year }));
        expect(recentDayLabel(iso, locale, now)).toBe(long);
        expect(recentDayShort(iso, locale, now)).toBe(short.charAt(0).toUpperCase() + short.slice(1));
        expect(recentDayCompact(iso, locale, now)).toBe(anyFirst(written(date, locale, { day: "numeric", month: "short", ...year })));
        expect(conversationTime(iso, locale, now)).toBe(first(written(date, locale, { day: "numeric", month: "short", ...year }), locale));
        expect(conversationTimeSpoken(iso, locale, now)).toBe(first(written(date, locale, { day: "numeric", month: "long", ...year }), locale));
        expect(messageMenuDate(iso, locale, now)?.day).toBe(first(written(date, locale, { day: "numeric", month: "long", ...year }), locale));
      }
      for (let back = 2; back < 7; back += 1) {
        const date = new Date(now.getTime() - back * 86_400_000);
        expect(conversationTime(date.toISOString(), locale, now)).toBe(written(date, locale, { weekday: "short" }));
        expect(conversationTimeSpoken(date.toISOString(), locale, now)).toBe(written(date, locale, { weekday: "long" }));
        expect(messageMenuDate(date.toISOString(), locale, now)?.day).toBe(written(date, locale, { weekday: "long" }));
      }
    }
  });

  it("le jour à Paris (page look, essayage) : le même, quel que soit le fuseau de l'appareil", () => {
    for (const zone of ["Europe/Paris", "Asia/Calcutta", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      for (const date of INSTANTS) {
        expect(dayOf(date.toISOString())).toBe(avant.dayOf(date.toISOString()));
        expect(parisDay(date)).toBe(avant.parisDay(date));
      }
    }
    expect(dayOf("illisible")).toBeNull();
    // Comme avant : une date illisible n'a pas de jour, l'erreur remonte.
    expect(() => parisDay(new Date("illisible"))).toThrow(RangeError);
  });

  it("un moteur qui refuse le fuseau demandé : l'appel d'avant, et le même texte", () => {
    const RealFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (this: unknown, ...args: ConstructorParameters<typeof Intl.DateTimeFormat>) {
      if (args[1]?.timeZone) throw new RangeError("Incorrect timeZone information provided");
      return new RealFormat(...args);
    } as never);
    const date = new Date("2028-05-04T12:00:00Z");
    // Une forme que rien n'a encore demandée dans ce fichier : aucun formateur gardé ne peut répondre à sa place.
    const form = { weekday: "narrow", month: "narrow", day: "2-digit" } as const;
    expect(localDateText(date, "fr-FR", form)).toBe(date.toLocaleDateString("fr-FR", form));
    expect(() => keptDateFormat("fr-FR", { ...form, timeZone: "UTC" })).toThrow(RangeError);
  });

  it("un seul formateur par langue et par forme, quel que soit le nombre de dates", () => {
    const made = vi.spyOn(Intl, "DateTimeFormat");
    for (const date of INSTANTS) localDateText(date, "fr-FR", { weekday: "narrow", year: "2-digit" });
    expect(made).toHaveBeenCalledTimes(1);
  });
});

it("les fichiers de ce lot ne fabriquent plus de formateur à chaque appel", () => {
  for (const file of ["format", "look-page", "recent-searches", "message-thread", "tryon-flow"]) {
    const source = readFileSync(join(__dirname, `../src/lib/${file}.ts`), "utf8");
    expect(source, file).not.toMatch(/new Intl\.|\.toLocale(?:Date|Time)?String\(/);
  }
});
