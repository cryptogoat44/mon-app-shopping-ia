// Géométrie de la zone à chercher (tracé « Entourez la pièce ») et de son
// aperçu (écran d'attente). Logique pure, testée sans écran. La zone est
// exprimée en proportions de l'IMAGE (0 à 1) : c'est ce que le serveur
// reçoit, et ça ne dépend pas de la taille d'affichage.
import { DEFAULT_CROP, type CropRect } from "@monapp/shared-types";

export interface Size {
  width: number;
  height: number;
}

/** Rectangle d'affichage, en points écran. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Taille minimale de la zone, en proportion de l'image (le serveur refuse
 * en dessous de 5 %). */
export const MIN_CROP = 0.12;

/** Ancienne zone par défaut : centrée, 70 % de l'image (définie une seule
 * fois, dans les types partagés : l'outil d'essai du serveur l'utilise aussi). */
export { DEFAULT_CROP };

/** L'image entière : « Utiliser toute l'image ». */
export const WHOLE_IMAGE: CropRect = { x: 0, y: 0, width: 1, height: 1 };

const SIDES = ["x", "y", "width", "height"] as const;

/** Zone obtenue sans entourer la pièce : l'image entière, ou l'ancienne zone
 * centrale par défaut. Conseil d'entourer la pièce seule, et statistique
 * « zone ajustée » (lots « premier essai » et « entourer la pièce »). */
export function isDefaultCrop(crop: CropRect | null): boolean {
  return crop !== null && [DEFAULT_CROP, WHOLE_IMAGE].some((reference) => SIDES.every((side) => crop[side] === reference[side]));
}

/** « Zone ajustée » : la personne a entouré la pièce. */
export function isAdjustedCrop(crop: CropRect | null): boolean {
  return crop !== null && !isDefaultCrop(crop);
}

/** Où l'image s'affiche dans son conteneur quand elle est « contenue »
 * (entière, sans déformation, centrée). */
export function containBox(container: Size, image: Size): Box {
  if (!image.width || !image.height || !container.width || !container.height) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const scale = Math.min(container.width / image.width, container.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return { left: (container.width - width) / 2, top: (container.height - height) / 2, width, height };
}

/** La zone (proportions de l'image) convertie en points écran. */
export function cropToBox(crop: CropRect, imageBox: Box): Box {
  return {
    left: imageBox.left + crop.x * imageBox.width,
    top: imageBox.top + crop.y * imageBox.height,
    width: crop.width * imageBox.width,
    height: crop.height * imageBox.height,
  };
}

/** Pour afficher SEULEMENT la zone choisie dans un cadre de largeur donnée
 * (écran d'attente, écran d'échec) : taille du cadre, et taille/position de
 * l'image entière à placer dedans (le cadre masque le reste).
 * `maxScale` (facultatif ; lot « netteté » des retours du build 5) : jamais
 * plus de `maxScale` points d'écran par pixel d'image — une petite zone
 * s'affiche alors plus petite, mais sans être étirée en bouillie. */
export function croppedView(image: Size, crop: CropRect, frameWidth: number, maxHeight: number, maxScale = Number.POSITIVE_INFINITY) {
  const cropAspect = (crop.width * image.width) / (crop.height * image.height);
  let width = frameWidth;
  let height = width / cropAspect;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * cropAspect;
  }
  let scale = width / (crop.width * image.width);
  if (scale > maxScale) {
    width *= maxScale / scale;
    height *= maxScale / scale;
    scale = maxScale;
  }
  return {
    frame: { width, height },
    image: {
      width: image.width * scale,
      height: image.height * scale,
      left: -crop.x * image.width * scale,
      top: -crop.y * image.height * scale,
    },
  };
}

// Retours du build 4 (29 novembre 2026) : deux pièces dans la zone entourée.
// Avant la recherche, un conseil discret, jamais un blocage, quand la zone
// tracée est manifestement large. Règle purement géométrique : aucune IA,
// aucun appel.

/** Part de la surface de l'image au-delà de laquelle la zone est « large ». */
export const WIDE_ZONE_AREA = 0.55;
/** Silhouette entière : au moins cette part de la hauteur de l'image… */
export const WIDE_ZONE_HEIGHT = 0.65;
/** … avec au moins cette part de sa largeur. */
export const WIDE_ZONE_MIN_WIDTH = 0.3;

/** Précision par écrit (lot 7A) : une SILHOUETTE debout, même petite dans
 * une capture plein écran (le cas du fondateur, capture 16 : 25 % × 32 %),
 * mesure en pixels plus de 2,4 fois sa largeur ; une pièce seule entourée au
 * doigt reste en dessous (pantalon seul de la capture 16 : 1,85). Seuils
 * estimés sur quelques cas, à regarder sur de vraies captures. */
export const WIDE_ZONE_SILHOUETTE_RATIO = 2.4;
/** … et au moins cette part de la hauteur de l'image (jamais un petit détail). */
export const WIDE_ZONE_SILHOUETTE_MIN_HEIGHT = 0.25;

/** La zone tracée couvre au moins 55 % de l'image, ou au moins 65 % de sa
 * hauteur sur au moins 30 % de sa largeur (une personne entière). Jamais
 * avant qu'une zone soit tracée, ni pour « Utiliser toute l'image » (zone
 * sans tracé : un choix volontaire, la photo d'une pièce seule).
 * Lot 7A : avec la taille de l'image, aussi une silhouette (hauteur ÷
 * largeur en pixels d'au moins 2,4, sur au moins 25 % de la hauteur de
 * l'image). Sans taille connue, seules les deux premières règles jouent. */
export function zoneLooksWide(zone: { crop: CropRect; trace: readonly unknown[] | null } | null, imageSize?: Size | null): boolean {
  if (!zone || zone.trace === null) return false;
  const { width, height } = zone.crop;
  if (width * height >= WIDE_ZONE_AREA || (height >= WIDE_ZONE_HEIGHT && width >= WIDE_ZONE_MIN_WIDTH)) return true;
  if (!imageSize || imageSize.width <= 0 || imageSize.height <= 0 || width <= 0) return false;
  const pixelRatio = (height * imageSize.height) / (width * imageSize.width);
  return height >= WIDE_ZONE_SILHOUETTE_MIN_HEIGHT && pixelRatio >= WIDE_ZONE_SILHOUETTE_RATIO;
}
