// Parcours 3 : ce que dit le message sous la grande carte (components/kept-notice.tsx), annoncé une fois par VoiceOver, sans
// le relire quand la grande carte passe d'une pièce gardée à une autre. Logique pure (tests/achat-et-alerte.test.ts).

/** Ce qui a déjà été annoncé : la pièce et le texte. */
export interface AnnouncedNotice {
  pieceId: string;
  text: string;
}

/** Annonce sur iPhone : à l'apparition du message (pièce gardée), puis quand
 * le texte change pour la même pièce (alerte réglée ou coupée). Jamais quand la grande
 * carte passe à une autre pièce gardée : le message reste le même message. */
export function keptNoticeAnnounces(previous: AnnouncedNotice | null, next: AnnouncedNotice): boolean {
  if (!previous) return true;
  return previous.pieceId === next.pieceId && previous.text !== next.text;
}
