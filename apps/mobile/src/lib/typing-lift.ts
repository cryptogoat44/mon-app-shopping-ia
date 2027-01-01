/** De combien le clavier soulève la zone d'écriture (points). `height` : le clavier, barre d'accueil comprise ; `gap` : ce que
 * la zone d'écriture garde de moins sous elle quand il est ouvert. Le même calcul que modules/typing-dock. */
export function typingLift(height: number, gap: number): number {
  return Number.isFinite(height) ? Math.max(0, height - gap) : 0;
}
