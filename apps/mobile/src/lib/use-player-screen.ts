import { useContext } from "react";
import { NavigationRouteContext } from "expo-router/react-navigation";

// Version 6 : « l'écran du lecteur vidéo ne change pas » (direction du fondateur). Le lecteur utilise le bouton commun ;
// sur cet écran seulement, le bouton garde sa forme d'avant (coins de 10, bouton secondaire cerné d'un filet, il pâlit sous le doigt sans s'enfoncer).

/** Vrai dans l'écran du lecteur vidéo (app/(app)/spot/lecteur.tsx), faux partout ailleurs. */
export function usePlayerScreen(): boolean {
  return useContext(NavigationRouteContext)?.name === "spot/lecteur";
}
