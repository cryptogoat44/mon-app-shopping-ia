// Essayage virtuel, mode « Photo » : les règles de la photo de la personne,
// les mêmes sur l'iPhone et sur le site (30 décembre 2026 : l'essayage arrive
// dans l'app ; avant, tout était dans tryon-photo.web.ts). Formats et poids
// acceptés, taille du JPEG préparé SUR L'APPAREIL (1 296 px au plus sur le
// grand côté, sans métadonnée). Le serveur revérifie tout et refait l'image.
// Logique pure, testée (tests/tryon-photo.test.ts).

/** Photo choisie la plus lourde acceptée, avant conversion (une photo de
 * 48 Mpx d'iPhone en JPEG pèse jusqu'à ≈ 15 Mo). */
export const PHOTO_SOURCE_MAX_BYTES = 30 * 1024 * 1024;
/** Limite du serveur pour le fichier envoyé (le JPEG converti en est loin). */
export const PHOTO_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
/** Grand côté du JPEG envoyé (règle du lot, comme le serveur). */
export const PHOTO_MAX_SIDE = 1296;
/** Qualité du JPEG préparé sur l'appareil. */
export const PHOTO_JPEG_QUALITY = 0.9;

const ACCEPTED_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);
const ACCEPTED_EXTENSIONS: ReadonlySet<string> = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif"]);

/** `too_large` : la photo choisie ; `upload_too_large` : le JPEG converti (cas extrême). */
export type PhotoRefusal = "format" | "too_large" | "upload_too_large" | "heic_browser" | "unreadable";

export interface PhotoFileInfo {
  type: string;
  name: string;
  size: number;
}

function extensionOf(name: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(name);
  return match ? match[1]!.toLowerCase() : null;
}

/** Photo HEIC/HEIF (format des photos d'iPhone), d'après son type ou son nom. */
export function isHeicFile(file: PhotoFileInfo): boolean {
  return /^image\/hei[cf]/i.test(file.type) || ["heic", "heif"].includes(extensionOf(file.name) ?? "");
}

/** Refus avant même d'ouvrir la photo : trop lourde, ou d'un autre format
 * que JPEG, PNG, WebP ou HEIC. Type vide (certains navigateurs pour le
 * HEIC) : l'extension décide. */
export function checkPhotoFile(file: PhotoFileInfo): PhotoRefusal | null {
  if (file.size > PHOTO_SOURCE_MAX_BYTES) return "too_large";
  const type = file.type.toLowerCase();
  const extension = extensionOf(file.name);
  if (type) return ACCEPTED_TYPES.has(type) || (type === "application/octet-stream" && extension !== null && ACCEPTED_EXTENSIONS.has(extension)) ? null : "format";
  return extension !== null && ACCEPTED_EXTENSIONS.has(extension) ? null : "format";
}

/** Dimensions du JPEG envoyé : jamais agrandi, grand côté ramené à `maxSide`. */
export function fittedSize(width: number, height: number, maxSide: number = PHOTO_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
