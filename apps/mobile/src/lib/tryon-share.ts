import { Directory, File, Paths } from "expo-file-system";
import { Share } from "react-native";
import { afterForeignScreen } from "./foreign-screen";

// « Avis » et « Enregistrer » (essayage, iPhone) : la feuille de partage d'iOS, avec l'image produite et, pour « Avis », la
// pièce et le lien direct de sa boutique. L'image ne vit qu'en mémoire : elle passe par un fichier du cache, effacé dès que
// la feuille est refermée. Aucun suivi d'usage de l'essayage.
// « Enregistrer l'image » est retiré de la feuille : écrire dans Photos demande un texte d'autorisation que les builds déjà
// installés n'ont pas (ajouté le 30 décembre 2026 pour la vidéo et le miroir, app.json, `savePhotosPermission`), et iOS ferme
// l'app sans lui ; or ce code leur arrive par une mise à jour à distance. « Enregistrer dans Fichiers », AirDrop et les
// messageries restent.
const NOT_WITHOUT_PERMISSION = ["com.apple.UIKit.activity.SaveToCameraRoll"];

const JPEG_DATA_URI = "data:image/jpeg;base64,";

/** `image` : l'adresse « data: » relue par lib/tryon-read.ts. */
export async function shareTryonImage(image: string, fileName: string, message?: string): Promise<void> {
  const folder = new Directory(Paths.cache, "essayage", "partage");
  // Une image restée là (app fermée pendant un partage) part avant la nouvelle.
  if (folder.exists) folder.delete();
  folder.create({ intermediates: true, idempotent: true });
  const file = new File(folder, fileName);
  try {
    file.write(image.slice(JPEG_DATA_URI.length), { encoding: "base64" });
    await afterForeignScreen(Share.share({ url: file.uri, ...(message ? { message } : {}) }, { excludedActivityTypes: NOT_WITHOUT_PERMISSION }));
  } finally {
    if (folder.exists) folder.delete();
  }
}
