// Parcours unique du Spotter (lot 4 ter) : une photo (ou l'image d'une vidéo),
// la zone entourée, « Spotter cette pièce » — puis tout s'enchaîne sans autre
// geste : identification sur la zone entourée au doigt (ou l'image entière,
// lot entourer la pièce). Les mots ne partent jamais avec l'image vers Google
// Lens (petit lot, 2026-10-25) ; ils trient seulement les propositions (petit
// lot 2, 2026-10-27), ou servent à la précision par écrit (lots 7A et 7B).
// Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique
// d'une vidéo par l'IA est retirée — « entourer va beaucoup plus vite ». Une
// vidéo passe toujours par le choix du moment (spot/video.tsx), puis par
// « Entourez la pièce », comme une photo : plus d'accord « analyse_video_ia »
// à demander, plus d'images envoyées pour trouver le moment.
import type { CropRect } from "@monapp/shared-types";
import { DEFAULT_CROP } from "./crop-geometry";
import { updateDraft, type PieceAi, type SpotDraft } from "./spot-draft";
import { checkSearch, identifyDraft, type IdentifyOutcome } from "./spot-identify";
import type { UnsettledState } from "./spot-recovery";

export type LaunchOutcome =
  /** Identification terminée (réussie ou non) : l'écran Résultat prend le relais. */
  | { kind: "result"; searchId: string | null }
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
export async function launchPhoto(draft: SpotDraft, signal: AbortSignal, crop: CropRect = photoCrop(draft), words = "", shopsNoteShown = false, pieceAi: PieceAi = false): Promise<LaunchOutcome> {
  const typed = words.trim() || null;
  // Précision par écrit (lot 7A) : les mots ne pourront partir vers les boutiques que si la note qui le dit était affichée.
  // Lot 7B : l'IA n'est demandée que si le membre a écrit la pièce, fonction allumée et accord donné (pieceAi).
  const ready = updateDraft({ crop, words: typed, wordsShopAnnounced: typed !== null && shopsNoteShown, pieceAiAsked: typed === null ? false : pieceAi }) ?? draft;
  return identify(ready, signal);
}
