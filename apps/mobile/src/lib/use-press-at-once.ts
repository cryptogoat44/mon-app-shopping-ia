import { useRef } from "react";

/** Le « onPress » qui suit la fin du geste (lever du doigt) au plus ce délai appartient encore au même geste : il
 * n'agit pas. Sur le site ouvert dans un téléphone, le « click » du navigateur arrive après le lever du doigt, dans une
 * tâche séparée (relecture du build 10) ; dans l'app, il arrive dans le même lever. */
export const PRESS_SAME_GESTURE_MS = 1_000;

/** Un bouton qui agit dès que le doigt se pose, sans attendre qu'il se lève : la lecture et la pause du lecteur
 * (retour du fondateur, enregistrement du 13 décembre 2026, 23:42 : « encore de la latence »). Le lever du doigt du
 * même geste n'agit pas une seconde fois, même après un appui long (relecture du build 10 : au-delà de 5 s, l'ancien
 * délai laissait la vidéo changer encore d'état) ; une activation sans doigt posé (VoiceOver, clavier) agit une fois.
 * `atOnce` faux (relecture du build 10 : l'écran d'accord, où un doigt posé pour faire défiler ne doit rien décider) :
 * le bouton agit au lever du doigt, comme un bouton ordinaire. */
export function usePressAtOnce(action: () => void, atOnce = true): { onPressIn: () => void; onPressOut: () => void; onPress: () => void } {
  const pressed = useRef(false);
  // Fin du geste de l'appui noté (doigt levé, ou sorti du bouton) ; null : le doigt est encore posé.
  const releasedAt = useRef<number | null>(null);
  return {
    onPressIn: () => {
      if (!atOnce) return;
      pressed.current = true;
      releasedAt.current = null;
      action();
    },
    onPressOut: () => {
      if (pressed.current) releasedAt.current = Date.now();
    },
    onPress: () => {
      if (pressed.current) {
        const released = releasedAt.current;
        pressed.current = false;
        releasedAt.current = null;
        // Le même geste (doigt encore posé, ou levé à l'instant) : déjà fait au doigt posé. Un appui abandonné depuis
        // longtemps (doigt sorti du bouton) n'empêche pas une activation plus tardive (VoiceOver, clavier).
        if (released === null || Date.now() - released < PRESS_SAME_GESTURE_MS) return;
      }
      action();
    },
  };
}
