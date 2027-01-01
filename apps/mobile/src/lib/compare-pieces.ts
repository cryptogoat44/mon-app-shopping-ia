// « Comparer » (demande du fondateur, 1er janvier 2027) : sur les résultats, toucher « Votre pièce » la montre à côté
// d'une proposition. Logique pure, testée : l'ordre des propositions et la place de l'image dans son cadre.
// Imports relatifs : fichier testé par vitest.
import { WHOLE_IMAGE, type Box } from "./crop-geometry";
import type { IndexedPiece } from "./result-sections";
import type { YourPieceImage } from "./your-piece";

/** Les propositions à comparer : celle de la grande carte d'abord, puis les autres dans l'ordre de la page, chacune une fois. */
export function comparedPieces(big: IndexedPiece | null, ...lists: readonly (readonly IndexedPiece[] | null | undefined)[]): IndexedPiece[] {
  const seen = new Set<string>();
  const kept: IndexedPiece[] = [];
  for (const entry of [...(big ? [big] : []), ...lists.flatMap((list) => list ?? [])]) {
    if (seen.has(entry.piece.id)) continue;
    seen.add(entry.piece.id);
    kept.push(entry);
  }
  return kept;
}

/** La proposition montrée : celle qu'on a touchée tant qu'elle est encore là, sinon la première. */
export function comparedPiece(list: readonly IndexedPiece[], pickedId: string | null): IndexedPiece | null {
  return list.find((entry) => entry.piece.id === pickedId) ?? list[0] ?? null;
}

/** Une étendue de `length` autour de la zone (`start`, `span`), sans sortir de l'image (`limit`). */
function around(start: number, span: number, length: number, limit: number): number {
  return Math.min(Math.max(start + span / 2 - length / 2, 0), Math.max(0, limit - length));
}

/** Place de l'image entière dans un cadre `width` × `height` pour que la zone spottée y soit TOUTE ENTIÈRE, avec ce qui
 * l'entoure dans la photo à la place de bandes vides. L'image est trop étroite pour remplir le cadre : centrée.
 * Taille inconnue : null (l'image entière, contenue dans le cadre). */
export function spottedZoneBox(image: YourPieceImage, width: number, height: number): Box | null {
  if (!image.size || !(width > 0) || !(height > 0)) return null;
  const whole = image.size;
  const crop = image.crop ?? WHOLE_IMAGE;
  const zone = { x: crop.x * whole.width, y: crop.y * whole.height, width: crop.width * whole.width, height: crop.height * whole.height };
  if (!(zone.width > 0) || !(zone.height > 0)) return null;
  const aspect = width / height;
  const seenWidth = Math.min(whole.width, Math.max(zone.width, zone.height * aspect));
  const seenHeight = Math.min(whole.height, Math.max(zone.height, zone.width / aspect));
  const scale = Math.min(width / seenWidth, height / seenHeight);
  const left = around(zone.x, zone.width, seenWidth, whole.width);
  const top = around(zone.y, zone.height, seenHeight, whole.height);
  return {
    width: whole.width * scale,
    height: whole.height * scale,
    left: (width - seenWidth * scale) / 2 - left * scale,
    top: (height - seenHeight * scale) / 2 - top * scale,
  };
}
