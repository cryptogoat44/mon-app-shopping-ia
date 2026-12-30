// L'empreinte d'une photo, calculée sur notre serveur avec sharp (aucune IA,
// aucun service, aucune image gardée) : 64 oui ou non, « ce point est-il plus
// clair que son voisin de droite ? », sur la photo réduite à 9 × 8 points gris
// (« dHash »). Deux tailles de la même photo ont presque la même empreinte ;
// deux photos différentes, une empreinte éloignée. Elle dit « même photo » ou
// « autre photo », jamais « même pièce » : la même veste portée par une autre
// personne a une autre empreinte. Elle ne sert donc qu'AVEC un autre signe
// (lib/resultLinks.ts : le nom).
import sharp from "sharp";
import { MAX_INPUT_PIXELS, imageFormatOf, isTooHeavyToDecode, oneImageAtATime } from "./imageSafety.js";

const COLUMNS = 9;
const ROWS = 8;
/** Écart (sur 64) au-delà duquel deux photos sont clairement différentes. */
export const CLEARLY_DIFFERENT = 20;

/** L'empreinte (64 caractères « 0 » ou « 1 »), ou null : pas une vraie image,
 * trop lourde à décoder, unie, ou illisible. */
export async function photoPrint(data: Buffer): Promise<string | null> {
  try {
    if (data.length === 0 || !imageFormatOf(data)) return null;
    if (isTooHeavyToDecode(await sharp(data, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).metadata())) return null;
    const points = await oneImageAtATime(() =>
      sharp(data, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .flatten({ background: "#ffffff" })
        .greyscale()
        .resize(COLUMNS, ROWS, { fit: "fill" })
        .raw()
        .toBuffer({ resolveWithObject: true })
    );
    const channels = points.info.channels;
    const at = (x: number, y: number) => points.data[(y * COLUMNS + x) * channels]!;
    let print = "";
    let flat = true;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLUMNS - 1; x++) {
        if (Math.abs(at(x, y) - at(x + 1, y)) > 3) flat = false;
        print += at(x, y) > at(x + 1, y) ? "1" : "0";
      }
    }
    return flat ? null : print;
  } catch {
    return null;
  }
}

/** Nombre de points qui diffèrent entre deux empreintes (0 à 64). */
export function printDistance(a: string, b: string): number {
  let distance = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) distance += 1;
  return distance;
}
