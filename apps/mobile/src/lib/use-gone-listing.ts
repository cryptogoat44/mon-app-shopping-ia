import { useSyncExternalStore } from "react";
import { goneListings } from "./gone-listings-store";

const notGone = (): boolean => false;

/** L'annonce de ce lien n'est plus en ligne, à la dernière ouverture sur ce téléphone (lib/gone-listings.ts). `link` : le
 * lien direct de la pièce, jamais le lien affilié (il change chaque mois) ; sans lien, toujours faux. */
export function useGoneListing(link: string | null | undefined): boolean {
  return useSyncExternalStore(goneListings.subscribe, () => (link ? goneListings.isGone(link) : false), notGone);
}
