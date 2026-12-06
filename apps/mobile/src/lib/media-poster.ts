// L'affiche d'une publication gardée dans « Mes vidéos » (build 7, lot
// « garder ») : une petite image faite SUR LE TÉLÉPHONE, à partir du fichier
// déjà téléchargé — une image du début de la vidéo, ou la première photo —,
// réduite (480 px au plus) et enregistrée en JPEG à côté des médias. Jamais
// l'image d'aperçu de la plateforme (aucune adresse de plus, aucun appel).
// App iPhone seulement (media-library.ts) ; le site ne garde rien.
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { openVideo } from "./video-frames";

/** Le plus grand côté de l'affiche, en pixels (une affiche fait ~76 × 101 points à l'écran). */
export const POSTER_MAX_EDGE = 480;
/** Une image un peu après le tout début : les premières images d'une vidéo sont souvent noires (fondu). */
const POSTER_TIME_MS = 400;

/** Écrit l'affiche dans `destination` et rend sa taille en octets ; rejette si
 * le fichier ne se lit pas (vidéo illisible : la publication n'est alors pas gardée). */
export async function makePoster(first: { kind: "photo" | "video"; uri: string; width: number | null; height: number | null }, destination: File): Promise<number> {
  let savedUri: string;
  if (first.kind === "video") {
    // Le fichier n'est pas effacé à la fermeture du lecteur caché (keepFile) : c'est le média gardé.
    const video = await openVideo(first.uri, { keepFile: true });
    try {
      const time = Math.min(POSTER_TIME_MS, Math.max(0, video.durationMs / 2));
      savedUri = (await video.frameFile(time, POSTER_MAX_EDGE)).uri;
    } finally {
      video.release();
    }
  } else {
    const context = ImageManipulator.manipulate(first.uri);
    const { width, height } = first;
    // Jamais agrandie : seule une photo plus grande que l'affiche (ou de taille inconnue) est réduite.
    if (width === null || height === null || Math.max(width, height) > POSTER_MAX_EDGE) {
      context.resize((width ?? 0) >= (height ?? 0) ? { width: POSTER_MAX_EDGE } : { height: POSTER_MAX_EDGE });
    }
    const rendered = await context.renderAsync();
    savedUri = (await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })).uri;
  }
  const saved = new File(savedUri);
  saved.moveSync(destination, { overwrite: true });
  const bytes = destination.size;
  if (!(bytes > 0)) throw new Error("poster_empty");
  return bytes;
}
