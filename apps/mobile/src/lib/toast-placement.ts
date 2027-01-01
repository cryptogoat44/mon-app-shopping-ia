// Place du message flottant (toast-context.tsx). Logique pure, testée.
// Build 11 (point 15, décision du fondateur du 14 décembre 2026) : « Alerte
// enregistrée » couvrait « Voir chez … » sur la fiche d'une envie, et
// « Notifications activées » la zone d'écriture d'une conversation. Une seule
// place, calculée comme la barre d'onglets flottante (lib/tab-bar-metrics.ts,
// plus de 110 écrits en dur) : 16 pt au-dessus d'elle, comme le bandeau
// d'annonces. Elle ne monte que pour passer au-dessus du clavier, ou de ce
// qu'un écran déclare (zone d'écriture, bouton principal) : jamais par-dessus.
// Import relatif : fichier testé par vitest.
import { FLOATING_BAR, tabBarSpace } from "./tab-bar-metrics";

/** Air laissé au-dessus de ce que le message ne couvre pas (pilule, clavier,
 * zone d'écriture, bouton principal) : le même que sous les listes. */
const CLEARANCE = FLOATING_BAR.contentGap;
/** Ce qui finit à moins de 8 pt sous le message est jugé collé : il passe au-dessus. */
const MIN_GAP = 8;
/** Hauteur d'un message d'une ligne, avant sa première mesure : la capsule de 40 pt du croquis 56 « Le petit
 * message » (validé par le fondateur le 16 décembre 2026 ; avant, la grande pilule de 44 pt). */
export const TOAST_HEIGHT = 40;

/** Hauteur habituelle (du bas de l'écran au bas du message) : 16 pt au-dessus
 * de la pilule. iPhone à Face ID : 102 ; sans zone du bas : 88 ; site : 90. */
export function toastRest(insetBottom: number, barHeight: number = FLOATING_BAR.height): number {
  return tabBarSpace(insetBottom, barHeight);
}

/** Ce que le message ne couvre jamais, dans la fenêtre : son haut et sa hauteur. */
export interface KeepClearFrame {
  y: number;
  height: number;
}

export interface ToastPlace {
  /** Zones sûres du bas et du haut de l'écran. */
  insetBottom: number;
  insetTop?: number;
  /** Hauteur de la pilule (FLOATING_BAR.height, webHeight sur le site). */
  barHeight?: number;
  /** Clavier de l'iPhone, 0 s'il est fermé. */
  keyboardHeight?: number;
  windowHeight?: number;
  /** Hauteur mesurée du message (TOAST_HEIGHT avant sa mesure). */
  toastHeight?: number;
  /** Les vues déclarées par l'écran au premier plan (useToastKeepClear). */
  keepClear?: readonly KeepClearFrame[];
}

function positive(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Distance entre le bas de l'écran et le bas du message.
 * 1. Au-dessus de la pilule (toastRest), même sur un écran qui n'en a pas : une seule place.
 * 2. Clavier ouvert (iPhone) : juste au-dessus. Une simple barre (clavier physique branché) ne change rien.
 * 3. Ce que l'écran déclare (zone d'écriture posée sur le clavier, « Voir chez … ») : le message passe
 *    au-dessus de chaque vue qu'il couvrirait, de la plus basse à la plus haute.
 * Plus de place au-dessus (le message passerait sous l'heure) : la place du point 2, comme avant. */
export function toastBottom(place: ToastPlace): number {
  const rest = toastRest(place.insetBottom, place.barHeight);
  const keyboard = positive(place.keyboardHeight);
  const start = keyboard > 0 ? Math.max(rest, keyboard + CLEARANCE) : rest;
  const windowHeight = positive(place.windowHeight);
  if (windowHeight === 0 || !place.keepClear?.length) return start;
  const height = positive(place.toastHeight) || TOAST_HEIGHT;
  // Distances au bas de l'écran, seulement ce qui est à l'écran, de la plus basse à la plus haute.
  const zones = place.keepClear
    .filter((frame) => Number.isFinite(frame.y) && positive(frame.height) > 0)
    .map((frame) => ({ low: windowHeight - frame.y - frame.height, high: windowHeight - frame.y }))
    .filter((zone) => zone.high > 0 && zone.low < windowHeight)
    .sort((a, b) => a.low - b.low);
  let bottom = start;
  for (const zone of zones) {
    if (zone.low < bottom + height && zone.high + MIN_GAP > bottom) bottom = zone.high + CLEARANCE;
  }
  return bottom + height <= windowHeight - positive(place.insetTop) - MIN_GAP ? bottom : start;
}

/** Les vues que le message ne couvre jamais (toast-context.tsx, useToastKeepClear) :
 * ajoutées et retirées par les écrans ; le message les remesure à chaque changement. */
export interface KeepClearRegistry<T> {
  /** Ajoute une vue ; la fonction rendue la retire. */
  add: (view: T) => () => void;
  views: () => T[];
  /** Une vue déjà là a changé de place. */
  moved: () => void;
  /** Prévenu à chaque ajout, retrait ou changement de place ; la fonction rendue arrête. */
  subscribe: (listener: () => void) => () => void;
}

export function createKeepClearRegistry<T>(): KeepClearRegistry<T> {
  const views = new Set<T>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  return {
    add: (view) => {
      views.add(view);
      changed();
      return () => {
        if (views.delete(view)) changed();
      };
    },
    views: () => [...views],
    moved: changed,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// ---- Le message et les changements d'écran ----
// Build 11, troisième vague (croquis 18, retour du fondateur du 15 décembre 2026) : « Recherche supprimée. » restait
// affiché sur l'écran ouvert juste après. Un message appartient à l'écran où il a été montré : quand le membre va
// ailleurs, il disparaît. Seule exception, le message montré par le geste même qui change d'écran (« Pièce envoyée »
// puis le retour au résultat, « Mot de passe changé » puis l'accueil, « Recherche supprimée » depuis l'écran du
// résultat, qui ramène à l'accueil) : il passe sur l'écran d'arrivée, une fois, et le changement suivant l'emporte.

/** Un message montré moins longtemps que cela avant un changement d'écran fait partie du geste qui l'a changé. */
export const TOAST_NAVIGATION_GRACE_MS = 500;

/** Ce que devient le message affiché quand l'écran change. `shownMsAgo` : depuis son affichage ; `carried` : il a
 * déjà passé un changement d'écran. */
export function toastOnNavigation(shownMsAgo: number, carried: boolean): "keep" | "dismiss" {
  if (carried) return "dismiss";
  return shownMsAgo >= 0 && shownMsAgo <= TOAST_NAVIGATION_GRACE_MS ? "keep" : "dismiss";
}
