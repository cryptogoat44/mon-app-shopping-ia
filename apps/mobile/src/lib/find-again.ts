import { prepareSharedPhoto } from "./image-import";
import { beginKeptPieceSearch } from "./video-context";

/** « Retrouver cette pièce » : une annonce gardée n'est plus en ligne, la recherche habituelle repart de la photo gardée.
 * `photos` : les images de la pièce, la plus nette d'abord ; la première qui se lit sert. Le brouillon est prêt quand la
 * réponse est vraie (l'écran ouvre alors « Entourez la pièce ») : aucune recherche ne part ici, c'est la personne qui la
 * lance, comme avec une photo choisie. Faux : aucune photo n'a pu être lue. */
export async function startFindAgain(photos: readonly (string | null | undefined)[]): Promise<boolean> {
  for (const photo of new Set(photos)) {
    if (!photo) continue;
    // Même préparation qu'une photo choisie : réduite, un fichier JPEG de l'app.
    const picked = await prepareSharedPhoto(photo, null, null);
    if (picked.kind !== "picked") continue;
    beginKeptPieceSearch(picked);
    return true;
  }
  return false;
}
