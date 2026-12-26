// Les vagues de l'attente (components/waiting-sea.tsx) et l'ouverture des résultats : la page de résultats reprend l'image fixe
// des vagues, jamais leur film ; il se fond donc d'abord dans cette image, et rien ne saute d'un écran à l'autre. Logique pure,
// testée (tests/attente-resultats.test.ts).

type Settle = () => Promise<void>;

let current: Settle | null = null;

/** Le film à l'écran dit comment se poser ; rend de quoi l'oublier. */
export function holdSea(settle: Settle): () => void {
  current = settle;
  return () => {
    if (current === settle) current = null;
  };
}

/** Les résultats vont s'ouvrir : le film se pose. Aucun film à l'écran : tout de suite. */
export async function settleSea(): Promise<void> {
  await current?.().catch(() => {});
}
