import { useEffect, useRef, useState } from "react";
import { locateNamedPiece } from "./api";
import { abortForTimeout } from "./app-timeout";
import { currentAnswer, namedZone, type NamedAnswer } from "./named-piece-zone";
import type { PieceZone } from "./piece-trace";

/** Au-delà, on n'attend plus : la recherche part sur la zone du membre (le serveur s'arrête à 8 s, plus l'envoi). */
const LOCATE_TIMEOUT_MS = 10_000;

/** « found » : `isNew`, la lumière vient de passer dessus ; « missing » : pas reconnue avec certitude, ou trop long ;
 * « failed » : la demande n'a pas abouti (réseau, ancien serveur), le serveur peut encore essayer pendant la recherche. */
export type LocateOutcome = { kind: "found"; zone: PieceZone; isNew: boolean } | { kind: "missing" } | { kind: "failed" };

/** La pièce écrite, repérée par l'IA dans la zone du membre (lib/named-piece-zone.ts). Un seul appel pour les mêmes mots
 * dans la même zone ; mots, zone ou image changés, ou écran quitté : la réponse en route est oubliée. */
export function useNamedPieceZone({ uri, zone, words }: { uri: string | null; zone: PieceZone | null; words: string }) {
  const [last, setLast] = useState<NamedAnswer | null>(null);
  const [locating, setLocating] = useState(false);
  const running = useRef<{ controller: AbortController; outcome: Promise<LocateOutcome> } | null>(null);
  const typed = words.trim();
  const answer = currentAnswer(last, zone, typed);

  useEffect(
    () => () => {
      running.current?.controller.abort();
      running.current = null;
      setLocating(false);
    },
    [uri, zone, typed]
  );

  async function ask(imageUri: string, from: PieceZone, controller: AbortController): Promise<LocateOutcome> {
    const timer = setTimeout(() => abortForTimeout(controller), LOCATE_TIMEOUT_MS);
    const mine = () => running.current?.controller === controller;
    try {
      const crop = await locateNamedPiece({ crop: from.crop, imageUri, words: typed }, controller.signal);
      if (!mine()) return { kind: "failed" };
      const found = crop ? namedZone(crop, from) : null;
      setLast({ from, words: typed, zone: found });
      return found ? { kind: "found", zone: found, isNew: true } : { kind: "missing" };
    } catch {
      return controller.signal.aborted && mine() ? { kind: "missing" } : { kind: "failed" };
    } finally {
      clearTimeout(timer);
      if (mine()) {
        running.current = null;
        setLocating(false);
      }
    }
  }

  function locate(): Promise<LocateOutcome> {
    if (answer) return Promise.resolve(answer.zone ? { kind: "found", zone: answer.zone, isNew: false } : { kind: "missing" });
    if (running.current) return running.current.outcome;
    if (!uri || !zone || typed === "") return Promise.resolve({ kind: "failed" });
    const controller = new AbortController();
    setLocating(true);
    // Posé avant l'appel : `ask` se reconnaît dès sa première attente.
    const run = { controller, outcome: Promise.resolve<LocateOutcome>({ kind: "failed" }) };
    running.current = run;
    run.outcome = ask(uri, zone, controller);
    return run.outcome;
  }

  return { answer, locating, locate };
}
