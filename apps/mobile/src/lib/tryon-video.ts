// Se filmer pour l'essayage vidéo (croquis validés par le fondateur le 30 décembre 2026 ; ses mots : « un minuteur de 5 secondes
// où on prend la vidéo, on se tourne comme on veut ») : les étapes, de la caméra allumée à la prise gardée, et ce que devient
// chacune quand l'iPhone s'en mêle (app quittée, appel, écran éteint, caméra prise ailleurs, plus de place).
// Ce qui suit la prise (l'envoi, l'attente, le résultat) vit hors de l'écran : lib/tryon-video-jobs.ts.
// Logique pure, l'heure toujours donnée ; testée (tests/tryon-video.test.ts). Imports relatifs : fichier lu par vitest.

export const COUNTDOWN_SECONDS = 5;
export const TAKE_SECONDS = 10;
/** On peut s'arrêter plus tôt à partir de là : avant, il n'y aurait pas de quoi voir la pièce bouger. */
export const TAKE_MIN_SECONDS = 3;
/** Une caméra qui ne s'allume pas dans ce délai ne s'allumera pas (prise par un appel vidéo, par exemple). */
export const CAMERA_WAIT_MS = 6_000;
/** Le fichier arrive juste après la fin. Passé ce délai, il ne viendra plus : expo-camera ne répond pas toujours. */
export const FILE_WAIT_MS = 4_000;

export type Facing = "front" | "back";

/** Pourquoi on est revenu à la caméra sans prise. `interrupted` : l'app a été quittée ; `camera` : elle ne s'allume pas, ou
 * s'est éteinte ; `failed` : elle filmait, et rien n'est arrivé ; `storage` : l'iPhone n'a plus de place ; `gone` : la prise
 * n'est plus sur l'iPhone. */
export type FilmNotice = "interrupted" | "camera" | "failed" | "storage" | "gone";

/** `intro` : la caméra est éteinte, l'écran explique. `saving` : arrêté par le membre, le fichier arrive. */
export type FilmStep = "intro" | "ready" | "countdown" | "recording" | "saving" | "take";

export interface Filming {
  step: FilmStep;
  facing: Facing;
  /** La caméra montre son image et peut filmer. */
  live: boolean;
  /** Change : la caméra est refaite à neuf. Après une coupure ou un abandon, l'ancienne peut ne plus répondre. */
  session: number;
  /** Le début de l'étape (ms). */
  since: number;
  /** Ce qui s'écrit à l'écran : les secondes avant de filmer, puis celles qui restent à filmer. */
  seconds: number;
  clip: string | null;
  notice: FilmNotice | null;
}

export type FilmEvent =
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "live" }
  /** L'iPhone n'a pas pu ouvrir la caméra, ou vient de la couper. */
  | { kind: "dead" }
  | { kind: "flip" }
  | { kind: "start"; room: boolean }
  | { kind: "tick" }
  | { kind: "stop" }
  | { kind: "cancel" }
  | { kind: "recorded"; clip: string }
  | { kind: "missed"; why: "failed" | "storage" }
  | { kind: "away" }
  | { kind: "back" }
  | { kind: "retake"; room: boolean }
  | { kind: "gone" };

export const NOT_FILMING: Filming = { step: "intro", facing: "front", live: false, session: 0, since: 0, seconds: 0, clip: null, notice: null };

/** La caméra est allumée à cette étape. */
export function cameraOn(step: FilmStep): boolean {
  return step === "ready" || onAir(step);
}

/** Le minuteur ou la prise : tout l'écran, sans la rangée des modes. */
export function onAir(step: FilmStep): boolean {
  return step === "countdown" || step === "recording" || step === "saving";
}

/** De retour à la caméra, refaite à neuf : ce qui se filmait est perdu. */
function backToReady(state: Filming, notice: FilmNotice | null, now: number): Filming {
  return { ...state, step: "ready", live: false, session: state.session + 1, since: now, seconds: 0, clip: null, notice };
}

function countdown(state: Filming, now: number): Filming {
  return { ...state, step: "countdown", since: now, seconds: COUNTDOWN_SECONDS, clip: null, notice: null };
}

export function film(state: Filming, event: FilmEvent, now: number): Filming {
  const { step } = state;
  switch (event.kind) {
    case "open":
      return step === "intro" ? { ...backToReady(state, null, now) } : state;
    case "close":
      return { ...NOT_FILMING, facing: state.facing, session: state.session + 1 };
    case "live":
      if (!cameraOn(step) || state.live) return state;
      // Le minuteur demandé avant l'image (« Refaire ») part avec elle. Une caméra en retard a fini par venir : plus rien à dire.
      return { ...state, live: true, since: step === "countdown" ? now : state.since, notice: state.notice === "camera" ? null : state.notice };
    case "dead":
      if (onAir(step)) return backToReady(state, step === "countdown" ? "camera" : "failed", now);
      return step === "ready" ? { ...state, live: false, notice: "camera" } : state;
    case "flip":
      return step === "ready" ? { ...state, facing: state.facing === "front" ? "back" : "front" } : state;
    case "start":
      if (step !== "ready" || !state.live) return state;
      return event.room ? countdown(state, now) : { ...state, notice: "storage" };
    case "retake":
      if (step !== "take") return state;
      return event.room ? { ...countdown(state, now), live: false, session: state.session + 1 } : backToReady(state, "storage", now);
    case "tick":
      return tick(state, now);
    case "stop":
      return step === "recording" && canStop(state) ? { ...state, step: "saving", since: now } : state;
    case "cancel":
      return onAir(step) ? backToReady(state, null, now) : state;
    case "recorded":
      return step === "recording" || step === "saving" ? { ...state, step: "take", live: false, seconds: 0, clip: event.clip } : state;
    case "missed":
      return step === "recording" || step === "saving" ? backToReady(state, event.why, now) : state;
    case "away":
      // Le minuteur et la prise ne reprennent pas : au retour, on n'est plus en place. La caméra s'éteint dans tous les cas.
      if (onAir(step)) return backToReady(state, "interrupted", now);
      return step === "ready" && state.live ? { ...state, live: false } : state;
    case "back":
      return cameraOn(step) && !state.live ? { ...state, session: state.session + 1, since: now, notice: state.notice === "camera" ? null : state.notice } : state;
    case "gone":
      return step === "take" ? backToReady(state, "gone", now) : state;
  }
}

function tick(state: Filming, now: number): Filming {
  const passed = Math.max(0, now - state.since);
  switch (state.step) {
    case "ready":
      return waitsForCamera(state) && passed >= CAMERA_WAIT_MS ? { ...state, notice: "camera" } : state;
    case "countdown": {
      if (!state.live) return passed >= CAMERA_WAIT_MS ? backToReady(state, "camera", now) : state;
      if (passed >= COUNTDOWN_SECONDS * 1000) return { ...state, step: "recording", since: now, seconds: TAKE_SECONDS };
      return counted(state, COUNTDOWN_SECONDS - Math.floor(passed / 1000));
    }
    case "recording":
      if (passed >= TAKE_SECONDS * 1000 + FILE_WAIT_MS) return backToReady(state, "failed", now);
      return counted(state, Math.max(0, TAKE_SECONDS - Math.floor(passed / 1000)));
    case "saving":
      return passed >= FILE_WAIT_MS ? backToReady(state, "failed", now) : state;
    default:
      return state;
  }
}

/** Le même objet tant que rien ne change à l'écran : l'heure passe dix fois par seconde, le dessin non. */
function counted(state: Filming, seconds: number): Filming {
  return seconds === state.seconds ? state : { ...state, seconds };
}

/** « Terminer » : à partir de 3 secondes filmées. */
export function canStop(state: Filming): boolean {
  return state.step === "recording" && state.seconds <= TAKE_SECONDS - TAKE_MIN_SECONDS;
}

/** Elle s'allume, et peut encore ne pas venir ; ce qui s'était dit d'une prise précédente n'y change rien. */
function waitsForCamera(state: Filming): boolean {
  return state.step === "ready" && !state.live && state.notice !== "camera";
}

/** L'heure est à relire : quelque chose se compte, ou la caméra se fait attendre. */
export function needsClock(state: Filming): boolean {
  return onAir(state.step) || waitsForCamera(state);
}

/** Ce que VoiceOver dit du compte : tout ne tient pas en une seconde, donc les trois dernières seulement ; pendant la prise, la
 * moitié. null : rien. */
export function spokenCount(state: Filming): "countdown" | "half" | null {
  if (state.step === "countdown" && state.seconds <= 3) return "countdown";
  return state.step === "recording" && state.seconds === TAKE_SECONDS / 2 ? "half" : null;
}

/** L'avancée du trait de l'attente après `waited` ms : vite au début, puis de moins en moins, jamais au bout. La durée d'une
 * vidéo n'est pas connue d'avance ; revenu plus tard, le trait est là où il en serait. */
export function waitShare(waited: number): number {
  return 0.96 * (1 - Math.exp(-Math.max(0, waited) / 70_000));
}
