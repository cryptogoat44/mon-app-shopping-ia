// Ce que montrent « Ma formule » et « Essayez avant d'acheter » : les lignes, les phrases, ce qui se propose. Tout nombre vient du
// serveur (GET /api/membership), tout prix de l'App Store. Logique pure (tests/formules-textes.test.ts) ; imports relatifs.
import type { FormulaCounter, MemberFormulaName, MembershipOffer, MembershipStatus, TryonStatus } from "@monapp/shared-types";
import type { FormulesCatalog } from "../i18n/formules-fr";
import type { PurchaseOutcome } from "./purchase-flow";

/** Du moins au plus : une formule plus haute contient les autres. */
export const RANK = { gratuit: 0, video: 1, miroir: 2 } as const;

/** Un abonnement chez Apple, qui se gère et se résilie. Pas une formule offerte (`paidWithApple` faux) ; un serveur plus ancien ne
 * le dit pas : abonné. */
export function hasSubscription(status: MembershipStatus): boolean {
  return status.formula !== "gratuit" && status.paidWithApple !== false;
}

/** La formule, telle que ce membre peut s'en servir : l'essayage est réservé aux majeurs, rien n'en est montré à un mineur. */
export function memberSees<M extends MembershipStatus | null>(member: M, tryon: TryonStatus): M {
  return member !== null && tryon.enabled && tryon.ageGate === "minor" ? { ...member, photos: null, videos: null, live: null } : member;
}

/** Un compteur de « Il vous reste ». */
export interface CounterLine {
  key: "searches" | "photos" | "videos" | "live";
  title: string;
  value: string;
  /** Lu par VoiceOver (« 21 minutes 40 secondes sur 30 minutes »). */
  spoken: string;
  /** Ce qui reste, entre 0 et 1. null : le reste n'est pas connu, aucune barre. */
  share: number | null;
}

const shareOf = ({ limit, remaining }: FormulaCounter): number => (limit > 0 ? Math.min(1, Math.max(0, remaining / limit)) : 0);

/** Des secondes de direct : « 18 min 45 s », « 30 min », « 45 s ». Les mêmes signes dans les deux langues. */
export function formatLive(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [minutes > 0 ? `${minutes}\u00a0min` : null, rest > 0 || minutes === 0 ? `${rest}\u00a0s` : null].filter(Boolean).join("\u00a0");
}

/** Les compteurs du membre, dans l'ordre des croquis : les recherches d'abord pour un compte gratuit, à la fin pour un abonné.
 * Un compteur que le serveur ne donne pas n'a pas de ligne, sauf les recherches d'un abonné : leur nombre par mois. */
export function counterLines(status: MembershipStatus, text: FormulesCatalog["mine"], number: (n: number) => string): CounterLine[] {
  const line = (key: CounterLine["key"], counter: FormulaCounter | null): CounterLine[] => {
    if (!counter) return [];
    const value = text.of(number(counter.remaining), number(counter.limit));
    return [{ key, title: text[key], value, spoken: value, share: shareOf(counter) }];
  };
  const spokenLive = (seconds: number) => text.liveSpoken(Math.floor(seconds / 60), seconds % 60);
  const live: CounterLine[] = status.live
    ? [
        {
          key: "live",
          title: text.live,
          value: text.of(formatLive(status.live.remaining), formatLive(status.live.limit)),
          spoken: text.of(spokenLive(status.live.remaining), spokenLive(status.live.limit)),
          share: shareOf(status.live),
        },
      ]
    : [];
  const tries = [...line("photos", status.photos), ...line("videos", status.videos), ...live];
  if (status.formula === "gratuit") return [...line("searches", status.searches), ...tries];
  const monthly = monthlySearches(status);
  if (status.searches || monthly === null) return [...tries, ...line("searches", status.searches)];
  const value = text.monthly(number(monthly));
  return [...tries, { key: "searches", title: text.searches, value, spoken: value, share: null }];
}

/** La phrase sous le nom de la formule. `day` : « 14 janvier ». On ne dit « renouvelée » que si le serveur le sait. L'autre formule
 * choisie pour la suite se dit ici aussi : la réponse à l'achat, elle, a disparu avec l'app. */
export function periodSentence(status: MembershipStatus, day: string, text: FormulesCatalog["mine"], names: FormulesCatalog["names"]): string {
  const { formula, willRenew, nextFormula } = status;
  if (formula === "gratuit" || willRenew === null) return text.resets(day);
  if (!willRenew) return text.ends(day);
  return nextFormula && nextFormula !== formula ? text.nextPlan(names[formula], day, names[nextFormula]) : text.renews(day);
}

/** Un quota qui baisse au renouvellement, dit AVANT (relecture de l'avocat, 30 décembre 2026). Il ne baisse jamais pendant un mois
 * payé. `day` : comme periodSentence. null : rien ne baisse, ou rien que ce membre voie. */
export function dropSentence(status: MembershipStatus, day: string, text: FormulesCatalog["mine"]): string | null {
  const parts = (status.quotaDrops ?? []).filter(({ kind }) => kind === "searches" || status[kind] !== null).map(({ kind, from, to }) => text.instead[kind](to, from));
  return parts.length > 0 ? text.drops(day, parts.join(", ")) : null;
}

/** Les recherches du mois d'un abonné, celles gagnées comprises ; un serveur plus ancien ne donne que le nombre de l'offre.
 * null : rien à dire (compte gratuit, nombre inconnu). */
export function monthlySearches(status: MembershipStatus): number | null {
  if (status.formula === "gratuit") return null;
  return status.searches?.limit ?? status.fairUseSearches ?? status.offers.find((offer) => offer.formula === status.formula)?.fairUseSearches ?? null;
}

/** Les trois lignes d'une carte ; les recherches en dernier, ce qu'un achat y ajoute se dit juste dessous. */
export function offerLines(offer: MembershipOffer, text: FormulesCatalog["offers"]): string[] {
  const { liveMinutes, videos, photos } = offer;
  const tries = videos > 0 && photos > 0 ? text.videosAndPhotos(videos, photos) : videos > 0 ? text.videosOfYou(videos) : photos > 0 ? text.photos(photos) : null;
  const lines = liveMinutes > 0 ? [text.live(liveMinutes), tries] : [videos > 0 ? text.videosOfYou(videos) : null, photos > 0 ? text.photos(photos) : null];
  return [...lines, offer.fairUseSearches > 0 ? text.searches(offer.fairUseSearches) : null].filter((line): line is string => line !== null);
}

/** Les règles du miroir, dites avant l'achat dès qu'une formule en vente en contient ; null : aucune. */
export function mirrorRules(status: MembershipStatus, { offers, mine }: Pick<FormulesCatalog, "offers" | "mine">): string | null {
  const offer = status.offers.find((one) => one.liveMinutes > 0);
  if (!offer) return null;
  const { liveSessionSeconds: seconds } = offer;
  return [seconds ? offers.mirrorSession(mine.liveSpoken(Math.floor(seconds / 60), seconds % 60)) : null, offers.mirrorCount].filter(Boolean).join(" ");
}

/** Rien à acheter : la formule en cours, qui se renouvelle déjà (résiliée, elle peut se reprendre) ; ou, une formule offerte en
 * cours, elle-même et celles qu'elle contient : les payer n'ouvrirait rien de plus. */
export function isRunning(status: MembershipStatus, formula: MemberFormulaName): boolean {
  if (status.formula !== "gratuit" && !hasSubscription(status)) return RANK[formula] <= RANK[status.formula];
  return status.formula === formula && status.willRenew !== false;
}

/** La carte choisie en arrivant : la formule résiliée qui dure encore, à reprendre ; sinon la première qui peut s'acheter. */
export function firstChoice(status: MembershipStatus): MembershipOffer | null {
  const open = status.offers.filter((offer) => !isRunning(status, offer.formula));
  return open.find((offer) => offer.formula === status.formula) ?? open[0] ?? null;
}

export interface OutcomeNotice {
  text: string;
  failed: boolean;
  /** L'abonnement ne peut pas servir ici : « Gérer ou résilier » reste la sortie. */
  manage: boolean;
}

/** Ce qu'on dit d'un achat ou de « Restaurer mes achats » qui n'a pas ouvert de formule. null : refermé sans rien faire. */
export function outcomeNotice(outcome: Exclude<PurchaseOutcome, { kind: "active" }>, text: FormulesCatalog["outcome"], from: "buy" | "restore"): OutcomeNotice | null {
  switch (outcome.kind) {
    case "cancelled":
      return null;
    case "failed":
      return { text: from === "buy" ? text.failed : text.restoreFailed, failed: true, manage: false };
    case "blocked":
    case "unverified":
      return { text: text[outcome.kind], failed: true, manage: false };
    case "otherMember":
    case "otherApple":
      return { text: text[outcome.kind], failed: true, manage: outcome.kind === "otherMember" };
    default:
      return { text: text[outcome.kind], failed: false, manage: false };
  }
}
