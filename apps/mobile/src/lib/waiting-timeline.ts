// L'attente d'une recherche (build 7, retours du build 6) : la page de résultats paraît tout de suite, en
// squelette (components/results-skeleton.tsx), puis se remplit. Ici, la logique sans écran : les durées, le
// moment d'ouvrir les résultats, la vignette « Votre pièce » de l'attente, la grande image à précharger et le
// calque d'entrée des résultats, qui se retire toujours. Logique pure, testée (tests/attente-resultats.test.ts).
// Imports relatifs : fichier testé par vitest.
import type { CropRect } from "@monapp/shared-types";
import type { SpotResult } from "../api/types";
import { allPieces } from "./result-sections";
import { NO_CHOICE, startIndexOf } from "./price-first";
import type { ImageSize } from "./spot-draft";
import type { SeenSource, YourPieceImage } from "./your-piece";
import type { UploadStep } from "./upload-steps";
// Les durées viennent de la grammaire commune du mouvement (theme/motion.ts, 16 décembre 2026) : mêmes valeurs qu'avant,
// sauf le fondu de « Réduire les animations », le même partout (180 ms au lieu de 150).
import { breath, duration, REDUCED_FADE_MS as COMMON_REDUCED_FADE_MS } from "../theme/motion";

/** Le squelette reste au moins ce temps depuis le toucher : une réponse rapide ne fait jamais clignoter la page. */
export const SKELETON_MIN_MS = 500;
/** Préchargement de la grande image avant d'ouvrir les résultats : jamais plus long que cela. */
export const HERO_PREFETCH_MS = 500;
/** La respiration des places d'images ne commence qu'après ce temps (une réponse rapide ne montre aucun mouvement). */
export const BREATH_DELAY_MS = breath.delay;
/** Une demi-respiration (de 1 à BREATH_LOW, ou retour) : 2,4 s par souffle. */
export const BREATH_HALF_MS = breath.half;
/** Opacité la plus basse de la respiration. */
export const BREATH_LOW = breath.low;
/** Le squelette paraît en fondu, sur l'écran où l'on a touché « Chercher cette pièce ». */
export const FADE_IN_MS = duration.quick;
/** Le calque d'entrée des résultats commence à s'effacer une image plus tard… */
export const OVERLAY_START_MS = 120;
/** … et s'efface en ce temps. */
export const OVERLAY_FADE_MS = duration.standard;
/** La vignette « Votre pièce » remplace sa place en fondu, dès que la zone est connue (vidéo). */
export const THUMB_FADE_MS = duration.standard;
/** La ligne de durée devient la phrase « C'est plus long que d'habitude… » en fondu. */
export const NOTE_FADE_MS = 300;
/** Build 8 (1 bis) : la ligne des étapes de l'envoi (« Envoi de la photo… », « Photo envoyée ✓ · … ») change en fondu. */
export const UPLOAD_FADE_MS = duration.quick;
/** « Réduire les animations » : aucun mouvement ; les fondus restent, tous de ce temps (le fondu commun). */
export const REDUCED_FADE_MS = COMMON_REDUCED_FADE_MS;
/** Délai de garde : passé ce temps, le calque d'entrée est retiré quoi qu'il arrive (fondu jamais terminé, animation
 * coupée, écran mis en arrière-plan). Toujours plus long que le fondu prévu. */
export const OVERLAY_GUARD_MS = 1200;

/** Version 6, l'arrivée avec la paire : l'image vue ne bouge pas, les mots de l'attente s'effacent en ce temps… */
export const WORDS_FADE_MS = 90;
/** … et la pièce paraît une fois les mots partis (depuis l'ouverture des résultats). */
export const ARRIVAL_WORDS_MS = OVERLAY_START_MS + WORDS_FADE_MS;
/** Elle se pose : de 1,06 à 1. */
export const ARRIVAL_SCALE = 1.06;
/** Sa photo a plus d'une seconde de retard : un simple fondu, sans mouvement ni vibration. */
export const ARRIVAL_LATE_MS = 1000;

/** Paramètre de l'adresse des résultats quand ils s'ouvrent depuis l'attente (entrée sans animation, calque). */
export const WAITING_ENTRY = "attente";

/** Temps à attendre encore avant d'ouvrir les résultats, depuis le toucher. */
export function holdBeforeOpen(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return SKELETON_MIN_MS;
  return Math.max(0, SKELETON_MIN_MS - elapsedMs);
}

/** Durée d'un fondu : la sienne, ou la durée courte sous « Réduire les animations » (jamais supprimé). */
export function fadeMs(normalMs: number, reduceMotion: boolean): number {
  return reduceMotion ? REDUCED_FADE_MS : normalMs;
}

/** La respiration : jamais sous « Réduire les animations ». */
export function breathingAllowed(reduceMotion: boolean): boolean {
  return !reduceMotion;
}

/** Ce que l'attente sait de l'image cherchée (lib/use-spot-launch.ts, WaitingImage) : la source, puis la taille et
 * la zone quand elles sont connues. */
export interface WaitingImageLike {
  source: unknown;
  size?: ImageSize | null;
  crop?: CropRect | null;
}

/** « Votre pièce » pendant l'attente : la vignette nette de la zone cherchée quand elle est connue (même règle que
 * l'écran Résultat, lib/your-piece.ts) ; « pending » tant qu'elle ne l'est pas (vidéo avant que l'IA ait trouvé la
 * zone : seul l'aperçu est connu, sans taille) — une place qui respire. Jamais l'image agrandie. */
export function waitingThumbnail(image: WaitingImageLike | null): YourPieceImage | "pending" {
  if (!image || image.size === undefined) return "pending";
  const source = image.source as { uri?: unknown } | null;
  const uri = source && typeof source === "object" && typeof source.uri === "string" ? source.uri : null;
  if (!uri) return "pending";
  const size = image.size && image.size.width > 0 && image.size.height > 0 ? image.size : null;
  const crop = image.crop ?? null;
  if (crop && !size) return "pending";
  return { uri, size, crop };
}

/** La grande image que l'écran Résultat montrera d'abord (même choix que lui sans geste : startIndexOf), à précharger. */
export function heroPrefetchUri(result: SpotResult | null, country: string | undefined): string | null {
  if (!result || result.status !== "success") return null;
  const pieces = allPieces(result);
  if (pieces.length === 0) return null;
  const index = startIndexOf(NO_CHOICE, result, { country, matchId: null });
  const piece = pieces[index] ?? pieces[0];
  const uri = piece?.imageHdUrl ?? piece?.imageUrl ?? null;
  return uri && /^https?:\/\//.test(uri) ? uri : null;
}

/** Le calque d'entrée des résultats (le squelette par-dessus la page, qui s'efface) : seulement à l'arrivée depuis
 * l'attente, et retiré dès que son fondu est fini OU que le délai de garde est passé. Il ne dépend jamais de ce que
 * la page montre (succès, rien trouvé, échec, plafond, chargement) : il ne peut pas rester coincé. */
export function entryOverlayShown(state: { fromWaiting: boolean; fadeEnded: boolean; guardPassed: boolean }): boolean {
  return state.fromWaiting && !state.fadeEnded && !state.guardPassed;
}

/** Ce que l'attente montrait au moment d'ouvrir les résultats : l'écran Résultat le reprend tel quel dans son calque
 * d'entrée, pour un fondu enchaîné sans saut. En mémoire seulement. */
export interface WaitingLook {
  sentence: string;
  query: string;
  note: string;
  thumbnail: YourPieceImage | "pending";
  /** Version 6 : d'où vient l'image vue (« Vidéo, à 0:08 »). */
  source?: SeenSource;
  /** Build 8 (1 bis) : l'étape de l'envoi de la photo montrée sous la ligne de durée (absente : aucune). */
  upload?: UploadStep;
  /** Croquis 45 : « Continuer à naviguer » était à l'écran (le calque le garde, inerte, le temps de son fondu). */
  leave?: boolean;
}
let lastLook: WaitingLook | null = null;

/** L'attente note ce qu'elle montre, seulement quand elle est l'écran de devant (`front`) : cachée sous les résultats
 * (spot/lancer.tsx reste monté), elle n'écrase jamais l'aspect qu'une autre attente vient de noter. */
export function rememberWaitingLook(look: WaitingLook, front: boolean): void {
  if (front) lastLook = look;
}

/** Le calque d'entrée des résultats le lit à son ouverture, et le consomme : jamais lu deux fois, ni après coup
 * (retour ou avance du navigateur sur une adresse `?entree=attente`). */
export function takeWaitingLook(): WaitingLook | null {
  const look = lastLook;
  lastLook = null;
  return look;
}

/** Après l'entrée sans animation depuis l'attente, l'écran Résultat reprend l'animation normale dès que son calque
 * d'entrée s'est retiré : « Fermer » et le geste de retour glissent comme partout ailleurs. Seule l'entrée change. */
export function restoreResultAnimation(state: { entree: string | undefined; overlayShown: boolean }): boolean {
  return state.entree === WAITING_ENTRY && !state.overlayShown;
}
