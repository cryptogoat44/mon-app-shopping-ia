// Site : l'essayage d'une pièce s'ouvre dans sa feuille (components/tryon-sheet.web.tsx), comme avant. Version iPhone, avec
// la cabine : tryon-window.tsx.
import { TryonSheet } from "./tryon-sheet.web";
import type { TryonWindowProps } from "./tryon-window";

export function TryonWindow({ openFor, piece, onClose }: TryonWindowProps) {
  return openFor ? <TryonSheet itemId={openFor} title={piece.name} onClose={onClose} /> : null;
}
