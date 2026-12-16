// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience », point
// 22) : glisser un message vers la droite pour y répondre, comme Instagram, WhatsApp et Messages d'Apple. La logique
// pure du geste (components/swipe-to-reply.tsx), lue par lui et par les tests (pas de rendu ici).
// - Le geste ne commence qu'après `start` points, vers la droite et franchement plus horizontal que vertical : un
//   défilement de la conversation, un appui long (le menu en verre) ou deux appuis (le cœur) restent ce qu'ils sont.
// - La bulle suit le doigt jusqu'au seuil (`threshold`), puis résiste (elle n'avance plus que d'un tiers du doigt,
//   jamais au-delà de `max`) : le seuil se sent sous le doigt, comme le petit retour haptique qui le marque.
// - Lâchée au-delà du seuil, la bulle revient à sa place et la réponse s'ouvre au-dessus du champ ; en deçà, elle revient
//   sans rien faire.
// Imports relatifs : fichier testé par vitest.

/** Points : début du geste, seuil de la réponse, avancée la plus grande de la bulle. `resistance` : la part du doigt
 * suivie au-delà du seuil. */
export const SWIPE_REPLY = { start: 10, threshold: 56, max: 76, resistance: 1 / 3 } as const;

/** Le doigt bouge de `dx`, `dy` points depuis qu'il s'est posé : est-ce le début d'un glissé pour répondre ? */
export function startsReplySwipe(dx: number, dy: number): boolean {
  return Number.isFinite(dx) && Number.isFinite(dy) && dx > SWIPE_REPLY.start && dx > Math.abs(dy) * 2;
}

/** Où suit la bulle quand le doigt est allé de `dx` points vers la droite : jamais vers la gauche, le doigt jusqu'au
 * seuil (sans le saut des `start` premiers points), puis la résistance, jamais au-delà de `max`. */
export function replySwipeOffset(dx: number): number {
  const moved = Number.isFinite(dx) ? dx - SWIPE_REPLY.start : 0;
  if (moved <= 0) return 0;
  if (moved <= SWIPE_REPLY.threshold) return moved;
  return Math.min(SWIPE_REPLY.max, SWIPE_REPLY.threshold + (moved - SWIPE_REPLY.threshold) * SWIPE_REPLY.resistance);
}

/** La bulle, avancée de `offset` points, a-t-elle atteint le seuil de la réponse ? */
export function replySwipeReached(offset: number): boolean {
  return offset >= SWIPE_REPLY.threshold;
}
