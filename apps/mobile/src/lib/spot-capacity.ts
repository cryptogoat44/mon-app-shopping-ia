// Plafond des recherches atteint (lot 4 quater) : le motif d'échec affiché par
// l'écran Résultat — plafond du jour ou du mois (tout le service), ou part de
// la personne pour la journée — et, pour le mois, le jour de la reprise : le
// prochain renouvellement du quota chez SerpApi (décision du fondateur,
// 2026-10-11). Lot quotas (0053) : la part du mois de la personne
// (« capacity_user_month »), avec la date de retour donnée par le serveur : celle
// du membre, plus forcément un 1er. Imports relatifs : fichier testé par vitest.
import { parseSearchCapacityError, parseSearchMonthlyQuotaError, type SearchCapacityLimit } from "@monapp/shared-types";
import { t } from "../i18n";
import { formatDayMonth, formatMonthName } from "./format";
import type { Locale } from "./preferences";

export type CapacityFailReason = `capacity_${SearchCapacityLimit}` | "capacity_user_month";

export interface CapacityFailure {
  reason: CapacityFailReason;
  /** Plafond du mois (du service ou de la personne) : jour de la reprise (« AAAA-MM-JJ »), sinon null. */
  resumesOn: string | null;
}

/** Corps d'une erreur 429 du serveur → motif d'échec ; null si ce n'est pas un plafond atteint. */
export function capacityFailure(body: unknown): CapacityFailure | null {
  const monthly = parseSearchMonthlyQuotaError(body);
  if (monthly) return { reason: "capacity_user_month", resumesOn: monthly.resumesOn };
  const reached = parseSearchCapacityError(body);
  return reached ? { reason: `capacity_${reached.limit}`, resumesOn: reached.resumesOn } : null;
}

/** Le jour d'avant (« AAAA-MM-JJ ») : le mois qui vient de finir quand `day` est un 1er. */
function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/** La part revient-elle un 1er ? Alors seulement elle est celle d'un mois du calendrier (« de novembre », « ce mois-ci »). */
export function startsMonth(day: string): boolean {
  return day.endsWith("-01");
}

/** Part du mois épuisée : « Vous avez utilisé vos 100 recherches de novembre. »
 * et « Elles reviennent le 1er décembre. » (mois et date dans la langue de
 * l'app) ; revenue un autre jour : sans le nom du mois (« … vos 100 recherches. »,
 * « Elles reviennent le 14 janvier. ») ; limite ou date inconnues : sans elles. Date inconnue : le mois du calendrier, comme
 * avant, sauf avec des formules (`formulas`), où la part repart à la date du membre. */
export function monthlyQuotaCopy(limit: number | null, resetsOn: string | null, locale: Locale, formulas = false): [string, string] {
  const { monthlyQuota: words } = t;
  const calendar = resetsOn ? startsMonth(resetsOn) : !formulas;
  const title =
    limit === null || !resetsOn
      ? calendar
        ? words.usedUpUnknown
        : words.usedUpAll
      : calendar
        ? words.usedUp(limit, formatMonthName(dayBefore(resetsOn), locale))
        : words.usedUpPlain(limit);
  return [title, resetsOn ? words.backOn(formatDayMonth(resetsOn, locale)) : calendar ? words.backSoon : words.backMonthly];
}

/** « Réessayez à partir du 3 novembre. » ; date inconnue : « Réessayez dans quelques jours. » */
export function capacityMonthTip(resumesOn: string | null | undefined, locale: Locale): string {
  return resumesOn ? t.result.capacityMonthTip(formatDayMonth(resumesOn, locale)) : t.result.capacityMonthLater;
}
