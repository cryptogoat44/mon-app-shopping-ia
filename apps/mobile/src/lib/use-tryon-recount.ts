import { useEffect, useState } from "react";
import { refreshTryonStatus } from "@/lib/tryon-status";

// Ce qu'il reste au membre, quand la réponse à un envoi s'est perdue : le nombre connu n'est peut-être plus le bon. Il ne se
// montre qu'une fois relu au serveur, redemandé tant que le réseau manque et que l'écran est là.

const AGAIN_MS = 5_000;

/** `doubt` : le nombre connu est à relire. Rend vrai quand il peut se montrer. */
export function useRecount(doubt: boolean): boolean {
  const [read, setRead] = useState(!doubt);
  useEffect(() => {
    if (read) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    const ask = () =>
      refreshTryonStatus().then(
        () => {
          if (live) setRead(true);
        },
        () => {
          if (live) timer = setTimeout(ask, AGAIN_MS);
        }
      );
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [read]);
  return read;
}
