import { useContext } from "react";
import { NavigationRouteContext } from "expo-router/react-navigation";

// Version 6 : « l'écran du lecteur vidéo ne change pas » (direction du fondateur). Le lecteur utilise le bouton commun ;
// sur cet écran seulement, le bouton secondaire garde son filet, et le bouton pâlit sous le doigt sans s'enfoncer. La forme, elle,
// est la capsule de partout (décision du fondateur, 24 décembre 2026).

/** Vrai dans l'écran du lecteur vidéo (app/(app)/spot/lecteur.tsx), faux partout ailleurs. */
export function usePlayerScreen(): boolean {
  return useContext(NavigationRouteContext)?.name === "spot/lecteur";
}
