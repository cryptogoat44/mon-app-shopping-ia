import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "expo-router";
import { createClock, startOfDay } from "./clock";

// Point 74 des retours du build 12 : l'horloge commune de l'app (lib/clock.ts), branchée à React et à iOS. Remplace les
// fausses horloges du point 70 (useNow de lib/format.ts, useDayStart de lib/message-thread.ts), relues seulement quand
// l'écran se redessinait pour une autre raison : passé minuit, une case gardée (memo, compilateur React) gardait son
// « Aujourd'hui ». Ici, l'affichage est PRÉVENU : il se redessine quand ce qu'il montre change, et seulement alors.
const clock = createClock({
  now: () => Date.now(),
  listen: (onActiveChange) => {
    const subscription = AppState.addEventListener("change", (state) => onActiveChange(state === "active"));
    return () => subscription.remove();
  },
});

const NO_SUBSCRIPTION = () => () => {};
const dayStartReading = () => startOfDay(clock.reading());

/** Relire l'heure tout de suite : à chaque changement d'écran (app/_layout.tsx). Les affichages ne sont prévenus que si
 * la minute a changé. */
export function refreshClock(): void {
  clock.refresh();
}

/** Minuit du jour en cours (à l'heure de l'appareil), pour « Aujourd'hui », « Hier », « 14 h 32 » d'aujourd'hui. Change à
 * minuit (écran ouvert), au retour sur l'écran et au retour au premier plan ; ne redessine rien d'autre (une case qui
 * l'appelle n'est redessinée que si le jour change, memo ou pas). */
export function useDayStart(): number {
  return useSyncExternalStore(clock.subscribe, dayStartReading, dayStartReading);
}

/** L'heure partagée, à la minute près, pour « il y a 5 min ». Tant que l'écran est au premier plan, l'horloge avance à
 * chaque minute ; écran caché (un autre onglet, un écran posé dessus) : rien ne le redessine, et il repart à l'heure
 * juste au retour. Seulement dans un écran de la navigation (useIsFocused). */
export function useNow(): number {
  const focused = useIsFocused();
  useEffect(() => (focused ? clock.holdMinuteTicks() : undefined), [focused]);
  return useSyncExternalStore(focused ? clock.subscribe : NO_SUBSCRIPTION, clock.reading, clock.reading);
}

/** Un texte qui dépend de l'heure (le jour à Paris d'une page entière, par exemple) : l'écran n'est redessiné que si ce
 * TEXTE change (jamais à chaque minute). `text` ne lit que l'heure reçue. */
export function useClockText(text: (now: number) => string): string {
  const read = () => text(clock.reading());
  return useSyncExternalStore(clock.subscribe, read, read);
}
