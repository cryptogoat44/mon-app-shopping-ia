// Combien de fenêtres (Modal : feuilles, menus, photo en grand, cabine) sont à
// l'écran, pour toute l'app. L'iPhone ne montre qu'une fenêtre à la fois : ce
// qui s'ouvre tout seul (components/purchase-arrivals.tsx) attend qu'il n'y en
// ait plus aucune, au lieu de se poser sur ce que la personne regarde.
import { useLayoutEffect } from "react";

let count = 0;
const listeners = new Set<() => void>();

function change(by: number): void {
  count += by;
  for (const listener of listeners) listener();
}

export const windowsOpen = (): boolean => count > 0;

export function onWindowsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Une fenêtre se compte tant qu'elle est ouverte ; rend de quoi la décompter, une seule fois. */
export function countWindow(): () => void {
  change(1);
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    change(-1);
  };
}

/** Dans chaque composant qui ouvre une fenêtre (tests/fenetres-ouvertes.test.ts les liste). */
export function useWindowOpen(open: boolean): void {
  useLayoutEffect(() => (open ? countWindow() : undefined), [open]);
}
