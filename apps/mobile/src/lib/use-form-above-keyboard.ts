import { useEffect, useRef } from "react";
import { Keyboard, Platform, type ScrollView } from "react-native";
import { reduceMotionNow } from "@/lib/use-reduce-motion";

/** Un formulaire court sous une photo : quand le clavier monte, la page descend jusqu'à son bouton, qui reste ainsi à
 * l'écran (la photo cède la place). Sur iPhone, elle descend avec le clavier, en un seul mouvement. Au très grand texte (`enabled` à faux), le champ seul est gardé en vue, par iOS. */
export function useFormAboveKeyboard(enabled: boolean) {
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (!enabled) return;
    const event = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const shown = Keyboard.addListener(event, () => scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() }));
    return () => shown.remove();
  }, [enabled]);
  return scrollRef;
}
