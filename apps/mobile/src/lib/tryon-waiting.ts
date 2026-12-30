// Une vidéo d'essayage se prépare en quelques minutes : le membre peut quitter la cabine, et l'app (croquis « vattente », validé
// par le fondateur le 30 décembre 2026 : « elle vous attendra ici »). Ce qui l'attend est donc noté sur ce téléphone : le numéro
// de l'essai, la pièce et son nom, JAMAIS la vidéo filmée. Seulement pour le compte connecté ; effacé à la déconnexion, au
// changement de compte et dès que le résultat a été vu.
// Fichier léger, sans rien de la caméra : lu par la session (lib/auth-context.tsx) et par la cabine pour s'ouvrir au bon mode.
// Logique pure, testée (tests/tryon-waiting.test.ts) ; le stockage est passé en paramètre. Imports relatifs : lu par vitest.

export const WAITING_VIDEOS_KEY = "spotto.videos-en-attente";
/** Le serveur n'en prépare qu'une à la fois ; quelques-unes peuvent attendre d'être vues. */
export const WAITING_VIDEOS_MAX = 5;
/** Passé ce délai, le prestataire n'a plus rien à donner : inutile de le demander. */
export const WAITING_VIDEOS_KEEP_MS = 7 * 24 * 3600 * 1000;

export interface WaitingVideo {
  eventId: string;
  itemId: string;
  name: string;
  /** L'heure du départ (ms). */
  at: number;
}

export interface WaitingVideosStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

/** Les vidéos notées pour ce compte ; vide si la note est illisible ou à un autre. */
export function parseWaitingVideos(raw: string | null, owner: string, now: number): WaitingVideo[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null) return [];
  const { owner: keptFor, videos } = data as Record<string, unknown>;
  if (keptFor !== owner || !Array.isArray(videos)) return [];
  const read = videos.flatMap((value: unknown): WaitingVideo[] => {
    if (typeof value !== "object" || value === null) return [];
    const { eventId, itemId, name, at } = value as Record<string, unknown>;
    if (!text(eventId, 64) || !text(itemId, 64) || !text(name, 500) || typeof at !== "number" || !Number.isFinite(at)) return [];
    return now - at > WAITING_VIDEOS_KEEP_MS ? [] : [{ eventId, itemId, name, at }];
  });
  return read.slice(0, WAITING_VIDEOS_MAX);
}

export interface WaitingVideos {
  /** Un compte est connecté (ou personne) : ce qui était noté pour un autre quitte le téléphone, le sien est lu. */
  keepOnly(owner: string | null): Promise<void>;
  /** Les vidéos de ce compte, déjà lues ; la plus récente d'abord. */
  of(owner: string | null): readonly WaitingVideo[];
  add(owner: string, video: WaitingVideo): void;
  forget(owner: string, eventId: string): void;
  /** Déconnexion, suppression du compte. */
  clear(): Promise<void>;
  /** Prévenu quand le compte s'en va : ce qui tourne pour lui s'arrête. */
  onOwnerGone(listener: () => void): () => void;
}

export function createWaitingVideos(storage: WaitingVideosStorage, clock: () => number = Date.now): WaitingVideos {
  let owner: string | null = null;
  let videos: readonly WaitingVideo[] = [];
  const listeners = new Set<() => void>();
  // Une écriture à la fois, dans l'ordre : la dernière décision est toujours celle qui reste.
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run, run);
    last = next.catch(() => undefined);
    return next;
  };

  function become(next: string | null): void {
    if (owner === next) return;
    const gone = owner !== null;
    owner = next;
    videos = [];
    if (gone) for (const listener of listeners) listener();
  }
  function write(): void {
    const [mine, list] = [owner, videos];
    inOrder(() => (mine && list.length > 0 ? storage.setItem(WAITING_VIDEOS_KEY, JSON.stringify({ owner: mine, videos: list })) : storage.removeItem(WAITING_VIDEOS_KEY))).catch(() => {});
  }

  return {
    keepOnly(next) {
      become(next);
      return inOrder(async () => {
        if (next === null) return storage.removeItem(WAITING_VIDEOS_KEY);
        const raw = await storage.getItem(WAITING_VIDEOS_KEY);
        if (raw === null) return;
        const read = parseWaitingVideos(raw, next, clock());
        if (read.length === 0) await storage.removeItem(WAITING_VIDEOS_KEY);
        // Notée pendant la lecture : elle reste devant.
        if (owner === next) videos = [...videos, ...read.filter((one) => !videos.some((known) => known.eventId === one.eventId))].slice(0, WAITING_VIDEOS_MAX);
      });
    },
    of: (asked) => (asked !== null && asked === owner ? videos : []),
    add(asked, video) {
      become(asked);
      videos = [video, ...videos.filter((known) => known.eventId !== video.eventId)].slice(0, WAITING_VIDEOS_MAX);
      write();
    },
    forget(asked, eventId) {
      if (asked !== owner || !videos.some((known) => known.eventId === eventId)) return;
      videos = videos.filter((known) => known.eventId !== eventId);
      write();
    },
    clear() {
      become(null);
      return inOrder(() => storage.removeItem(WAITING_VIDEOS_KEY));
    },
    onOwnerGone(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
