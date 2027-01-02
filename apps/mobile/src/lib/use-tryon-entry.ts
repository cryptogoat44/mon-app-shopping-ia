import { useState } from "react";
import { entryItemId } from "./tryon-flow";
import type { PieceForTryon } from "./tryon-read";
import { useTryonStatus } from "./use-tryon-status";

/** « Essayer » sur une fiche (résultat, envie, achat) : la case de la rangée d'actions et la fenêtre de l'essayage, les mêmes
 * règles dans l'app et sur le site. */
export interface TryonEntry {
  /** La proposition à essayer. null : pas de case, tant que le serveur n'a pas dit la fonction ouverte (GET
   * /api/tryon/status), ou pour une pièce qui ne se porte pas (packages/shared-types/pieces-portees.json). */
  itemFor: (piece: PieceForTryon) => string | null;
  /** La pièce de la fenêtre ouverte. Elle le reste si le statut change entre-temps : la fenêtre le dit elle-même. */
  openFor: string | null;
  open: (itemId: string) => void;
  close: () => void;
}

export function useTryonEntry(): TryonEntry {
  const status = useTryonStatus();
  const [openFor, setOpenFor] = useState<string | null>(null);
  return { itemFor: (piece) => entryItemId(status, piece), openFor, open: setOpenFor, close: () => setOpenFor(null) };
}
