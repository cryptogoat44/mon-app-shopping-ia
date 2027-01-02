// Essai du build 16 (30 décembre 2026) : hors ligne, la capsule « Pas de connexion » (components/connection-capsule.tsx)
// couvrait le premier message d'une conversation et le nom sur le Profil. Elle garde sa place, la même partout (croquis 35) ;
// ces écrans lui en laissent une en tête de leur contenu, tant qu'elle est là. Elle dit ici combien il lui faut (elle grandit
// avec la taille du texte). Logique pure, testée.

export interface CapsuleRoomStore {
  /** Ce que la capsule occupe sous la barre du haut, en points ; 0 : pas de capsule. */
  get: () => number;
  set: (height: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createCapsuleRoom(): CapsuleRoomStore {
  let room = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => room,
    set(height) {
      const next = Math.max(0, Math.ceil(height));
      if (next === room) return;
      room = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const capsuleRoom = createCapsuleRoom();
