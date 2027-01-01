import { createContext } from "react";

/** La copie d'un partage, soulevée au-dessus du menu d'un message (1er janvier 2027) : sa photo paraît d'un coup, sans fondu, et le dit
 * dès qu'elle est là (ou qu'elle ne viendra pas). Alors seulement la copie remplace le message : la photo ne clignote pas.
 * null partout ailleurs. */
export const LiftedPhoto = createContext<(() => void) | null>(null);
