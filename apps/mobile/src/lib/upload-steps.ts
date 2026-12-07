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
  /** L'envoi a fini sans réponse réussie (coupure, délai, abandon, réponse en erreur). Avant « sent », l'étape revient
   * à « none » : « Envoi de la photo… » ne reste pas affiché pendant la relecture de la reprise (lib/spot-identify.ts). */
  onFailed: () => void;
}

let state: { run: number; step: UploadStep } = { run: 0, step: "none" };
const listeners = new Set<() => void>();

function show(step: UploadStep): void {
  if (state.step === step) return;
  state = { ...state, step };
  for (const listener of [...listeners]) listener();
}

/** Un lancement commence (lib/api.ts, runSearch) : l'étape repart de « none », et seuls les signaux de CE lancement
 * comptent ensuite (un envoi plus ancien, abandonné, ne peut plus rien écrire). « Photo envoyée » reste jusqu'au
 * lancement suivant, même si la réponse manque ensuite : le serveur a la photo. */
export function beginUploadSteps(): UploadWatch {
  const run = state.run + 1;
  state = { run, step: state.step };
  show("none");
  let ended = false;
  return {
    onSending: () => {
      if (state.run === run && !ended) show("sending");
    },
    onUploaded: () => {
      if (state.run !== run || ended) return;
      ended = true;
      show("sent");
    },
    onFailed: () => {
      if (state.run !== run || ended) return;
      ended = true;
      show("none");
    },
  };
}

export function currentUploadStep(): UploadStep {
  return state.step;
}

/** Le numéro du dernier lancement commencé. Une attente le lit à son premier rendu (components/spot-waiting.tsx). */
export function currentUploadRun(): number {
  return state.run;
}

/** L'étape que montre une attente apparue quand `since` était le dernier lancement : seulement celle d'un lancement
 * commencé APRÈS (le sien). Dès sa première image, jamais l'étape d'une recherche d'avant (restée « sent ») : ni à
 * l'écran, ni annoncée par VoiceOver, ni passée au calque d'entrée — sans rien effacer ni attendre un effet. */
export function uploadStepSince(since: number): UploadStep {
  return state.run > since ? state.step : "none";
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
