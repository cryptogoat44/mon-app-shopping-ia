import { useLayoutEffect, useRef, useState } from "react";

// Fluidité (30 décembre 2026) : dans une conversation, un fil de commentaires ou l'Activité, chaque lettre tapée ou chaque
// relecture redessinait TOUTES les lignes, parce que leurs gestes étaient recréés à chaque affichage de l'écran. Une ligne
// mémorisée (`memo`) avec ces gestes-ci n'est redessinée que si ce qu'elle montre change.

type Handlers = Record<string, (...args: never[]) => unknown>;

/** Des gestes dont l'identité ne change jamais, et qui appellent toujours la version du dernier affichage (jamais un état
 * dépassé). Pour des gestes seulement (un toucher, une action de VoiceOver) : ne pas les appeler pendant le rendu. */
export function useStableHandlers<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  const [stable] = useState(() => {
    const names = Object.keys(handlers);
    return Object.fromEntries(names.map((name) => [name, (...args: never[]) => latest.current[name]?.(...args)])) as T;
  });
  return stable;
}
