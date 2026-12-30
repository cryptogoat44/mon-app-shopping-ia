// Le contour de la pièce entourée : ce que rend lib/piece-outline (iPhone : module natif modules/piece-outline ; site :
// lib/piece-outline.web.ts). Types seulement.
import type { ContourLevel } from "./piece-contour";
import type { TracePoint } from "./piece-trace";

/** Une image : « data: » calculée sur l'appareil, ou fichier rangé dans l'app (l'exemple guidé). */
export type LayerSource = string | number;

export interface PieceOutline {
  /** Ce que la lumière suit (lib/piece-contour.ts) : la pièce, le bord du sujet, ou seulement l'endroit entouré. */
  level: ContourLevel;
  /** Le centre de la pièce, en proportions de l'image. */
  center: { x: number; y: number };
  /** À quel point ce qui entoure la pièce est clair (0 à 1). */
  day: number;
  /** Les images de lib/piece-light-layers.ts ; pas de fil (null) quand le contour est douteux. */
  layers: { wide: LayerSource; near: LayerSource; edge: LayerSource | null; flash: LayerSource };
}

export interface OutlineRequest {
  /** L'image affichée sous le tracé (fichier local, « data: » ou « blob: »). */
  uri: string;
  /** Le tour du doigt, ou le cadre déjà connu, en proportions de l'image. */
  trace: readonly TracePoint[];
  /** Largeur de l'image à l'écran, en points : la lumière garde sa taille en points. */
  pointsWide: number;
  /** Site : faux dès qu'une autre zone est choisie ; le calcul s'arrête là. */
  wanted?: () => boolean;
}
