// Parcours unique du Spotter (lot 4 ter) : une vidéo (avec quelques mots pour
// l'IA) ou une photo, « Lancer » — puis tout s'enchaîne sans autre geste.
// Vidéo : images extraites sur l'appareil, meilleur moment et cadre de la pièce
// par l'IA (avec l'accord « analyse_video_ia »), identification. Photo :
// identification directe, sur la zone entourée au doigt (ou l'image entière,
// lot entourer la pièce). Les mots ne partent jamais avec l'image vers Google
// Lens (petit lot, 2026-10-25) ; ceux d'une photo trient seulement les
// propositions (petit lot 2, 2026-10-27). Le curseur et le choix manuel ne
// servent qu'en repli.
import { VIDEO_LINK_CONSENT_VERSIONS, type ConsentStatus, type CropRect } from "@monapp/shared-types";
import { setLastSpotResult } from "../api/spotSession";
import { fetchConsentStatus, fetchVideoAiEnabled } from "./api";
import { DEFAULT_CROP } from "./crop-geometry";
import { hasCurrentConsent } from "./policy-notice";
import { updateDraft, type SpotDraft } from "./spot-draft";
import { checkSearch, identifyDraft, type IdentifyOutcome } from "./spot-identify";
import type { UnsettledState } from "./spot-recovery";
import { analyzeVideo, prepareMoment, remainingMoments, type AutoFailure } from "./video-auto";
import type { OpenedVideo } from "./video-timeline";

/** Accord pour l'analyse par IA : donné (sur le texte en vigueur) ; refusé
 * (jamais redemandé : réactivable d'un geste ou dans Réglages) ; à demander
 * (jamais demandé, ou donné sur un texte qui a changé depuis). */
export type VideoAiChoice = "granted" | "declined" | "ask";

export function videoAiChoice(statuses: readonly ConsentStatus[]): VideoAiChoice {
  if (hasCurrentConsent(statuses, "analyse_video_ia")) return "granted";
  const status = statuses.find((item) => item.type === "analyse_video_ia");
  return status?.decidedAt && !status.grantedAt ? "declined" : "ask";
}

/** Même accord, pour un lien TikTok ou Instagram (lot « vidéo auto ») : il
 * ne compte que donné sur un texte qui parle des liens
 * (VIDEO_LINK_CONSENT_VERSIONS, lu dans `version` de GET /api/consents).
 * Un accord donné sur l'ancien texte (vidéo du téléphone seulement) reste
 * valable pour le téléphone, mais ici l'accord est redemandé avec le texte
 * commun. Le serveur fait la même vérification. */
export function videoLinkAiChoice(statuses: readonly ConsentStatus[]): VideoAiChoice {
  const choice = videoAiChoice(statuses);
  if (choice !== "granted") return choice;
  const version = statuses.find((item) => item.type === "analyse_video_ia")?.version ?? null;
  return version !== null && VIDEO_LINK_CONSENT_VERSIONS.includes(version) ? "granted" : "ask";
}

export interface VideoAiReadiness {
  /** Analyse automatique active sur le serveur (clé présente). */
  enabled: boolean;
  choice: VideoAiChoice;
}

/** Vérifié en arrière-plan dès l'ouverture de l'écran : le champ reste
 * disponible tout de suite, la réponse arrive pendant la saisie. */
export async function checkVideoAi(): Promise<VideoAiReadiness> {
  const [enabled, statuses] = await Promise.all([fetchVideoAiEnabled(), fetchConsentStatus()]);
  return { enabled, choice: videoAiChoice(statuses) };
}

export type LaunchOutcome =
  /** Identification terminée (réussie ou non) : l'écran Résultat prend le relais. */
  | { kind: "result"; searchId: string | null }
  /** L'IA n'a pas repéré la pièce : un vrai résultat, pas une panne. */
  | { kind: "not_found" }
  | { kind: "failed"; reason: Exclude<AutoFailure, "consent"> }
  /** Accord retiré entre-temps (sur un autre appareil, par exemple). */
  | { kind: "consent_required" }
  /** Moments trouvés, mais l'image n'a pas pu être extraite de la vidéo :
   * réessayer ne rappelle pas l'IA. */
  | { kind: "prepare_failed" }
  /** Recherche coupée dont l'issue reste inconnue (lib/spot-recovery.ts) :
   * jamais partie (« Relancer »), Spotto injoignable ou toujours en cours
   * (« Vérifier à nouveau »). */
  | { kind: "unsettled"; searchId: string; state: UnsettledState }
  | { kind: "cancelled" };

function launchOutcomeOf(outcome: IdentifyOutcome): LaunchOutcome {
  return outcome.kind === "done" ? { kind: "result", searchId: outcome.searchId } : outcome;
}

async function identify(draft: SpotDraft, signal: AbortSignal): Promise<LaunchOutcome> {
  return launchOutcomeOf(await identifyDraft(draft, signal));
}

/** « Relancer » une recherche coupée : le même brouillon — sous le même
 * numéro si elle n'est jamais partie, relue d'abord dans tous les cas. */
export function relaunchDraft(draft: SpotDraft, signal: AbortSignal): Promise<LaunchOutcome> {
  return identify(draft, signal);
}

/** « Vérifier à nouveau », ou retour dans l'app : relecture seule, rien n'est relancé. */
export async function recheckSearch(searchId: string, signal: AbortSignal): Promise<LaunchOutcome> {
  return launchOutcomeOf(await checkSearch(searchId, signal));
}

/** Meilleur moment pas encore essayé : image en pleine taille, cadre de
 * l'IA, puis identification (1 crédit). `onDraft` reçoit l'image recadrée,
 * affichée pendant l'attente. */
export async function identifyNextMoment(video: OpenedVideo, signal: AbortSignal, onDraft?: (draft: SpotDraft) => void): Promise<LaunchOutcome> {
  const rank = remainingMoments(video)[0];
  if (rank === undefined) return { kind: "not_found" };
  let draft: SpotDraft;
  try {
    draft = await prepareMoment(video, rank);
  } catch {
    return { kind: "prepare_failed" };
  }
  if (signal.aborted) return { kind: "cancelled" };
  onDraft?.(draft);
  return identify(draft, signal);
}

/** Vidéo : analyse sur l'appareil puis par l'IA, et identification du meilleur moment. */
export async function launchVideo(video: OpenedVideo, query: string, signal: AbortSignal, onDraft?: (draft: SpotDraft) => void): Promise<LaunchOutcome> {
  const analysis = await analyzeVideo(video, query, () => undefined, signal);
  if (analysis.kind === "cancelled" || analysis.kind === "not_found") return analysis;
  // Plafond des recherches atteint (lot 4 quater) : annoncé sur l'écran
  // Résultat, comme pour une photo ; aucune identification n'est tentée.
  if (analysis.kind === "capacity") {
    setLastSpotResult({ searchId: null, status: "failed", pieces: [], similarPieces: [], failReason: analysis.failure.reason, resumesOn: analysis.failure.resumesOn });
    return { kind: "result", searchId: null };
  }
  if (analysis.kind === "failed") return analysis.reason === "consent" ? { kind: "consent_required" } : { kind: "failed", reason: analysis.reason };
  return identifyNextMoment(video, signal, onDraft);
}

/** Zone d'une photo lancée sans zone : celle du brouillon, sinon l'ancienne
 * zone centrale. Aucun écran ne le fait plus (« Lancer » attend la zone
 * entourée), mais un lien spotto://spot/lancer?source=photo&auto=1 lancerait
 * encore la photo du brouillon sans passer par le tracé. */
export function photoCrop(draft: SpotDraft): CropRect {
  return draft.crop ?? DEFAULT_CROP;
}

/** Photo : la zone entourée sur l'écran (« Entourez la pièce », option B du
 * fondateur), puis l'identification. Les mots facultatifs partent à part,
 * pour trier les propositions ; gardés pour « Recadrer » (petit lot 2). */
export async function launchPhoto(draft: SpotDraft, signal: AbortSignal, crop: CropRect = photoCrop(draft), words = "", shopsNoteShown = false, pieceAi = false): Promise<LaunchOutcome> {
  const typed = words.trim() || null;
  // Précision par écrit (lot 7A) : les mots ne pourront partir vers les boutiques que si la note qui le dit était affichée.
  // Lot 7B : l'IA n'est demandée que si le membre a écrit la pièce, fonction allumée et accord donné (pieceAi).
  const ready = updateDraft({ crop, words: typed, wordsShopAnnounced: typed !== null && shopsNoteShown, pieceAiAsked: typed !== null && pieceAi }) ?? draft;
  return identify(ready, signal);
}
