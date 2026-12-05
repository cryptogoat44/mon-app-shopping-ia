// Le lecteur de Spotto (build 7, voie B, lot « lecteur ») : la logique pure de l'écran « regarder et entourer »
// (components/native-spot.tsx). Rien ici ne touche au lecteur, à l'écran ni au réseau : des états, des délais, des
// hauteurs et le contrôle de l'image prise. Imports relatifs : fichier testé par vitest.
//
// Le modèle (étude lecteur-natif § 3.2, fiche du lot 2) :
// - ouverture : le cadre est déjà dessiné ; une ligne fine et « Préparation de la vidéo… » à 1 s, « Encore un instant… »
//   à 3 s ; 12 s sans lecture possible, ou une erreur du lecteur : l'appelant replie (onFailure), sans message ;
// - en pause : la vidéo est entourable en place ; un toucher la relance ;
// - en lecture : un toucher la met en pause ;
// - entourée : la zone choisie, la vidéo rétrécit, la question dessous ;
// - toute lecture, tout saut efface la zone.
// L'élément montré est un INDEX (`itemIndex`) : le lot « photos » y ajoutera le changement d'élément sans tout refaire.
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia, type LocalMediaItem, type MediaFailure } from "./spot-media";
import type { PieceZone } from "./piece-trace";
import { CONTROLS_HEIGHT, playerLayout, videoAspect } from "./player-state";
import { SMALL_SCREEN_EXTRA, SMALL_SCREEN_HEIGHT } from "./words-outcome";

// ---- Ce qui est montré ----

/** Où s'ouvrir : l'élément de la publication (0 par défaut) et l'instant exact (0 par défaut). */
export interface ViewerStartAt {
  itemIndex?: number;
  seconds?: number;
}

/** L'élément à montrer. Ce lot ne sait montrer qu'UNE vidéo seule : une photo, ou une publication de plusieurs
 * éléments, est refusée (« unreadable ») — l'appelant replie sur le lecteur officiel ; le lot « photos » le remplacera. */
export function pickItem(
  media: Pick<LocalMedia, "items">,
  startAt: ViewerStartAt | undefined
): { ok: true; index: number; item: Extract<LocalMediaItem, { kind: "video" }> } | { ok: false; reason: MediaFailure } {
  const index = startAt?.itemIndex ?? 0;
  if (media.items.length !== 1 || index !== 0) return { ok: false, reason: "unreadable" };
  const item = media.items[0];
  if (!item || item.kind !== "video" || !item.uri) return { ok: false, reason: "unreadable" };
  return { ok: true, index, item };
}

/** L'instant d'ouverture, borné à [0, durée − 0,1] (jamais la toute fin, où le lecteur s'arrête) ; durée inconnue : tel quel (≥ 0). */
export function startSeconds(seconds: number | undefined, duration: number | null): number {
  const wanted = typeof seconds === "number" && Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (duration === null || !Number.isFinite(duration) || duration <= 0) return wanted;
  return Math.round(Math.min(wanted, Math.max(0, duration - 0.1)) * 1000) / 1000;
}

// ---- Les états de l'écran ----

export type ViewerPhase = "opening" | "paused" | "playing" | "circled" | "failed";

export interface ViewerState {
  phase: ViewerPhase;
  /** La zone choisie : seulement à l'état « entourée ». */
  zone: PieceZone | null;
}

export type ViewerEvent =
  | { type: "ready" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "seek" }
  | { type: "zone"; zone: PieceZone }
  | { type: "fail" };

export const VIEWER_START: ViewerState = { phase: "opening", zone: null };

/** Les transitions. Une lecture ou un saut efface toujours la zone ; on n'entoure qu'en pause ; un échec est final. */
export function viewerReducer(state: ViewerState, event: ViewerEvent): ViewerState {
  if (state.phase === "failed") return state;
  if (event.type === "fail") return { phase: "failed", zone: null };
  if (state.phase === "opening") return event.type === "ready" ? { phase: "paused", zone: null } : state;
  switch (event.type) {
    case "ready":
      return state;
    case "play":
      return { phase: "playing", zone: null };
    case "pause":
      return state.phase === "playing" ? { phase: "paused", zone: null } : state;
    case "seek":
      return state.phase === "circled" ? { phase: "paused", zone: null } : state.zone ? { ...state, zone: null } : state;
    case "zone":
      return state.phase === "paused" || state.phase === "circled" ? { phase: "circled", zone: event.zone } : state;
  }
}

/** La couche de tracé prend le doigt : en pause et une fois entourée (retracer remplace la zone). */
export const traceActive = (phase: ViewerPhase) => phase === "paused" || phase === "circled";

// ---- L'attente d'ouverture ----

/** La ligne et le premier texte apparaissent après 1 s (rien ne clignote avant) ; le second texte à 3 s. */
export const LOADING_LINE_MS = 1_000;
export const LOADING_SLOW_MS = 3_000;

export interface LoadingLine {
  /** La ligne fine et son texte sont-ils montrés ? */
  visible: boolean;
  /** « Préparation de la vidéo… » (ou des photos), puis « Encore un instant… ». */
  text: "preparing" | "still" | null;
  /** Avancement exact (0..1) quand il est connu ; null : la ligne avance d'elle-même, sans jamais finir. */
  fraction: number | null;
}

/** Ce que montre l'attente à `elapsedMs` depuis son début, avec l'avancement connu (`progress`, 0..1) ou non (null). */
export function loadingLine(elapsedMs: number, progress: number | null): LoadingLine {
  const fraction = progress !== null && Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null;
  if (!(elapsedMs >= LOADING_LINE_MS)) return { visible: false, text: null, fraction };
  return { visible: true, text: elapsedMs >= LOADING_SLOW_MS ? "still" : "preparing", fraction };
}

/** Sans avancement connu, la ligne dérive vers 90 % en 10 s (comme l'attente du moment du build 6), sans finir. */
export const LOADING_DRIFT_MS = 10_000;
const LOADING_DRIFT_TOP = 0.9;

/** Où en est la ligne qui dérive à `elapsedMs` depuis le début de l'attente (courbe « out quad ») : un écran qui prend
 * le relais avec le même début la reprend là, sans repartir de 0. */
export function driftFraction(elapsedMs: number): number {
  const x = Number.isFinite(elapsedMs) ? Math.min(1, Math.max(0, elapsedMs / LOADING_DRIFT_MS)) : 0;
  return LOADING_DRIFT_TOP * (1 - (1 - x) * (1 - x));
}

/** Le repli est-il dû ? Une erreur du lecteur : tout de suite ; pas encore prête après 12 s (MEDIA_READY_TIMEOUT_MS) : délai. */
export function fallbackDue(elapsedMs: number, status: "idle" | "loading" | "readyToPlay" | "error"): MediaFailure | null {
  if (status === "error") return "unreadable";
  if (status !== "readyToPlay" && elapsedMs >= MEDIA_READY_TIMEOUT_MS) return "timeout";
  return null;
}

// ---- L'image cherchée ----

/** Cadence supposée quand la vidéo ne la donne pas. */
export const DEFAULT_FRAME_RATE = 30;
/** Marge d'arrondi des horloges (CMTime → secondes). */
const CLOCK_SLACK_S = 0.002;

/** L'instant à demander : l'instant du lecteur, jamais au-delà de la dernière image (à la toute fin, le générateur
 * d'iOS n'est plus réglé « à l'image près »). */
export function captureSeconds(currentTime: number, duration: number | null): number {
  const t = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  if (duration === null || !Number.isFinite(duration) || duration <= 0) return t;
  return Math.min(t, Math.max(0, duration - 0.001));
}

/** Fin de la vidéo : la piste du son dépasse souvent la dernière image (une trame AAC ≈ 23 ms, parfois plus). La durée
 * du lecteur est celle de la piste la plus longue : dans cet écart, l'image affichée est la DERNIÈRE image, qui commence
 * plus tôt que l'instant demandé. */
export const END_AUDIO_GAP_S = 0.25;

/** L'image rendue est-elle celle de l'écran ? Le générateur réglé à tolérance zéro rend l'image AFFICHÉE à l'instant
 * demandé : celle qui commence au plus une image plus tôt, jamais une image plus tard. Au-delà : ce n'est pas la même
 * image (secours). Deux bords où l'image affichée commence ailleurs (correction après relecture) :
 * - la fin (`duration` connue, instant demandé à moins de END_AUDIO_GAP_S) : la dernière image, plus tôt, est admise ;
 * - le début (instant demandé avant la fin de la première image) : la première image, si elle commence un peu après 0. */
export function frameMatches(
  requested: number,
  actual: number | null | undefined,
  frameRate: number | null | undefined,
  duration?: number | null
): boolean {
  if (typeof actual !== "number" || !Number.isFinite(actual) || !Number.isFinite(requested)) return false;
  const rate = typeof frameRate === "number" && Number.isFinite(frameRate) && frameRate > 0 ? frameRate : DEFAULT_FRAME_RATE;
  const frame = 1 / rate;
  const nearEnd = typeof duration === "number" && Number.isFinite(duration) && duration > 0 && requested >= duration - END_AUDIO_GAP_S;
  const latest = Math.max(requested, requested < frame ? frame : 0) + CLOCK_SLACK_S;
  const earliest = requested - frame - CLOCK_SLACK_S - (nearEnd ? END_AUDIO_GAP_S : 0);
  return actual <= latest && actual >= earliest;
}

/** L'instant noté avec la recherche (« Associée à la vidéo · 0:03 ») : les secondes entières de l'image prise. */
export const momentOfFrame = (actualTime: number) => Math.max(0, Math.floor(actualTime + CLOCK_SLACK_S));

// ---- Les hauteurs ----

/** Sous la vidéo à l'ouverture : la barre et sa rangée (108), 4, la ligne du compte (36), 8, « Utiliser toute l'image » (44). */
export const OPEN_ACTIONS_HEIGHT = CONTROLS_HEIGHT + 4 + 36 + 8 + 44;

/** Le cadre de la vidéo à l'ouverture, en lecture et en pause : la plus grande place au-dessus des commandes (comme le
 * lecteur du build 6), au format de la vidéo borné entre 9:16 et 1:1. */
export function openFrame(safeWidth: number, safeHeight: number, aspect: number | null): { width: number; height: number } {
  return playerLayout(safeWidth, safeHeight, OPEN_ACTIONS_HEIGHT, videoAspect(aspect ?? 0));
}

/** Au-dessus de la photo de « Entourez la pièce », ce que cet écran n'a pas : le titre (34), 2, la consigne (18), 12.
 * La hauteur de photo calculée par le bloc « question » (useSpotQuestion) les compte : la vidéo les reprend. */
export const LAUNCH_TITLE_BLOCK = 34 + 2 + 18 + 12;

/** La vidéo une fois entourée : la place que le bloc « question » laisse à l'image (la même règle : « Chercher cette
 * pièce » visible sans défiler, c'est l'image qui rétrécit), plus le titre et la consigne que cet écran n'a pas (et la
 * seconde ligne de consigne d'un petit écran) ; jamais plus grande qu'à l'ouverture. */
export function circledHeight(input: { questionPhotoHeight: number; openHeight: number; available: number }): number {
  const extra = LAUNCH_TITLE_BLOCK + (input.available < SMALL_SCREEN_HEIGHT ? SMALL_SCREEN_EXTRA : 0);
  return Math.max(0, Math.min(input.openHeight, Math.round(input.questionPhotoHeight + extra)));
}
