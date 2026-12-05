// L'image cherchée, prise SUR LE TÉLÉPHONE dans la vidéo du lecteur de Spotto (build 7, voie B, lot « lecteur ») :
// exactement l'image à l'écran, à l'image près. Jamais demandée au serveur. Version site : frame-capture.web.ts (le
// lecteur de Spotto n'existe que dans l'app iPhone).
//
// 1. `player.generateThumbnailsAsync(t)` sur le lecteur affiché, en pause, à `t` = son instant (lu après la pause) :
//    le générateur d'AVFoundation d'expo-video est réglé à tolérance zéro, des deux côtés (avant la fin de la vidéo) ;
//    bord le plus long ramené à SPOTTER_IMAGE_MAX_EDGE (1 600), comme toute photo.
// 2. Contrôle : l'instant réel de l'image rendue (`actualTime`) doit être celui de l'image affichée (viewer-state.ts,
//    frameMatches). Tableau vide (rien de chargé) ou écart : secours.
// 3. Secours : un second lecteur, invisible, sur le MÊME fichier du téléphone, et la même génération.
// 4. L'image devient un JPEG dans le cache de l'app ; la référence native est relâchée aussitôt.
// Rien n'est envoyé ici : l'image part seulement avec la recherche, au toucher de « Chercher cette pièce ».
import { createVideoPlayer, type VideoPlayer, type VideoThumbnail } from "expo-video";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { File, Paths } from "expo-file-system";
import { SPOTTER_IMAGE_MAX_EDGE } from "./image-import";
import { captureSeconds, frameMatches } from "./viewer-state";

/** L'image prise : un fichier JPEG du cache, sa taille, et l'instant réel de l'image dans la vidéo. */
export interface CapturedFrame {
  uri: string;
  width: number;
  height: number;
  actualTime: number;
}

/** `retried` : le premier essai a échoué, le second lecteur a donné l'image. */
export type FrameCaptureResult = { ok: true; frame: CapturedFrame; retried: boolean } | { ok: false };

/** Le second lecteur : prêt en 5 s au plus (le fichier est sur le téléphone), sinon abandon. */
const SPARE_READY_MS = 5_000;
const JPEG_QUALITY = 0.9;

async function thumbnailAt(player: VideoPlayer, seconds: number): Promise<VideoThumbnail | null> {
  const [thumb] = await player.generateThumbnailsAsync(seconds, { maxWidth: SPOTTER_IMAGE_MAX_EDGE, maxHeight: SPOTTER_IMAGE_MAX_EDGE });
  return thumb ?? null;
}

async function toJpeg(thumb: VideoThumbnail): Promise<{ uri: string; width: number; height: number }> {
  const rendered = await ImageManipulator.manipulate(thumb).renderAsync();
  try {
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
    return { uri: saved.uri, width: saved.width, height: saved.height };
  } finally {
    rendered.release();
  }
}

function waitReady(player: VideoPlayer, timeoutMs: number): Promise<boolean> {
  if (player.status === "readyToPlay") return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), timeoutMs);
    const subscription = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay") finish(true);
      if (status === "error") finish(false);
    });
    function finish(ready: boolean) {
      clearTimeout(timer);
      subscription.remove();
      resolve(ready);
    }
  });
}

/** Une image à `seconds`, contrôlée ; null si rien ou si ce n'est pas l'image affichée. */
async function matchingThumbnail(player: VideoPlayer, seconds: number, frameRate: number | null, duration: number | null): Promise<VideoThumbnail | null> {
  try {
    const thumb = await thumbnailAt(player, seconds);
    if (thumb && frameMatches(seconds, thumb.actualTime, frameRate, duration)) return thumb;
    thumb?.release();
    return null;
  } catch {
    return null;
  }
}

/** Le secours : un lecteur jamais affiché, son coupé, sur le même fichier ; toujours libéré. */
async function spareThumbnail(localUri: string, seconds: number, frameRate: number | null, duration: number | null): Promise<VideoThumbnail | null> {
  let spare: VideoPlayer | null = null;
  try {
    spare = createVideoPlayer({ uri: localUri });
    spare.muted = true;
    if (!(await waitReady(spare, SPARE_READY_MS))) return null;
    return await matchingThumbnail(spare, seconds, frameRate, duration);
  } catch {
    return null;
  } finally {
    spare?.release();
  }
}

/** L'image affichée par `player` (en pause) à son instant `currentTime`, en JPEG. `localUri` : le fichier que le
 * lecteur lit (le secours le rouvre). Ne lève jamais : `{ ok: false }` si aucune image juste n'a pu être prise. */
export async function captureFrame(
  player: VideoPlayer,
  currentTime: number,
  options: { localUri: string; duration: number | null; frameRate: number | null }
): Promise<FrameCaptureResult> {
  const seconds = captureSeconds(currentTime, options.duration);
  let retried = false;
  let thumb = await matchingThumbnail(player, seconds, options.frameRate, options.duration);
  if (!thumb) {
    retried = true;
    thumb = await spareThumbnail(options.localUri, seconds, options.frameRate, options.duration);
  }
  if (!thumb) return { ok: false };
  try {
    const file = await toJpeg(thumb);
    return { ok: true, retried, frame: { ...file, actualTime: thumb.actualTime } };
  } catch {
    return { ok: false };
  } finally {
    thumb.release();
  }
}

/** Lot « photos » : la vignette d'une vidéo d'une publication mêlée, prise SUR LE TÉLÉPHONE (même moyen que l'image
 * cherchée : un lecteur jamais affiché, son coupé, sur le fichier du téléphone), au début de la vidéo, petite
 * (`maxEdge` px). L'appelant l'affiche (expo-image accepte la référence) puis la libère (`release()`). Ne lève jamais :
 * null si elle n'a pas pu être prise (la vignette montre alors la plinthe et ▶). */
export async function videoPoster(localUri: string, maxEdge: number): Promise<VideoThumbnail | null> {
  let spare: VideoPlayer | null = null;
  try {
    spare = createVideoPlayer({ uri: localUri });
    spare.muted = true;
    if (!(await waitReady(spare, SPARE_READY_MS))) return null;
    const [thumb] = await spare.generateThumbnailsAsync(0, { maxWidth: maxEdge, maxHeight: maxEdge });
    return thumb ?? null;
  } catch {
    return null;
  } finally {
    spare?.release();
  }
}

/** Le fichier du média est-il encore sur le téléphone ? (l'iPhone peut vider le cache s'il manque de place) */
export function localFileExists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** Route d'essai (développement seulement) : une vidéo posée dans le dossier « Documents » de l'app, si elle y est. */
export function documentVideo(name: string): string | null {
  try {
    const file = new File(Paths.document, name);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}
