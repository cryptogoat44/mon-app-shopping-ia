import { useSyncExternalStore } from "react";

// « L'écho de Garder » (idée validée par le fondateur, 26 décembre 2026) : la pièce gardée, l'icône Profil de la barre du bas prend
// le bronze un instant : c'est là qu'elle est rangée. Un simple compteur : chaque « Garder » réussi l'augmente (components/
// living-icons.tsx, EchoIcon).

let echoes = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const current = () => echoes;

export function echoKept(): void {
  echoes += 1;
  for (const listener of [...listeners]) listener();
}

export function useKeepEcho(): number {
  return useSyncExternalStore(subscribe, current, current);
}
