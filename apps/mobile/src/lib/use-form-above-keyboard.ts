import { useEffect, useRef } from "react";
import { Keyboard, type ScrollView } from "react-native";

/** Un formulaire court sous une photo : quand le clavier monte, la page descend jusqu'à son bouton, qui reste ainsi à
 * l'écran (la photo cède la place). Au très grand texte (`enabled` à faux), le champ seul est gardé en vue, par iOS. */
export function useFormAboveKeyboard(enabled: boolean) {
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (!enabled) return;
    const shown = Keyboard.addListener("keyboardDidShow", () => scrollRef.current?.scrollToEnd({ animated: true }));
    return () => shown.remove();
  }, [enabled]);
  return scrollRef;
}
