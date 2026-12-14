// Build 9, lot 2 (« l'image cherchée ») : l'interface PlayerCapture, utilisée
// par l'écran du lecteur officiel (lot « TikTok officiel », OfficialSpot, et
// le lot Instagram qui suit). Quand la personne met en pause, l'écran appelle
//
//   const result = await captureFrame({ viewRef: frameRef, rect, platform, kind, canvas });
//   // → { uri, width, height, method }   l'image à poser exactement sur le lecteur
//   // → { error: "needs_screenshot" }    toutes les méthodes ont échoué : le guide de capture
//   // → { error: "inactive" }            app pas au premier plan : rien n'est pris (l'écran reprendra au retour)
//   // → { error: "cancelled" }           une prise plus récente (ou clearPosedImage) l'a remplacée
//
// - viewRef : le conteneur natif du lecteur (prop frameRef d'EmbeddedPlayer) ;
// - rect : la zone à prendre, en points, dans ce conteneur (absente : tout le
//   lecteur, ce que veut TikTok : logo et colonne compris, comme à l'écran) ;
// - kind : "video" (par défaut) ou "photo" ;
// - canvas : le canal du canevas (createCanvasChannel, lib/player-canvas.ts),
//   SEULEMENT si la vue web porte le script du canevas (EmbeddedPlayer :
//   frameScript={joinFrameScripts(…, canvasFrameScript(origine))} et
//   captureChannel={canal}) ; sans lui, le canevas n'est pas essayé.
// Ordre, contrôles, effacement : lib/player-capture-rules.ts. Puis :
//   markSearched(uri)   l'image rendue par le DERNIER captureFrame part à la
//                       recherche (gardée jusqu'à « Fermer » ; une prise en
//                       cours est annulée) ;
//   clearPosedImage()   lecture reprise, sortie de l'écran ;
//   closeCaptures()     « Fermer ».
//
// Build 9 (lot « branchement ») : branché dans l'écran du lecteur officiel (components/official-spot.tsx, un preneur
// d'images par écran) ; la route de développement dev/capture-essai
// essaie les trois méthodes sur un vrai iPhone. Aucun appel réseau, aucun
// fichier de la plateforme : l'image est prise sur le téléphone. Le module
// natif n'est appelé que par son pont (lib/player-snapshot.ts).
import type { RefObject } from "react";
import { AppState, findNodeHandle, type View } from "react-native";
import { track } from "./analytics";
import type { CanvasChannel } from "./player-canvas";
import {
  canvasCaptureWith,
  captureOrder,
  cleanRect,
  createFrameCapturer,
  failureOf,
  type CaptureFrameResult,
  type CaptureKind,
  type CaptureMethod,
  type CaptureOutcome,
  type CaptureRect,
  type FrameCapturer,
  type PlayerCapture,
} from "./player-capture-rules";
import type { PlayerPlatform } from "./player-link";
import {
  FreezeError,
  captureAvailable,
  capturePlayer,
  freezePlayer,
  holdPlayerFrame,
  playerFreezeAvailable,
  releasePlayerFrame,
  snapshotAvailable,
  snapshotPlayer,
  type NativeCaptureMethod,
} from "./player-snapshot";
import { discardLocalFile } from "./video-frames";

export {
  CAPTURE_METHODS,
  CAPTURE_OUTCOMES,
  CAPTURE_TIMINGS,
  captureOrder,
  createPosedImageKeeper,
  type CaptureFrameResult,
  type CaptureKind,
  type CaptureMethod,
  type CaptureOutcome,
  type CaptureRect,
  type PlayerCapture,
  type PosedImageKeeper,
} from "./player-capture-rules";

/** Une méthode du module natif, sur la zone demandée, l'image posée précédente effacée. */
function nativeCapture(method: NativeCaptureMethod, live = false, settle = false): PlayerCapture {
  return {
    method,
    async capture(input) {
      if (!captureAvailable) {
        // App installée avant le build 9 (mise à jour du JS seulement) : l'instantané d'avant, de toute la vue.
        if (method !== "snapshot" || !snapshotAvailable) return { ok: false, reason: "unavailable" };
        try {
          return { ok: true, ...(await snapshotPlayer(input.viewTag, input.platform)) };
        } catch (error) {
          return { ok: false, reason: failureOf(error) };
        }
      }
      try {
        const image = await capturePlayer({
          viewTag: input.viewTag,
          rect: cleanRect(input.rect),
          method,
          replaces: input.replaces ?? null,
          platform: input.platform,
          kind: input.kind ?? "video",
          live,
          settle,
          abandoned: input.stale,
        });
        return { ok: true, ...image };
      } catch (error) {
        return { ok: false, reason: failureOf(error) };
      }
    },
  };
}

/** Le redessin de la vue web par l'iPhone (méthode principale des vidéos). */
export const redrawCapture: PlayerCapture = nativeCapture("redraw");
/** L'instantané (photos, témoin, et dernière étape du canevas). */
export const snapshotCapture: PlayerCapture = nativeCapture("snapshot");
/** Le canevas posé par le script de l'app, puis l'instantané, puis le canevas retiré. */
export function canvasCapture(channel: CanvasChannel): PlayerCapture {
  return canvasCaptureWith(channel, snapshotCapture);
}

/** Les méthodes, dans l'ordre (captureOrder), prêtes à être essayées. */
export function capturesFor(kind: CaptureKind, canvas: CanvasChannel | null | undefined, live = false, settle = false): PlayerCapture[] {
  return captureOrder(kind, !!canvas).map((method: CaptureMethod) => {
    // Build 10 : la musique d'un diaporama joue (lancée par le membre) : la photo est prise sans l'arrêter ; une photo
    // TikTok n'est gardée que lorsque le lecteur ne glisse plus (`settle`).
    if ((live || settle) && method !== "canvas") return nativeCapture(method, live, settle);
    if (method === "redraw") return redrawCapture;
    if (method === "snapshot") return snapshotCapture;
    return canvasCapture(canvas as CanvasChannel);
  });
}

/** Un « preneur d'images » : une seule image posée non cherchée à la fois (lib/player-capture-rules.ts).
 * `onAttempt` : chaque méthode essayée, en plus de la statistique (route de développement). */
export function createPlayerCapturer(onAttempt?: (attempt: { method: CaptureMethod; outcome: CaptureOutcome; ms: number }) => void): FrameCapturer {
  return createFrameCapturer({
    appActive: () => AppState.currentState === "active",
    now: () => Date.now(),
    discard: discardLocalFile,
    report: (attempt) => {
      track("player_capture", attempt);
      onAttempt?.(attempt);
    },
  });
}

const shared = createPlayerCapturer();

export interface CaptureFrameInput {
  /** Le conteneur natif du lecteur (prop frameRef d'EmbeddedPlayer). */
  viewRef: RefObject<View | null>;
  /** Zone à prendre, en points, dans ce conteneur ; absente : tout le lecteur. */
  rect?: CaptureRect | null;
  platform: PlayerPlatform;
  kind?: CaptureKind;
  /** Le canal du canevas, seulement si la vue web porte son script. */
  canvas?: CanvasChannel | null;
  /** Build 10 : sans arrêter les médias de la vue web (la musique d'un diaporama continue). */
  live?: boolean;
  /** Build 10, photos TikTok : l'image n'est gardée que lorsque le lecteur ne bouge plus (il fait glisser ses photos). */
  settle?: boolean;
}

/** Le numéro du conteneur natif du lecteur (null : pas encore à l'écran). */
export function viewTagOf(viewRef: RefObject<View | null>): number | null {
  const view = viewRef.current;
  const viewTag = view ? findNodeHandle(view) : null;
  return typeof viewTag === "number" ? viewTag : null;
}

/** L'image du lecteur en pause : redessin, puis canevas (si permis), puis { error: "needs_screenshot" }. */
export function captureFrame(input: CaptureFrameInput, capturer: FrameCapturer = shared): Promise<CaptureFrameResult> {
  const kind = input.kind ?? "video";
  return capturer.capture({ viewTag: viewTagOf(input.viewRef), platform: input.platform, kind, rect: cleanRect(input.rect), captures: capturesFor(kind, input.canvas, input.live === true, input.settle === true) });
}

/** L'image posée part à la recherche : elle n'est plus effacée par une prise ni par clearPosedImage. */
export function markSearched(uri: string, capturer: FrameCapturer = shared): void {
  capturer.searched(uri);
}

/** Lecture reprise, sortie de l'écran : l'image posée non cherchée est effacée, une prise en cours est annulée. */
export function clearPosedImage(capturer: FrameCapturer = shared): void {
  capturer.clear();
}

/** « Fermer » : toutes les images de ce preneur sont effacées, image cherchée comprise. */
export function closeCaptures(capturer: FrameCapturer = shared): void {
  capturer.close();
}

// ---- Build 10 : la pause tenue d'une vidéo TikTok ----

/** Le module natif du build 10 est-il là (pause en un seul geste, vue figée) ? */
export function freezeAvailable(): boolean {
  return playerFreezeAvailable();
}

/** LA PAUSE d'une vidéo TikTok : d'un seul geste, le téléphone arrête la vidéo, prend l'image nette au même instant
 * (avant les vidéos suggérées de TikTok) et pose la vue figée sur le lecteur. L'image suit les règles de toute image
 * posée (une seule à la fois, contrôles, statistique « redraw »). `held` : la vue figée est posée, que l'image soit
 * bonne ou non. */
export async function freezeFrame(
  input: { viewRef: RefObject<View | null>; platform: PlayerPlatform },
  capturer: FrameCapturer = shared
): Promise<CaptureFrameResult & { held: boolean; screen: boolean }> {
  let held = false;
  // L'image est celle de l'ÉCRAN (le lecteur tel qu'il jouait), pas le redessin de la page en pause.
  let screen = false;
  const frozen: PlayerCapture = {
    method: "redraw",
    async capture(request) {
      try {
        const image = await freezePlayer({ viewTag: request.viewTag, rect: cleanRect(request.rect), full: true, replaces: request.replaces ?? null, platform: request.platform });
        held = image.held;
        screen = image.screen;
        return { ok: true, uri: image.uri, width: image.width, height: image.height };
      } catch (error) {
        if (error instanceof FreezeError) held = error.held;
        return { ok: false, reason: failureOf(error) };
      }
    },
  };
  const result = await capturer.capture({ viewTag: viewTagOf(input.viewRef), platform: input.platform, kind: "video", rect: null, captures: [frozen] });
  return { ...result, held, screen };
}

/** La vue figée seule, sans image (app « en retrait » mais encore à l'écran : capture d'écran d'iOS, Centre de
 * contrôle) : elle cache les vidéos suggérées de TikTok le temps que l'app revienne. true : elle est posée. */
export async function holdFrame(viewRef: RefObject<View | null>): Promise<boolean> {
  const viewTag = viewTagOf(viewRef);
  return viewTag === null ? false : holdPlayerFrame(viewTag);
}

/** La vue figée s'en va (fondu de `fadeMs` millisecondes ; 0 : d'un coup). */
export function releaseHeldFrame(viewRef: RefObject<View | null>, fadeMs: number): void {
  const viewTag = viewTagOf(viewRef);
  if (viewTag !== null) void releasePlayerFrame(viewTag, fadeMs);
}
