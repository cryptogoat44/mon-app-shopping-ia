// Les récompenses d'achat : les trois appels au serveur, et eux seuls. Une
// réponse qui n'a pas exactement la forme attendue ne vaut rien.
import { CONSENT_VERSIONS, type AffiliationStatus, type RecordConsentsRequest } from "@monapp/shared-types";
import { authorizedFetch, forgetLaunchConsents } from "./api";
import { isWebUrl } from "./web-url";

/** Un nom de site, tel que le serveur le donne : minuscules, sans protocole ni chemin. */
const SITE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

export function readRewardsStatus(value: unknown): AffiliationStatus | null {
  const status = value as Partial<AffiliationStatus> | null;
  if (typeof status !== "object" || status === null || typeof status.granted !== "boolean" || !Array.isArray(status.askFor)) return null;
  if (!status.askFor.every((site) => typeof site === "string" && SITE.test(site))) return null;
  return { askFor: status.askFor, granted: status.granted };
}

/** Devant quelles boutiques poser la question. Serveur sans affiliation : 404 (ApiError). */
export async function fetchRewardsStatus(): Promise<AffiliationStatus | null> {
  const response = await authorizedFetch("/api/affiliation/status", { cache: "no-store" });
  return readRewardsStatus(await response.json().catch(() => null));
}

/** « Activer » (true), « Ouvrir sans » ou l'interrupteur éteint (false) : un nouvel événement daté à chaque fois. */
export async function recordRewardChoice(granted: boolean): Promise<void> {
  forgetLaunchConsents();
  const body: RecordConsentsRequest = { consents: [{ type: "affiliate_links", version: CONSENT_VERSIONS.affiliate_links, granted }] };
  await authorizedFetch("/api/consents", { method: "POST", body: JSON.stringify(body) });
}

/** Le lien de ce membre vers cette page de la boutique ; null : réponse illisible, le lien direct s'ouvre. `matchId` : la
 * pièce, pour qu'un achat signalé par la boutique la retrouve (sans elle, seule la récompense compte). */
export async function fetchRewardLink(url: string, matchId: string | null, signal: AbortSignal): Promise<string | null> {
  const response = await authorizedFetch("/api/affiliation/link", { method: "POST", body: JSON.stringify(matchId ? { url, matchId } : { url }), signal });
  const link: unknown = ((await response.json().catch(() => null)) as { url?: unknown } | null)?.url;
  return isWebUrl(link) ? link : null;
}
