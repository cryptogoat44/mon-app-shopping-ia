// Retours du build 4, lot 7A (29 novembre 2026) : préciser la pièce par écrit
// quand plusieurs pièces sont entourées, sans IA. Le cas du fondateur : toute
// une personne entourée, « pantalon rose » écrit, et le blouson en grand sans
// rien dire. Deux moments :
// - AVANT la recherche (« Entourez la pièce ») : le champ (build 6 : toujours
//   là sur une photo, voir plus bas). Des mots tapés ne disparaissent jamais.
// - APRÈS (écran Résultat) : ce que les mots ont donné. Une proposition qui
//   nomme la pièce passe en tête (serveur, wordsMatchedIds) ; aucune : on le dit
//   honnêtement, et, si le serveur l'annonce (WORDS_SHOP_SEARCH_ENABLED), les
//   boutiques trouvées avec les mots arrivent dessous.
// Rien pour un résultat rouvert depuis l'historique : les mots ne sont jamais
// enregistrés. Logique pure, testée. Imports relatifs : fichier testé par vitest.
import type { Piece, SpotResult } from "../api/types";
import { wordsMatchedCount } from "./price-first";
import type { IndexedPiece } from "./result-sections";

// ---- Avant la recherche : le champ des mots sur « Entourez la pièce » ----

// Retours du build 5, lot « entourer » (2 décembre 2026, option A) : plus de
// lien « Préciser la pièce ». Sur une photo, le bloc est toujours là sous
// l'image — « Plusieurs pièces dans la zone ? Précisez laquelle. », « Sans
// précision, la recherche peut se tromper de pièce. », puis le champ —, avant
// comme après le tracé : rien ne « s'ouvre », donc rien dont il faille
// « ressortir ». Écrire reste facultatif ; le clavier ne s'ouvre jamais seul.

export type PhotoWordsMode = "field" | "none";

export interface PhotoWordsState {
  /** SPOT_WORDS_FIELD : le champ toujours là (l'écran du build 4). */
  fieldAlways: boolean;
  /** SPOT_WORDS_WHEN_WIDE : le bloc « préciser la pièce » (build 6 : toujours là sur une photo). */
  whenWide: boolean;
}

/** Ce que l'écran montre sous l'image : « field » (les deux lignes et le champ) ou « none » (l'écran du lot 5). Ne
 * dépend jamais de la zone : la photo ne change pas de taille quand le doigt se lève. */
export function photoWordsMode(state: PhotoWordsState): PhotoWordsMode {
  return state.fieldAlways || state.whenWide ? "field" : "none";
}

/** La note qui dit où partent les mots (décision du fondateur, 2 décembre) : affichée au toucher du champ, et tant
 * qu'il contient des mots — donc toujours à l'écran au moment de lancer avec des mots. */
export function photoWordsNoteShown(state: { focused: boolean; query: string }): boolean {
  return state.focused || state.query.trim() !== "";
}

// ---- La taille de la photo sur « Entourez la pièce » ----

/** Hauteur fixe de l'écran « Entourez la pièce » autour de la photo (lot « fidélité aux maquettes ») :
 * barre 44 + titre 34 + écart 2 + consigne 18 + écart 12 (la photo) + écart 4 et « Utiliser toute l'image » 44
 * + écart 8 et champ 44 + écart 12 et bouton 52 + 9 de réserve = 283. S'y ajoutent, mesurées, la pastille de la
 * vidéo associée, le conseil « Zone large » sous la photo, les deux lignes au-dessus du champ, et, quand la note est
 * là, la note et la place de la demande d'accord de l'IA. */
export const PHOTO_FIXED_HEIGHT = 283;
/** Sans le champ des mots : l'écart 8 et le champ 44 ne sont pas là. */
export const WORDS_FIELD_HEIGHT = 52;
export const PHOTO_MIN_HEIGHT = 220;
export const PHOTO_MAX_HEIGHT = 480;
/** Petit écran seulement (moins de 600 pt utiles, 320 × 568) : la photo peut descendre jusqu'ici au repos. */
export const PHOTO_MIN_HEIGHT_SMALL = 120;
/** La note affichée (et la place de l'accord de l'IA) : sur tout écran, la photo rétrécit jusqu'ici plutôt que de
 * pousser « Chercher cette pièce » hors de l'écran (règle du fondateur, 2 décembre). */
export const PHOTO_MIN_HEIGHT_NOTED = 80;
export const SMALL_SCREEN_HEIGHT = 600;
/** Petit écran (320 pt de large) : la consigne sous le titre passe sur deux lignes ; cette place est comptée en plus. */
export const SMALL_SCREEN_EXTRA = 20;

/** Où amener la page de « Entourez la pièce » pour que « Spotter cette pièce » soit entièrement visible ; null : ne pas la
 * bouger. `overflow` : de combien le bas du bouton dépasse de l'écran (négatif : il est au-dessus du bas) ; `moved` : la
 * page est déjà descendue d'elle-même pour lui.
 * Recette au simulateur du 24 décembre 2026 (deux fois sur TikTok) : l'image du lecteur arrivait un instant après le tracé ;
 * le cadre encore grand, la page descendait vers le bouton, puis le cadre rétrécissait et la page restait descendue de 14 à
 * 19 points, le haut de l'image coupé. Quand tout tient de nouveau, la page descendue d'elle-même remonte en haut ; jamais
 * celle que la personne a fait défiler. */
export function pageForButton({ overflow, scrollY, moved }: { overflow: number; scrollY: number; moved: boolean }): number | null {
  if (overflow > 1) return scrollY + overflow + BUTTON_AIR;
  return moved && scrollY > 0 && overflow + scrollY <= 1 ? 0 : null;
}
/** Le vide laissé sous le bouton (points). */
const BUTTON_AIR = 8;
/** La barre du haut (« ‹ Retour », « Fermer ») : hors du défilement, comptée dans PHOTO_FIXED_HEIGHT. */
export const NAV_HEIGHT = 44;
/** La réserve du bas comptée dans PHOTO_FIXED_HEIGHT. */
export const BOTTOM_RESERVE = 9;
export const SEARCH_BUTTON_HEIGHT = 52;

/** Ce que la photo laisse sous elle : rien (écran du lot 5), les deux lignes et le champ, ou en plus la note. */
export type PhotoLevel = "none" | "field" | "noted";

/** Le niveau de la photo : « noted » tant que la note est affichée (champ touché, ou des mots dedans) ; champ quitté
 * vide, la photo reprend sa taille (correction après relecture : un toucher curieux ne la laisse pas rétrécie). Il ne
 * lit jamais la zone ni le tracé : la photo ne change pas de taille quand le doigt se lève. */
export function photoLevel(state: { fieldAlways: boolean; whenWide: boolean; noteShown: boolean }): PhotoLevel {
  if (state.fieldAlways) return "noted";
  if (!state.whenWide) return "none";
  return state.noteShown ? "noted" : "field";
}

export interface PhotoFrameInput {
  /** Hauteur de la fenêtre moins les marges de sécurité. */
  available: number;
  level: PhotoLevel;
  context: number;
  hint: number;
  /** Les deux lignes au-dessus du champ (0 sans elles). */
  lines: number;
  /** La note (comptée au niveau « noted » seulement). */
  note: number;
  /** La place de la demande d'accord de l'IA, quand elle peut apparaître (niveau « noted » seulement). */
  consent: number;
}

/** Ce qui est sous la photo jusqu'au bas du bouton (plus la barre du haut et la réserve du bas, voir PHOTO_FIXED_HEIGHT). */
function belowPhoto(input: PhotoFrameInput): number {
  if (input.level === "none") return PHOTO_FIXED_HEIGHT - WORDS_FIELD_HEIGHT;
  return PHOTO_FIXED_HEIGHT + input.lines + (input.level === "noted" ? input.note + input.consent : 0);
}

/** La hauteur de la photo : la plus grande possible (480 au plus) qui laisse « Chercher cette pièce » visible sans
 * défiler. Au-delà des planchers (très grand texte), l'écran descend jusqu'au bouton (lancer.tsx). */
export function photoFrameHeight(input: PhotoFrameInput): number {
  const small = input.available < SMALL_SCREEN_HEIGHT;
  const floor = input.level === "noted" ? PHOTO_MIN_HEIGHT_NOTED : small ? PHOTO_MIN_HEIGHT_SMALL : PHOTO_MIN_HEIGHT;
  return Math.min(Math.max(input.available - belowPhoto(input) - (small ? SMALL_SCREEN_EXTRA : 0) - input.context - input.hint, floor), PHOTO_MAX_HEIGHT);
}

/** Version 8 (retour du fondateur sur la version 7 : « pour entourer la pièce, ce n'est pas assez grand ») : le titre est
 * dans la barre du haut, ce qui rend à la photo le titre 34, son écart 2 et 4 de l'écart au-dessus d'elle. */
const TITLE_IN_BAR_GAIN = 40;
/** Au plus : toute la hauteur d'un grand iPhone. */
export const PHOTO_MAX_HEIGHT_LARGE = 720;

/** La hauteur de la photo, version 8. `circling` (rien d'entouré encore, ou l'image agrandie d'un toucher) : seulement
 * la consigne, l'image, ses deux liens et « Spotter cette pièce », toujours visible ; la vidéo associée, la question, le
 * champ des mots et les recherches restantes (`waiting` : ceux déjà comptés dans `context`) arrivent quand la pièce est
 * entourée, avant tout lancement, et l'image leur fait place d'un seul mouvement, comme dans le lecteur. */
export function largePhotoHeight(input: PhotoFrameInput & { circling: boolean; waiting: number }): number {
  const small = input.available < SMALL_SCREEN_HEIGHT;
  const extra = small ? SMALL_SCREEN_EXTRA : 0;
  if (input.circling) {
    const below = PHOTO_FIXED_HEIGHT - WORDS_FIELD_HEIGHT - TITLE_IN_BAR_GAIN;
    return Math.min(Math.max(input.available - below - extra - (input.context - input.waiting), PHOTO_MIN_HEIGHT), PHOTO_MAX_HEIGHT_LARGE);
  }
  const floor = input.level === "noted" ? PHOTO_MIN_HEIGHT_NOTED : small ? PHOTO_MIN_HEIGHT_SMALL : PHOTO_MIN_HEIGHT;
  return Math.min(Math.max(input.available - belowPhoto(input) + TITLE_IN_BAR_GAIN - extra - input.context - input.hint, floor), PHOTO_MAX_HEIGHT_LARGE);
}

/** RÈGLE DURE du fondateur (2 décembre : « je ne veux pas que ça gâche la possibilité de voir le bouton pour
 * spotter ») : « Chercher cette pièce » est-il ENTIÈREMENT visible ? `photo` : la hauteur affichée ; `keyboard` : la
 * part de la fenêtre utile cachée par le clavier (0 fermé) ; `after` : ce qui suit le bouton dans la page (conseil,
 * marge du bas) ; `scrolledToEnd` : la page est descendue jusqu'en bas (à l'ouverture du clavier, quand la page
 * grandit clavier ouvert, ou en secours après un changement de taille). */
export function searchButtonVisible(input: PhotoFrameInput & { photo: number; keyboard: number; after: number; scrolledToEnd: boolean }): boolean {
  const small = input.available < SMALL_SCREEN_HEIGHT;
  const viewport = input.available - NAV_HEIGHT - input.keyboard;
  const buttonBottom = input.photo + belowPhoto(input) - NAV_HEIGHT - BOTTOM_RESERVE + (small ? SMALL_SCREEN_EXTRA : 0) + input.context + input.hint;
  const offset = input.scrolledToEnd ? Math.max(0, buttonBottom + input.after - viewport) : 0;
  return buttonBottom - SEARCH_BUTTON_HEIGHT >= offset && buttonBottom <= offset + viewport;
}

// ---- Après la recherche : ce que les mots ont donné ----

/** - « matched » : des propositions nomment la pièce, en tête (« Triées selon vos mots » le dit déjà) ;
 * - « unmatched » : aucune ne la nomme ; la ligne honnête seule ;
 * - « unmatched-pending » : la recherche des boutiques avec les mots est en cours (place réservée) ;
 * - « unmatched-found » : des boutiques trouvées avec les mots, en tête ;
 * - « unmatched-empty » : rien trouvé non plus dans les boutiques ;
 * - « ignored » (build 11, décision du fondateur du 15 décembre 2026 : « talons » n'avait rien changé, sans un
 *   mot) : aucune pièce reconnue, rien de remonté, pas de zone resserrée par l'IA (serveur, wordsIgnored) — une
 *   ligne courte dit que les mots n'ont rien changé et quoi faire, au lieu du silence. */
export type WordsOutcome = "matched" | "unmatched" | "unmatched-pending" | "unmatched-found" | "unmatched-empty" | "ignored";

/** Ce que l'écran Résultat dit des mots. null : rien à dire — résultat rouvert
 * (`fromLaunch` faux), sans mots, en échec ou « rien trouvé » (« Que
 * cherchez-vous ? » y est déjà proposé), mots sans pièce, ancien serveur.
 * `wordsShop` : les mots sont partis avec la demande des boutiques
 * (lib/spot-draft.ts, shopWordsAllowed sur le brouillon du lancement : la
 * note qui l'annonce était affichée) ; sans lui, aucune place réservée
 * pendant l'attente des boutiques (elles viendront de la requête de l'IA).
 * Même avec lui, le serveur peut ne pas s'en servir (interrupteur éteint
 * depuis, IA sans requête…) : les boutiques arrivent alors sans `fromWords`,
 * et la place réservée laisse la ligne honnête seule. Build 11 : « ignored »
 * quand le serveur dit que les mots n'ont rien changé (wordsIgnored). */
export function wordsOutcome(result: SpotResult | null, words: string | null | undefined, fromLaunch: boolean, wordsShop = false): WordsOutcome | null {
  if (!fromLaunch || !result || result.status !== "success") return null;
  if (!words?.trim()) return null;
  if (wordsMatchedCount(result) > 0) return "matched";
  // Build 11 : jamais avec « Triées selon vos mots » ni « L'IA a repéré … » (les mots ont alors servi), même d'un serveur qui se tromperait.
  if (result.wordsIgnored === true && result.wordsUnmatched !== true) return result.sortedByWords || result.pieceFoundByAi ? null : "ignored";
  if (result.wordsUnmatched !== true) return null;
  const complement = result.complement;
  if (complement?.fromWords) return complement.words.length > 0 ? "unmatched-found" : "unmatched-empty";
  if (complement?.pending && wordsShop) return "unmatched-pending";
  return "unmatched";
}

/** Les propositions trouvées avec les mots (origine « words »), avec leur
 * indice dans toutes les propositions de l'écran (allPieces : recherche
 * visuelle, puis boutiques, puis « vos mots ») — seulement quand elles
 * viennent de la recherche des boutiques avec les mots (fromWords). */
export function wordsShopPieces(result: Pick<SpotResult, "pieces" | "complement">): IndexedPiece[] {
  const complement = result.complement;
  if (!complement?.fromWords) return [];
  const offset = result.pieces.length + complement.shopping.length;
  return complement.words.map((piece: Piece, position) => ({ piece, index: offset + position }));
}

/** La section « Résultats pour vos mots » du bas répéterait le bloc du haut :
 * l'écran ne la montre pas quand les boutiques viennent des mots. */
export function bottomWordsSectionHidden(result: Pick<SpotResult, "complement"> | null): boolean {
  return result?.complement?.fromWords === true;
}

/** Lot 7B : « L'IA a repéré « … » dans votre zone » — seulement au lancement
 * (jamais pour un résultat rouvert), avec les mots du lancement, quand le
 * serveur a resserré la recherche sur la pièce écrite. */
export function pieceFoundByAiShown(result: Pick<SpotResult, "status" | "pieceFoundByAi"> | null, words: string | null | undefined, fromLaunch: boolean): boolean {
  return fromLaunch && result?.status === "success" && result.pieceFoundByAi === true && (words?.trim() ?? "") !== "";
}

/** Propositions trouvées avec les mots montrées d'emblée en haut (deux rangées), le reste derrière « Voir plus ». */
export const WORDS_SHOP_SHOWN_FIRST = 4;
