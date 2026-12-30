import { requireOptionalNativeModule } from "expo";
import type { OutlineRequest, PieceOutline } from "@/lib/piece-outline-types";

// iPhone : le contour de la pièce est calculé sur l'appareil par notre module natif (modules/piece-outline), à partir de
// l'image déjà affichée et du tour du doigt. Rien n'est envoyé, rien n'est téléchargé, rien n'est écrit. Sans réponse
// (module absent, image illisible) : null, et l'écran pose la pastille sans lumière ; la recherche n'en dépend pas.

interface NativeOutline {
  outline: (uri: string, trace: number[], pointsWide: number) => Promise<PieceOutline | null>;
}
const native = requireOptionalNativeModule<NativeOutline>("PieceOutline");

export async function pieceOutline({ uri, trace, pointsWide }: OutlineRequest): Promise<PieceOutline | null> {
  if (!native) return null;
  try {
    return await native.outline(uri, trace.flatMap((point) => [point.x, point.y]), pointsWide);
  } catch {
    return null;
  }
}
