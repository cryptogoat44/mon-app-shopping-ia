// Les essais automatiques du lecteur officiel (components/official-gate.tsx ; les règles et leurs raisons :
// lib/player-patience.ts). Un échec passager est dit à `failed` ; le crochet attend, puis appelle `onAttempt`. Il attend
// aussi moins longtemps quand il y a une bonne raison : réseau revenu (lib/connectivity.ts), app revenue au premier plan ;
// jamais avant le délai de nos propres limites. En pause (écran recouvert, membre occupé à sa capture), rien ne part.
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { connectivity } from "./connectivity";
import { ApiError } from "./api-error";
import type { FallbackReason } from "./player-decision";
import { autoRetryBudget, guideDelay, retryDelay, type RetryKind } from "./player-patience";

/** Le guide de capture proposé pendant que les essais continuent. `readyAt` : nos limites, l'heure donnée par le serveur. */
export interface WaitingGuide {
  reason: FallbackReason;
  readyAt: number | null;
}

interface Rest {
  kind: RetryKind;
  until: number;
  limited: boolean;
}

export function usePlayerPatience({ paused, onAttempt }: { paused: boolean; onAttempt: (kind: RetryKind) => void }) {
  /** L'attente entre deux essais ; null : un essai est en cours (ou rien n'a échoué). */
  const [rest, setRest] = useState<Rest | null>(null);
  const [guide, setGuide] = useState<WaitingGuide | null>(null);
  /** L'échec qui attend d'être dit, à l'heure où il le sera. */
  const [guideDue, setGuideDue] = useState<(WaitingGuide & { at: number }) | null>(null);
  /** `since` : le début de l'attente du membre (null : la vidéo était là, l'attente commence au prochain échec). */
  const series = useRef<{ since: number | null; failures: number }>({ since: Date.now(), failures: 0 });
  const latest = useRef(onAttempt);
  useEffect(() => {
    latest.current = onAttempt;
  });

  /** Un essai a échoué pour une raison passagère. `error` : nos limites y disent leur délai (en-tête Retry-After). */
  const failed = useCallback((reason: FallbackReason, kind: RetryKind, error?: unknown) => {
    const retryAfterSeconds = error instanceof ApiError ? error.retryAfterSeconds : null;
    const now = Date.now();
    const limited = reason === "embed_limited";
    series.current.failures += 1;
    series.current.since ??= now;
    const delay = retryDelay({ failures: series.current.failures, limited, retryAfterSeconds, offline: connectivity.state() === "offline" });
    setRest({ kind, until: now + delay, limited });
    setGuideDue({ reason, readyAt: limited && retryAfterSeconds ? now + delay : null, at: now + guideDelay({ sinceMs: series.current.since, now, failures: series.current.failures, limited, waitMs: delay }) });
  }, []);

  const reset = useCallback((since: number | null) => {
    series.current = { since, failures: 0 };
    setRest(null);
    setGuide(null);
    setGuideDue(null);
  }, []);
  /** La vidéo est là, ou la réponse est nette (un refus, une carte) : plus rien à attendre. */
  const settled = useCallback(() => reset(null), [reset]);
  const pending = useRef<Rest | null>(null);
  pending.current = rest;
  /** Le membre vient de demander la vidéo : l'attente commence maintenant, et l'essai qui attendait part tout de suite. */
  const begin = useCallback(() => {
    const kind = pending.current?.kind;
    reset(Date.now());
    if (kind) latest.current(kind);
  }, [reset]);

  useEffect(() => {
    if (!rest || paused) return;
    // Réseau revenu et app revenue peuvent arriver ensemble : un seul essai.
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      const now = Date.now();
      // Sans réseau, l'appel ne part pas vraiment : il ne compte pas.
      if (connectivity.state() !== "offline") {
        const wait = autoRetryBudget.waitMs(rest.kind, now);
        if (wait > 0) return setRest({ ...rest, until: now + wait });
        autoRetryBudget.take(rest.kind, now);
      }
      setRest(null);
      latest.current(rest.kind);
    };
    const timer = setTimeout(go, Math.max(0, rest.until - Date.now()));
    const early = () => {
      if (!rest.limited || Date.now() >= rest.until) go();
    };
    const stopRecovered = connectivity.onRecovered(early);
    const app = AppState.addEventListener("change", (next) => {
      if (next === "active") early();
    });
    return () => {
      clearTimeout(timer);
      stopRecovered();
      app.remove();
    };
  }, [rest, paused]);

  // La capture proposée : à son heure, une fois ; ensuite sa raison suit la dernière panne.
  const shown = guide !== null;
  useEffect(() => {
    if (!guideDue) return;
    const show = () => setGuide({ reason: guideDue.reason, readyAt: guideDue.readyAt });
    if (shown) return show();
    const timer = setTimeout(show, Math.max(0, guideDue.at - Date.now()));
    return () => clearTimeout(timer);
  }, [guideDue, shown]);

  return {
    /** Entre deux essais : rien ne doit partir. */
    waiting: rest !== null,
    guide,
    failed,
    settled,
    begin,
  };
}

