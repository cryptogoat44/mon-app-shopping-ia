// Ce que le moteur du miroir pose dans l'espace commun de l'app, et ce qu'on en garde (relu dans les sources des modules
// installés, @livekit/react-native 2.11.1 et react-native-url-polyfill). `registerGlobals` :
// - remplace `URL` et `URLSearchParams`, déjà complets dans l'app (Expo) : remis tout de suite, rien d'autre ne change de
//   lecteur d'adresses ;
// - ajoute `crypto`, avec `randomUUID` seulement. La connexion au compte (Supabase) prend un `crypto` présent pour un vrai et
//   échouerait en lui demandant un tirage : présent le temps du miroir, retiré ensuite ;
// - ajoute les classes du direct (RTCPeerConnection, MediaStream…), MediaRecorder, `navigator.userAgent` et, là où il n'y en a
//   pas, des flux et des outils de JavaScript : personne d'autre dans l'app n'en dépend, ils restent.
// Logique pure, testée (tests/tryon-mirror-globals.test.ts).

const REPLACED = ["URL", "URLSearchParams"] as const;

type Scope = Record<string, unknown>;

export interface GlobalsGuard {
  /** Juste après `registerGlobals` : remet ce qui a été remplacé, retient ce qui a été ajouté. */
  settle: () => void;
  /** Le miroir est quitté. */
  putAway: () => void;
  /** Le miroir se rouvre. */
  takeOut: () => void;
}

/** À créer AVANT de lire le moindre module du direct : les lire suffit à en poser certains. */
export function guardGlobals(scope: Scope = globalThis as unknown as Scope): GlobalsGuard {
  const replaced = REPLACED.map((key) => ({ key, before: Object.getOwnPropertyDescriptor(scope, key) }));
  const hadCrypto = scope.crypto !== undefined;
  let borrowed: PropertyDescriptor | undefined;
  return {
    settle() {
      for (const { key, before } of replaced) if (before?.configurable) Object.defineProperty(scope, key, before);
      const added = hadCrypto ? undefined : Object.getOwnPropertyDescriptor(scope, "crypto");
      if (added?.configurable) borrowed = added;
    },
    putAway() {
      if (borrowed) Reflect.deleteProperty(scope, "crypto");
    },
    takeOut() {
      if (borrowed) Object.defineProperty(scope, "crypto", borrowed);
    },
  };
}
