// Réponse perdue après un envoi (build 11, erreurs, approfondir/erreurs.md point 6) : mode avion ou passage dans une
// autre app juste après « Envoyer » ; l'envoi échoue côté app alors qu'il a pu arriver au serveur. Avant,
// « Réessayer » l'envoyait une seconde fois (la relecture montrait ensuite les deux). Désormais, avant de renvoyer le
// même texte, l'écran relit la conversation : s'il y est déjà (le vôtre, arrivé depuis le premier essai), il est
// parti. Le serveur ne reconnaît pas encore un envoi répété (un identifiant d'envoi : à décider côté serveur).
// Logique pure (tests/connectivity.test.ts). Imports relatifs : vitest.
import type { ChatMessage } from "@monapp/shared-types";

/** Marge pour l'horloge du téléphone, qui n'est pas celle du serveur. */
export const LOST_REPLY_CLOCK_MARGIN_MS = 2 * 60_000;

/** Un envoi dont on ne sait pas s'il est arrivé : le texte et l'heure du premier essai (horloge du téléphone). */
export interface UncertainSend {
  text: string;
  startedAt: number;
}

/** Le message déjà arrivé pour cet envoi incertain, s'il est dans la conversation relue ; sinon null. */
export function landedMessage(messages: readonly ChatMessage[], send: UncertainSend): ChatMessage | null {
  const since = send.startedAt - LOST_REPLY_CLOCK_MARGIN_MS;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (!message.mine || message.deleted) continue;
    const at = Date.parse(message.createdAt);
    if (Number.isFinite(at) && at < since) break;
    if ((message.text ?? "").trim() === send.text) return message;
  }
  return null;
}
