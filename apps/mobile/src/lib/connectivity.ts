// La connexion, pour toute l'app (croquis 35 « Hors ligne, un seul message », validé par le fondateur le 16 décembre
// 2026 : « Croquis 34 à 38 validés »). Avant, chaque écran échouait seul, avec sa phrase, sans presque jamais dire que
// le téléphone était hors ligne (approfondir/erreurs.md). Désormais UN état, nourri par chaque appel (authorizedFetch,
// la lecture du build minimal, les appels de Supabase), et UNE capsule à l'écran (components/connection-capsule.tsx) :
// - « offline » : le réseau ne répond plus. Une sonde (GET /api/app/version, sans compte, gratuite) le vérifie d'abord
//   (un seul appel raté sur un réseau qui hoquette ne suffit pas), puis repasse à 3, 6, 12, 24 puis toutes les 30 s, et
//   tout de suite au retour dans l'app, au retour du réseau du navigateur ou sur « Réessayer ». La première réponse,
//   d'où qu'elle vienne, la fait partir, et les écrans qui l'écoutent se relisent sans bruit (onRecovered) ;
// - « waking » : un appel attendu par le membre dure depuis plus de 6 s et la sonde ne répond pas vite non plus : le
//   serveur gratuit se réveille (37 à 60 s mesurées). Un serveur éveillé mais occupé (recherche par les mots, boutiques)
//   répond vite à la sonde : rien n'est dit. Partie avec la réponse, ou quand plus rien n'est attendu.
// Rien ne tourne avant `start` (la capsule, montée une fois à la racine) : sans elle (tests de vitest), l'état suit
// seulement les réponses et les échecs, sans sonde ni minuteur. Logique pure, sans React Native (tests/connectivity.test.ts).

export type ConnectionState = "online" | "offline" | "waking";

/** Ce que dit la sonde : une réponse HTTP (quelle qu'elle soit : le réseau marche), ou aucune. */
export type ProbeResult = "answered" | "unreachable";
export type Probe = (signal: AbortSignal) => Promise<ProbeResult>;

/** Un appel attendu par le membre depuis plus longtemps que cela : on regarde si le serveur se réveille (croquis 35). */
export const WAKING_AFTER_MS = 6_000;
/** Un serveur éveillé répond à la sonde en bien moins de 2,5 s ; au-delà, il se réveille. */
export const AWAKE_PROBE_MS = 2_500;
/** Sonde restée sans réponse plus longtemps que cela : pas de réseau (réseau « connecté » qui ne passe rien). */
export const PROBE_TIMEOUT_MS = 10_000;
/** Hors ligne : la sonde repasse après ces délais, puis toutes les 30 s. */
export const OFFLINE_PROBE_DELAYS_MS = [3_000, 6_000, 12_000, 24_000, 30_000] as const;

export interface ConnectivityClock {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
}

const systemClock: ConnectivityClock = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export interface Connectivity {
  state: () => ConnectionState;
  /** Une sonde demandée par le membre (ou au retour dans l'app) est en cours : la capsule tourne. */
  checking: () => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Une réponse est arrivée (même une erreur HTTP) : le réseau et le serveur répondent. */
  reached: () => void;
  /** Un appel a échoué sans réponse (réseau coupé), hors abandon volontaire et délai de l'app. */
  networkFailed: () => void;
  /** Le navigateur dit qu'il n'a plus de réseau (événement « offline ») : pas besoin de sonde. */
  browserOffline: () => void;
  /** Un appel que le membre attend part ; la fonction rendue le dit fini (réponse, échec ou abandon). */
  waitStarted: () => () => void;
  /** « Réessayer », retour dans l'app, réseau du navigateur revenu : la sonde passe tout de suite (hors ligne seulement). */
  retryNow: () => void;
  /** Hors ligne puis de nouveau en ligne : les écrans qui écoutent se relisent. */
  onRecovered: (listener: () => void) => () => void;
  /** Branche la sonde et les minuteurs (la capsule, une fois) ; la fonction rendue les arrête. */
  start: (probe: Probe) => () => void;
}

export function createConnectivity(clock: ConnectivityClock = systemClock): Connectivity {
  let current: ConnectionState = "online";
  let probe: Probe | null = null;
  let checkingNow = false;
  const listeners = new Set<() => void>();
  const recoveredListeners = new Set<() => void>();
  /** Le prochain passage de la sonde, hors ligne. */
  let retryTimer: unknown = null;
  let attempt = 0;
  /** Une sonde en route (une seule à la fois) ; `forOffline` : lancée pour vérifier ou quitter « hors ligne ». */
  let probing: { forOffline: boolean } | null = null;
  /** Appels attendus en cours, avec leur numéro de départ. */
  const waits = new Set<number>();
  let lastWait = 0;
  /** Numéro de la dernière réponse : un appel parti avant elle n'a rien à dire du réveil du serveur. */
  let responses = 0;

  const notify = () => listeners.forEach((listener) => listener());
  const set = (next: ConnectionState) => {
    if (next === current) return;
    const wasOffline = current === "offline";
    current = next;
    notify();
    if (wasOffline && next === "online") recoveredListeners.forEach((listener) => listener());
  };
  const setChecking = (value: boolean) => {
    if (checkingNow === value) return;
    checkingNow = value;
    notify();
  };

  function clearRetry() {
    if (retryTimer !== null) clock.clearTimeout(retryTimer);
    retryTimer = null;
  }

  function scheduleRetry() {
    clearRetry();
    if (!probe) return;
    const delay = OFFLINE_PROBE_DELAYS_MS[Math.min(attempt, OFFLINE_PROBE_DELAYS_MS.length - 1)]!;
    attempt += 1;
    retryTimer = clock.setTimeout(() => {
      retryTimer = null;
      runProbe(true);
    }, delay);
  }

  function goOffline() {
    if (current !== "offline") attempt = 0;
    set("offline");
    if (!probing) scheduleRetry();
  }

  /** Lance la sonde (une à la fois). `forOffline` : son silence vaut « hors ligne » ; sinon (réveil), il ne dit rien. */
  function runProbe(forOffline: boolean, onSlow?: () => void) {
    if (!probe) {
      if (forOffline) goOffline();
      return;
    }
    if (probing) {
      if (forOffline) probing.forOffline = true;
      return;
    }
    const run = { forOffline };
    probing = run;
    const controller = new AbortController();
    let settled = false;
    const slowTimer = onSlow ? clock.setTimeout(() => !settled && onSlow(), AWAKE_PROBE_MS) : null;
    // Une sonde qui ignore l'abandon ne retient pas l'état : le délai suffit.
    const timeoutTimer = clock.setTimeout(() => {
      controller.abort();
      finish("timeout");
    }, PROBE_TIMEOUT_MS);
    const finish = (result: ProbeResult | "timeout") => {
      if (settled) return;
      settled = true;
      if (slowTimer !== null) clock.clearTimeout(slowTimer);
      clock.clearTimeout(timeoutTimer);
      probing = null;
      setChecking(false);
      if (result === "answered") reached();
      else if (run.forOffline || result === "unreachable") goOffline();
    };
    probe(controller.signal).then(
      (result) => finish(controller.signal.aborted ? "timeout" : result),
      () => finish(controller.signal.aborted ? "timeout" : "unreachable")
    );
  }

  function reached() {
    responses += 1;
    clearRetry();
    attempt = 0;
    set("online");
  }

  function networkFailed() {
    if (current === "offline") return;
    // Vérifié d'abord par la sonde : un appel raté sur un réseau qui hoquette ne montre rien.
    runProbe(true);
  }

  function waitStarted(): () => void {
    if (!probe) return () => {};
    const id = ++lastWait;
    const startedAfter = responses;
    waits.add(id);
    const timer = clock.setTimeout(() => {
      // Une réponse est arrivée depuis son départ (le serveur est éveillé, il travaille), ou déjà hors ligne : rien.
      if (!waits.has(id) || responses !== startedAfter || current !== "online") return;
      runProbe(false, () => {
        if (waits.size > 0 && current === "online") set("waking");
      });
    }, WAKING_AFTER_MS);
    return () => {
      if (!waits.delete(id)) return;
      clock.clearTimeout(timer);
      // Plus rien d'attendu (réponse arrivée, ou appel abandonné) : la capsule du réveil part.
      if (waits.size === 0 && current === "waking") set("online");
    };
  }

  function retryNow() {
    if (current !== "offline" || !probe) return;
    clearRetry();
    if (!probing) setChecking(true);
    runProbe(true);
  }

  return {
    state: () => current,
    checking: () => checkingNow,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reached,
    networkFailed,
    browserOffline: goOffline,
    waitStarted,
    retryNow,
    onRecovered: (listener) => {
      recoveredListeners.add(listener);
      return () => {
        recoveredListeners.delete(listener);
      };
    },
    start: (next) => {
      probe = next;
      if (current === "offline") scheduleRetry();
      return () => {
        if (probe === next) probe = null;
        clearRetry();
      };
    },
  };
}

/** L'état de toute l'app (un seul). */
export const connectivity = createConnectivity();
