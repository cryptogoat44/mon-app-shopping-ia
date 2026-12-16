import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

// « Réduire les animations » (iPhone, ou prefers-reduced-motion du navigateur), UNE lecture pour toute l'app (analyse
// « mouvement » du 16 décembre 2026, charte R13) : avant, le réglage était lu de quatre façons (ce crochet, une copie
// lue une seule fois dans lib/use-hero-reveal.ts, des lectures ponctuelles dans cinq composants, une variable de
// module dans la feuille), si bien qu'activé depuis le Centre de contrôle il n'atteignait la moitié des écrans qu'à
// leur prochaine ouverture ; et chaque image (FadeInImage) demandait le réglage au téléphone et ajoutait son écouteur.
// Désormais : une demande au premier usage, un seul écouteur, suivi en direct ; les écrans (useReduceMotion) et le code
// hors de React, lu au moment de chaque mouvement (reduceMotionNow, ex. la feuille partagée), voient la même valeur.
// Inconnu (avant la réponse du téléphone) : false.

let reduceMotion = false;
let started = false;
const listeners = new Set<() => void>();

function setReduceMotion(value: boolean): void {
  if (value === reduceMotion) return;
  reduceMotion = value;
  for (const listener of listeners) listener();
}

function start(): void {
  if (started) return;
  started = true;
  AccessibilityInfo.isReduceMotionEnabled()
    .then(setReduceMotion)
    .catch(() => {});
  AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
}

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Le réglage à cet instant, hors de React (au moment d'un mouvement). Le premier appel commence le suivi. */
export function reduceMotionNow(): boolean {
  start();
  return reduceMotion;
}

/** Le rendu des pages du site fait d'avance (sortie « static ») : faux, comme avant l'arrivée de la réponse. Le
 * navigateur ne répond qu'une fois la page ouverte ; le serveur, sans fenêtre, n'a rien à lire. */
function serverSnapshot(): boolean {
  return false;
}

/** « Réduire les animations » est-il activé ? Suivi en direct : le réglage changé pendant que l'app est ouverte
 * s'applique tout de suite, à tous les écrans. */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, reduceMotionNow, serverSnapshot);
}
