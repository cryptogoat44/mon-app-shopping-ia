// Build 9, lot 7a : la statistique visual_capture_opened (catalogue fermé :
// des listes et des nombres, jamais l'image, un mot d'iOS, un nom de fichier
// ni une taille en pixels). L'écran Spotter passe par ici sans appeler track()
// lui-même (rien de ce qui s'y tape n'est mesuré). Imports relatifs : fichier
// testé par vitest.
import { track } from "./analytics";
import { visualCaptureOpenedProps } from "./visual-search-link";

/** Une capture de la recherche d'image d'iOS, prise par le Spotter : ce que l'app en a fait, et ce qu'iOS a envoyé. */
export function trackVisualCaptureOpened(input: Parameters<typeof visualCaptureOpenedProps>[0]): void {
  track("visual_capture_opened", visualCaptureOpenedProps(input));
}
