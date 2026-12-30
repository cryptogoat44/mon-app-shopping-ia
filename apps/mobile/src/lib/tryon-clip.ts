import { Directory, File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { Share } from "react-native";
import { afterForeignScreen } from "./foreign-screen";
import { isOwnCacheFile } from "./local-files";
import { labelVideo } from "./tryon-mention";

// Les fichiers de la vidéo et du miroir (essayage, iPhone) : le clip filmé, la vidéo produite, une photo du miroir. Ils ne
// vivent que le temps de l'essai, dans le cache de l'app, hors de toute sauvegarde ; l'écran les efface dès qu'il n'en a plus
// besoin. Rangés dans le dossier de la photo d'essayage : à l'ouverture de l'app, à la déconnexion et au changement de compte,
// keepOwnPhotoOf (lib/tryon-own-photo.ts) efface ce qu'un arrêt brutal y aurait laissé.
// Rien ne va dans Photos sans le geste du membre (saveToPhotos). Ni suivi d'usage, ni journal.

const folder = () => new Directory(Paths.cache, "essayage", "essais");

function place(name: string): File {
  folder().create({ intermediates: true, idempotent: true });
  const file = new File(folder(), name);
  if (file.exists) file.delete();
  return file;
}

/** Le clip que la caméra vient d'enregistrer, rangé dans notre dossier : son adresse. */
export async function keepRecordedClip(uri: string): Promise<string> {
  const recorded = new File(uri);
  const kept = place(`filme-${Date.now()}.mov`);
  await recorded.move(kept);
  return kept.uri;
}

/** Le clip à envoyer : le File d'Expo est un vrai Blob, lu depuis l'iPhone (lib/image-file.ts). */
export function clipFile(uri: string): Blob {
  return new File(uri);
}

/** La vidéo produite (downloadVideo), rangée pour le lecteur : son adresse. */
export function keepResultClip(bytes: Uint8Array): string {
  const kept = place(`video-${Date.now()}.mp4`);
  kept.write(bytes);
  return kept.uri;
}

/** La copie marquée d'une vidéo produite, à côté d'elle. */
const mentionedUri = (uri: string) => uri.replace(/\.mp4$/, "-mention.mp4");

/** La vidéo produite, prête à sortir de l'app : la même, `mention` gravée en bas (lib/tryon-mention.ts). Faite au premier
 * geste, gardée pour les suivants. null : elle n'a pas pu l'être, et la vidéo ne sort pas sans elle. */
export async function mentionedClip(uri: string, mention: string): Promise<string | null> {
  const target = mentionedUri(uri);
  if (target === uri) return null;
  if (fileIsThere(target)) return target;
  if (await labelVideo(uri, target, mention)) return target;
  eraseFile(target);
  return null;
}

/** Une photo prise dans le miroir (JPEG en base64) : son adresse. */
export function keepMirrorPicture(base64: string, index: number): string {
  const kept = place(`miroir-${Date.now()}-${index}.jpg`);
  kept.write(base64, { encoding: "base64" });
  return kept.uri;
}

/** Un fichier est-il encore là ? L'iPhone peut vider le cache quand il manque de place. */
export function fileIsThere(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** Efface un de nos fichiers, et la copie marquée d'une vidéo avec elle ; jamais un fichier d'ailleurs. */
export function eraseFile(uri: string | null): void {
  if (!uri || !isOwnCacheFile(uri, Paths.cache.uri)) return;
  for (const path of new Set([uri, mentionedUri(uri)])) {
    try {
      const file = new File(path);
      if (file.exists) file.delete();
    } catch {
      // Déjà effacé par l'iPhone : il n'y a plus rien à retirer.
    }
  }
}

/** Efface tout ce que la vidéo et le miroir ont rangé. */
export function eraseAll(): void {
  try {
    if (folder().exists) folder().delete();
  } catch {
    // Déjà effacé par l'iPhone.
  }
}

/** « Enregistrer » : la vidéo ou la photo, dans Photos. iOS demande au premier appui le droit d'ajouter, sans lire le reste. */
export async function saveToPhotos(uri: string): Promise<"saved" | "denied" | "failed"> {
  try {
    const permission = await requestPermissionsAsync(true);
    if (!permission.granted) return "denied";
    await Asset.create(uri);
    return "saved";
  } catch {
    return "failed";
  }
}

/** « Avis » : la feuille de partage d'iOS, avec le fichier et la question. */
export async function shareFile(uri: string, message?: string): Promise<void> {
  await afterForeignScreen(Share.share({ url: uri, ...(message ? { message } : {}) }));
}
