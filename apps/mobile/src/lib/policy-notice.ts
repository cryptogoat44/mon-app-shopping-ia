// Information unique après une mise à jour de document qui ne demande pas de
// nouvelle acceptation (décision du fondateur, 2026-09-29 : le lieu
// d'hébergement relève de l'information, pas du consentement).
// Imports relatifs : ce fichier est testé par vitest.
import { LEGAL_DOCUMENT_VERSIONS, type ConsentStatus, type ConsentType, type LegalDocumentType } from "@monapp/shared-types";
import { parseLegalVersion } from "./legal";

export interface PolicyNotice {
  id: string;
  document: LegalDocumentType;
  /** Versions dont le texte contient déjà l'information. */
  alreadyCovered: readonly string[];
}

/** Vrai si la personne doit voir l'information : elle a accepté une version
 * qui ne la contenait pas encore (compte antérieur à la mise à jour) et ne
 * l'a pas encore vue sur cet appareil. Un compte créé après la mise à jour a
 * accepté une version qui la contient : il n'a rien à apprendre. */
export function shouldShowNotice(statuses: readonly ConsentStatus[], seenIds: readonly string[], notice: PolicyNotice): boolean {
  if (seenIds.includes(notice.id)) return false;
  const accepted = statuses.find((status) => status.type === notice.document);
  return !accepted?.version || !notice.alreadyCovered.includes(accepted.version);
}

/** Point 8 de l'avocat (30 décembre 2026) : à la première ouverture de la version publique, une seule acceptation des textes
 * à jour. Rend les documents à accepter ; vide tant que l'un des deux est encore un « projet- » : prêt, mais éteint. Le jour
 * de la sortie, changer les versions suffit (MISE-EN-LIGNE.md, « Le jour de la sortie : faire accepter les textes »).
 * L'acceptation est gardée sur le serveur : elle ne revient sur aucun appareil. */
export function textsToAccept(statuses: readonly ConsentStatus[], versions: Record<LegalDocumentType, string> = LEGAL_DOCUMENT_VERSIONS): LegalDocumentType[] {
  const documents: LegalDocumentType[] = ["terms", "privacy_policy"];
  if (documents.some((document) => parseLegalVersion(versions[document]).isDraft)) return [];
  return documents.filter((document) => !hasCurrentConsent(statuses, document));
}

/** Une question facultative attend trois jours après la création du compte : jamais à la première ouverture (demande du
 * fondateur du 1er janvier 2027, pour ne pas multiplier les « accepter » au début). Date inconnue : rien n'est demandé. */
export const QUESTIONS_AFTER_MS = 3 * 24 * 60 * 60_000;
export function canAskQuestions(accountCreatedAt: string | null | undefined, now: number): boolean {
  const created = Date.parse(accountCreatedAt ?? "");
  return Number.isFinite(created) && now - created >= QUESTIONS_AFTER_MS;
}

/** Demande « statistiques d'usage » : une seule fois, tant qu'aucun choix
 * (accord ou refus) n'a été enregistré pour ce compte. Le choix est gardé
 * sur le serveur : la demande ne revient sur aucun appareil. */
export function shouldAskAnalytics(statuses: readonly ConsentStatus[]): boolean {
  const analytics = statuses.find((status) => status.type === "analytics");
  return !analytics?.decidedAt;
}

/** Demande « pièces qui plaisent » : seulement au membre à qui le serveur la
 * propose, et une seule fois (le choix, accord ou refus, est gardé sur le serveur). */
export function shouldAskPieceTrends(statuses: readonly ConsentStatus[]): boolean {
  const trends = statuses.find((status) => status.type === "piece_trends");
  return trends?.offered === true && !trends.decidedAt;
}

/** Réglages : la ligne « pièces qui plaisent », si elle est proposée, ou déjà acceptée (toujours retirable). */
export function pieceTrendsShown(statuses: readonly ConsentStatus[]): boolean {
  const trends = statuses.find((status) => status.type === "piece_trends");
  return trends?.offered === true || !!trends?.grantedAt;
}

/** Consentement en vigueur : dernier choix = accord, sur le texte actuel. */
export function hasCurrentConsent(statuses: readonly ConsentStatus[], type: ConsentType): boolean {
  return statuses.find((status) => status.type === type)?.isCurrent === true;
}

/** Consentement « statistiques d'usage » en vigueur (accord, texte actuel). */
export function hasAnalyticsConsent(statuses: readonly ConsentStatus[]): boolean {
  return hasCurrentConsent(statuses, "analytics");
}

/** Clé de stockage propre à chaque compte (un appareil partagé). */
export function seenNoticesKey(userId: string): string {
  return `spotto.informations-vues.${userId}`;
}

/** Lit la liste enregistrée ; toute valeur illisible compte comme vide. */
export function parseSeenNotices(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}
