// Retours du build 4, lot 7A (29 novembre 2026) : préciser la pièce par écrit
// quand plusieurs pièces sont entourées, sans IA. Le cas du fondateur : toute
// une personne entourée, « pantalon rose » écrit, et le blouson en grand sans
// rien dire. Deux moments :
// - AVANT la recherche (« Entourez la pièce ») : le champ n'apparaît que
//   quand il sert (zone large, silhouette comprise) ; sinon un petit lien
//   « Préciser la pièce » l'ouvre. Des mots tapés ne disparaissent jamais.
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

export type PhotoWordsMode = "field" | "link" | "none";

export interface PhotoWordsState {
  /** SPOT_WORDS_FIELD : le champ toujours là (l'écran du build 4). */
  fieldAlways: boolean;
  /** SPOT_WORDS_WHEN_WIDE : le champ quand il sert. */
  whenWide: boolean;
  /** Une zone tracée par le membre (ni « Utiliser toute l'image », ni le cadre de l'IA). */
  traced: boolean;
  /** zoneLooksWide sur cette zone (silhouette comprise). */
  wide: boolean;
  /** Des mots sont déjà dans le champ. */
  typed: boolean;
  /** Le champ a déjà été ouvert : lien « Préciser la pièce » touché, ou des mots tapés (même effacés depuis). */
  opened: boolean;
}

/** Ce que l'écran montre sous l'image :
 * - « field » : le champ (avec la question « Plusieurs pièces… » si la zone est large) ;
 * - « link » : le seul lien « Préciser la pièce » (zone tracée, pas large) ;
 * - « none » : rien (rien de tracé, toute l'image, cadre de l'IA).
 * Des mots tapés gardent toujours le champ : ils ne disparaissent jamais, et
 * le champ ne disparaît pas non plus quand on les efface. */
export function photoWordsMode(state: PhotoWordsState): PhotoWordsMode {
  if (state.fieldAlways) return "field";
  if (!state.whenWide) return "none";
  // Des mots tapés, ou le champ déjà ouvert (lien touché, mots tapés puis effacés) : le champ reste, même sur toute l'image.
  if (state.typed || state.opened) return "field";
  if (!state.traced) return "none";
  return state.wide ? "field" : "link";
}

// ---- La taille de la photo sur « Entourez la pièce » (correction du tour 1) ----

/** Hauteur fixe de l'écran « Entourez la pièce » autour de la photo (lot « fidélité aux maquettes ») :
 * barre 44 + titre 34 + écart 2 + consigne 18 + écart 12 (la photo) + écart 4 et « Utiliser toute l'image » 44
 * + écart 8 et champ 44 + écart 12 et bouton 52 + 9 de réserve = 283. S'y ajoutent, mesurées, la pastille de la
 * vidéo associée, le conseil « Zone large » sous la photo, et, avec le champ, sa note et la question. */
export const PHOTO_FIXED_HEIGHT = 283;
/** Sans le champ des mots : l'écart 8 et le champ 44 ne sont pas là. */
export const WORDS_FIELD_HEIGHT = 52;
/** Le lien « Préciser la pièce » (cible de 44 pt) : sa place est TOUJOURS réservée (lot 7A, avant tout tracé
 * comme après un tracé ordinaire) : l'image que le membre vient d'entourer ne change jamais de taille au lever du doigt. */
export const NAME_LINK_HEIGHT = 44;
export const PHOTO_MIN_HEIGHT = 220;
export const PHOTO_MAX_HEIGHT = 480;
/** Petit écran seulement (moins de 600 pt utiles, 320 × 568) : avec la question, le champ et la note, la photo peut
 * descendre jusqu'ici pour que « Chercher cette pièce » reste visible ; ailleurs, jamais sous 220. */
export const PHOTO_MIN_HEIGHT_SMALL = 120;
export const SMALL_SCREEN_HEIGHT = 600;
/** Petit écran (320 pt de large) : la consigne sous le titre passe sur deux lignes ; cette place est comptée en plus. */
export const SMALL_SCREEN_EXTRA = 20;

/** Ce que la photo laisse sous elle : rien (écran du lot 5), la place du lien, ou le champ avec sa note et la question. */
export type PhotoLevel = "none" | "link" | "field";

/** Le niveau de la photo : « field » dès que le champ a été montré une fois sur cet écran (il ne repasse jamais à
 * « link » : un seul changement de taille, jamais un second quand le membre tape ou retouche la zone). */
export function photoLevel(state: { fieldAlways: boolean; whenWide: boolean; fieldShownOnce: boolean; mode: PhotoWordsMode }): PhotoLevel {
  if (state.fieldAlways) return "field";
  if (!state.whenWide) return "none";
  return state.fieldShownOnce || state.mode === "field" ? "field" : "link";
}

/** La hauteur de la photo : la plus grande possible (480 au plus) qui laisse « Chercher cette pièce » visible sans
 * défiler. Au niveau « field », la place de la question est comptée même quand elle n'est pas affichée (champ ouvert
 * par le lien) : si une zone large la fait apparaître ensuite, rien ne bouge. `available` : hauteur de la fenêtre
 * moins les marges de sécurité. */
export function photoFrameHeight(input: { available: number; level: PhotoLevel; context: number; hint: number; note: number; question: number }): number {
  const below =
    input.level === "field" ? PHOTO_FIXED_HEIGHT + input.note + input.question : PHOTO_FIXED_HEIGHT - WORDS_FIELD_HEIGHT + (input.level === "link" ? NAME_LINK_HEIGHT : 0);
  const small = input.available < SMALL_SCREEN_HEIGHT;
  const floor = input.level === "field" && small ? PHOTO_MIN_HEIGHT_SMALL : PHOTO_MIN_HEIGHT;
  return Math.min(Math.max(input.available - below - (small ? SMALL_SCREEN_EXTRA : 0) - input.context - input.hint, floor), PHOTO_MAX_HEIGHT);
}

// ---- Après la recherche : ce que les mots ont donné ----

/** - « matched » : des propositions nomment la pièce, en tête (« Triées selon vos mots » le dit déjà) ;
 * - « unmatched » : aucune ne la nomme ; la ligne honnête seule ;
 * - « unmatched-pending » : la recherche des boutiques avec les mots est en cours (place réservée) ;
 * - « unmatched-found » : des boutiques trouvées avec les mots, en tête ;
 * - « unmatched-empty » : rien trouvé non plus dans les boutiques. */
export type WordsOutcome = "matched" | "unmatched" | "unmatched-pending" | "unmatched-found" | "unmatched-empty";

/** Ce que l'écran Résultat dit des mots. null : rien à dire — résultat rouvert
 * (`fromLaunch` faux), sans mots, en échec ou « rien trouvé » (« Que
 * cherchez-vous ? » y est déjà proposé), mots sans pièce, ancien serveur.
 * `wordsShop` : les mots sont partis avec la demande des boutiques
 * (lib/spot-draft.ts, shopWordsAllowed sur le brouillon du lancement : la
 * note qui l'annonce était affichée) ; sans lui, aucune place réservée
 * pendant l'attente des boutiques (elles viendront de la requête de l'IA).
 * Même avec lui, le serveur peut ne pas s'en servir (interrupteur éteint
 * depuis, IA sans requête…) : les boutiques arrivent alors sans `fromWords`,
 * et la place réservée laisse la ligne honnête seule. */
export function wordsOutcome(result: SpotResult | null, words: string | null | undefined, fromLaunch: boolean, wordsShop = false): WordsOutcome | null {
  if (!fromLaunch || !result || result.status !== "success") return null;
  if (!words?.trim()) return null;
  if (wordsMatchedCount(result) > 0) return "matched";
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
