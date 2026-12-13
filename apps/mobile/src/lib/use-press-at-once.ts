import { useRef } from "react";

/** Un appui plus ancien que ce délai ne compte plus (doigt glissé hors du bouton : l'activation suivante agit). */
export const PRESS_AT_ONCE_STALE_MS = 5_000;

/** Un bouton qui agit dès que le doigt se pose, sans attendre qu'il se lève : la lecture et la pause du lecteur
 * (retour du fondateur, enregistrement du 13 décembre 2026, 23:42 : « encore de la latence »). Le lever du doigt qui
 * suit n'agit pas une seconde fois ; une activation sans doigt posé (VoiceOver, clavier) agit une fois. */
export function usePressAtOnce(action: () => void): { onPressIn: () => void; onPress: () => void } {
  const pressedAt = useRef<number | null>(null);
  return {
    onPressIn: () => {
      pressedAt.current = Date.now();
      action();
    },
    onPress: () => {
      const at = pressedAt.current;
      pressedAt.current = null;
      if (at !== null && Date.now() - at < PRESS_AT_ONCE_STALE_MS) return;
      action();
    },
  };
}
