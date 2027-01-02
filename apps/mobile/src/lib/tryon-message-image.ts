// « Avis » : les images d'essai d'une conversation, lues avec la connexion du membre (lib/api.ts, fetchTryonMessageImage)
// et gardées en mémoire seulement, jamais sur l'appareil : une conversation relue toutes les 5 s, ou un message soulevé par
// son menu, ne la redemande pas. Quelques-unes, les dernières vues ; un autre compte les oublie toutes.
// Logique pure, testée (tests/avis-essayage.test.ts). Imports relatifs : fichier lu par vitest.

/** Une image fait quelques centaines de Ko : la mémoire en garde six. */
export const TRYON_IMAGES_KEPT = 6;

export interface TryonImages {
  /** L'image déjà lue pour ce compte ; null : à demander. */
  kept(owner: string | null, key: string): string | null;
  /** L'image, lue une seule fois même demandée deux fois en même temps. Un échec n'est pas retenu. */
  load(owner: string | null, key: string): Promise<string>;
}

export function tryonImages(read: (key: string) => Promise<string>, max: number = TRYON_IMAGES_KEPT): TryonImages {
  let account: string | null = null;
  let images = new Map<string, string>();
  let pending = new Map<string, Promise<string>>();

  function of(owner: string | null) {
    if (owner === account) return;
    account = owner;
    images = new Map();
    pending = new Map();
  }

  return {
    kept(owner, key) {
      of(owner);
      return images.get(key) ?? null;
    },
    load(owner, key) {
      of(owner);
      const ready = images.get(key);
      if (ready) return Promise.resolve(ready);
      const asked = pending.get(key);
      if (asked) return asked;
      // Le compte a changé pendant la lecture : l'image arrivée n'est gardée pour personne.
      const [mine, waiting] = [images, pending];
      const request = read(key)
        .then((image) => {
          mine.set(key, image);
          for (const oldest of mine.keys()) {
            if (mine.size <= max) break;
            mine.delete(oldest);
          }
          return image;
        })
        .finally(() => waiting.delete(key));
      waiting.set(key, request);
      return request;
    },
  };
}
