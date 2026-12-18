// Recette du build 12 dans le simulateur (point 62, 18 décembre 2026) : la taille du texte changée APP OUVERTE (Centre
// de contrôle) laissait Spotter sans titre et ses tuiles tranchées (« Vidé », « Pho ») jusqu'à la relance de l'app.
// Demande : tout ce qui dépend de la taille du texte suit la taille EN DIRECT, et ce qui a été mesuré pour une taille
// est oublié quand elle change.
//
// Ce que dit la lecture de React Native 0.86 (cause probable, non prouvée sans l'iPhone) : quand la taille change,
// l'iPhone remesure bien tous les textes (layoutContext.fontSizeMultiplier, enableFontScaleChangesUpdatingLayout), mais
// sur une COPIE native de l'arbre ; au rendu suivant de React (le moindre état qui change : retour au premier plan,
// rafraîchissement), React repart de SES nœuds, mesurés à l'ancienne taille (updateRuntimeShadowNodeReferencesOnCommit
// est éteint par défaut), et leur donne le texte déjà agrandi : un texte plus grand que sa boîte, tranché. Seul un texte
// recréé est mesuré à la nouvelle taille ; le compilateur React, lui, garde tels quels les textes qui n'ont pas changé.
//
// D'où, ici, deux valeurs tenues à jour en direct :
// - `scale` : la taille du texte de l'appareil, relue à chaque changement de dimensions (iOS l'annonce) et au retour au
//   premier plan, pour savoir qu'elle a changé ; les calculs des écrans (tuiles empilées, valeur sous le titre, hauteur
//   de la grande image…) lisent la même valeur, en direct, par useWindowDimensions() ;
// - `epoch` : un compteur qui avance une fois la taille posée (TEXT_SIZE_SETTLE_MS après le dernier changement : le
//   curseur du Centre de contrôle en envoie plusieurs) ; lib/preferences-context.tsx l'ajoute à la clé qui remonte
//   l'arbre des écrans, comme pour le thème et la langue : chaque texte est recréé, mesuré à la nouvelle taille, et
//   chaque mesure gardée pour l'ancienne taille repart de zéro. Rien au démarrage (la première taille lue n'est pas
//   un changement), rien sur le site (react-native-web y écrit 1, qui ne change jamais).
// Logique pure, testée (tests/taille-du-texte-en-direct.test.ts) ; le branchement à React Native est dans
// lib/use-font-scale.ts. Aucune importation : fichier lu par vitest.

/** Le temps laissé à iOS pour finir de remesurer l'app à la nouvelle taille, avant de recréer les textes. */
export const TEXT_SIZE_SETTLE_MS = 300;

/** Une taille du texte utilisable : un nombre fini et positif, sinon 1 (la taille de base). */
export function normalFontScale(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

/** D'où vient la taille : `read` la relit, `listen` prévient à chaque occasion de la relire (rend de quoi arrêter). */
export interface FontScaleSource {
  read: () => number;
  listen: (onMaybeChanged: () => void) => () => void;
}

export interface FontScaleStore {
  /** La taille du texte en ce moment (lue au premier abonnement, puis à chaque annonce). */
  scale: () => number;
  /** Avance de 1 quand une nouvelle taille est posée (TEXT_SIZE_SETTLE_MS après le dernier changement). */
  epoch: () => number;
  /** S'abonner (pour useSyncExternalStore) : la source n'est écoutée que tant qu'il y a des abonnés. */
  subscribe: (listener: () => void) => () => void;
  /** Relire la source tout de suite (une annonce de la source passe par là). */
  refresh: () => void;
}

type Timers = {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

const SYSTEM_TIMERS: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** La taille du texte, suivie en direct, et le compteur des tailles posées. */
export function createFontScaleStore(source: FontScaleSource, timers: Timers = SYSTEM_TIMERS): FontScaleStore {
  let current: number | null = null;
  let epoch = 0;
  let settle: unknown = null;
  let stop: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const read = () => normalFontScale(source.read());
  const refresh = () => {
    const next = read();
    if (current === null) {
      // Première lecture : la taille de départ, pas un changement (rien à recréer).
      current = next;
      return;
    }
    if (next === current) return;
    current = next;
    // Tout de suite : les calculs suivent la nouvelle taille (aucun écran remonté pour ça).
    notify();
    // Une fois la taille posée : le compteur avance (les textes seront recréés, mesurés à cette taille).
    if (settle !== null) timers.clearTimeout(settle);
    settle = timers.setTimeout(() => {
      settle = null;
      epoch += 1;
      notify();
    }, TEXT_SIZE_SETTLE_MS);
  };
  return {
    scale: () => {
      if (current === null) current = read();
      return current;
    },
    epoch: () => epoch,
    subscribe: (listener) => {
      listeners.add(listener);
      if (stop === null) {
        // Relue au premier abonnement : un changement survenu sans personne pour l'entendre compte quand même.
        refresh();
        stop = source.listen(refresh);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && stop !== null) {
          stop();
          stop = null;
        }
      };
    },
    refresh,
  };
}
