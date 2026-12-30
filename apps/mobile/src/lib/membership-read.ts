// Les formules (30 décembre 2026) : lecture stricte de GET /api/membership et
// de POST /api/membership/apple. Une réponse qui n'a pas exactement la forme
// attendue vaut null : rien ne s'affiche. Logique pure (tests/membership.test.ts).
import type { AppleTransactionResponse, FormulaCounter, MemberFormulaName, MembershipOffer, MembershipStatus, QuotaDrop } from "@monapp/shared-types";

const FORMULAS: readonly MemberFormulaName[] = ["gratuit", "video", "miroir"];
const DAY = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
/** Un numéro de produit de l'App Store : lettres, chiffres, points, tirets, soulignés. */
const PRODUCT = /^[A-Za-z0-9._-]{1,100}$/;
const MAX_COUNT = 10_000_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT;
const isFormula = (value: unknown): value is MemberFormulaName => FORMULAS.includes(value as MemberFormulaName);

/** undefined : illisible ; null : aucun compteur à montrer. */
function readCounter(value: unknown): FormulaCounter | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || !isCount(value.limit) || !isCount(value.remaining) || value.remaining > value.limit) return undefined;
  return { limit: value.limit, remaining: value.remaining };
}

function readOffer(value: unknown): MembershipOffer | null {
  if (!isRecord(value) || !isFormula(value.formula) || value.formula === "gratuit") return null;
  const { formula, productId, photos, videos, liveMinutes, fairUseSearches, liveSessionSeconds } = value;
  if (typeof productId !== "string" || !PRODUCT.test(productId)) return null;
  if (!isCount(photos) || !isCount(videos) || !isCount(liveMinutes) || !isCount(fairUseSearches)) return null;
  // Illisible ou absente : la règle se dit sans sa durée, l'offre reste valable.
  const session = isCount(liveSessionSeconds) && liveSessionSeconds > 0 ? { liveSessionSeconds } : {};
  return { formula, productId, photos, videos, liveMinutes, fairUseSearches, ...session };
}

function readBonus(value: unknown): MembershipStatus["purchaseBonus"] | undefined {
  if (value === null) return null;
  return isRecord(value) && isCount(value.searches) && isCount(value.photos) ? { searches: value.searches, photos: value.photos } : undefined;
}

const DROPS: readonly QuotaDrop["kind"][] = ["photos", "videos", "live", "searches"];
/** Ce qui baissera au renouvellement ; une ligne illisible ne se dit pas. */
function readDrops(value: unknown): QuotaDrop[] {
  return (Array.isArray(value) ? value : []).flatMap((drop) => {
    const kind = isRecord(drop) ? DROPS.find((known) => known === drop.kind) : undefined;
    return kind && isCount(drop.from) && isCount(drop.to) && drop.to < drop.from ? [{ kind, from: drop.from, to: drop.to }] : [];
  });
}

/** Les champs qu'un serveur plus ancien n'envoie pas. Absents ou illisibles, ils manquent à la réponse, sans la rendre illisible :
 * chaque écran a une règle sans eux. */
function readExtras({
  nextFormula,
  paidWithApple,
  fairUseSearches,
  subscriptionAge,
  quotaDrops,
}: Record<string, unknown>): Pick<MembershipStatus, "nextFormula" | "paidWithApple" | "fairUseSearches" | "subscriptionAge" | "quotaDrops"> {
  const drops = readDrops(quotaDrops);
  return {
    ...(drops.length > 0 ? { quotaDrops: drops } : {}),
    ...(nextFormula === null || nextFormula === "video" || nextFormula === "miroir" ? { nextFormula } : {}),
    ...(typeof paidWithApple === "boolean" ? { paidWithApple } : {}),
    ...(fairUseSearches === null || isCount(fairUseSearches) ? { fairUseSearches } : {}),
    ...(subscriptionAge === "unknown" || subscriptionAge === "adult" || subscriptionAge === "minor" ? { subscriptionAge } : {}),
  };
}

export function readMembership(value: unknown): MembershipStatus | null {
  if (!isRecord(value) || !isFormula(value.formula)) return null;
  const { formula, periodEnd, resetsOn, willRenew, offers } = value;
  if (typeof periodEnd !== "string" || Number.isNaN(Date.parse(periodEnd))) return null;
  if (typeof resetsOn !== "string" || !DAY.test(resetsOn)) return null;
  if (willRenew !== null && typeof willRenew !== "boolean") return null;
  const searches = readCounter(value.searches);
  const photos = readCounter(value.photos);
  const videos = readCounter(value.videos);
  const live = readCounter(value.live);
  const purchaseBonus = readBonus(value.purchaseBonus);
  if (searches === undefined || photos === undefined || videos === undefined || live === undefined || purchaseBonus === undefined) return null;
  if (!Array.isArray(offers)) return null;
  const read = offers.map(readOffer);
  if (read.some((offer) => offer === null)) return null;
  return { formula, periodEnd, resetsOn, willRenew, ...readExtras(value), searches, photos, videos, live, purchaseBonus, offers: read as MembershipOffer[] };
}

/** La réponse à une date de naissance ; null : illisible. */
export function readSubscriptionAge(value: unknown): "adult" | "minor" | null {
  return isRecord(value) && (value.subscriptionAge === "adult" || value.subscriptionAge === "minor") ? value.subscriptionAge : null;
}

export function readAppleTransaction(value: unknown): AppleTransactionResponse | null {
  if (!isRecord(value) || !isFormula(value.formula)) return null;
  return value.result === "applied" || value.result === "not_active" ? { result: value.result, formula: value.formula } : null;
}
