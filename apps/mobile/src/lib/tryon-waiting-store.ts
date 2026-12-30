// Les vidéos d'essayage qui attendent ce membre (lib/tryon-waiting.ts), rangées par AsyncStorage, sur ce téléphone seulement. À
// part pour que la session (lib/auth-context.tsx) les efface à la déconnexion sans rien charger de la vidéo.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createWaitingVideos } from "./tryon-waiting";

export const waitingVideos = createWaitingVideos(AsyncStorage);

/** Une vidéo se prépare, ou attend d'être vue, pour cette pièce : la cabine s'ouvre sur elle. Déjà vue, elle se retrouve au mode
 * « Vidéo », sans y mener. */
export function videoWaits(owner: string | null, itemId: string): boolean {
  return waitingVideos.of(owner).some((video) => video.itemId === itemId && !video.seen);
}
