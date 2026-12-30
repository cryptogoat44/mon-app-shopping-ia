// La note du miroir resté ouvert (lib/tryon-open-mirror.ts), rangée par AsyncStorage, sur ce téléphone seulement. À part, pour
// que le reste du miroir ne range rien (ses photos ne vivent qu'en mémoire, tests/tryon-app.test.ts), et que la session
// (lib/auth-context.tsx) l'efface sans rien charger du miroir.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { keepOpenMirrorOf, openMirror } from "./tryon-open-mirror";

export const openMirrorOf = (owner: string | null) => openMirror(AsyncStorage, owner);

/** Ce compte est connecté, ou s'en va (`null`) : la note d'un autre quitte le téléphone. */
export const keepOpenMirror = (owner: string | null) => keepOpenMirrorOf(AsyncStorage, owner);
