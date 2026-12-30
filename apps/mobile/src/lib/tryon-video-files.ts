import { Directory, Paths } from "expo-file-system";

// La caméra enregistre dans un dossier à elle (expo-camera : « Camera », dans le cache de l'app) ; la prise réussie en est
// aussitôt sortie (keepRecordedClip, lib/tryon-clip.ts). Ce qui y reste vient d'une prise annulée ou coupée : effacé ici, et à
// l'ouverture de l'app après un arrêt brutal (keepOwnPhotoOf, lib/tryon-own-photo.ts).

/** Une prise pèse moins de 25 Mo ; la vidéo produite vient s'y ajouter. En dessous, iOS coupe l'enregistrement en route. */
const ROOM_BYTES = 100 * 1024 * 1024;

export function roomToFilm(): boolean {
  try {
    return Paths.availableDiskSpace > ROOM_BYTES;
  } catch {
    // Place inconnue : on essaie ; un enregistrement coupé le dira.
    return true;
  }
}

export function eraseRecordings(): void {
  try {
    const folder = new Directory(Paths.cache, "Camera");
    if (folder.exists) folder.delete();
  } catch {
    // Déjà effacé par l'iPhone.
  }
}
