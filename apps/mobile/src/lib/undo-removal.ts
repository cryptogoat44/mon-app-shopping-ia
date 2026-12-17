// Croquis 41 « Annuler plutôt que confirmer » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience »
// n° 11) : ce qui se défait — retirer une envie, retirer une envie d'une collection, retirer une publication de « Mes
// vidéos et photos », retirer une publication des enregistrées — se fait tout de suite à l'écran, et le message court
// (lib/toast-context.tsx) dit ce qui est fait avec « Annuler » pendant 4 s. L'alerte au centre (R3) reste pour ce qui
// est définitif (supprimer, bloquer, une envie dont la publication partirait aussi).
//
// L'ordre sûr, choisi ici : tant que le message est là, l'élément est seulement CACHÉ ; l'appel qui le retire vraiment
// (le serveur, ou le téléphone pour « Mes vidéos et photos ») part quand le message s'en va — fin des 4 s, autre
// message, écran quitté, app passée en arrière-plan — jamais avant. « Annuler » le rend sans aucun appel. Jamais
// l'ordre inverse (retirer tout de suite, puis recréer sur « Annuler ») : le serveur efface une envie pour de bon (ses
// collections, son alerte, la copie montrée aux amis partent en cascade, et une envie recréée aurait un autre
// identifiant) ; une publication enregistrée de nouveau perdrait sa collection. Ainsi, app fermée de force pendant les
// 4 s : au pire le retrait n'a pas eu lieu et l'élément est encore là au lancement suivant. Rien n'est jamais perdu.
//
// Logique pure, testée (tests/annuler-plutot.test.ts). Aucun import de React Native ni de l'app : fichier lu par vitest.

/** Le temps laissé pour « Annuler » (croquis 41) : celui du message court, 4 s (croquis 56 « Le petit message »,
 * validé par le fondateur le 16 décembre 2026 ; 5 s avant). */
export const UNDO_WINDOW_MS = 4000;

/** Ce qui peut être retiré avec « Annuler ». `collectionWish` : l'identifiant est `collectionWishKey(collection, envie)`. */
export type RemovalKind = "wish" | "collectionWish" | "savedPost" | "media";

/** Une envie effacée par le serveur ne revient jamais avec le même identifiant (« Garder » de nouveau en crée une autre) :
 * elle reste cachée après l'envoi, pour une liste relue pendant les 4 s (le retour sur les Envies depuis sa fiche) et
 * pour les listes gardées en mémoire (lib/wishlist-cache.ts). Les autres peuvent revenir (une publication enregistrée
 * de nouveau, la même vidéo gardée de nouveau, l'envie remise dans la collection) : elles ne sont plus cachées une fois
 * retirées, et l'écran qui les liste les ôte de ses données (`onSent`, `onRemovalSent`). */
const STAY_HIDDEN_AFTER_SEND: ReadonlySet<RemovalKind> = new Set<RemovalKind>(["wish"]);

/** Les autres sortes, une fois retirées : encore cachées ce temps-là, le temps que leur liste se relise (la bibliothèque
 * du téléphone se relit d'elle-même, sans attendre) ; jamais un élément qui réapparaît une fraction de seconde. */
export const SETTLE_AFTER_SEND_MS = 2000;

/** La clé d'une envie dans une collection. */
export function collectionWishKey(collectionId: string, wishId: string): string {
  return `${collectionId}/${wishId}`;
}

export interface Removal {
  kind: RemovalKind;
  id: string;
  /** L'appel qui retire vraiment (serveur, ou téléphone). Il part à la fin du message, jamais avant. */
  send: () => Promise<void>;
  /** « Annuler » : l'élément revient. L'écran remet ce qu'il avait changé lui-même (un signet vidé…). */
  onUndone?: () => void;
  /** Retiré pour de bon : l'écran peut l'ôter de ses données. */
  onSent?: () => void;
  /** L'appel a échoué (réseau, serveur) : l'élément revient ; l'écran le dit. */
  onFailed?: (error: unknown) => void;
}

export type RemovalOutcome = "sent" | "failed" | "undone";

export interface RemovalHandle {
  /** « Annuler » : vrai si le retrait attendait encore (rien n'était parti). */
  undo: () => boolean;
  /** Le message s'en va : l'appel part, une seule fois ; plus rien après « Annuler ». */
  send: () => Promise<RemovalOutcome>;
}

export interface RemovalQueue {
  /** Retire (cache) tout de suite ; rend de quoi annuler ou envoyer. Le même élément déjà en attente : la même attente. */
  begin: (removal: Removal) => RemovalHandle;
  /** L'élément est-il caché par un retrait (en attente, en cours d'envoi, envoyé il y a moins de SETTLE_AFTER_SEND_MS,
   * ou envoyé pour une envie) ? */
  hidden: (kind: RemovalKind, id: string) => boolean;
  /** Annule un retrait encore en attente (ex. : la publication enregistrée de nouveau pendant les 4 s). Vrai s'il y en
   * avait un. Un retrait qui vient de partir n'est plus caché. */
  cancel: (kind: RemovalKind, id: string) => boolean;
  /** Tout ce qui attend part maintenant (app passée en arrière-plan). */
  sendAll: () => Promise<void>;
  /** Prévenu à chaque changement ; la fonction rendue arrête. */
  subscribe: (listener: () => void) => () => void;
  /** Un numéro qui change à chaque changement (pour React, useSyncExternalStore). */
  version: () => number;
  /** Prévenu quand un élément de cette sorte est retiré pour de bon (pour les listes qui ne l'ont pas retiré elles-mêmes). */
  onRemovalSent: (kind: RemovalKind, listener: (id: string) => void) => () => void;
}

interface Entry {
  removal: Removal;
  state: "pending" | "sending";
  handle: RemovalHandle;
  sending: Promise<RemovalOutcome> | null;
}

function keyOf(kind: RemovalKind, id: string): string {
  return `${kind}:${id}`;
}

export function createRemovalQueue(schedule: (run: () => void, ms: number) => unknown = setTimeout): RemovalQueue {
  const entries = new Map<string, Entry>();
  const gone = new Set<string>();
  // Retirées pour de bon, encore cachées le temps que leur liste se relise (SETTLE_AFTER_SEND_MS).
  const settling = new Set<string>();
  const listeners = new Set<() => void>();
  const sentListeners = new Set<{ kind: RemovalKind; listener: (id: string) => void }>();
  let counter = 0;

  function changed() {
    counter += 1;
    listeners.forEach((listener) => listener());
  }

  function undoEntry(key: string): boolean {
    // Rendue (de nouveau enregistrée, de nouveau gardée) juste après son retrait : plus cachée.
    if (settling.delete(key)) changed();
    const entry = entries.get(key);
    if (!entry || entry.state !== "pending") return false;
    entries.delete(key);
    changed();
    entry.removal.onUndone?.();
    return true;
  }

  function sendEntry(key: string, entry: Entry): Promise<RemovalOutcome> {
    if (entries.get(key) !== entry) return Promise.resolve("undone");
    if (entry.sending) return entry.sending;
    entry.state = "sending";
    const { removal } = entry;
    entry.sending = (async (): Promise<RemovalOutcome> => {
      try {
        await removal.send();
      } catch (error) {
        entries.delete(key);
        changed();
        removal.onFailed?.(error);
        return "failed";
      }
      entries.delete(key);
      if (STAY_HIDDEN_AFTER_SEND.has(removal.kind)) gone.add(key);
      else {
        settling.add(key);
        schedule(() => {
          if (settling.delete(key)) changed();
        }, SETTLE_AFTER_SEND_MS);
      }
      changed();
      removal.onSent?.();
      sentListeners.forEach((entryListener) => {
        if (entryListener.kind === removal.kind) entryListener.listener(removal.id);
      });
      return "sent";
    })();
    return entry.sending;
  }

  return {
    begin(removal) {
      const key = keyOf(removal.kind, removal.id);
      const existing = entries.get(key);
      if (existing) return existing.handle;
      const entry: Entry = {
        removal,
        state: "pending",
        sending: null,
        handle: {
          undo: () => (entries.get(key) === entry ? undoEntry(key) : false),
          send: () => sendEntry(key, entry),
        },
      };
      entries.set(key, entry);
      changed();
      return entry.handle;
    },
    hidden(kind, id) {
      const key = keyOf(kind, id);
      return entries.has(key) || gone.has(key) || settling.has(key);
    },
    cancel(kind, id) {
      return undoEntry(keyOf(kind, id));
    },
    async sendAll() {
      await Promise.all([...entries.entries()].map(([key, entry]) => sendEntry(key, entry)));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => counter,
    onRemovalSent(kind, listener) {
      const entry = { kind, listener };
      sentListeners.add(entry);
      return () => {
        sentListeners.delete(entry);
      };
    },
  };
}

/** La file de toute l'app (un seul message court à la fois : un nouveau retrait envoie le précédent). */
export const removals: RemovalQueue = createRemovalQueue();
