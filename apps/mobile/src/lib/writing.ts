import { Keyboard, Platform, TextInput } from "react-native";

/** Quelqu'un écrit : le clavier est ouvert, ou un champ attend la suite. Le site n'a ni l'un ni l'autre dans React Native : la
 * page dit elle-même quel élément est choisi. */
export function isWriting(): boolean {
  if (Platform.OS === "web") return ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "");
  return Keyboard.isVisible() || TextInput.State.currentlyFocusedInput() !== null;
}
