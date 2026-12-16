// Précision par écrit avec l'IA (retours du build 4, lot 7B, 1er décembre
// 2026). Le fondateur a entouré toute une personne et écrit « pantalon
// rose » : la recherche visuelle a porté sur le blouson. Ici, quand le membre
// a écrit quelle pièce il veut, l'IA d'Anthropic reçoit la ZONE ENTOURÉE
// (recadrée, réduite à 512 px) et ses mots, rend le cadre de cette pièce, et
// la recherche visuelle porte sur cette zone resserrée — toujours UN crédit.
//
// Garde-fous (fiche du lot 7B), dans cet ordre, chacun suffit à s'arrêter :
// 1. les deux interrupteurs (NAMED_PIECE_AI_ENABLED et ANTHROPIC_PHOTO_ENABLED,
//    lib/aiSwitches.ts) et la clé ;
// 2. la demande explicite de l'app (champ « pieceAi », NAMED_PIECE_AI) : un
//    build 4, « Entourer une autre pièce », un lien analysé ne l'envoient jamais ;
// 3. des mots qui nomment une pièce (« rose » seul, une marque seule, rien : non) ;
//    build 11 (décision du fondateur du 15 décembre 2026, « talons ») : ou un
//    mot que le vocabulaire ne connaît pas (lib/wordSort.ts, unknownWords) —
//    l'IA comprend la langue courante, le dictionnaire jamais complet. Restent
//    sautés : rien, des petits mots, ou des mots qui ne font que préciser
//    (couleur, matière, motif, taille, pour qui, coupe) ; une marque faite de
//    mots de pièce (« Jean Paul Gaultier ») aussi ; une autre marque seule,
//    inconnue, part à l'IA (l'accord, le plafond et le délai ci-dessous
//    tiennent ; la consigne ne rend un cadre que pour une pièce clairement
//    reconnue, confiance 0,7 au moins, sinon la zone du membre reste). Les
//    mots ne partent toujours jamais vers Google Lens (décision du fondateur
//    d'octobre, mesurée : ils baissaient ou vidaient les résultats).
// 4. l'accord du membre sur le NOUVEAU texte (NAMED_PIECE_CONSENT_VERSIONS ;
//    les accords pour l'analyse des vidéos ne valent pas ici) ;
// 5. le plafond à part « named_piece » (10 par membre, 300 en tout, par jour) ;
// 6. l'appel, 8 secondes au plus pour TOUT ce qui précède la recherche.
// Tout échec, refus, plafond, réponse peu sûre (confiance < 0,7) ou délai :
// la zone du membre, telle quelle, tout de suite, sans message d'erreur.
// Toute image est traitée comme une photo personnelle (pas de jeton d'origine).
//
// Rien n'est gardé : ni l'image, ni les mots, ni le cadre — ni en base, ni
// dans les journaux (une issue et un nombre seulement). Le cadre rendu reste
// dans la zone du membre et ne contient pas le visage (excludeFace).
import { NAMED_PIECE_AI, type CropRect } from "@monapp/shared-types";
import { requestedPiece, unknownWords } from "./wordSort.js";
import { askVideoMoments, VIDEO_AI_SETTINGS, type FrameForAi, type VideoMomentsResult } from "../services/videoMoments.js";

/** Pourquoi la zone du membre est gardée (journal : un code, jamais un contenu). */
export type NamedPieceSkip = "off" | "not_requested" | "no_piece_word" | "no_consent" | "quota" | "failed" | "timeout" | "not_found";

export type NamedPieceOutcome = { crop: CropRect; byAi: true } | { crop: CropRect | null; byAi: false; skip: NamedPieceSkip };

export interface NamedPieceDeps {
  /** Les deux interrupteurs et la clé (namedPieceAiEnabled). */
  enabled: () => boolean;
  /** L'accord du membre sur le nouveau texte. */
  hasConsent: () => Promise<boolean>;
  /** Réserve une place dans le plafond « named_piece » ; false : plafond atteint. */
  reserve: () => Promise<boolean>;
  /** La zone entourée, recadrée et réduite (image envoyée à l'IA). */
  zoneImage: (zone: CropRect | null) => Promise<FrameForAi>;
  /** L'appel à l'IA (une image, les mots) ; `signal` coupe l'attente. */
  ask: (frame: FrameForAi, words: string, timeoutMs: number) => Promise<VideoMomentsResult>;
}

export interface NamedPieceInput {
  zone: CropRect | null;
  words: string | null | undefined;
  /** Le champ « pieceAi » du formulaire valait exactement NAMED_PIECE_AI.value. */
  requested: boolean;
}

/** Plus petite part d'un côté de l'image entière acceptée par la recherche (schéma du lancement). */
const MIN_SIDE = 0.05;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Le cadre de l'IA (proportions de la ZONE envoyée) → proportions de
 * l'image entière, toujours dans la zone du membre. null si un côté
 * deviendrait trop petit pour la recherche (on garde alors la zone). */
export function composeCrop(zone: CropRect | null, box: CropRect): CropRect | null {
  const base = zone ?? { x: 0, y: 0, width: 1, height: 1 };
  const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
  const left = clamp(box.x);
  const top = clamp(box.y);
  const right = clamp(box.x + box.width);
  const bottom = clamp(box.y + box.height);
  const crop = {
    x: round4(base.x + left * base.width),
    y: round4(base.y + top * base.height),
    width: round4((right - left) * base.width),
    height: round4((bottom - top) * base.height),
  };
  if (crop.width < MIN_SIDE || crop.height < MIN_SIDE) return null;
  // Arrondis : jamais au-delà de la zone du membre.
  crop.width = Math.min(crop.width, round4(base.x + base.width - crop.x));
  crop.height = Math.min(crop.height, round4(base.y + base.height - crop.y));
  return crop;
}

class Timeout extends Error {}

/** La zone sur laquelle part la recherche visuelle : resserrée par l'IA sur
 * la pièce nommée, ou celle du membre (voir l'en-tête). Ne lève jamais. */
export async function zoneForNamedPiece(input: NamedPieceInput, deps: NamedPieceDeps, timeoutMs: number = NAMED_PIECE_AI.timeoutMs): Promise<NamedPieceOutcome> {
  const keep = (skip: NamedPieceSkip): NamedPieceOutcome => ({ crop: input.zone, byAi: false, skip });
  if (!deps.enabled()) return keep("off");
  if (!input.requested) return keep("not_requested");
  const words = input.words?.trim() ?? "";
  // Build 11 : un mot inconnu suffit aussi (« no_piece_word » : rien, ou seulement des précisions connues).
  if (words === "" || (requestedPiece(words) === null && unknownWords(words).length === 0)) return keep("no_piece_word");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), timeoutMs);
  });
  const started = Date.now();
  const steps = async (): Promise<NamedPieceOutcome> => {
    if (!(await deps.hasConsent())) return keep("no_consent");
    if (!(await deps.reserve())) return keep("quota");
    const frame = await deps.zoneImage(input.zone);
    const left = Math.max(1, timeoutMs - (Date.now() - started));
    const answer = await deps.ask(frame, words, left);
    frame.data.fill(0);
    const moment = answer.moments[0];
    if (!moment) return keep("not_found");
    const crop = composeCrop(input.zone, moment.box);
    return crop ? { crop, byAi: true } : keep("not_found");
  };
  try {
    return await Promise.race([steps(), deadline]);
  } catch (error) {
    return keep(error instanceof Timeout ? "timeout" : "failed");
  } finally {
    clearTimeout(timer);
  }
}

/** L'appel réel : la consigne « une image », le modèle et les réglages de l'analyse des vidéos. */
export function askNamedPiece(apiKey: string) {
  return (frame: FrameForAi, words: string, timeoutMs: number): Promise<VideoMomentsResult> =>
    askVideoMoments([frame], words, { ...VIDEO_AI_SETTINGS, singleImage: true, apiKey, timeoutMs });
}
