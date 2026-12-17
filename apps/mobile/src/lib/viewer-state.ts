// L'écran « regarder et entourer » (build 7, lot « lecteur » ; build 9 : l'écran du lecteur officiel,
// components/official-spot.tsx — le lecteur de Spotto des builds 7-8 est retiré) : la logique pure. Rien ici ne touche au lecteur, à l'écran ni au réseau : des états, des délais, des
// hauteurs et le contrôle de l'image prise. Imports relatifs : fichier testé par vitest.
//
// Le modèle (étude lecteur-natif § 3.2, fiche du lot 2) :
// - ouverture : le cadre est déjà dessiné ; une ligne fine et « Préparation de la vidéo… » à 1 s, « Encore un instant… »
//   à 3 s ; 12 s sans lecture possible, ou une erreur du lecteur : l'appelant replie (onFailure), sans message ;
// - en pause : la vidéo est entourable en place ; un toucher la relance ;
// - en lecture : un toucher la met en pause ;
// - entourée : la zone choisie, la vidéo rétrécit, la question dessous ;
// - toute lecture, tout saut efface la zone.
// L'élément montré est un INDEX (`itemIndex`) ; le lot « photos » y ajoute le changement d'élément, la forme de la page
// selon la publication (une vidéo, une photo, plusieurs photos, une publication mêlée) et les éléments illisibles.
import { MEDIA_MAX_ITEMS, MEDIA_READY_TIMEOUT_MS, type LocalMedia, type LocalMediaItem, type MediaFailure } from "./spot-media";
import type { PieceZone } from "./piece-trace";
import { CONTROLS_HEIGHT, CONTROLS_ROW_HEIGHT, SCRUB_ZONE_HEIGHT, playerLayout, videoAspect } from "./player-state";
import { clampIndex, stepIndex } from "./carousel";
import { SMALL_SCREEN_EXTRA, SMALL_SCREEN_HEIGHT } from "./words-outcome";

// ---- Ce qui est montré ----

/** Où s'ouvrir : l'élément de la publication (0 par défaut) et l'instant exact (0 par défaut). */
export interface ViewerStartAt {
  itemIndex?: number;
  seconds?: number;
}

/** L'élément d'ouverture (lot « photos ») : une vidéo, une photo, ou un élément d'une publication de plusieurs
 * (photos, ou photos et vidéos mêlées), de 1 à MEDIA_MAX_ITEMS éléments. `startAt.itemIndex` hors de la liste est
 * ramené dans la liste (jamais d'impasse). Refusé (« unreadable », l'appelant replie) : aucun élément, plus de
 * MEDIA_MAX_ITEMS, ou aucun élément qui ait un fichier. Un élément sans fichier au milieu d'une publication n'empêche
 * pas d'ouvrir : sa place montre la plinthe (unreadableItems). */
export function pickItem(
  media: Pick<LocalMedia, "items">,
  startAt: ViewerStartAt | undefined
): { ok: true; index: number; item: LocalMediaItem } | { ok: false; reason: MediaFailure } {
  const count = media.items.length;
  if (count === 0 || count > MEDIA_MAX_ITEMS) return { ok: false, reason: "unreadable" };
  if (media.items.every((one) => !one || !one.uri)) return { ok: false, reason: "unreadable" };
  const index = clampIndex(startAt?.itemIndex ?? 0, count);
  const item = media.items[index]!;
  return { ok: true, index, item };
}

/** Les éléments illisibles d'emblée : sans fichier, ou dont le fichier n'est plus sur le téléphone. */
export function unreadableItems(items: readonly LocalMediaItem[], exists: (uri: string) => boolean): Set<number> {
  const bad = new Set<number>();
  items.forEach((item, index) => {
    if (!item.uri || !exists(item.uri)) bad.add(index);
  });
  return bad;
}

/** Plus AUCUN élément lisible : l'appelant replie (onFailure « unreadable »). */
export const noneReadable = (bad: ReadonlySet<number>, count: number) => count > 0 && bad.size >= count;

// ---- La forme de la page selon la publication (lot « photos », étude § 3.4) ----

/** Hauteur de la bande de vignettes : celle de la zone de la barre (56). */
export const STRIP_HEIGHT = SCRUB_ZONE_HEIGHT;
/** Hauteur de la rangée « ‹ 3 / 8 › » : celle de la rangée de la barre (52). */
export const STEPPER_HEIGHT = CONTROLS_ROW_HEIGHT;

/** - « video » : une vidéo seule (lot « lecteur ») — la barre de lecture (108) ;
 * - « photo » : une photo seule — ni bande ni compteur, l'écran « Entourez la pièce » sur la photo ;
 * - « photos » : plusieurs photos — la bande (56) et « ‹ 3 / 8 › » (52) : 108, le gabarit de la barre ;
 * - « mixed » : photos et vidéos (ou plusieurs vidéos) — la bande, puis la barre (108) pour une vidéo ou la rangée
 *   (52) pour une photo ; la place la plus haute (56 + 108) est réservée dès l'ouverture : rien ne saute. */
export type ViewerLayout = "video" | "photo" | "photos" | "mixed";

export function viewerLayout(items: readonly Pick<LocalMediaItem, "kind">[]): ViewerLayout {
  if (items.length <= 1) return items[0]?.kind === "photo" ? "photo" : "video";
  return items.some((item) => item.kind === "video") ? "mixed" : "photos";
}

/** La place sous le média pour la barre, la bande et la rangée, selon la forme. */
export function controlsHeight(layout: ViewerLayout): number {
  switch (layout) {
    case "video":
      return CONTROLS_HEIGHT;
    case "photo":
      return 0;
    case "photos":
      return STRIP_HEIGHT + STEPPER_HEIGHT;
    case "mixed":
      return STRIP_HEIGHT + CONTROLS_HEIGHT;
  }
}

/** Le format du cadre d'une publication de plusieurs éléments : le plus haut des formats connus (le cadre garde sa
 * taille d'une photo à l'autre ; chaque élément y est montré en entier, à son format). Aucun connu : null (9:16). */
export function galleryAspect(items: readonly Pick<LocalMediaItem, "width" | "height">[]): number | null {
  let tallest: number | null = null;
  for (const item of items) {
    if (!item.width || !item.height || item.width <= 0 || item.height <= 0) continue;
    const aspect = item.width / item.height;
    if (tallest === null || aspect < tallest) tallest = aspect;
  }
  return tallest;
}

/** Élément suivant (+1) ou précédent (−1), sans sortir de la liste (rien ne boucle, rien ne se bloque). */
export const stepItem = (index: number, delta: 1 | -1, count: number) => stepIndex(index, delta, count);

/** Le compteur sous la photo : « 3 / 8 » (chiffres seulement, le même dans les deux langues). */
export function positionText(index: number, count: number): string {
  return `${clampIndex(index, count) + 1} / ${count}`;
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
  | { type: "fail" }
  // Lot « photos » : un autre élément de la publication est montré (photo : entourable aussitôt ; vidéo : ouverture) ;
  // « Changer de photo » efface la zone sans changer d'élément.
  | { type: "item"; kind: LocalMediaItem["kind"] }
  | { type: "clear" };

export const VIEWER_START: ViewerState = { phase: "opening", zone: null };

/** L'état de départ : une vidéo s'ouvre (« opening ») ; une photo est entourable tout de suite (« paused » : la couche
 * de tracé est active, il n'y a pas de lecture). */
export const viewerStart = (kind: LocalMediaItem["kind"]): ViewerState => (kind === "photo" ? { phase: "paused", zone: null } : VIEWER_START);

/** Les transitions. Une lecture ou un saut efface toujours la zone ; on n'entoure qu'en pause ; un échec est final.
 * Changer d'élément efface toujours la zone (revenir sur une photo ne la rappelle pas). */
export function viewerReducer(state: ViewerState, event: ViewerEvent): ViewerState {
  if (state.phase === "failed") return state;
  if (event.type === "fail") return { phase: "failed", zone: null };
  if (event.type === "item") return viewerStart(event.kind);
  if (state.phase === "opening") return event.type === "ready" ? { phase: "paused", zone: null } : state;
  switch (event.type) {
    case "clear":
      return state.phase === "circled" ? { phase: "paused", zone: null } : state;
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

/** Relecture finale : l'image prise sur cet écran est-elle toujours celle qui sera cherchée ? Seulement si le brouillon
 * en cours porte encore cette image. Un autre lecteur ouvert par-dessus (« Une autre pièce de cette vidéo ») a pu le
 * remplacer, et effacer l'image : alors la zone s'efface et l'on entoure à nouveau (une image neuve est prise). */
export function frameStillCurrent(frameImage: string | null, draftImage: string | null | undefined): boolean {
  return frameImage !== null && draftImage === frameImage;
}

/** La couche de tracé prend le doigt : en pause et une fois entourée (retracer remplace la zone). */
export const traceActive = (phase: ViewerPhase) => phase === "paused" || phase === "circled";

/** Recette du build 12 dans le simulateur (17 décembre 2026, point 40, BLOQUANT : après « Autre moment » ou « Une autre
 * pièce de cette vidéo », la vidéo revenait SANS sa barre, sans Lecture ni « ‹ » « › », 3 fois sur 3, TikTok et
 * Instagram). Le bloc posé sous le cadre : le bas « entourée » (la question, « Reprendre la vidéo » · « Autre moment »)
 * ou les commandes (notre barre, la rangée, la ligne du compte). La cause : les deux blocs étaient la MÊME vue native
 * (même type, même place, sans clé : React la réutilise d'un état à l'autre). Le bas « entourée » apparaît en fondu
 * par une opacité animée sur le fil de l'affichage ; en le quittant, l'écran remet cette opacité à 0 (pour le prochain
 * fondu) AVANT que React ait détaché l'animation de la vue (détachée une microtâche plus tard depuis React Native 0.86),
 * et sur l'iPhone (Fabric) rien ne rend ensuite l'opacité d'origine (« restoreDefaultValues » n'y fait rien) : la vue
 * réutilisée par les commandes restait à l'opacité 0, invisible. Chaque bloc a désormais SA clé : quitter « entourée »
 * démonte sa vue (et son opacité) ; les commandes montent dans une vue neuve, sans opacité animée. */
export type BelowFrame = "entouree" | "commandes";

/** Le bloc sous le cadre pour une phase de l'écran (sa clé React : un bloc par clé, jamais la même vue native). */
export const belowFrame = (phase: ViewerPhase): BelowFrame => (phase === "circled" ? "entouree" : "commandes");

/** Recette du build 12 dans le simulateur (17 décembre 2026, point 43 : TikTok en pause, l'écran « More videos on
 * TikTok » finit par être dans la page du lecteur ; entourer plus tard faisait prendre une image de cet écran, refusée :
 * « L'image n'a pas pu être prise ») : une vidéo TikTok tenue dont l'image de l'arrêt a été refusée demande une reprise.
 * Elle attend que la machine ait fini son geste (`busy`) et que l'écran soit ouvert ; elle part aussitôt si l'écran est
 * toujours en pause, sans image, au premier plan ; sinon elle est oubliée (une lecture, un saut, une pièce entourée
 * entre-temps : l'arrêt n'est plus le même, ou l'image est là). */
export function heldRetake(input: { busy: boolean; phase: ViewerPhase; tenu: boolean; hasImage: boolean; visible: boolean }): "wait" | "retake" | "forget" {
  if (input.busy || input.phase === "opening") return "wait";
  return input.tenu && input.phase === "paused" && !input.hasImage && input.visible ? "retake" : "forget";
}

// ---- L'attente d'ouverture ----

/** La ligne et le premier texte sont là dès l'arrivée (retour du fondateur, enregistrement du 13 décembre 2026, 23:42 :
 * apparus au bout d'une seconde dans le cadre vide, ils faisaient « une espèce de bande qui apparaît ») ; le second
 * texte à 3 s. */
export const LOADING_LINE_MS = 0;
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
export function openFrame(safeWidth: number, safeHeight: number, aspect: number | null, controls: number = CONTROLS_HEIGHT): { width: number; height: number } {
  // Lot « photos » : `controls` = la place de la barre, de la bande et de la rangée selon la forme (controlsHeight).
  return playerLayout(safeWidth, safeHeight, OPEN_ACTIONS_HEIGHT - CONTROLS_HEIGHT + Math.max(0, controls), videoAspect(aspect ?? 0));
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

/** Le moment noté pour une recherche : la dernière image prise dans ce lecteur (l'élément, et l'instant exact pour un
 * élément vidéo) si elle est bien celle de la recherche (une vidéo seule : même seconde que la pastille ; une photo ou
 * un élément d'une publication : la pastille ne porte pas d'instant), sinon la seconde de la pastille, élément 0. */
export function momentToKeep(shot: { itemIndex: number; seconds: number | null } | null, momentSeconds: number | null): { itemIndex: number; seconds: number | null } {
  if (shot && (momentSeconds === null || (shot.seconds !== null && momentOfFrame(shot.seconds) === momentSeconds))) return shot;
  return { itemIndex: 0, seconds: momentSeconds };
}
