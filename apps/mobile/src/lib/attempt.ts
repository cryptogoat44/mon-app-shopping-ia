// Build 12, lot 7 (fluidité, audit du 18 décembre 2026). Le compilateur React (activé dans app.json) laisse de côté,
// sans rien dire, tout composant ou crochet dont un `try` a un `finally` ou n'a pas de `catch` : l'écran entier se
// redessine alors à chaque rendu. Cet outil garde exactement le même comportement, écrit hors des composants (ce
// fichier n'en contient aucun, le compilateur ne le lit pas) : l'écran redevient compilable, donc mémorisé.
// Logique pure, testée (aucun import : lue par vitest).

/** `run`, puis `after` quoi qu'il arrive (succès, erreur relancée telle quelle, retour anticipé) : le `try … finally`
 * d'avant. */
export async function withFinally<T>(run: () => Promise<T>, after: () => void): Promise<T> {
  try {
    return await run();
  } finally {
    after();
  }
}

/** Un geste à la fois : l'outil rendu ignore tout appel lancé pendant qu'un autre tourne encore, et se libère quand
 * celui-ci finit (succès ou erreur relancée). Il remplace un `useRef(false)` lu dans un menu construit au rendu, que le
 * compilateur refuse (« accès à une référence pendant le rendu ») : créé une fois par écran (`useState(oneAtATime)`). */
export function oneAtATime(): (run: () => Promise<void>) => Promise<void> {
  let busy = false;
  return async (run) => {
    if (busy) return;
    busy = true;
    try {
      await run();
    } finally {
      busy = false;
    }
  };
}

/** Compte les changements faits par le membre : une lecture partie avant l'un d'eux ne remet pas l'ancien état à l'écran.
 * Comme `oneAtATime`, créé une fois (useState) plutôt qu'une référence lue par des menus construits au rendu. */
export function changeCounter(): { note: () => void; count: () => number } {
  let changes = 0;
  return { note: () => void (changes += 1), count: () => changes };
}
