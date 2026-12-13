// Build 9, lot 2 (« l'image cherchée ») : la logique de la prise d'image dans
// le lecteur officiel, sans React Native ni module natif (tout est passé en
// paramètre). Utilisée par lib/player-capture.ts, et (fin du fichier) par
// l'écran du lecteur officiel de TikTok (lot « TikTok officiel »).
//
// L'ordre (décision du fondateur du 8 décembre 2026, « redessin puis
// script ») :
//   - vidéo : le redessin de la vue web par l'iPhone ("redraw"), puis, si la
//     page porte le script du canevas, le canevas + l'instantané ("canvas"),
//     puis { error: "needs_screenshot" } : l'écran mène au guide de capture
//     (capture d'écran faite par la personne) ;
//   - photo : l'instantané ("snapshot", une photo est une image ordinaire de
//     la page), puis le redessin, puis le guide.
// Chaque image écrite est contrôlée (noire, ou fond flou d'une vidéo TikTok
// absente : player-snapshot.ts) ; refusée, elle est effacée et la méthode
// suivante est essayée.
//
// Effacement (plan du build 9, 3.1) : une seule image posée non cherchée à la
// fois. Une nouvelle prise rend la précédente obsolète (elle ne montre plus
// l'instant affiché) : elle est effacée, que la nouvelle réussisse ou non
// (le module natif l'efface dès que la nouvelle est écrite, `replaces`). La
// reprise de la lecture et la sortie de l'écran l'effacent aussi (clear). Une
// image cherchée n'est plus jamais effacée par une prise ni par clear : elle
// suit la règle d'aujourd'hui, gardée jusqu'à « Fermer »
// (KEEP_SEARCHED_IMAGE_UNTIL_CLOSE, lib/spot-flags.ts), où close() l'efface
// aussi. Une prise dépassée (une autre a commencé, ou clear) est effacée dès
// qu'elle arrive et rend { error: "cancelled" }.
//
// Aucune prise si l'app n'est pas au premier plan ({ error: "inactive" }).
// Statistique : une par méthode essayée (player_capture : plateforme, méthode,
// issue, durée), jamais l'image, l'adresse, l'instant ni la publication.
// Imports relatifs : fichier testé par vitest.
import type { PlayerPlatform } from "./player-link";

export type CaptureMethod = "redraw" | "canvas" | "snapshot";
export const CAPTURE_METHODS: readonly CaptureMethod[] = ["redraw", "canvas", "snapshot"];
/** Ce que montre le lecteur : une vidéo, ou une photo (diaporama TikTok, carrousel Instagram). */
export type CaptureKind = "video" | "photo";
/** Issue d'une méthode essayée (statistique player_capture). */
export type CaptureOutcome = "ok" | "blank" | "blurry" | "failed" | "timeout";
export const CAPTURE_OUTCOMES: readonly CaptureOutcome[] = ["ok", "blank", "blurry", "failed", "timeout"];
/** Raison du refus d'une méthode : une issue, ou « rien n'a été tenté » (module absent, app en arrière-plan). */
export type CaptureFailure = Exclude<CaptureOutcome, "ok"> | "inactive" | "unavailable";

/** Zone du lecteur à prendre, en points, dans le repère de la vue du lecteur (EmbeddedPlayer). */
export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CAPTURE_TIMINGS = {
  /** Une méthode native qui n'a rien rendu en 4 s est abandonnée (son image, si elle arrive, est effacée). */
  nativeMs: 4_000,
  /** Le canevas doit être posé (et peint) en 0,8 s, sinon l'app passe à la suite. */
  canvasReadyMs: 800,
} as const;

export interface CaptureInput {
  viewTag: number;
  platform: PlayerPlatform;
  kind?: CaptureKind;
  /** null ou absente : toute la vue du lecteur. */
  rect?: CaptureRect | null;
  /** L'image posée précédente, effacée par le module natif dès que la nouvelle est écrite. */
  replaces?: string | null;
  /** Build 10 : cette prise ne sert plus (une plus récente est partie, ou l'image a été jetée) : une méthode qui
   * reprend son image plusieurs fois (photos TikTok, au repos) s'arrête là. */
  stale?: () => boolean;
}

export type AttemptResult = { ok: true; uri: string; width: number; height: number } | { ok: false; reason: CaptureFailure };

/** Une méthode de prise d'image (lot « TikTok officiel » : snapshotCapture ; lot 2 : redrawCapture, canvasCapture). */
export interface PlayerCapture {
  readonly method: CaptureMethod;
  capture(input: CaptureInput): Promise<AttemptResult>;
}

export type CaptureFrameResult =
  | { uri: string; width: number; height: number; method: CaptureMethod }
  | { error: "needs_screenshot" | "inactive" | "cancelled" };

/** L'ordre des méthodes. `canvasReady` : la vue web porte le script du canevas (lib/player-canvas.ts). */
export function captureOrder(kind: CaptureKind, canvasReady: boolean): CaptureMethod[] {
  if (kind === "photo") return ["snapshot", "redraw"];
  return canvasReady ? ["redraw", "canvas"] : ["redraw"];
}

/** Zone lisible (nombres finis, largeur et hauteur positives), arrondie au dixième de point ; sinon null (toute la vue). */
export function cleanRect(rect: CaptureRect | null | undefined): CaptureRect | null {
  if (!rect) return null;
  const values = [rect.x, rect.y, rect.width, rect.height];
  if (!values.every((value) => typeof value === "number" && Number.isFinite(value))) return null;
  if (rect.width <= 0 || rect.height <= 0) return null;
  const round = (value: number) => Math.round(value * 10) / 10;
  return { x: round(Math.max(0, rect.x)), y: round(Math.max(0, rect.y)), width: round(rect.width), height: round(rect.height) };
}

/** Erreur du pont (player-snapshot.ts) → raison. « blank_frame » et « blurry_frame » viennent des contrôles ;
 * ERR_APP_NOT_ACTIVE du module natif (app pas au premier plan). Tout le reste : « failed ». */
export function failureOf(error: unknown): CaptureFailure {
  const message = error instanceof Error ? error.message : "";
  const code = typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : "";
  if (message === "blank_frame") return "blank";
  if (message === "blurry_frame") return "blurry";
  if (code === "ERR_APP_NOT_ACTIVE") return "inactive";
  return "failed";
}

/** Le canevas posé, puis l'instantané de la zone, puis le canevas retiré (toujours). `freeze` et `release` viennent
 * du canal (lib/player-canvas.ts). */
export function canvasCaptureWith(
  channel: { freeze(timeoutMs: number): Promise<{ ok: true } | { ok: false; reason: string }>; release(): void },
  snapshot: PlayerCapture
): PlayerCapture {
  return {
    method: "canvas",
    async capture(input) {
      const frozen = await channel.freeze(CAPTURE_TIMINGS.canvasReadyMs);
      if (!frozen.ok) {
        channel.release();
        return { ok: false, reason: frozen.reason === "timeout" ? "timeout" : "failed" };
      }
      try {
        return await snapshot.capture({ ...input, kind: "video" });
      } finally {
        channel.release();
      }
    },
  };
}

// ---- Une seule image posée non cherchée ----

export interface PosedImageKeeper {
  /** Une nouvelle image posée : la précédente (non cherchée) est effacée. */
  pose(uri: string): void;
  /** L'image posée part à la recherche : plus jamais effacée par pose ni clear ; close l'efface. */
  searched(uri: string): void;
  /** Lecture reprise, sortie de l'écran : l'image posée non cherchée est effacée. */
  clear(): void;
  /** « Fermer » : tout est effacé, image cherchée comprise. */
  close(): void;
  /** L'image posée non cherchée, s'il y en a une. */
  current(): string | null;
}

export function createPosedImageKeeper(discard: (uri: string) => void): PosedImageKeeper {
  let posed: string | null = null;
  const searchedUris = new Set<string>();
  const drop = (uri: string | null) => {
    if (uri && !searchedUris.has(uri)) discard(uri);
  };
  return {
    pose(uri) {
      if (posed !== uri) drop(posed);
      posed = uri;
    },
    searched(uri) {
      searchedUris.add(uri);
      if (posed === uri) posed = null;
    },
    clear() {
      drop(posed);
      posed = null;
    },
    close() {
      drop(posed);
      posed = null;
      for (const uri of searchedUris) discard(uri);
      searchedUris.clear();
    },
    current() {
      return posed;
    },
  };
}

// ---- L'enchaînement ----

export interface FrameCapturerDeps {
  /** L'app est au premier plan (AppState « active »). */
  appActive(): boolean;
  now(): number;
  discard(uri: string): void;
  /** Une méthode essayée (statistique player_capture). */
  report(attempt: { link_platform: PlayerPlatform; method: CaptureMethod; outcome: CaptureOutcome; ms: number }): void;
  /** Délai donné à une méthode (CAPTURE_TIMINGS.nativeMs par défaut ; les tests le raccourcissent). */
  timeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface FrameRequest {
  viewTag: number | null;
  platform: PlayerPlatform;
  kind: CaptureKind;
  rect: CaptureRect | null;
  /** Les méthodes à essayer, dans l'ordre (captureOrder). */
  captures: PlayerCapture[];
}

export interface FrameCapturer {
  capture(request: FrameRequest): Promise<CaptureFrameResult>;
  /** L'image rendue par la DERNIÈRE prise part à la recherche (une prise en cours est annulée). */
  searched(uri: string): void;
  clear(): void;
  close(): void;
  current(): string | null;
}

/** Une méthode, bornée dans le temps : au-delà, « timeout », et l'image arrivée trop tard est effacée. */
function attemptWithin(capture: PlayerCapture, input: CaptureInput, deps: FrameCapturerDeps): Promise<AttemptResult> {
  const limit = deps.timeoutMs ?? CAPTURE_TIMINGS.nativeMs;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimer(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, reason: "timeout" });
    }, limit);
    capture.capture(input).then(
      (result) => {
        if (settled) {
          if (result.ok) deps.discard(result.uri);
          return;
        }
        settled = true;
        clearTimer(timer);
        resolve(result);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimer(timer);
        resolve({ ok: false, reason: "failed" });
      }
    );
  });
}

export function createFrameCapturer(deps: FrameCapturerDeps): FrameCapturer {
  const keeper = createPosedImageKeeper(deps.discard);
  let generation = 0;

  return {
    async capture(request) {
      generation += 1;
      const mine = generation;
      const stale = () => mine !== generation;
      const finish = (error: "needs_screenshot" | "inactive"): CaptureFrameResult => {
        if (stale()) return { error: "cancelled" };
        // L'image posée précédente ne montre plus l'instant affiché.
        keeper.clear();
        return { error };
      };
      if (request.viewTag === null) return finish("needs_screenshot");
      for (const capture of request.captures) {
        if (stale()) return { error: "cancelled" };
        if (!deps.appActive()) return finish("inactive");
        const started = deps.now();
        const result = await attemptWithin(
          capture,
          { viewTag: request.viewTag, platform: request.platform, kind: request.kind, rect: request.rect, replaces: keeper.current(), stale },
          deps
        );
        if (result.ok) {
          deps.report({ link_platform: request.platform, method: capture.method, outcome: "ok", ms: deps.now() - started });
          if (stale()) {
            deps.discard(result.uri);
            return { error: "cancelled" };
          }
          keeper.pose(result.uri);
          return { uri: result.uri, width: result.width, height: result.height, method: capture.method };
        }
        if (result.reason === "inactive") return finish("inactive");
        if (result.reason !== "unavailable") deps.report({ link_platform: request.platform, method: capture.method, outcome: result.reason, ms: deps.now() - started });
      }
      return finish("needs_screenshot");
    },
    searched(uri) {
      // L'image part à la recherche : une prise encore en cours est dépassée (son image ne sera pas posée).
      generation += 1;
      keeper.searched(uri);
    },
    clear() {
      generation += 1;
      keeper.clear();
    },
    close() {
      generation += 1;
      keeper.close();
    },
    current() {
      return keeper.current();
    },
  };
}

// ---- Lot « TikTok officiel » : la première réalisation, l'instantané d'aujourd'hui (OfficialSpot) ----
// Réunies ici à l'assemblage du build 9 (le lot 2 et le lot « TikTok officiel » créaient chacun lib/player-capture.ts ;
// le fichier du lot 2 est gardé, et les règles pures de l'écran TikTok rejoignent ce fichier pur, avec la même
// interface PlayerCapture et le même gardien d'image posée). L'écran du lecteur officiel de TikTok
// (components/official-spot.tsx) enveloppe l'instantané d'aujourd'hui (lib/player-snapshot.ts : module natif local,
// pause des médias de la vue web puis photo de la vue ; contrôles noir, blanc et flou inchangés) ; aucune requête
// réseau, aucun fichier de la plateforme : la photo de ce que la vue web affiche. L'image réellement cherchée passe au
// brouillon de la recherche (beginFromPhoto, discardImageAfterSearch), qui l'efface à « Fermer »
// (KEEP_SEARCHED_IMAGE_UNTIL_CLOSE, lib/spot-flags.ts) ; le dossier des instantanés est vidé à chaque lancement
// (lib/player-snapshot-files.ts). Aucune prise tant que l'app n'est pas au premier plan (AppState « active ») et
// l'écran visible : sinon la vue web serait photographiée par le repeint logiciel, l'image serait noire ou fausse.

/** Ce que l'instantané d'aujourd'hui donne (lib/player-snapshot.ts) : sa présence dans l'app, et la prise elle-même,
 * qui lève « blank_frame » (noire, blanche, illisible) ou « blurry_frame » (floue, TikTok seulement). */
export interface SnapshotPort {
  available: boolean;
  snapshot(viewTag: number, platform: PlayerPlatform): Promise<{ uri: string; width: number; height: number }>;
}

/** L'erreur de l'instantané → la raison de l'échec. */
export function snapshotFailure(error: unknown): "blank" | "blurry" | "failed" {
  const message = error instanceof Error ? error.message : "";
  if (message === "blank_frame") return "blank";
  if (message === "blurry_frame") return "blurry";
  return "failed";
}

/** La première réalisation : l'instantané d'aujourd'hui, ses contrôles tels quels. */
export function createSnapshotCapture(port: SnapshotPort): PlayerCapture {
  return {
    method: "snapshot",
    async capture({ viewTag, platform }) {
      if (!port.available) return { ok: false, reason: "unavailable" };
      try {
        const shot = await port.snapshot(viewTag, platform);
        return { ok: true, uri: shot.uri, width: shot.width, height: shot.height };
      } catch (error) {
        return { ok: false, reason: snapshotFailure(error) };
      }
    },
  };
}

/** Une prise est-elle permise ? L'app au premier plan et l'écran visible, seulement. */
export function captureAllowed(input: { appState: string; focused: boolean }): boolean {
  return input.appState === "active" && input.focused;
}

/** Cet arrêt confirmé (`still`, lib/tiktok-official.ts) attend-il son image posée ? Pas s'il l'a déjà (`posedStill`),
 * ni si l'image a été jetée pendant ce même arrêt (`droppedStill` : saut, fin d'un glissé, lecture, autre photo) :
 * l'image peinte n'est pas encore la bonne, on attend l'arrêt suivant (le saut en file, la pause, la photo montrée). */
export function stillWantsImage(input: { still: number; posedStill: number | null; droppedStill: number | null }): boolean {
  return input.still !== input.posedStill && input.still !== input.droppedStill;
}
