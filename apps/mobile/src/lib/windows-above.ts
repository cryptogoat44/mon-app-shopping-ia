import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import { SHEET_CLOSE_FALLBACK_MS } from "./after-sheet-close";

// Une fenêtre (Modal) ne se ferme jamais tant qu'une autre est ouverte par-dessus elle.
// Essai dans le simulateur du 29 décembre 2026, sur ba72117 : « + » touché puis l'écran balayé aussitôt, la grille des
// émojis se refermait et plus rien ne répondait ; il fallait fermer l'app. La grille n'était pas encore à l'écran : le
// doigt tombait sur le menu du message, qui se fermait alors qu'elle s'ouvrait. Or l'iPhone, à qui l'on demande de fermer
// une fenêtre qui en porte une autre, ferme celle du DESSUS et garde la première : vide, invisible, elle prenait tous les
// touchers. Chaque fenêtre qui s'ouvre retient donc celle qui la porte (`useHoldBelow`), dès le rendu qui la demande et
// jusqu'à ce que l'iPhone dise qu'elle est partie. Pendant ce temps, celle du dessous (`useWindowsAbove`) :
// - n'écoute plus aucun geste (`above()`) : c'est la fenêtre du dessus qu'on ferme ;
// - fermée quand même par son écran, reste ouverte (`held`) et part juste après.

type Hold = () => () => void;

/** Donné par une fenêtre à celles qui s'ouvrent dedans. */
export const WindowBelow = createContext<Hold | null>(null);

export interface WindowsAbove {
  /** À donner à `WindowBelow.Provider`, autour de tout ce que la fenêtre contient. */
  hold: Hold;
  /** Une fenêtre est ouverte par-dessus, pour le rendu : la fenêtre reste ouverte (`visible={visible || held}`). */
  held: boolean;
  /** La même chose, lue au moment d'un geste. */
  above: () => boolean;
}

/** Le compte des fenêtres du dessus. Chacune ne rend sa place qu'une fois. */
export function countHolds(onChange: (held: boolean) => void): { hold: Hold; above: () => boolean } {
  let count = 0;
  return {
    hold: () => {
      count += 1;
      if (count === 1) onChange(true);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        count -= 1;
        if (count === 0) onChange(false);
      };
    },
    above: () => count > 0,
  };
}

/** Pour une fenêtre qui peut en porter une autre. */
export function useWindowsAbove(): WindowsAbove {
  const [held, setHeld] = useState(false);
  const holds = useMemo(() => countHolds(setHeld), []);
  return { hold: holds.hold, held, above: holds.above };
}

/** Pour une fenêtre ouverte dans une autre : la retient tant que `open`. Rend ce qu'il faut appeler quand l'iPhone dit
 * qu'elle est partie (`onDismiss` de Modal) ; un secours si cette fin n'est jamais dite. Ailleurs, rien à attendre. */
export function useHoldBelow(open: boolean): () => void {
  const hold = useContext(WindowBelow);
  const release = useRef<(() => void) | null>(null);
  function letGo() {
    release.current?.();
    release.current = null;
  }
  useLayoutEffect(() => {
    if (open) {
      release.current ??= hold?.() ?? null;
      return;
    }
    if (!release.current) return;
    if (Platform.OS !== "ios") {
      letGo();
      return;
    }
    const timer = setTimeout(letGo, SHEET_CLOSE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [open, hold]);
  useEffect(() => () => release.current?.(), []);
  return () => {
    if (!open) letGo();
  };
}
