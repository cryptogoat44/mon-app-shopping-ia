// Les achats signalés par les boutiques partenaires : les deux appels au
// serveur, et eux seuls. Une réponse qui n'a pas exactement la forme attendue
// ne vaut rien (un achat illisible est sauté, les autres restent).
import type { AnswerReportedPurchaseResponse, ReportedPurchase } from "@monapp/shared-types";
import { authorizedFetch } from "./api";
import { isWebUrl } from "./web-url";

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

function readPurchase(value: unknown): ReportedPurchase[] {
  const purchase = value as Partial<ReportedPurchase> | null;
  if (typeof purchase !== "object" || purchase === null) return [];
  const { id, sure, matchId, title, imageUrl, imageHdUrl, merchantName } = purchase;
  if (!isText(id) || typeof sure !== "boolean" || !isText(matchId) || !isText(title) || !isWebUrl(imageUrl)) return [];
  return [{ id, sure, matchId, title, imageUrl, imageHdUrl: isWebUrl(imageHdUrl) ? imageHdUrl : null, merchantName: isText(merchantName) ? merchantName : null }];
}

export function readReportedPurchases(value: unknown): ReportedPurchase[] {
  const list = (value as { purchases?: unknown } | null)?.purchases;
  return Array.isArray(list) ? list.flatMap(readPurchase) : [];
}

/** Le serveur relit les achats chez le réseau : redemander après ce temps (1 à 60 secondes). null : rien à attendre. */
export function readAskAgain(value: unknown): number | null {
  const ms = (value as { askAgainInMs?: unknown } | null)?.askAgainInMs;
  return isCount(ms) && ms > 0 ? Math.min(Math.max(ms, 1_000), 60_000) : null;
}

export function readPurchaseAnswer(value: unknown): AnswerReportedPurchaseResponse | null {
  const answer = value as Partial<AnswerReportedPurchaseResponse> | null;
  if (typeof answer !== "object" || answer === null) return null;
  const { vaultItemId = null, bonus } = answer;
  if (vaultItemId !== null && !isText(vaultItemId)) return null;
  const given = bonus && isCount(bonus.searches) && isCount(bonus.photos) ? { searches: bonus.searches, photos: bonus.photos } : null;
  return { vaultItemId, alreadyInVault: answer.alreadyInVault === true, verified: answer.verified === true, reported: answer.reported === true && answer.verified !== true, bonus: given };
}

/** Ceux qui attendent le membre, du plus ancien au plus récent. `fromShop` : il revient d'une boutique partenaire, le serveur
 * demande aussi au réseau s'il y a du nouveau. Rejette si le serveur ne répond pas (ou ne les connaît pas). */
export async function fetchReportedPurchases(fromShop = false): Promise<{ purchases: ReportedPurchase[]; askAgainInMs: number | null }> {
  const response = await authorizedFetch(`/api/purchases/reported${fromShop ? "?from=shop" : ""}`, { cache: "no-store" });
  const answer: unknown = await response.json().catch(() => null);
  return { purchases: readReportedPurchases(answer), askAgainInMs: readAskAgain(answer) };
}

/** « Oui, c'est elle » (ou un achat sûr, ajouté sans rien demander) : la pièce entre dans Mes achats. « Non » : écarté. */
export async function answerReportedPurchase(id: string, answer: "yes" | "no"): Promise<AnswerReportedPurchaseResponse | null> {
  const response = await authorizedFetch(`/api/purchases/reported/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ answer }) });
  return readPurchaseAnswer(await response.json().catch(() => null));
}
