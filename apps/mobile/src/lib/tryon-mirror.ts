// Le moteur du miroir de l'essayage (croquis « mcompte », « direct », « fini », validés par le fondateur le 30 décembre 2026) :
// ce qui se passe de « Allumer le miroir » jusqu'aux photos gardées. Sans écran ni module natif : l'heure, les appels au
// serveur, le service du direct (lib/mirror-link.ts) et la prise d'image lui sont donnés, tout se teste
// (tests/tryon-mirror.test.ts).
//
// L'ORDRE, pour ne perdre aucune seconde et n'attendre qu'une fois : la caméra s'allume (sur l'iPhone seulement, rien ne part),
// puis le minuteur de 5 secondes, sur sa propre image ; à zéro seulement, le direct est demandé au serveur, puis ouvert.
// Demandé pendant le minuteur, un direct annulé avant zéro serait payé en entier par le service, et compté au membre dès la
// deuxième fois ; demandé après, « Le miroir s'allume… » dure le temps de la connexion, pendant qu'il se voit déjà. Et jamais
// demandé si la caméra n'a montré aucune image : l'iPhone peut la dire allumée alors qu'une autre app la tient. Le temps du
// membre se décompte au premier signe de vie : envoyé quand l'image modifiée est à l'écran, 3 secondes après la connexion au
// plus tard. Accordé mais jamais allumé, un direct peut tout de même être compté par le serveur : c'est dit (`counted`).
//
// CE QUI NE DOIT JAMAIS ARRIVER : deux directs à la fois ; un direct rouvert tout seul ; une caméra ou un direct encore ouvert
// une fois l'écran quitté ; un direct dont la fin n'est pas dite au serveur. Toutes les sorties passent par `cut`. La fin qui
// n'a pas pu partir est retenue hors de la mémoire (l'identifiant seul) et redite à la prochaine ouverture : c'est le serveur
// qui compte les secondes, l'app n'en invente jamais.
// Imports relatifs : fichier lu par vitest.
import type { TryonLiveBeatResponse, TryonLiveEndResponse, TryonLivePieceResponse, TryonLiveStartResponse } from "@monapp/shared-types";
import { MirrorCameraDenied, type MirrorCamera, type MirrorGarment, type MirrorLink, type MirrorProvider } from "./mirror-link";
import { isPassing, LIVE_BEAT_MS, liveFailureOf, type LiveFailure } from "./tryon-live-flow";
import type { OpenMirror } from "./tryon-open-mirror";

const SECOND = 1000;
export const COUNTDOWN_FROM = 5;
export const PICTURES_MAX = 5;
/** Le membre est prévenu quand il lui reste ce temps (secondes). */
export const WARN_AT = [60, 10] as const;
/** Connecté : le premier signe de vie part au plus tard après ce délai, même sans image. */
const FIRST_BEAT_MS = 3 * SECOND;
/** Sans aucune image au bout de ce temps, le miroir s'éteint. */
const NO_PICTURE_MS = 12 * SECOND;
/** À zéro, le temps encore laissé à la caméra pour montrer sa première image (elle a déjà eu tout le minuteur). */
const CAMERA_MS = 2 * SECOND;
/** Le temps laissé à la connexion. */
const CONNECT_MS = 25 * SECOND;
/** Tant de signes de vie sans réponse à la suite (15 s) : le serveur ne nous voit plus, on éteint. */
const MISSED_BEATS = 3;
/** On n'attend pas une photo plus que cela avant de changer de pièce ou d'éteindre. */
const SHOT_MS = 400;
/** La pièce acceptée par le service met un instant à paraître : jusque-là, l'ancienne est encore à l'écran. */
const APPEAR_MS = 500;
/** L'horloge de l'app et celle du serveur (qui arrondit à la seconde) : on ne corrige qu'au-delà, le compteur ne sautille pas. */
const DRIFT_MS = 1.5 * SECOND;
/** Avant un nouveau direct, la fin d'un précédent, encore à dire. */
const LEFTOVER_MS = 6 * SECOND;
/** La fin, redemandée si le réseau manque. */
const END_WAITS_MS = [0, 1.5 * SECOND, 4 * SECOND, 10 * SECOND];

export type MirrorPhase = "off" | "opening" | "countdown" | "connecting" | "live" | "done";

/** Pourquoi le miroir s'est éteint : la croix, le temps écoulé, l'app quittée (ou l'iPhone verrouillé, un appel), la
 * connexion perdue. */
export type MirrorEnd = "member" | "time" | "away" | "lost";

/** Ce qui a empêché le miroir de s'allumer. */
export type MirrorTrouble = { kind: "denied" } | { kind: "camera" } | { kind: "link" } | { kind: "server"; failure: LiveFailure };

export interface MirrorShot {
  /** JPEG en base64, la mention « Image modifiée par IA » gravée. */
  base64: string;
  width: number;
  height: number;
}

export interface MirrorPicture extends MirrorShot {
  id: string;
  itemId: string;
  /** Prise toute seule en quittant une pièce : « une image de chaque pièce essayée ». Le membre en prend une : elle la
   * remplace. */
  auto: boolean;
}

export interface MirrorState {
  phase: MirrorPhase;
  /** 5, 4, 3, 2, 1 pendant le minuteur. */
  count: number;
  /** L'image de la caméra, puis l'image modifiée (adresses pour la vue du direct). */
  local: string | null;
  remote: string | null;
  /** L'image modifiée est à l'écran. */
  shown: boolean;
  /** La pièce portée. */
  itemId: string | null;
  /** La pièce demandée, en route. */
  changing: string | null;
  /** Les secondes avant que le miroir s'éteigne tout seul. */
  left: number | null;
  shooting: boolean;
  pictures: readonly MirrorPicture[];
  /** Le dernier direct : `seconds`, ce que le serveur a compté (null : pas encore dit, ou illisible). */
  end: { why: MirrorEnd; seconds: number | null; maxSeconds: number } | null;
  trouble: MirrorTrouble | null;
  /** Le direct accordé dure au plus tant de secondes ; null avant la réponse du serveur. */
  maxSeconds: number | null;
  /** Un direct accordé qui ne s'est jamais allumé, et que le serveur a compté quand même : ses secondes. */
  counted: number | null;
}

export type MirrorNews =
  /** Il reste `seconds` : dit une fois à 60 s et une fois à 10 s. */
  | { kind: "left"; seconds: number }
  /** Cette pièce n'a pas pu être posée : celle d'avant reste. */
  | { kind: "refused"; itemId: string; failure: LiveFailure }
  /** Le serveur a compté un direct ; `remaining` : les secondes du mois (null : à relire). */
  | { kind: "counted"; remaining: number | null };

export interface MirrorDeps {
  provider: MirrorProvider;
  api: {
    start: (itemId: string) => Promise<TryonLiveStartResponse>;
    beat: (eventId: string) => Promise<TryonLiveBeatResponse>;
    end: (eventId: string) => Promise<TryonLiveEndResponse>;
    change: (eventId: string, itemId: string) => Promise<TryonLivePieceResponse>;
  };
  /** Une image fixe du direct. null : l'app installée ne sait pas la prendre. */
  shoot: ((feed: string) => Promise<MirrorShot | null>) | null;
  /** Le direct ouvert, retenu hors de la mémoire : son identifiant, jamais le jeton. */
  memo: OpenMirror;
  /** Une heure qui ne recule jamais, et un minuteur (rend de quoi l'annuler). */
  clock: { now: () => number; after: (run: () => void, ms: number) => () => void };
  tell: (news: MirrorNews) => void;
}

export interface Mirror {
  state: () => MirrorState;
  subscribe: (listener: () => void) => () => void;
  /** « Allumer le miroir » avec cette pièce. Sans effet si le miroir est déjà allumé. */
  turnOn: (itemId: string) => Promise<void>;
  /** La croix : éteint. Une photo de la pièce portée est gardée au passage, si l'on n'en a pas pris. */
  turnOff: () => Promise<void>;
  /** Tout de suite, sans photo : l'app quittée, l'écran fermé, la connexion perdue. */
  cut: (why: MirrorEnd) => void;
  /** Une autre pièce, sans nouveau direct. */
  wear: (itemId: string) => Promise<void>;
  takePicture: () => Promise<"kept" | "full" | "failed" | null>;
  removePicture: (id: string) => void;
  /** La vue a reçu la première image de la caméra. */
  cameraShown: () => void;
  /** La vue a reçu la première image modifiée. */
  pictureShown: () => void;
  /** Des photos au premier écran, les photos gardées. `photos` : l'inverse. */
  back: (to: "off" | "photos") => void;
  /** L'écran est quitté : plus aucune photo en mémoire. */
  forget: () => void;
  /** Redit la fin d'un direct qu'un arrêt brutal ou une coupure a laissée en suspens. */
  recover: () => Promise<void>;
}

/** Un allumage, de l'appui jusqu'à la sortie. */
interface Run {
  over: boolean;
  leaving: boolean;
  camera: MirrorCamera | null;
  /** La caméra a montré une image ; `onSeen` : qui l'attend. */
  seen: boolean;
  onSeen: () => void;
  link: MirrorLink | null;
  eventId: string | null;
  maxSeconds: number;
  /** L'instant où le miroir s'éteindra ; null avant le premier signe de vie. */
  deadline: number | null;
  missed: number;
  warned: Set<number>;
  /** Les pièces déjà données par le serveur pendant ce direct. */
  garments: Map<string, MirrorGarment>;
  /** Une photo en cours. */
  shot: Promise<unknown> | null;
  abort: AbortController;
  cancels: Set<() => void>;
}

const OFF: MirrorState = { phase: "off", count: COUNTDOWN_FROM, local: null, remote: null, shown: false, itemId: null, changing: null, left: null, shooting: false, pictures: [], end: null, trouble: null, maxSeconds: null, counted: null };

/** Les photos avec celle-ci en plus, 5 au plus ; null : plus de place. Une photo prise par le membre remplace celle prise
 * toute seule pour la même pièce ; à 5, elle en prend la place de la plus ancienne prise toute seule. */
export function withPicture(pictures: readonly MirrorPicture[], added: MirrorPicture): MirrorPicture[] | null {
  if (added.auto) return pictures.length < PICTURES_MAX && !pictures.some((picture) => picture.itemId === added.itemId) ? [...pictures, added] : null;
  const same = pictures.findIndex((picture) => picture.auto && picture.itemId === added.itemId);
  if (same >= 0) return pictures.map((picture, index) => (index === same ? added : picture));
  if (pictures.length < PICTURES_MAX) return [...pictures, added];
  const oldest = pictures.findIndex((picture) => picture.auto);
  return oldest >= 0 ? [...pictures.filter((_, index) => index !== oldest), added] : null;
}

export function createMirror(deps: MirrorDeps): Mirror {
  const { api, clock, memo, provider, tell } = deps;
  const listeners = new Set<() => void>();
  let current: MirrorState = OFF;
  let run: Run | null = null;
  let taken = 0;
  /** Les fins en route, par direct : jamais deux fois la même en même temps. */
  const endings = new Map<string, Promise<boolean>>();
  /** La dernière demande de direct, réponse comprise. */
  let asking: Promise<unknown> = Promise.resolve();
  /** Le direct dont l'écran parle : le dernier éteint, ou accordé après la croix. */
  let last: string | null = null;

  function set(patch: Partial<MirrorState>): void {
    current = { ...current, ...patch };
    listeners.forEach((listener) => listener());
  }

  const wait = (ms: number) => new Promise<void>((resolve) => clock.after(resolve, ms));
  const atMost = <T>(work: Promise<T>, ms: number): Promise<T | null> => Promise.race([work.catch(() => null), wait(ms).then(() => null)]);

  /** Un minuteur de cet allumage : la sortie l'annule. */
  function later(mine: Run, then: () => void, ms: number): () => void {
    const cancel = clock.after(() => {
      mine.cancels.delete(stop);
      if (!mine.over) then();
    }, ms);
    const stop = () => {
      mine.cancels.delete(stop);
      cancel();
    };
    mine.cancels.add(stop);
    return stop;
  }

  // ---- La fin ----

  function sendEnd(eventId: string): Promise<boolean> {
    const known = endings.get(eventId);
    if (known) return known;
    const sending = (async () => {
      for (const ms of END_WAITS_MS) {
        if (ms > 0) await wait(ms);
        try {
          const ended = await api.end(eventId);
          await memo.clear(eventId).catch(() => {});
          if (last === eventId) {
            if (current.end) set({ end: { ...current.end, seconds: ended.seconds } });
            else if (!run && ended.seconds > 0) set({ counted: ended.seconds });
          }
          tell({ kind: "counted", remaining: ended.remainingSeconds });
          return true;
        } catch (error) {
          const failure = liveFailureOf(error);
          // Session de l'app finie : la fin attend le retour du même membre.
          if (failure?.status === 401) return false;
          if (failure && !isPassing(failure)) {
            await memo.clear(eventId).catch(() => {});
            tell({ kind: "counted", remaining: null });
            return true;
          }
        }
      }
      tell({ kind: "counted", remaining: null });
      return false;
    })().finally(() => endings.delete(eventId));
    endings.set(eventId, sending);
    return sending;
  }

  async function recover(): Promise<void> {
    const eventId = await memo.read().catch(() => null);
    if (eventId && eventId !== run?.eventId) await sendEnd(eventId);
  }

  /** La seule sortie. La caméra et le direct d'abord, puis l'écran, puis le serveur. */
  function out(mine: Run, why: MirrorEnd, trouble: MirrorTrouble | null = null): void {
    if (mine.over) return;
    mine.over = true;
    [...mine.cancels].forEach((cancel) => cancel());
    mine.abort.abort();
    try {
      mine.link?.close();
    } finally {
      mine.camera?.stop();
      if (run === mine) run = null;
      const lit = mine.deadline !== null;
      last = mine.eventId;
      set({
        phase: current.pictures.length > 0 ? "done" : "off",
        local: null,
        remote: null,
        shown: false,
        changing: null,
        left: null,
        shooting: false,
        end: lit ? { why, seconds: null, maxSeconds: mine.maxSeconds } : null,
        trouble,
        maxSeconds: null,
      });
      if (mine.eventId) void sendEnd(mine.eventId);
    }
  }

  // ---- L'allumage ----

  async function turnOn(itemId: string): Promise<void> {
    if (run) return;
    const mine: Run = { over: false, leaving: false, camera: null, seen: false, onSeen: () => {}, link: null, eventId: null, maxSeconds: 0, deadline: null, missed: 0, warned: new Set(), garments: new Map(), shot: null, abort: new AbortController(), cancels: new Set() };
    run = mine;
    set({ phase: "opening", count: COUNTDOWN_FROM, local: null, remote: null, shown: false, itemId, changing: null, left: null, shooting: false, end: null, trouble: null, maxSeconds: null, counted: null });
    // Un direct laissé en suspens serait refusé par le serveur (« déjà un essai en cours ») : sa fin part pendant le minuteur.
    const leftover = recover();
    let camera: MirrorCamera;
    try {
      camera = await provider.openCamera();
    } catch (error) {
      return out(mine, "member", { kind: error instanceof MirrorCameraDenied ? "denied" : "camera" });
    }
    if (mine.over) return camera.stop();
    mine.camera = camera;
    set({ phase: "countdown", local: camera.feed });
    const zero = clock.now() + COUNTDOWN_FROM * SECOND;
    const count = (left: number): void => {
      set({ count: left });
      later(mine, () => (left > 1 ? count(left - 1) : void connect(mine, itemId, leftover)), Math.max(0, zero - (left - 1) * SECOND - clock.now()));
    };
    count(COUNTDOWN_FROM);
  }

  async function connect(mine: Run, itemId: string, leftover: Promise<void>): Promise<void> {
    set({ phase: "connecting" });
    await atMost(Promise.all([leftover, asking, ...endings.values()]), LEFTOVER_MS);
    if (!mine.over && !mine.seen)
      await new Promise<void>((resolve) => {
        mine.onSeen = resolve;
        later(mine, resolve, CAMERA_MS);
      });
    if (mine.over) return;
    if (!mine.seen) return out(mine, "member", { kind: "camera" });
    let granted: TryonLiveStartResponse;
    const ask = api.start(itemId);
    // Éteint pendant la demande : le direct accordé est rendu tout de suite, jamais ouvert ; un nouvel allumage l'attend.
    asking = ask
      .then(({ eventId }) => {
        if (!mine.over) return undefined;
        last = eventId;
        return sendEnd(eventId);
      })
      .catch(() => {});
    try {
      granted = await ask;
    } catch (error) {
      const failure = liveFailureOf(error);
      return out(mine, "member", failure ? { kind: "server", failure } : { kind: "link" });
    }
    const { eventId, token, maxSeconds, garmentImage, prompt } = granted;
    // Accordé : retenu avant tout le reste, sa fin sera dite quoi qu'il arrive.
    void memo.write(eventId).catch(() => {});
    if (mine.over) return;
    mine.eventId = eventId;
    mine.maxSeconds = maxSeconds;
    set({ maxSeconds });
    const first: MirrorGarment = { image: garmentImage, prompt };
    mine.garments.set(itemId, first);
    const tooLong = later(mine, () => out(mine, "lost", { kind: "link" }), CONNECT_MS);
    try {
      const link = await provider.connect(
        mine.camera!,
        {
          token,
          first,
          onFeed: (feed) => {
            if (!mine.over) set({ remote: feed });
          },
          // Avant la connexion, un refus du service ; ensuite, une coupure. Au bout du temps, le service coupe de lui-même.
          onLoss: () => out(mine, nearEnd(mine) ? "time" : "lost", mine.deadline === null ? { kind: "link" } : null),
        },
        mine.abort.signal
      );
      if (mine.over) return link.close();
      mine.link = link;
    } catch {
      return out(mine, "lost", { kind: "link" });
    }
    tooLong();
    later(mine, () => begin(mine), current.shown ? 0 : FIRST_BEAT_MS);
    later(mine, () => (current.shown ? undefined : out(mine, "lost", { kind: "link" })), NO_PICTURE_MS);
  }

  const nearEnd = (mine: Run) => mine.deadline !== null && mine.deadline - clock.now() <= 5 * SECOND;

  // ---- Le direct ----

  /** Le temps commence : premier signe de vie, puis un toutes les 5 secondes, et l'horloge entre les deux. */
  function begin(mine: Run): void {
    if (mine.over || mine.deadline !== null || !mine.link) return;
    mine.deadline = clock.now() + mine.maxSeconds * SECOND;
    set({ phase: "live", left: mine.maxSeconds });
    void beat(mine);
    tick(mine);
  }

  async function beat(mine: Run): Promise<void> {
    later(mine, () => void beat(mine), LIVE_BEAT_MS);
    try {
      const { elapsedSeconds, maxSeconds } = await api.beat(mine.eventId!);
      if (mine.over) return;
      mine.missed = 0;
      mine.maxSeconds = maxSeconds;
      const said = clock.now() + (maxSeconds - elapsedSeconds) * SECOND;
      if (Math.abs(said - mine.deadline!) > DRIFT_MS) {
        mine.deadline = said;
        tick(mine);
      }
    } catch (error) {
      if (mine.over) return;
      const failure = liveFailureOf(error);
      mine.missed += 1;
      const final = failure !== null && !isPassing(failure);
      if (final || mine.missed >= MISSED_BEATS) out(mine, nearEnd(mine) ? "time" : "lost");
    }
  }

  let ticking: (() => void) | null = null;
  function tick(mine: Run): void {
    ticking?.();
    const ms = mine.deadline! - clock.now();
    const left = Math.max(0, Math.ceil(ms / SECOND));
    const before = current.left ?? left;
    if (left !== before) set({ left });
    for (const at of WARN_AT)
      if (before > at && left <= at && left > 0 && !mine.warned.has(at)) {
        mine.warned.add(at);
        tell({ kind: "left", seconds: left });
      }
    // La dernière image, avant que le service coupe de lui-même.
    if (left <= 2) void keepOneOf(mine);
    if (left <= 0) return out(mine, "time");
    ticking = later(mine, () => tick(mine), Math.max(1, ms - (left - 1) * SECOND));
  }

  // ---- Les photos ----

  async function shoot(mine: Run, auto: boolean): Promise<"kept" | "full" | "failed"> {
    const { itemId, remote } = current;
    if (!deps.shoot || !itemId || !remote) return "failed";
    const id = `photo-${(taken += 1)}`;
    if (withPicture(current.pictures, { id, itemId, auto, base64: "", width: 0, height: 0 }) === null) return "full";
    const shot = await deps.shoot(remote).catch(() => null);
    if (!shot || mine.over) return "failed";
    const pictures = withPicture(current.pictures, { ...shot, id, itemId, auto });
    if (!pictures) return "full";
    set({ pictures });
    return "kept";
  }

  /** Une photo de la pièce portée, si l'on n'en a pas. */
  function keepOneOf(mine: Run): Promise<unknown> {
    if (mine.shot) return mine.shot;
    if (!deps.shoot || !current.shown || current.pictures.some((picture) => picture.itemId === current.itemId)) return Promise.resolve();
    return hold(mine, shoot(mine, true));
  }

  function hold<T>(mine: Run, shot: Promise<T>): Promise<T> {
    const holding = shot.finally(() => {
      if (mine.shot === holding) mine.shot = null;
    });
    mine.shot = holding;
    return holding;
  }

  return {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    turnOn,
    async turnOff() {
      const mine = run;
      if (!mine || mine.leaving) return;
      mine.leaving = true;
      if (current.phase === "live") await atMost(keepOneOf(mine), SHOT_MS);
      out(mine, "member");
    },
    cut(why) {
      if (run) out(run, why);
    },
    async wear(itemId) {
      const mine = run;
      if (!mine || !mine.link || current.phase !== "live" || !current.shown || current.changing || itemId === current.itemId) return;
      const { link, eventId } = mine;
      set({ changing: itemId });
      try {
        // La photo de la pièce qu'on quitte se prend pendant que le serveur prépare l'autre. Déjà donnée pendant ce direct,
        // l'autre se pose tout de suite, et le serveur l'apprend en même temps.
        const known = mine.garments.get(itemId);
        const asked = api.change(eventId!, itemId).then(({ garmentImage, prompt }): MirrorGarment => ({ image: garmentImage, prompt }));
        if (known) asked.catch(() => {});
        const [garment] = await Promise.all([known ?? asked, atMost(keepOneOf(mine), SHOT_MS)]);
        if (mine.over) return;
        await link.show(garment);
        mine.garments.set(itemId, garment);
        await wait(APPEAR_MS);
        if (!mine.over) set({ itemId, changing: null });
      } catch (error) {
        if (mine.over) return;
        const failure = liveFailureOf(error);
        if (failure?.kind === "server" && failure.code === "tryon_live_ended") return out(mine, nearEnd(mine) ? "time" : "lost");
        set({ changing: null });
        if (failure) tell({ kind: "refused", itemId, failure });
      }
    },
    async takePicture() {
      const mine = run;
      if (!mine || mine.leaving || !deps.shoot || current.phase !== "live" || !current.shown || current.changing || current.shooting) return null;
      set({ shooting: true });
      const said = await hold(mine, shoot(mine, false));
      if (!mine.over) set({ shooting: false });
      return said;
    },
    removePicture(id) {
      const pictures = current.pictures.filter((picture) => picture.id !== id);
      set({ pictures, ...(pictures.length === 0 && current.phase === "done" ? { phase: "off" as const } : {}) });
    },
    cameraShown() {
      if (!run || run.over || !current.local) return;
      run.seen = true;
      run.onSeen();
    },
    pictureShown() {
      if (!run || run.over || current.shown || !current.remote) return;
      set({ shown: true });
      begin(run);
    },
    back(to) {
      if (run) return;
      if (to === "off") set({ phase: "off", end: null, trouble: null, counted: null });
      else if (current.pictures.length > 0) set({ phase: "done" });
    },
    forget() {
      if (!run) set(OFF);
    },
    recover,
  };
}
