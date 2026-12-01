// Précision par écrit avec l'IA (retours du build 4, lot 7B) : l'accord du
// membre, lu dans GET /api/consents. Seul un accord donné sur SON texte
// (NAMED_PIECE_CONSENT_VERSIONS) compte ; un accord pour l'analyse des vidéos
// ne vaut pas ici. Le dernier choix l'emporte : un refus (ici ou pour les
// vidéos) n'est jamais redemandé — le moins insistant ; la recherche part
// alors sans IA, comme avant. Logique pure, testée.
import { NAMED_PIECE_CONSENT_VERSIONS, type ConsentStatus } from "@monapp/shared-types";

/** « granted » : accord sur le texte de la précision ; « declined » : dernier choix = refus ; « ask » : à demander. */
export type NamedPieceChoice = "granted" | "declined" | "ask";

export function namedPieceChoice(statuses: readonly ConsentStatus[]): NamedPieceChoice {
  const status = statuses.find((item) => item.type === "analyse_video_ia");
  if (!status?.decidedAt) return "ask";
  if (!status.grantedAt) return "declined";
  return status.version !== null && NAMED_PIECE_CONSENT_VERSIONS.includes(status.version) ? "granted" : "ask";
}

export interface NamedPieceState {
  /** Le serveur annonce la fonction (deux interrupteurs allumés). */
  on: boolean;
  /** Le champ des mots est affiché (jamais pour la description d'un lien analysé). */
  field: boolean;
  /** Des mots écrits dans le champ. */
  typed: boolean;
  /** null : accord pas encore lu (ou illisible) — ni demande, ni IA. */
  choice: NamedPieceChoice | null;
}

/** La demande d'accord sous le champ : fonction allumée, champ affiché, mots écrits, accord à demander. */
export function namedPieceConsentShown(state: NamedPieceState): boolean {
  return state.on && state.field && state.typed && state.choice === "ask";
}

/** L'IA est demandée au lancement : fonction allumée, champ affiché, mots écrits, accord donné. */
export function namedPieceAiAsked(state: NamedPieceState): boolean {
  return state.on && state.field && state.typed && state.choice === "granted";
}
