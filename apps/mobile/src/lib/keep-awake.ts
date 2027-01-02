import { requireOptionalNativeModule } from "expo";

// L'écran de l'iPhone ne s'endort pas : devant le miroir (on se regarde sans y toucher) et pendant l'envoi d'une vidéo (endormi,
// l'iPhone couperait l'envoi, et la vidéo serait peut-être comptée sans qu'on la reçoive). Le module est déjà dans l'app avec
// Expo (expo-keep-awake) ; sans lui, l'écran s'endort comme d'habitude.
const native = requireOptionalNativeModule<{ activate: (tag: string) => Promise<unknown>; deactivate: (tag: string) => Promise<unknown> }>("ExpoKeepAwake");

/** Tenu éveillé jusqu'à l'appel de ce qui est rendu. */
export function keepAwake(tag: string): () => void {
  native?.activate(tag).catch(() => {});
  return () => void native?.deactivate(tag).catch(() => {});
}
