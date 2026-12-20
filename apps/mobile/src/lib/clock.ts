// Point 74 des retours du build 12 (recette du lot 8 : le point 70 testé au vrai passage de minuit). Passé minuit,
// l'historique de Spotter gardait « Aujourd'hui », même en revenant sur l'écran, et la liste des conversations gardait
// « 23 h 55 » au lieu de « Hier » ; seule une relance de l'app les corrigeait.
// Cause (lecture du code) : « le jour de cet affichage » était relu seulement quand l'écran se redessinait pour une
// autre raison (useNow, useDayStart : des fonctions nommées comme des crochets, sans en appeler aucun). Une case de
// l'historique (memo) ne se redessine pas tant que sa recherche ne change pas, même au retour sur l'écran, et la ligne
// d'une conversation, gardée par le compilateur React, ne relisait jamais le jour (aucune heure donnée à
// conversationTime) : rien ne leur disait que le jour avait changé.
//
// Une seule horloge pour toute l'app, ici : l'heure lue une fois, partagée par tous les écrans, et ceux qui l'affichent
// prévenus quand elle change :
// - à minuit, écran ouvert : UN seul minuteur, jusqu'au prochain minuit (jamais un par case ni par écran) ;
// - au retour sur un écran (l'adresse change : app/_layout.tsx) et au retour de l'app au premier plan : relue tout de
//   suite ; et à chaque lecture par un affichage (les abonnés prévenus juste après si la minute a changé) ;
// - « il y a 5 min » : tant qu'un écran AU PREMIER PLAN en montre, le même minuteur réveille à chaque minute (au lieu
//   de minuit) ; aucun écran caché n'est redessiné.
// Un abonné n'est prévenu que si la minute a changé ; ceux qui ne lisent que le jour (useDayStart) ne se redessinent
// que si le jour a changé (lib/use-clock.ts). Logique pure, testée (tests/horloge-commune.test.ts) ; aucune
// importation : fichier lu par vitest.

const MINUTE_MS = 60_000;

/** Le minuteur réveille juste APRÈS minuit (ou la minute), jamais juste avant : la lecture tombe dans le nouveau jour. */
export const CLOCK_MARGIN_MS = 250;

/** Minuit (le début du jour), à l'heure de l'appareil. */
export function startOfDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Le prochain minuit, à l'heure de l'appareil (un jour de changement d'heure dure 23 ou 25 heures : jamais « + 24 h »). */
export function nextMidnight(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

/** Le début de la minute suivante. */
export function nextMinute(time: number): number {
  return (Math.floor(time / MINUTE_MS) + 1) * MINUTE_MS;
}

export interface ClockTimers {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

const SYSTEM_TIMERS: ClockTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface ClockSource {
  /** L'heure de l'appareil, en millisecondes. */
  now: () => number;
  /** Prévient quand l'app passe au premier plan (`true`) ou le quitte (`false`) ; rend de quoi arrêter d'écouter. */
  listen?: (onActiveChange: (active: boolean) => void) => () => void;
}

export interface Clock {
  /** L'heure partagée, relue à chaque lecture : si la minute a changé, les abonnés sont prévenus juste après. */
  reading: () => number;
  /** S'abonner (useSyncExternalStore) : le minuteur et l'écoute du premier plan ne tournent que s'il y a des abonnés. */
  subscribe: (listener: () => void) => () => void;
  /** Un écran au premier plan montre « il y a N min » : réveil à chaque minute tant qu'il le tient (rend de quoi lâcher). */
  holdMinuteTicks: () => () => void;
  /** Relire l'heure tout de suite (retour sur un écran, au premier plan) ; les abonnés sont prévenus si la minute a changé. */
  refresh: () => void;
}

export function createClock(source: ClockSource, timers: ClockTimers = SYSTEM_TIMERS): Clock {
  let value = source.now();
  const listeners = new Set<() => void>();
  let minuteHolds = 0;
  let active = true;
  let timer: unknown = null;
  let stopListening: (() => void) | null = null;

  const minuteOf = (time: number) => Math.floor(time / MINUTE_MS);

  /** Un seul minuteur, jusqu'à la prochaine limite utile : la minute si un écran la tient, sinon minuit. */
  function schedule() {
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
    // Personne n'écoute, ou l'app est en arrière-plan : aucun minuteur (le retour au premier plan relit l'heure).
    if (listeners.size === 0 || !active) return;
    const now = source.now();
    const boundary = minuteHolds > 0 ? nextMinute(now) : nextMidnight(now);
    timer = timers.setTimeout(() => {
      timer = null;
      refresh();
    }, Math.max(0, boundary - now) + CLOCK_MARGIN_MS);
  }

  /** Relit l'heure ; vrai si la minute a changé (le jour change avec elle). */
  function read(): boolean {
    const now = source.now();
    if (minuteOf(now) === minuteOf(value)) return false;
    value = now;
    return true;
  }

  function refresh() {
    const changed = read();
    schedule();
    if (changed) for (const listener of [...listeners]) listener();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (listeners.size === 1) {
      active = true;
      stopListening =
        source.listen?.((nowActive) => {
          active = nowActive;
          if (nowActive) refresh();
          else schedule();
        }) ?? null;
      // Premier abonné : l'heure du moment et le minuteur.
      refresh();
    }
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return;
      stopListening?.();
      stopListening = null;
      schedule();
    };
  }

  function holdMinuteTicks(): () => void {
    minuteHolds += 1;
    // Le premier : l'heure relue, et le minuteur passe à la minute.
    if (minuteHolds === 1) refresh();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      minuteHolds -= 1;
      // Plus personne : le minuteur revient à minuit.
      if (minuteHolds === 0) schedule();
    };
  }

  // Relecture finale du lot 9 : un affichage qui lit l'heure la relit toujours (jamais une heure gardée depuis le dernier
  // changement d'écran). Sans minute tenue, l'heure partagée n'avançait qu'à minuit, au changement d'écran et au premier
  // plan : l'écran qui revient au premier plan (le Fil, Activité) se dessinait d'abord avec cette heure ancienne
  // (« il y a 2 min » au lieu de « il y a 12 min »), puis se corrigeait un instant après. Si la minute a changé, les
  // abonnés sont prévenus juste après cet affichage (une seule fois, jamais pendant) : personne ne reste en retard.
  let notifyQueued = false;
  function notifySoon() {
    if (notifyQueued) return;
    notifyQueued = true;
    void Promise.resolve().then(() => {
      notifyQueued = false;
      for (const listener of [...listeners]) listener();
    });
  }

  return {
    reading: () => {
      if (read() && listeners.size > 0) notifySoon();
      return value;
    },
    subscribe,
    holdMinuteTicks,
    refresh,
  };
}
