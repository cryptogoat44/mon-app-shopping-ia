// Build 9, lot « TikTok officiel » : la machine du lecteur officiel de TikTok (player/v1), pilotée par nos commandes
// (components/official-spot.tsx, crochet lib/use-tiktok-official.ts). Logique pure, testée : un pas = un nouvel état et
// les commandes à envoyer, dans l'ordre. Aucune adresse, aucun appel réseau, aucun texte d'interface ici ; le lecteur
// n'est joint que par ses messages officiels, relayés par notre page hôte (lib/player-host-page.ts).
//
// - Vidéo : sous le voile, l'amorçage (lecture automatique obligatoire) : son coupé au premier signe, pause à la
//   première lecture, saut à l'instant voulu, puis l'attente d'un temps proche ou de TIKTOK_PRIME_SEEK_WAIT_MS → prête,
//   en pause. Toute lecture que nous n'avons pas demandée est remise en pause. Fin de la vidéo : retour sur la dernière
//   image, en pause (l'écran de fin de TikTok n'apparaît pas) ; Lecture repart de 0.
// - Photos : son coupé puis pause au « prêt » (la musique ne part pas), le nombre de photos demandé au lecteur lui-même
//   (navigateTo(99), puis onImageChange(n − 1)), puis la photo voulue. Un changement de photo non demandé est défait.
// - Erreurs : 1001 → « plus disponible » ; 2001 → « ne répond pas » (un seul « Réessayer ») ; 3001 → un rechargement,
//   puis le repli ; 3002 (lecture automatique refusée) → rechargement avec les commandes de TikTok, le membre touche
//   SON bouton Lecture, et notre couche revient à la première lecture ; rien en 12 s → le repli.
// - `still` compte les arrêts confirmés (prête, pause, fin d'un glissé, photo montrée) : l'écran prend l'image posée
//   à chacun (lib/player-capture.ts), jamais en lecture.
import { normalizeVideoLink } from "@monapp/shared-types";
import type { HostMessage } from "./player-state";
import { PLAYER_TIMINGS } from "./player-state";
import { startSeconds } from "./viewer-state";

/** Amorçage : après le saut d'ouverture, un temps proche de l'instant voulu, ou ce délai (réglé au prototype). */
export const TIKTOK_PRIME_SEEK_WAIT_MS = 600;
/** Amorçage : après « pause », l'état « en pause » ou ce délai, puis le saut. */
export const TIKTOK_PRIME_PAUSE_WAIT_MS = PLAYER_TIMINGS.primePauseMs;
/** « Proche » de l'instant voulu, en secondes. */
export const TIKTOK_PRIME_NEAR_S = 0.3;
/** Photos : l'index demandé pour connaître le nombre (le lecteur s'arrête sur la dernière). */
export const PHOTO_PROBE_INDEX = 99;
/** Photos : la réponse (onImageChange) attendue au plus ce délai, pour le nombre comme pour une photo demandée. */
export const PHOTO_PROBE_MS = 500;
/** Glissé de la barre : un saut au plus toutes les 250 ms (le prototype essaiera 120, puis 80). */
export const TIKTOK_SEEK_SPACING_MS = 250;
/** Arrêt confirmé : après une pause demandée (ou dès l'état « en pause »). */
export const TIKTOK_STILL_AFTER_PAUSE_MS = 400;
/** Arrêt confirmé : après la fin d'un glissé ou d'une série de pas (le temps que l'image soit peinte). */
export const TIKTOK_STILL_AFTER_SEEK_MS = TIKTOK_PRIME_SEEK_WAIT_MS;
/** Arrêt confirmé : après une photo montrée (son fondu). */
export const TIKTOK_STILL_AFTER_PHOTO_MS = 300;
/** Une pause annoncée par le lecteur moins de 1 s après notre Lecture est un état de passage, pas un arrêt. */
export const TIKTOK_PLAY_SETTLE_MS = 1_000;
/** Fin de la vidéo : la dernière image, juste avant la fin. */
const END_GAP_S = 0.1;
/** Après un saut demandé, un temps du lecteur loin de la cible est ignoré pendant ce délai (comme le build 6). */
const SEEK_SETTLE_MS = 400;

export type TikTokKind = "video" | "photos";
export type TikTokParams = "official" | "native";
/** - loading : la page charge (voile) ; priming : l'amorçage d'une vidéo (voile) ; probing : le nombre de photos
 *   (voile) ; ready : prête, nos commandes ; tapPlay : 3002, les commandes de TikTok, en attente du toucher du membre ;
 * - gone (1001), busy (2001) : un message et son bouton ; fallback : le repli (l'appelant rend l'écran d'avant). */
export type TikTokPhase = "loading" | "priming" | "probing" | "ready" | "tapPlay" | "gone" | "busy" | "fallback";
export type TikTokTimer = "noAnswer" | "primeBackstop" | "primePause" | "primeSeek" | "probe" | "navigate" | "tapPlay" | "still";
const ALL_TIMERS: readonly TikTokTimer[] = ["noAnswer", "primeBackstop", "primePause", "primeSeek", "probe", "navigate", "tapPlay", "still"];

export interface TikTokState {
  phase: TikTokPhase;
  kind: TikTokKind;
  params: TikTokParams;
  /** L'instant d'ouverture voulu (vidéo), borné par la durée au moment du saut. */
  startAt: number;
  primeStep: "awaitBuilt" | "pausing" | "seeking" | null;
  /** Le lecteur a parlé depuis le dernier chargement. */
  answered: boolean;
  duration: number | null;
  /** L'instant montré (le dernier demandé ou reçu). */
  currentTime: number;
  seekTarget: number | null;
  lastSeekAt: number | null;
  lastPlayAt: number | null;
  /** Ce que NOUS avons demandé : lecture (true) ou pause. */
  playing: boolean;
  muted: boolean;
  /** Le son a été coupé par nous (amorçage) : le premier Lecture le rouvre, sauf si le membre a déjà choisi. */
  mutedByUs: boolean;
  soundTouched: boolean;
  ended: boolean;
  /** Photos : la photo choisie, le nombre (null : inconnu), la photo demandée en attente de réponse, celle d'avant. */
  photoIndex: number;
  photoCount: number | null;
  pendingPhoto: number | null;
  previousPhoto: number;
  /** Nombre inconnu : au-delà de cette photo, « › » est éteint (navigateTo sans réponse). */
  forwardEnd: number | null;
  /** Rechargements faits après 3001 ou un arrêt de la vue web (un seul), et « Réessayer » après 2001 (un seul). */
  reloads: number;
  retries: number;
  /** Les arrêts confirmés (l'image posée est prise à chacun). */
  still: number;
}

export type TikTokEvent =
  | { type: "message"; message: HostMessage; now: number }
  | { type: "timer"; name: TikTokTimer; now: number }
  | { type: "play"; now: number }
  | { type: "pause"; now: number }
  /** Un saut demandé par la barre ou les pas (déjà espacé par elle). */
  | { type: "seek"; seconds: number; now: number }
  /** Fin d'un glissé ou d'une série de pas : la position finale. */
  | { type: "settle"; seconds: number; now: number }
  | { type: "sound" }
  | { type: "photo"; index: number; now: number }
  /** « Réessayer » (après 2001). */
  | { type: "retry" }
  /** La vue web a été arrêtée par iOS. */
  | { type: "crash" }
  /** La page hôte n'a pas pu se charger : le repli. */
  | { type: "fail" };

export type TikTokCommand =
  | { kind: "send"; command: "play" | "pause" | "mute" | "unMute" }
  | { kind: "seek"; seconds: number }
  | { kind: "navigate"; index: number }
  | { kind: "reload"; params: TikTokParams }
  | { kind: "timer"; name: TikTokTimer; ms: number }
  | { kind: "cancel"; name: TikTokTimer };

export interface TikTokStep {
  state: TikTokState;
  commands: TikTokCommand[];
}

const send = (command: "play" | "pause" | "mute" | "unMute"): TikTokCommand => ({ kind: "send", command });
const timer = (name: TikTokTimer, ms: number): TikTokCommand => ({ kind: "timer", name, ms });
const cancel = (name: TikTokTimer): TikTokCommand => ({ kind: "cancel", name });
const cancelAll = (): TikTokCommand[] => ALL_TIMERS.map(cancel);
const stay = (state: TikTokState): TikTokStep => ({ state, commands: [] });

/** Les minuteries d'un (re)chargement avec nos commandes : 12 s sans aucune nouvelle → repli ; 10 s → le voile se lève. */
const loadTimers = (): TikTokCommand[] => [timer("noAnswer", PLAYER_TIMINGS.noAnswerMs), timer("primeBackstop", PLAYER_TIMINGS.primeBackstopMs)];

/** L'état de départ et ses commandes (les minuteries de l'ouverture). */
export function tiktokStart(input: { kind: TikTokKind; startAt?: number; photoIndex?: number }): TikTokStep {
  const startAt = typeof input.startAt === "number" && Number.isFinite(input.startAt) ? Math.max(0, input.startAt) : 0;
  const photoIndex = typeof input.photoIndex === "number" && Number.isInteger(input.photoIndex) && input.photoIndex > 0 ? input.photoIndex : 0;
  const state: TikTokState = {
    phase: "loading",
    kind: input.kind,
    params: "official",
    startAt,
    primeStep: null,
    answered: false,
    duration: null,
    currentTime: input.kind === "video" ? startAt : 0,
    seekTarget: null,
    lastSeekAt: null,
    lastPlayAt: null,
    playing: false,
    muted: false,
    mutedByUs: false,
    soundTouched: false,
    ended: false,
    photoIndex,
    photoCount: null,
    pendingPhoto: null,
    previousPhoto: photoIndex,
    forwardEnd: null,
    reloads: 0,
    retries: 0,
    still: 0,
  };
  return { state, commands: loadTimers() };
}

/** Le voile est-il levé (nos commandes visibles) ? */
export const tiktokRevealed = (state: TikTokState) => state.phase === "ready";
/** Nos couches (voile, tracé, toucher) couvrent-elles le lecteur ? Non seulement pendant « tapPlay » : le doigt doit
 * alors atteindre le bouton Lecture de TikTok. */
export const tiktokLayersShown = (state: TikTokState) => state.phase !== "tapPlay";

/** Un rechargement de la page : tout ce qui venait du lecteur est oublié ; la vidéo repart à l'instant montré. */
function reload(state: TikTokState, params: TikTokParams, extra: Partial<TikTokState>): TikTokStep {
  const next: TikTokState = {
    ...state,
    ...extra,
    params,
    phase: params === "native" ? "tapPlay" : "loading",
    primeStep: null,
    answered: false,
    startAt: state.kind === "video" ? state.currentTime : state.startAt,
    seekTarget: null,
    lastSeekAt: null,
    lastPlayAt: null,
    playing: false,
    pendingPhoto: null,
    ended: false,
  };
  const timers = params === "native" ? [timer("tapPlay", PLAYER_TIMINGS.noAnswerMs)] : loadTimers();
  return { state: next, commands: [...cancelAll(), { kind: "reload", params }, ...timers] };
}

function toFallback(state: TikTokState): TikTokStep {
  return { state: { ...state, phase: "fallback", playing: false }, commands: cancelAll() };
}

function onError(state: TikTokState, code: number): TikTokStep {
  if (code === 1001) return { state: { ...state, phase: "gone", playing: false }, commands: cancelAll() };
  if (code === 2001) return state.retries >= 1 ? toFallback(state) : { state: { ...state, phase: "busy", playing: false }, commands: cancelAll() };
  if (code === 3001) return state.reloads >= 1 ? toFallback(state) : reload(state, "official", { reloads: state.reloads + 1 });
  if (code === 3002) return state.params === "native" ? stay(state) : reload(state, "native", {});
  return toFallback(state);
}

/** Fin de l'amorçage d'une vidéo : prête, en pause à l'instant voulu ; l'image posée peut être prise. */
function primed(state: TikTokState): TikTokStep {
  const at = state.seekTarget ?? state.currentTime;
  return {
    state: { ...state, phase: "ready", primeStep: null, playing: false, currentTime: at, still: state.still + 1 },
    commands: [cancel("primeBackstop"), cancel("primePause"), cancel("primeSeek")],
  };
}

/** Le saut d'ouverture, borné par la durée connue. */
function primeSeek(state: TikTokState, now: number): TikTokStep {
  const target = startSeconds(state.startAt, state.duration);
  return {
    state: { ...state, primeStep: "seeking", seekTarget: target, lastSeekAt: now, currentTime: target },
    commands: [cancel("primePause"), { kind: "seek", seconds: target }, timer("primeSeek", TIKTOK_PRIME_SEEK_WAIT_MS)],
  };
}

/** Photos : son coupé, musique en pause, puis la question du nombre (navigateTo(99)). */
function startProbe(state: TikTokState): TikTokStep {
  return {
    state: { ...state, phase: "probing", muted: true, mutedByUs: true },
    commands: [send("mute"), send("pause"), { kind: "navigate", index: PHOTO_PROBE_INDEX }, timer("probe", PHOTO_PROBE_MS)],
  };
}

/** Photos : le nombre est connu (ou pas) ; la photo voulue est demandée si ce n'est pas celle montrée. */
function photosReady(state: TikTokState, count: number | null, shown: number): TikTokStep {
  const target = count === null ? state.photoIndex : Math.min(state.photoIndex, count - 1);
  const base: TikTokState = { ...state, phase: "ready", photoCount: count, photoIndex: target, previousPhoto: target, pendingPhoto: null };
  const commands: TikTokCommand[] = [cancel("probe"), cancel("primeBackstop")];
  if (target !== shown) return { state: { ...base, pendingPhoto: target }, commands: [...commands, { kind: "navigate", index: target }, timer("navigate", PHOTO_PROBE_MS)] };
  return { state: base, commands: [...commands, timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
}

function onMessage(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  if (message.kind === "other" || message.kind === "size") return stay(state);
  const heard = state.answered ? state : { ...state, answered: true };
  if (message.kind === "error") return onError(heard, message.code);
  if (heard.phase === "gone" || heard.phase === "busy" || heard.phase === "fallback") return stay(state);
  if (message.kind === "muted") return stay({ ...heard, muted: message.muted });
  // La durée, dès qu'elle arrive (jamais 0).
  const timed = message.kind === "time" && message.duration > 0 ? { ...heard, duration: message.duration } : heard;
  // Une adresse de vidéo qui était en fait une publication de photos (le premier onImageChange le dit) : le chemin des
  // photos, sous le même voile.
  if (message.kind === "image" && timed.kind === "video" && (timed.phase === "loading" || timed.phase === "priming")) {
    const probe = startProbe({ ...timed, kind: "photos", primeStep: null, currentTime: 0, seekTarget: null });
    return { state: probe.state, commands: [cancel("primePause"), cancel("primeSeek"), ...probe.commands] };
  }
  switch (timed.phase) {
    case "loading":
      return onLoading(timed, message);
    case "priming":
      return onPriming(timed, message, now);
    case "probing":
      if (message.kind === "image") return photosReady(timed, message.index >= 1 ? message.index + 1 : null, message.index);
      if (message.kind === "state" && message.state === "playing") return { state: timed, commands: [send("pause")] };
      return stay(timed);
    case "tapPlay":
      return onTapPlay(timed, message, now);
    case "ready":
      return timed.kind === "photos" ? onPhotosReady(timed, message) : onVideoReady(timed, message, now);
    default:
      return stay(timed);
  }
}

function onLoading(state: TikTokState, message: HostMessage): TikTokStep {
  if (state.kind === "photos") {
    if (message.kind === "ready") return startProbe(state);
    // La musique partie avant le « prêt » : coupée et arrêtée tout de suite.
    if (message.kind === "state" && message.state === "playing") return { state: { ...state, muted: true, mutedByUs: true }, commands: [send("mute"), send("pause")] };
    return stay(state);
  }
  if (message.kind === "ready") return { state: { ...state, phase: "priming", primeStep: "awaitBuilt", muted: true, mutedByUs: true }, commands: [send("mute")] };
  // Prêt jamais annoncé, mais la vidéo joue déjà (ou a une durée) : le son d'abord, puis la pause.
  if ((message.kind === "state" && message.state === "playing") || (message.kind === "time" && message.duration > 0)) {
    return {
      state: { ...state, phase: "priming", primeStep: "pausing", muted: true, mutedByUs: true },
      commands: [send("mute"), send("pause"), timer("primePause", TIKTOK_PRIME_PAUSE_WAIT_MS)],
    };
  }
  return stay(state);
}

function onPriming(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  const playing = message.kind === "state" && message.state === "playing";
  switch (state.primeStep) {
    case "awaitBuilt":
      // La première lecture (ou la première durée) : pause.
      if (playing || (message.kind === "time" && message.duration > 0)) return { state: { ...state, primeStep: "pausing" }, commands: [send("pause"), timer("primePause", TIKTOK_PRIME_PAUSE_WAIT_MS)] };
      return stay(state);
    case "pausing":
      if (message.kind === "state" && message.state === "paused") return primeSeek(state, now);
      // Une lecture que nous n'avons pas demandée (la fin de la lecture automatique) : remise en pause.
      if (playing) return { state, commands: [send("pause")] };
      return stay(state);
    case "seeking":
      if (playing) return { state, commands: [send("pause")] };
      if (message.kind === "time" && state.seekTarget !== null && Math.abs(message.currentTime - state.seekTarget) <= TIKTOK_PRIME_NEAR_S) return primed(state);
      return stay(state);
    default:
      return stay(state);
  }
}

function onTapPlay(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  // La page rechargée vit : le membre a 12 s, à partir d'ici, pour toucher Lecture.
  if (message.kind === "ready") return { state, commands: [timer("tapPlay", PLAYER_TIMINGS.noAnswerMs)] };
  if (message.kind === "state" && message.state === "playing") {
    // Des photos : la musique n'est pas voulue ; on revient au chemin des photos (pause, nombre).
    if (state.kind === "photos") return { ...startProbe(state), commands: [cancel("tapPlay"), ...startProbe(state).commands] };
    // Le toucher du membre a lancé la vidéo : notre couche et notre barre reviennent, la vidéo joue (avec le son).
    return { state: { ...state, phase: "ready", playing: true, lastPlayAt: now, soundTouched: true, mutedByUs: false }, commands: [cancel("tapPlay")] };
  }
  if (message.kind === "time") return stay({ ...state, currentTime: message.currentTime });
  return stay(state);
}

function onVideoReady(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  if (message.kind === "state") {
    if (message.state === "playing") {
      // Lecture non demandée (fin de l'amorçage, relance de TikTok) : remise en pause ; demandée : rien à faire.
      return state.playing ? stay(state) : { state, commands: [send("pause")] };
    }
    if (message.state === "paused") {
      // Déjà en pause demandée : l'arrêt est compté par sa minuterie (jamais avant que l'image soit peinte).
      if (!state.playing) return stay(state);
      // Juste après notre Lecture : un état de passage. Plus tard : la vidéo s'est arrêtée (appel, arrière-plan).
      if (state.lastPlayAt !== null && now - state.lastPlayAt < TIKTOK_PLAY_SETTLE_MS) return stay(state);
      return { state: { ...state, playing: false }, commands: [timer("still", TIKTOK_STILL_AFTER_PAUSE_MS)] };
    }
    if (message.state === "ended") {
      // Fin : la dernière image, en pause (l'écran de fin de TikTok n'apparaît pas) ; Lecture repartira de 0.
      const last = state.duration !== null ? Math.max(0, Math.round((state.duration - END_GAP_S) * 1000) / 1000) : state.currentTime;
      const commands: TikTokCommand[] = state.duration !== null ? [{ kind: "seek", seconds: last }, send("pause")] : [send("pause")];
      return { state: { ...state, playing: false, ended: true, currentTime: last, seekTarget: last, lastSeekAt: now }, commands: [...commands, timer("still", TIKTOK_STILL_AFTER_SEEK_MS)] };
    }
    return stay(state);
  }
  if (message.kind === "time") {
    const fresh = state.lastSeekAt === null || state.seekTarget === null || now - state.lastSeekAt >= SEEK_SETTLE_MS || Math.abs(message.currentTime - state.seekTarget) <= 0.25;
    return fresh && state.playing ? stay({ ...state, currentTime: message.currentTime }) : stay(state);
  }
  return stay(state);
}

function onPhotosReady(state: TikTokState, message: HostMessage): TikTokStep {
  // La musique d'un diaporama n'est jamais voulue.
  if (message.kind === "state" && message.state === "playing") return { state, commands: [send("pause")] };
  if (message.kind !== "image") return stay(state);
  const index = message.index;
  const count = state.photoCount !== null && index >= state.photoCount ? index + 1 : state.photoCount;
  if (state.pendingPhoto !== null) {
    // La photo demandée est montrée : arrêt confirmé après son fondu.
    if (index === state.pendingPhoto) return { state: { ...state, photoCount: count, photoIndex: index, pendingPhoto: null }, commands: [cancel("navigate"), timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
    return stay(state);
  }
  // Un changement de photo que nous n'avons pas demandé (défilement de TikTok) : défait.
  if (index !== state.photoIndex) return { state: { ...state, photoCount: count }, commands: [{ kind: "navigate", index: state.photoIndex }] };
  return stay(state);
}

function onTimer(state: TikTokState, name: TikTokTimer, now: number): TikTokStep {
  switch (name) {
    case "noAnswer":
      return !state.answered && (state.phase === "loading" || state.phase === "priming" || state.phase === "probing") ? toFallback(state) : stay(state);
    case "primeBackstop":
      // Le lecteur parle mais l'amorçage n'a pas fini : le voile se lève quand même, en pause demandée.
      if (!state.answered || (state.phase !== "loading" && state.phase !== "priming" && state.phase !== "probing")) return stay(state);
      if (state.kind === "photos") return photosReady({ ...state, muted: true, mutedByUs: true }, null, state.photoIndex);
      {
        // Le saut d'ouverture n'est jamais parti : il part maintenant, avec le son coupé et la pause.
        const target = state.seekTarget ?? startSeconds(state.startAt, state.duration);
        const done = primed({ ...state, seekTarget: target, lastSeekAt: state.seekTarget === null ? now : state.lastSeekAt });
        const seek: TikTokCommand[] = state.seekTarget === null ? [{ kind: "seek", seconds: target }] : [];
        return { state: { ...done.state, muted: true, mutedByUs: true }, commands: [...done.commands, send("mute"), send("pause"), ...seek] };
      }
    case "primePause":
      return state.phase === "priming" && state.primeStep === "pausing" ? primeSeek(state, now) : stay(state);
    case "primeSeek":
      return state.phase === "priming" && state.primeStep === "seeking" ? primed(state) : stay(state);
    case "probe":
      return state.phase === "probing" ? photosReady(state, null, 0) : stay(state);
    case "navigate": {
      if (state.phase !== "ready" || state.pendingPhoto === null) return stay(state);
      // Sans réponse : nombre inconnu → on reste sur la photo d'avant, « › » éteint au-delà ; nombre connu → on suit.
      if (state.photoCount === null) {
        const back = state.previousPhoto;
        return { state: { ...state, photoIndex: back, pendingPhoto: null, forwardEnd: state.pendingPhoto > back ? back : state.forwardEnd }, commands: [timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
      }
      return { state: { ...state, pendingPhoto: null }, commands: [timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
    }
    case "tapPlay":
      return state.phase === "tapPlay" ? toFallback(state) : stay(state);
    case "still":
      return state.phase === "ready" && !state.playing && state.pendingPhoto === null ? stay({ ...state, still: state.still + 1 }) : stay(state);
  }
}

/** « › » est-il possible ? Nombre connu : jusqu'à la dernière ; inconnu : jusqu'à la photo sans réponse. */
export function canGoForward(state: TikTokState): boolean {
  if (state.photoCount !== null) return state.photoIndex < state.photoCount - 1;
  return state.forwardEnd === null || state.photoIndex < state.forwardEnd;
}

/** Un pas de la machine : le nouvel état et les commandes à envoyer, dans l'ordre. */
export function tiktokStep(state: TikTokState, event: TikTokEvent): TikTokStep {
  if (state.phase === "fallback") return stay(state);
  switch (event.type) {
    case "message":
      return onMessage(state, event.message, event.now);
    case "timer":
      return onTimer(state, event.name, event.now);
    case "retry":
      return state.phase === "busy" ? reload(state, "official", { retries: state.retries + 1 }) : stay(state);
    case "fail":
      return toFallback(state);
    case "crash":
      if (state.phase === "gone" || state.phase === "busy") return stay(state);
      return state.reloads >= 1 ? toFallback(state) : reload(state, state.params, { reloads: state.reloads + 1 });
    case "play": {
      if (state.phase !== "ready" || state.kind !== "video" || state.playing) return stay(state);
      const commands: TikTokCommand[] = [cancel("still")];
      let next: TikTokState = { ...state, playing: true, lastPlayAt: event.now, ended: false };
      // Lecture depuis la toute fin : elle repart de 0.
      if (state.ended || (state.duration !== null && state.currentTime >= state.duration - 0.15)) {
        commands.push({ kind: "seek", seconds: 0 });
        next = { ...next, currentTime: 0, seekTarget: 0, lastSeekAt: event.now };
      }
      // Le son coupé par l'amorçage s'ouvre au premier Lecture, sauf si le membre a déjà choisi.
      if (state.mutedByUs && !state.soundTouched) {
        commands.push(send("unMute"));
        next = { ...next, muted: false, mutedByUs: false, soundTouched: true };
      }
      commands.push(send("play"));
      return { state: next, commands };
    }
    case "pause":
      if (state.phase !== "ready" || state.kind !== "video" || !state.playing) return stay(state);
      return { state: { ...state, playing: false }, commands: [send("pause"), timer("still", TIKTOK_STILL_AFTER_PAUSE_MS)] };
    case "seek": {
      if (state.phase !== "ready" || state.kind !== "video") return stay(state);
      const seconds = Math.max(0, event.seconds);
      return { state: { ...state, seekTarget: seconds, lastSeekAt: event.now, ended: false }, commands: [cancel("still"), { kind: "seek", seconds }] };
    }
    case "settle":
      if (state.phase !== "ready" || state.kind !== "video") return stay(state);
      return { state: { ...state, currentTime: Math.max(0, event.seconds) }, commands: state.playing ? [] : [timer("still", TIKTOK_STILL_AFTER_SEEK_MS)] };
    case "sound": {
      if (state.phase !== "ready") return stay(state);
      const muted = !state.muted;
      return { state: { ...state, muted, mutedByUs: false, soundTouched: true }, commands: [send(muted ? "mute" : "unMute")] };
    }
    case "photo": {
      if (state.phase !== "ready" || state.kind !== "photos" || state.pendingPhoto !== null) return stay(state);
      const index = Math.floor(event.index);
      if (!Number.isFinite(index) || index < 0 || index === state.photoIndex || index > PHOTO_PROBE_INDEX) return stay(state);
      if (state.photoCount !== null && index >= state.photoCount) return stay(state);
      if (state.photoCount === null && index > state.photoIndex && !canGoForward(state)) return stay(state);
      return {
        state: { ...state, previousPhoto: state.photoIndex, photoIndex: index, pendingPhoto: index },
        commands: [cancel("still"), { kind: "navigate", index }, timer("navigate", PHOTO_PROBE_MS)],
      };
    }
  }
}

// ---- Les sauts : « le dernier gagne » ----

export interface SeekClock {
  now(): number;
  schedule(run: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
}

/** Un saut au plus toutes les `spacingMs` : le premier part tout de suite ; pendant l'attente, un seul saut attend
 * (le dernier demandé remplace le précédent) et part à la fin de l'espacement. */
export function createSeekScheduler(spacingMs: number, sendSeek: (seconds: number) => void, clock: SeekClock) {
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let pending: number | null = null;
  let handle: unknown = null;
  const flush = () => {
    handle = null;
    if (pending === null) return;
    const seconds = pending;
    pending = null;
    lastSentAt = clock.now();
    sendSeek(seconds);
  };
  return {
    request(seconds: number) {
      const wait = lastSentAt + spacingMs - clock.now();
      if (wait <= 0 && handle === null) {
        lastSentAt = clock.now();
        sendSeek(seconds);
        return;
      }
      pending = seconds;
      if (handle === null) handle = clock.schedule(flush, Math.max(0, wait));
    },
    /** Le saut en attente (null : aucun). */
    waiting(): number | null {
      return pending;
    },
    cancel() {
      if (handle !== null) clock.cancel(handle);
      handle = null;
      pending = null;
    },
  };
}

// ---- Ce qui s'ouvre dans le lecteur officiel ----

export interface OfficialTikTokTarget {
  /** L'identifiant de la publication (des chiffres seulement). */
  videoId: string;
  /** L'adresse publique, sans paramètre de suivi (contexte de la recherche, « Ouvrir dans TikTok »). */
  canonicalUrl: string;
  kind: TikTokKind;
  creatorHandle: string | null;
}

/** Un lien TikTok complet (vidéo ou photos) → ce qu'il faut au lecteur officiel ; null : lien court (il faudrait notre
 * serveur pour le résoudre — l'écran d'avant s'en charge), Instagram, ou lien illisible. Aucun appel réseau. */
export function officialTikTokTarget(url: string): OfficialTikTokTarget | null {
  const link = normalizeVideoLink(url);
  if (!link || link.platform !== "tiktok" || !/^\d{6,25}$/.test(link.videoKey)) return null;
  return { videoId: link.videoKey, canonicalUrl: link.canonicalUrl, kind: /\/photo\/\d+$/.test(link.canonicalUrl) ? "photos" : "video", creatorHandle: link.creatorHandle };
}
