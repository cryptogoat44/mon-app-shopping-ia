// Les formules et les recherches (30 décembre 2026, croquis « spotter » et « limite » validés par le fondateur) : un
// compte gratuit voit toujours ce qui lui reste ; sa part utilisée, une feuille dit ce qu'il peut faire, jamais un mur ;
// un abonné n'a pas de compteur.
// Le même calcul du serveur arrive par deux chemins : le compteur relu à chaque visite de Spotter (GET
// /api/searches/capacity) et la formule (GET /api/membership). Le premier, le plus frais, l'emporte ; chacun se tait une
// fois sa date passée. Sans formules (serveur d'avant, aucune en vente, ou une app qui ne sait pas acheter, comme le site) :
// null, et tout reste comme avant.
// Imports relatifs : fichier testé par vitest.
import type { MembershipOffer, MembershipStatus, SearchCapacityStatus, TryonStatus } from "@monapp/shared-types";
import type { SpotResult } from "../api/types";
import { t } from "../i18n";
import { formatDayMonth } from "./format";
import { monthlySearches, RANK } from "./formulas";
import type { Locale } from "./preferences";
import type { RewardGain } from "./rewards";
import { limitsNotice, type LimitsNotice } from "./search-limits";
import { asOneWord } from "./text-fit";

export interface MonthCounter {
  limit: number;
  remaining: number;
}

export type MonthSearches =
  /** `counter` null : les deux lectures ont passé leur date, le nouveau compteur n'est pas encore lu. */
  | { formula: "free"; counter: MonthCounter | null }
  /** `capped` : les recherches de sa formule sont utilisées. */
  | { formula: "paid"; capped: boolean };

/** Les formules changent-elles l'écran de ce membre ? `store` : l'app sait acheter (lib/store-purchase.ts). Un abonné n'a
 * pas besoin qu'on puisse acheter ici. */
export function formulasShown(member: MembershipStatus | null, store: boolean): member is MembershipStatus {
  if (!member) return false;
  return member.formula !== "gratuit" || (store && member.searches !== null && member.offers.length > 0);
}

export function monthSearches(member: MembershipStatus | null, status: SearchCapacityStatus | null, now: number, store: boolean): MonthSearches | null {
  if (!formulasShown(member, store)) return null;
  if (member.formula !== "gratuit") return { formula: "paid", capped: cappedMember(status, now) };
  const quota = status?.monthlyQuota;
  if (quota && Date.parse(quota.resetsAt) > now) return { formula: "free", counter: { limit: quota.limit, remaining: quota.remaining } };
  return { formula: "free", counter: Date.parse(member.periodEnd) > now ? member.searches : null };
}

/** Un abonné n'a pas de part du mois dans le compteur du serveur, mais « ce qui reste maintenant » en tient compte :
 * zéro alors que le service est ouvert et qu'il reste de la part du jour, c'est cette limite-là. */
function cappedMember(status: SearchCapacityStatus | null, now: number): boolean {
  return status !== null && status.service.status === "open" && Date.parse(status.user.resetsAt) > now && status.user.remaining > 0 && status.remainingToday === 0;
}

/** Une recherche demandée maintenant serait refusée pour le mois : la feuille s'ouvre à sa place. */
export function monthReached(month: MonthSearches | null): boolean {
  if (!month) return false;
  return month.formula === "paid" ? month.capped : month.counter?.remaining === 0;
}

/** Une recherche partie que le serveur a refusée pour le mois ; null : tout autre résultat. */
export function monthRefusal(result: SpotResult | null): { resumesOn: string | null } | null {
  return result?.failReason === "capacity_user_month" ? { resumesOn: result.resumesOn ?? null } : null;
}

/** Ce qui reste annoncé en haut de l'écran : la pause et la part du jour, comme avant ; plus rien du mois (le compteur
 * le dit). Un abonné n'a aucun décompte, même du jour. */
export function dayNotice(month: MonthSearches, status: SearchCapacityStatus | null, now: number): LimitsNotice | null {
  const notice = limitsNotice(status ? { ...status, monthlyQuota: null } : null, now);
  // Sa formule compte par mois : un arrêt pour la journée est une pause, sans nombre.
  if (notice?.kind === "used_up" && month.formula === "paid") return { kind: "day_pause", resetsAt: notice.resetsAt };
  if (notice?.kind !== "low") return notice;
  // « Ce qui reste maintenant » est aussi borné par le mois : à égalité, le compteur suffit.
  return month.formula === "free" && (month.counter === null || notice.remaining < month.counter.remaining) ? notice : null;
}

/** Le compteur du mois ; `today` (l'écran où l'on entoure) : la part du jour presque finie, dite avec lui, ou seule tant
 * que le compteur n'est pas relu. */
export function counterNotice(month: MonthSearches, today: LimitsNotice | null = null): LimitsNotice | null {
  const low = today?.kind === "low" ? today : null;
  if (month.formula === "paid" || !month.counter) return low;
  return { kind: "counter", remaining: month.counter.remaining, today: low ? low.remaining : null };
}

// ---- La feuille de la limite ----

export interface LimitSheetView {
  title: string;
  text: string;
  /** « Acheter une pièce gardée » : ce qu'un achat rapporte ; null : les récompenses sont fermées, la ligne n'existe pas. */
  buy: string | null;
  /** « Prendre une formule » : ce qu'elle donne ; null : pas proposée. */
  formulas: string | null;
  /** Le bouton du bas. */
  wait: string;
}

/** L'essayage est-il ouvert à ce membre ? Une formule se vend pour l'essayage : fermé, ou réservé aux majeurs, elle n'est
 * pas proposée. De même à qui a déclaré moins de 18 ans avant un achat. */
export function tryonOpenFor(member: MembershipStatus, tryon: TryonStatus): boolean {
  return member.photos !== null && tryon.enabled && tryon.ageGate !== "minor" && member.subscriptionAge !== "minor";
}

/** La moins chère des formules à proposer ici : son prix est celui de « à partir de ». null : aucune à proposer (pas
 * d'offre, abonné, essayage fermé à ce membre). */
export function firstOffer(member: MembershipStatus, tryon: TryonStatus): MembershipOffer | null {
  if (member.formula !== "gratuit" || !tryonOpenFor(member, tryon)) return null;
  return [...member.offers].sort((a, b) => RANK[a.formula] - RANK[b.formula])[0] ?? null;
}

export interface LimitSheetInput {
  member: MembershipStatus;
  /** La date du refus du serveur ; sinon celle de la formule, tant qu'elle n'est pas passée. */
  resumesOn: string | null;
  /** Une formule peut être prise ici (firstOffer, et l'app sait acheter) : ses recherches par mois ; null : aucune. */
  sells: number | null;
  /** Son prix, tel que l'App Store l'écrit ; null : pas (encore) connu. */
  price: string | null;
  /** Ce qu'un achat rapporte à ce membre (lib/rewards.ts, rewardPromise) ; null : rien à promettre. */
  gain: RewardGain | null;
  now: number;
  locale: Locale;
}

/** Ce que dit la feuille. Abonné, recherches de sa formule utilisées : une phrase et la date, rien à payer. */
export function limitSheetView({ member, resumesOn, sells, price, gain, now, locale }: LimitSheetInput): LimitSheetView {
  const words = t.searchLimits.month;
  const day = resumesOn ?? (Date.parse(member.periodEnd) > now ? member.resetsOn : null);
  // « 14 janvier » ne se coupe pas en fin de ligne.
  const date = day ? asOneWord(formatDayMonth(day, locale)) : null;
  const back = date ? t.monthlyQuota.backOn(date) : t.monthlyQuota.backMonthly;
  if (member.formula !== "gratuit") {
    // Des achats ont pu repousser la limite : sans le vrai plafond (serveur plus ancien), le nombre de l'offre serait faux.
    const limit = member.purchaseBonus && !member.searches && !member.fairUseSearches ? null : monthlySearches(member);
    return { title: date ? words.cappedUntil(date) : words.capped, text: limit === null ? words.pause : words.pauseBeyond(limit), buy: null, formulas: null, wait: words.understood };
  }
  const buy = gain && gain.searches > 0 ? words.buyDetail(gain.searches, gain.photos) : null;
  const formulas = sells === null ? null : price ? words.formulaFrom(sells, price) : words.formulaDetail(sells);
  return {
    title: member.searches ? words.usedUp(member.searches.limit) : words.usedUpUnknown,
    text: buy !== null || formulas !== null ? `${back} ${words.also}` : back,
    buy,
    formulas,
    wait: date ? words.waitUntil(date) : words.wait,
  };
}

/** Une formule au-dessus de celle du membre est en vente (la cabine, essais utilisés). */
export function higherFormulaOffered(member: MembershipStatus | null): boolean {
  return member !== null && member.photos !== null && member.offers.some((offer) => RANK[offer.formula] > RANK[member.formula]);
}

// ---- Relire la formule : après une recherche, et une fois sa date passée ----

/** Une lecture par motif, jamais en boucle : `check` (retour sur un écran, minuteur) ne relit que si une recherche est
 * partie depuis, ou si la date du membre vient de passer, une seule fois par date. Hors ligne : à la visite suivante.
 * Formule inconnue (serveur sans formules) : aucune demande. */
export function createMembershipRereads(known: () => MembershipStatus | null, read: () => Promise<unknown>) {
  let launched = false;
  let askedFor: string | null = null;
  return {
    markLaunched(): void {
      launched = true;
    },
    check(now: number): Promise<void> {
      const member = known();
      if (!member) return Promise.resolve();
      const passed = Date.parse(member.periodEnd) <= now && askedFor !== member.periodEnd;
      if (!launched && !passed) return Promise.resolve();
      const before = { launched, askedFor };
      launched = false;
      if (passed) askedFor = member.periodEnd;
      return read().then(
        () => undefined,
        () => {
          launched ||= before.launched;
          if (passed) askedFor = before.askedFor;
        }
      );
    },
  };
}

/** Le compteur des recherches lu avant ne vaut plus : autre formule, nouvelle période, ou recherches gagnées. */
export function membershipMoved(previous: MembershipStatus | null, next: MembershipStatus | null): boolean {
  if (!previous || !next) return false;
  if (previous.formula !== next.formula || previous.periodEnd !== next.periodEnd) return true;
  return previous.searches?.limit !== next.searches?.limit || previous.fairUseSearches !== next.fairUseSearches;
}
