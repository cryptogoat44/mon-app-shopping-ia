import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { afterForeignScreen } from "./foreign-screen";
import { ownPhotoFileName, readOwnPhotoFileName, type OwnPhoto, type OwnPhotoPick } from "./tryon-cabin";
import { PHOTO_JPEG_QUALITY, checkPhotoFile, fittedSize } from "./tryon-photo-rules";

// La photo d'essayage de la personne, sur l'iPhone (site : tryon-own-photo.web.ts, rien n'y est gardé). Croquis validés
// par le fondateur le 30 décembre 2026 : « Votre photo reste sur l'iPhone pour les fois suivantes. » Une seule photo, dans
// le dossier de cache de l'app : hors de toute sauvegarde, et l'iPhone peut l'effacer quand il manque de place (l'essayage
// redemande alors une photo). Refaite en JPEG sans métadonnées (ni lieu, ni date), 1 296 px au plus. Effacée depuis les
// Réglages, à la déconnexion, au changement de compte et à la suppression du compte (lib/auth-context.tsx). Elle ne part
// qu'au toucher de « Essayer sur moi » (lib/tryon-api.ts) ; ni suivi d'usage, ni journal.

const folder = () => new Directory(Paths.cache, "essayage");
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

/** Prévenu quand la photo change ou s'efface (Réglages). */
export function onOwnPhoto(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function files(): File[] {
  const place = folder();
  return place.exists ? place.list().filter((entry): entry is File => entry instanceof File) : [];
}

/** L'image d'un partage interrompu (lib/tryon-share.ts), les fichiers de la vidéo et du miroir (lib/tryon-clip.ts), et le dossier
 * où la caméra enregistre une prise (expo-camera) : un arrêt brutal pendant la prise l'y laisserait. */
function leftovers(): Directory[] {
  const place = folder();
  const mine = place.exists ? place.list().filter((entry): entry is Directory => entry instanceof Directory) : [];
  const recorded = new Directory(Paths.cache, "Camera");
  return recorded.exists ? [...mine, recorded] : mine;
}

/** La photo de ce compte ; null sans photo, ou quand l'iPhone l'a effacée. */
export function readOwnPhoto(userId: string | null): OwnPhoto | null {
  if (!userId) return null;
  try {
    const mine = files()
      .map((file) => ({ file, read: readOwnPhotoFileName(file.name) }))
      .filter((entry) => entry.read?.userId === userId)
      .sort((a, b) => b.read!.at - a.read!.at)[0];
    return mine?.read ? { uri: mine.file.uri, width: mine.read.width, height: mine.read.height } : null;
  } catch {
    return null;
  }
}

/** Efface la photo de tout autre compte ; sans compte (déconnexion, suppression), toute photo. */
export function keepOwnPhotoOf(userId: string | null): void {
  let erased = false;
  try {
    for (const left of leftovers()) left.delete();
    for (const file of files()) {
      if (userId && readOwnPhotoFileName(file.name)?.userId === userId) continue;
      file.delete();
      erased = true;
    }
  } catch {
    // Dossier déjà effacé par l'iPhone : il n'y a plus rien à retirer.
  }
  if (erased) changed();
}

/** « Supprimer » (Réglages). */
export function deleteOwnPhoto(): void {
  keepOwnPhotoOf(null);
}

/** La photo choisie, refaite puis rangée à la place de l'ancienne. */
async function keep(userId: string, source: { uri: string; width: number; height: number }): Promise<OwnPhoto> {
  const size = fittedSize(source.width, source.height);
  const context = ImageManipulator.manipulate(source.uri);
  context.resize(size);
  const rendered = await context.renderAsync();
  let made: File;
  try {
    made = new File((await rendered.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_JPEG_QUALITY })).uri);
  } finally {
    rendered.release();
  }
  const before = files();
  folder().create({ intermediates: true, idempotent: true });
  const kept = new File(folder(), ownPhotoFileName(userId, size, Date.now()));
  await made.move(kept);
  for (const file of before) file.delete();
  changed();
  return { uri: kept.uri, ...size };
}

async function picked(userId: string, result: ImagePicker.ImagePickerResult): Promise<OwnPhotoPick> {
  const asset = result.canceled ? null : (result.assets[0] ?? null);
  if (!asset) return { kind: "cancelled" };
  const file = { type: asset.mimeType ?? "", name: asset.fileName ?? "", size: asset.fileSize ?? 0 };
  // Ni type ni nom (l'appareil photo) : on essaie de l'ouvrir.
  const refusal = file.type || file.name ? checkPhotoFile(file) : null;
  if (refusal) return { kind: "refused", reason: refusal };
  if (!asset.width || !asset.height) return { kind: "refused", reason: "unreadable" };
  return { kind: "picked", photo: await keep(userId, asset) };
}

/** « Choisir une photo » : le sélecteur d'iOS ne remet que la photo choisie, sans accès au reste de la photothèque. */
export async function chooseOwnPhoto(userId: string): Promise<OwnPhotoPick> {
  try {
    const result = await afterForeignScreen(
      ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        // Photo restée sur iCloud : téléchargée plutôt que refusée.
        shouldDownloadFromNetwork: true,
      })
    );
    return await picked(userId, result);
  } catch {
    return { kind: "refused", reason: "unreadable" };
  }
}

/** « Prendre la photo » : l'autorisation d'iOS est demandée au premier appui. Caméra arrière d'abord : une photo en pied se
 * fait prendre par quelqu'un, ou devant une glace ; le bouton d'iOS passe à l'autre. */
export async function takeOwnPhoto(userId: string): Promise<OwnPhotoPick> {
  try {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return { kind: "refused", reason: "camera_denied" };
    return await picked(userId, await afterForeignScreen(ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, cameraType: ImagePicker.CameraType.back })));
  } catch {
    // Appareil photo absent (simulateur) ou indisponible.
    return { kind: "refused", reason: "unreadable" };
  }
}
