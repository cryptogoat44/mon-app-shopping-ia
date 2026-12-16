// Un bouton ne part jamais deux fois (charte d'homogénéité, règle R25 ; décision du fondateur du 16 décembre 2026).
// Deux touchers rapides arrivaient avant que l'écran n'ait rendu son état « en cours » : l'envoi partait deux fois.
// Le bouton commun (components/button.tsx) passe chaque appui par `pressOnce` :
// - un appui pendant qu'un autre court encore est ignoré ;
// - une action qui rend une promesse tient le bouton occupé (roue dans le bouton) jusqu'à sa fin, réussie ou non ;
// - une action immédiate le tient fermé un court instant (`PRESS_LOCK_MS`) : le second toucher d'un double-toucher.
// Logique pure, sans React : lue par tests/fondations.test.ts.

/** Une action immédiate : le bouton reste fermé ce temps (millisecondes), assez pour un double-toucher. */
export const PRESS_LOCK_MS = 400;

/** Le verrou d'un bouton (une référence React, ou un objet simple dans les tests). */
export interface PressLock {
  current: boolean;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/** Lance `action` si le bouton est libre. `onBusy(true)` puis `onBusy(false)` encadrent une action qui rend une
 * promesse. Rend vrai si l'action est partie. */
export function pressOnce(lock: PressLock, action: () => unknown, onBusy: (busy: boolean) => void): boolean {
  if (lock.current) return false;
  lock.current = true;
  let result: unknown;
  try {
    result = action();
  } catch (error) {
    lock.current = false;
    throw error;
  }
  if (isThenable(result)) {
    onBusy(true);
    const release = () => {
      lock.current = false;
      onBusy(false);
    };
    result.then(release, release);
  } else {
    setTimeout(() => {
      lock.current = false;
    }, PRESS_LOCK_MS);
  }
  return true;
}
