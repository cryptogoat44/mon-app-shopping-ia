// La pièce écrite, montrée avant la recherche (demande du fondateur du 30 décembre 2026 : « rentourer la bonne pièce qui
// correspond pour que la personne sache que c'est bien cette pièce là qui va être recherchée »). L'IA rend le cadre de la
// pièce dans la zone du membre (POST /api/searches/named-piece) : la lumière passe dessus, et la recherche porte
// exactement sur ce cadre. La zone du membre n'est jamais perdue : d'autres mots, et la lumière y revient. Logique pure,
// testée ; l'appel et les états sont dans lib/use-named-piece-zone.ts.
import type { CropRect } from "@monapp/shared-types";
import type { PieceZone, TracePoint } from "./piece-trace";

/** Ce que l'IA a répondu pour ces mots, dans cette zone. `zone` null : pièce pas reconnue avec certitude. */
export interface NamedAnswer {
  from: PieceZone;
  words: string;
  zone: PieceZone | null;
}

/** La réponse ne vaut que pour la zone et les mots qui l'ont demandée. */
export function currentAnswer(answer: NamedAnswer | null, zone: PieceZone | null, words: string): NamedAnswer | null {
  return answer !== null && zone !== null && answer.from === zone && answer.words === words.trim() ? answer : null;
}

/** Le tour dessiné autour du cadre de l'IA : à peine plus large, coins arrondis. Un cadre au ras de la pièce coupait son
 * bord. Mesuré sur 114 pièces : celui-ci donne le plus souvent le vrai contour, sans aucun contour faux. */
const AROUND = 0.08;
const CORNERS = 4;
const POINTS = 64;

const inside = (value: number) => Math.min(1, Math.max(0, value));

/** La zone de la pièce repérée : `crop`, ce qui part à la recherche ; `trace`, pour la lumière seulement. */
export function namedZone(crop: CropRect, from: PieceZone): PieceZone {
  const middle = { x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 };
  const reach = { x: crop.width * (0.5 + AROUND), y: crop.height * (0.5 + AROUND) };
  const round = (value: number) => Math.sign(value) * Math.abs(value) ** (2 / CORNERS);
  const trace: TracePoint[] = [];
  for (let i = 0; i <= POINTS; i += 1) {
    const turn = (i / POINTS) * 2 * Math.PI;
    trace.push({ x: inside(middle.x + reach.x * round(Math.cos(turn))), y: inside(middle.y + reach.y * round(Math.sin(turn))) });
  }
  return { crop: { ...crop }, trace, from };
}

/** La réponse du serveur, jamais crue sur parole : un vrai cadre, dans l'image. */
export function foundCrop(value: unknown): CropRect | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  const share = (part: unknown): part is number => typeof part === "number" && part >= 0 && part <= 1;
  if (!share(x) || !share(y) || !share(width) || !share(height) || width === 0 || height === 0) return null;
  return x + width <= 1.001 && y + height <= 1.001 ? { x, y, width, height } : null;
}

/** La ligne sous « Plusieurs pièces dans la zone ? » : ce que Spotto cherche, dit tel que c'est. */
export type NamedStatus = "searching" | "found" | "missing";
export function namedStatus(asked: boolean, answer: NamedAnswer | null, locating: boolean): NamedStatus | null {
  if (!asked) return null;
  if (answer) return answer.zone ? "found" : "missing";
  return locating ? "searching" : null;
}
