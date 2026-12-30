// La vidéo d'essayage, une fois filmée : l'envoi, l'attente, le résultat. Vit HORS de l'écran : le membre peut fermer la cabine,
// quitter l'app et revenir (croquis « vattente » : « Vous pouvez continuer dans l'app, elle vous attendra ici »).
// - Un envoi par appui, une vidéo à la fois (le serveur n'en prépare pas deux) ; jamais de renvoi tout seul : une réponse perdue
//   a pu être comptée (`lost`), et c'est au membre de décider.
// - Le suivi s'arrête en arrière-plan et reprend au retour. Un accroc du réseau n'est pas un échec : on redemande, de moins en
//   moins souvent.
// - La vidéo filmée quitte l'iPhone dès que le résultat est là et que son écran se ferme, ou dès qu'on y renonce ; un échec la
//   garde le temps de réessayer. Une seule note reste d'un lancement de l'app à l'autre, sans image (lib/tryon-waiting.ts).
// - Autre compte ou déconnexion : tout s'arrête, tout s'efface.
// Logique testée (tests/tryon-video-jobs.test.ts) ; le réseau, les fichiers, l'heure et les minuteries sont passés en paramètre
// (lib/tryon-video-store.ts). Imports relatifs : fichier lu par vitest.
import { VIDEO_POLL_MS, isPassing, jobFailure, liveFailureOf, waitBeforeRetry, type LiveFailure } from "./tryon-live-flow";
import type { VideoJob as VideoReading } from "./tryon-live-read";
import type { WaitingVideos } from "./tryon-waiting";

/** `lost` : la réponse s'est perdue ; le serveur a peut-être reçu la vidéo, et la compte peut-être. `storage` : la vidéo est
 * faite, mais l'iPhone n'a pas la place de la ranger. */
export type VideoFailure = { kind: "server"; failure: LiveFailure; lost: boolean } | { kind: "storage" };

export type VideoJobState = { step: "sending" } | { step: "waiting" } | { step: "done"; film: string } | { step: "failed"; why: VideoFailure };

export interface VideoJob {
  itemId: string;
  name: string;
  /** Le numéro donné par le serveur ; null tant qu'il n'a pas répondu. */
  eventId: string | null;
  /** Le départ (ms) : le trait de l'attente reprend où il en était. */
  at: number;
  /** La vidéo filmée, tant qu'elle est sur l'iPhone. */
  clip: string | null;
  state: VideoJobState;
}

export interface VideoJobsDeps {
  send: (itemId: string, clip: string, signal: AbortSignal) => Promise<string>;
  look: (eventId: string, signal: AbortSignal) => Promise<VideoReading>;
  bring: (eventId: string, signal: AbortSignal) => Promise<Uint8Array>;
  /** Range la vidéo produite ; lève une erreur sans place. */
  keepFilm: (bytes: Uint8Array) => string;
  there: (uri: string) => boolean;
  erase: (uri: string) => void;
  waiting: WaitingVideos;
  now: () => number;
  /** Une minuterie ; rend de quoi l'annuler. */
  after: (ms: number, run: () => void) => () => void;
  /** Un essai a fini, compté ou non : ce qu'il reste est à relire. */
  counted: () => void;
  /** Le résultat (ou l'échec) d'une vidéo que personne ne regarde. */
  tell: (what: "ready" | "failed", job: VideoJob) => void;
}

/** Sans réseau du tout, l'envoi échoue aussitôt : rien n'est parti. Plus tard, la vidéo a pu arriver sans que la réponse revienne. */
const LEFT_AFTER_MS = 2_000;
/** Une vidéo produite qui ne se lit pas est redemandée une fois ; au-delà, c'est elle qui est abîmée. */
const MAX_FETCHES = 2;
/** Des réponses illisibles, sans panne de réseau : au bout de quelques-unes, on le dit plutôt que d'attendre sans fin. */
const MAX_UNREADABLE = 4;

interface Run {
  stop: AbortController;
  cancelTimer: (() => void) | null;
  asking: boolean;
  misses: number;
  fetches: number;
}

export interface VideoJobs {
  /** Le compte dont la cabine s'ouvre : ce qui l'attendait depuis un autre lancement reprend. */
  enter: (userId: string | null) => void;
  subscribe: (listener: () => void) => () => void;
  /** Change d'objet à chaque changement, et seulement alors. */
  all: () => ReadonlyMap<string, VideoJob>;
  /** false : une vidéo part ou se prépare déjà, ou la prise n'est plus là. */
  send: (take: { itemId: string; name: string; clip: string }) => boolean;
  /** Après un échec, la même vidéo ; false si elle n'est plus sur l'iPhone. */
  retry: (itemId: string) => boolean;
  /** L'écran de cette pièce est ouvert ; rend de quoi dire qu'il se ferme. */
  watch: (itemId: string) => () => void;
  /** Le lecteur n'a pas pu ouvrir la vidéo produite : l'iPhone l'a effacée, on la redemande. */
  filmGone: (itemId: string) => void;
  remove: (itemId: string) => void;
  pause: () => void;
  resume: () => void;
}

/** L'échec est de notre côté, la vidéo est toujours chez le prestataire : réessayer la redemande, sans rien renvoyer. */
export function canBringAgain(job: VideoJob): boolean {
  return job.eventId !== null && job.state.step === "failed" && (job.state.why.kind === "storage" || job.state.why.failure.kind !== "server");
}

/** La vidéo qui part ou se prépare, quelle que soit sa pièce : le serveur n'en accepte pas d'autre. */
export function runningVideo(jobs: ReadonlyMap<string, VideoJob>): VideoJob | null {
  for (const job of jobs.values()) if (job.state.step === "sending" || job.state.step === "waiting") return job;
  return null;
}

export function createVideoJobs(deps: VideoJobsDeps): VideoJobs {
  let owner: string | null = null;
  let jobs: ReadonlyMap<string, VideoJob> = new Map();
  let paused = false;
  const runs = new Map<string, Run>();
  const watched = new Map<string, number>();
  const listeners = new Set<() => void>();

  function put(itemId: string, job: VideoJob | null): void {
    const next = new Map(jobs);
    if (job) next.set(itemId, job);
    else next.delete(itemId);
    jobs = next;
    for (const listener of listeners) listener();
  }

  const isWatched = (itemId: string) => (watched.get(itemId) ?? 0) > 0;

  function stop(itemId: string): void {
    const run = runs.get(itemId);
    run?.cancelTimer?.();
    run?.stop.abort();
    runs.delete(itemId);
  }

  function begin(itemId: string): Run {
    stop(itemId);
    const run: Run = { stop: new AbortController(), cancelTimer: null, asking: false, misses: 0, fetches: 0 };
    runs.set(itemId, run);
    return run;
  }

  /** Les fichiers d'un essai quittent l'iPhone. */
  function eraseFiles(job: VideoJob): void {
    if (job.clip) deps.erase(job.clip);
    if (job.state.step === "done") deps.erase(job.state.film);
  }

  function forgetNote(job: VideoJob): void {
    if (owner && job.eventId) deps.waiting.forget(owner, job.eventId);
  }

  /** Vu à l'écran : il n'y a plus rien à lui rappeler. */
  function seen(job: VideoJob): void {
    if (job.state.step === "done" || (job.state.step === "failed" && !canBringAgain(job))) forgetNote(job);
  }

  function settle(job: VideoJob): void {
    deps.counted();
    if (isWatched(job.itemId)) {
      put(job.itemId, job);
      return seen(job);
    }
    if (job.state.step === "done" && job.clip) {
      deps.erase(job.clip);
      job = { ...job, clip: null };
    }
    put(job.itemId, job);
    deps.tell(job.state.step === "done" ? "ready" : "failed", job);
  }

  function fail(itemId: string, why: VideoFailure): void {
    const job = jobs.get(itemId);
    if (!job) return;
    stop(itemId);
    settle({ ...job, state: { step: "failed", why } });
  }

  function later(itemId: string, run: Run, ms: number): void {
    run.cancelTimer?.();
    run.cancelTimer = paused ? null : deps.after(ms, () => void look(itemId, run));
  }

  /** Une question au serveur. Le résultat prêt est rapporté dans la foulée. */
  async function look(itemId: string, run: Run): Promise<void> {
    const job = jobs.get(itemId);
    if (!job?.eventId || job.state.step !== "waiting" || run.asking) return;
    run.cancelTimer?.();
    run.cancelTimer = null;
    run.asking = true;
    const { signal } = run.stop;
    let film: string | null = null;
    try {
      const reading = await deps.look(job.eventId, signal);
      if (signal.aborted) return;
      if (reading.status === "failed") return fail(itemId, { kind: "server", failure: jobFailure(reading.error, reading.message), lost: false });
      if (reading.status === "pending") {
        run.misses = 0;
        return later(itemId, run, VIDEO_POLL_MS);
      }
      const bytes = await deps.bring(job.eventId, signal);
      if (signal.aborted) return;
      run.fetches += 1;
      run.misses = 0;
      try {
        film = deps.keepFilm(bytes);
      } catch {
        return fail(itemId, { kind: "storage" });
      }
    } catch (error) {
      const failure = signal.aborted ? null : liveFailureOf(error);
      if (!failure) return;
      run.misses += 1;
      if (!isPassing(failure) || (failure.kind === "unexpected" && run.misses >= MAX_UNREADABLE)) return fail(itemId, { kind: "server", failure, lost: false });
      return later(itemId, run, waitBeforeRetry(failure, run.misses));
    } finally {
      run.asking = false;
    }
    const ready = jobs.get(itemId);
    if (ready) settle({ ...ready, state: { step: "done", film } });
  }

  /** La réponse à un envoi s'est-elle perdue après son arrivée ? Un refus lisible du serveur, lui, est certain. */
  function wasLost(failure: LiveFailure, startedAt: number): boolean {
    if (failure.kind === "offline") return deps.now() - startedAt >= LEFT_AFTER_MS;
    return failure.kind !== "server" || (failure.code === "unknown" && (failure.status ?? 0) >= 500);
  }

  function launch(itemId: string, name: string, clip: string): boolean {
    if (!owner || runningVideo(jobs) || !deps.there(clip)) return false;
    const sender = owner;
    const run = begin(itemId);
    const at = deps.now();
    put(itemId, { itemId, name, eventId: null, at, clip, state: { step: "sending" } });
    deps.send(itemId, clip, run.stop.signal).then(
      (eventId) => {
        // Le compte a changé pendant l'envoi : la note n'est plus à personne.
        if (run.stop.signal.aborted) return;
        deps.waiting.add(sender, { eventId, itemId, name, at });
        put(itemId, { itemId, name, eventId, at, clip, state: { step: "waiting" } });
        later(itemId, run, VIDEO_POLL_MS);
      },
      (error: unknown) => {
        const failure = run.stop.signal.aborted ? null : liveFailureOf(error);
        if (failure) fail(itemId, { kind: "server", failure, lost: wasLost(failure, at) });
      }
    );
    return true;
  }

  function lookAgain(job: VideoJob, fetches: number): void {
    const run = begin(job.itemId);
    run.fetches = fetches;
    put(job.itemId, { ...job, state: { step: "waiting" } });
    void look(job.itemId, run);
  }

  function forgetAll(): void {
    for (const [itemId, job] of jobs) {
      stop(itemId);
      eraseFiles(job);
    }
    owner = null;
    if (jobs.size === 0) return;
    jobs = new Map();
    for (const listener of listeners) listener();
  }

  deps.waiting.onOwnerGone(forgetAll);

  return {
    enter(userId) {
      if (owner !== userId) forgetAll();
      owner = userId;
      for (const video of [...deps.waiting.of(userId)]) {
        const known = jobs.get(video.itemId);
        if (known?.eventId === video.eventId) continue;
        // Une seule vidéo par pièce : la plus récente.
        if (known) {
          if (userId) deps.waiting.forget(userId, video.eventId);
          continue;
        }
        const run = begin(video.itemId);
        put(video.itemId, { itemId: video.itemId, name: video.name, eventId: video.eventId, at: video.at, clip: null, state: { step: "waiting" } });
        if (!paused) void look(video.itemId, run);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    all: () => jobs,
    send({ itemId, name, clip }) {
      const before = jobs.get(itemId);
      if (!launch(itemId, name, clip)) return false;
      if (before) {
        eraseFiles(before);
        forgetNote(before);
      }
      return true;
    },
    retry(itemId) {
      const job = jobs.get(itemId);
      if (job?.state.step !== "failed") return false;
      if (canBringAgain(job)) {
        lookAgain(job, 0);
        return true;
      }
      if (!job.clip || !launch(itemId, job.name, job.clip)) return false;
      forgetNote(job);
      return true;
    },
    watch(itemId) {
      watched.set(itemId, (watched.get(itemId) ?? 0) + 1);
      const job = jobs.get(itemId);
      if (job) seen(job);
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        watched.set(itemId, (watched.get(itemId) ?? 1) - 1);
        const left = jobs.get(itemId);
        if (!left || isWatched(itemId)) return;
        if (left.state.step === "done" && left.clip) {
          deps.erase(left.clip);
          put(itemId, { ...left, clip: null });
        } else if (left.state.step === "failed" && !canBringAgain(left)) {
          // Un échec vu puis quitté : on y renonce.
          eraseFiles(left);
          put(itemId, null);
        }
      };
    },
    filmGone(itemId) {
      const job = jobs.get(itemId);
      if (job?.state.step !== "done") return;
      deps.erase(job.state.film);
      const fetches = runs.get(itemId)?.fetches ?? 0;
      if (fetches < MAX_FETCHES) return lookAgain(job, fetches);
      fail(itemId, { kind: "server", failure: { kind: "unexpected", status: null, retryAfterSeconds: null }, lost: false });
    },
    remove(itemId) {
      const job = jobs.get(itemId);
      if (!job) return;
      stop(itemId);
      eraseFiles(job);
      forgetNote(job);
      put(itemId, null);
    },
    pause() {
      paused = true;
      for (const run of runs.values()) {
        run.cancelTimer?.();
        run.cancelTimer = null;
      }
    },
    resume() {
      if (!paused) return;
      paused = false;
      for (const [itemId, run] of runs) void look(itemId, run);
    },
  };
}
