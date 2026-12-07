// Les étapes vraies de l'envoi de la photo (build 8, lot « attente », 1 bis, validé par le fondateur « avec le 1bis
// en plus ») : pendant l'attente, sous la ligne de durée, « Envoi de la photo… » puis « Photo envoyée ✓ ·
// Comparaison avec les sites en ligne… ». Rien n'est inventé : seul le téléphone sait quand la photo est partie
// (progression de l'envoi, lib/upload-request.ts). Aucune progression reçue (pas de photo jointe, ancien chemin,
// fetch) : l'étape reste « none » et la ligne n'apparaît pas — jamais une étape bloquée ou fausse.
// En mémoire seulement ; rien n'est compté ni envoyé. Logique pure, testée. Imports relatifs : vitest.

export type UploadStep = "none" | "sending" | "sent";

/** Ce qu'un envoi signale (lib/upload-request.ts) : chaque appel au plus une fois, « sending » avant « sent ». */
export interface UploadWatch {
  /** Un premier événement de progression : la photo part. */
  onSending: () => void;
  /** La photo est entièrement partie. */
  onUploaded: () => void;
}

let state: { run: number; step: UploadStep } = { run: 0, step: "none" };
const listeners = new Set<() => void>();

function show(step: UploadStep): void {
  if (state.step === step) return;
  state = { ...state, step };
  for (const listener of [...listeners]) listener();
}

/** Un lancement commence (lib/api.ts, runSearch) : l'étape repart de « none », et seuls les signaux de CE lancement
 * comptent ensuite (un envoi plus ancien, abandonné, ne peut plus rien écrire). */
export function beginUploadSteps(): UploadWatch {
  const run = state.run + 1;
  state = { run, step: state.step };
  show("none");
  let sent = false;
  return {
    onSending: () => {
      if (state.run === run && !sent) show("sending");
    },
    onUploaded: () => {
      if (state.run !== run || sent) return;
      sent = true;
      show("sent");
    },
  };
}

/** Une attente paraît (components/spot-waiting.tsx) : elle ne montre jamais l'étape d'un lancement d'avant. Le
 * lancement en cours, lui, continue d'écrire (son numéro ne change pas). */
export function clearUploadSteps(): void {
  show("none");
}

export function currentUploadStep(): UploadStep {
  return state.step;
}

/** S'abonner aux changements (useSyncExternalStore) ; rend de quoi se désabonner. */
export function onUploadStepChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tests seulement : comme au démarrage de l'app. */
export function __resetUploadSteps(): void {
  state = { run: 0, step: "none" };
  listeners.clear();
}
