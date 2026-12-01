import { useCallback, useRef } from "react";
import { useScrollToTop } from "expo-router";
import { useReduceMotion } from "@/lib/use-reduce-motion";

// Retours du build 4, points 2 (capture 15) : « en appuyant sur l'icône en bas
// de la page où on est, on puisse remonter tout en haut de manière fluide ».
// La barre maison annonce `tabPress` (components/tab-bar.tsx) ; `useScrollToTop`
// d'expo-router l'écoute et ne remonte que si l'onglet était DÉJÀ affiché
// (venir d'un autre onglet n'y fait rien, c'est l'usage).

/** Une liste qui défile : une FlatList (`scrollToOffset`) ou une ScrollView (`scrollTo`). */
export type ScrollTopTarget = {
  scrollToOffset?(params: { offset: number; animated?: boolean }): void;
  scrollTo?(params: { y: number; animated?: boolean }): void;
};

/** Remonte `target` tout en haut ; rien si la liste n'est pas (encore) montée. */
export function scrollTargetToTop(target: ScrollTopTarget | null | undefined, animated: boolean): boolean {
  if (!target) return false;
  if (target.scrollToOffset) {
    target.scrollToOffset({ offset: 0, animated });
    return true;
  }
  if (target.scrollTo) {
    target.scrollTo({ y: 0, animated });
    return true;
  }
  return false;
}

/** Toucher l'icône de l'onglet ouvert remonte la liste affichée, en douceur ;
 * avec « Réduire les animations », d'un coup. `target` est relu au moment du
 * toucher : un écran à plusieurs listes (le Fil, le Profil) rend celle qui est
 * affichée (« aiguillage »). */
export function useTabScrollToTop(target: () => ScrollTopTarget | null | undefined): void {
  const reduceMotion = useReduceMotion();
  const latest = useRef({ target, reduceMotion });
  latest.current = { target, reduceMotion };
  // Un objet stable qui a l'allure d'une FlatList : useScrollToTop l'appelle tel quel.
  const proxy = useRef({
    scrollToOffset: () => {
      scrollTargetToTop(latest.current.target(), !latest.current.reduceMotion);
    },
  });
  useScrollToTop(proxy);
}

/** Pour une liste rangée dans un composant enfant (les Envies) : un ref « à rappel »
 * qui range la FlatList ou la ScrollView montée dans `ref`. */
export function useScrollTargetRef(ref: { current: ScrollTopTarget | null } | undefined) {
  return useCallback(
    (node: ScrollTopTarget | null) => {
      if (ref) ref.current = node;
    },
    [ref]
  );
}
