// Votre réaction à un message, pendant qu'elle part (essai du Mac du 2 janvier 2027, build 17 : en changeant de smiley, l'ancien
// revenait une demi-seconde, plus de 2 s quand le serveur était lent, puis le nouveau se remettait). Une relecture de la
// conversation, partie avant que le serveur ait gardé le nouveau choix, le remplaçait par l'ancien.
// - tant que votre choix n'est pas gardé, et pour toute lecture partie avant qu'il le soit, c'est lui qui s'affiche ;
// - les choix d'un même message partent l'un après l'autre ; seul le dernier compte, à l'écran comme chez le serveur ;
// - refusé : ce que le serveur avait gardé revient (pas un choix d'entre-deux, jamais arrivé).
// La réaction de l'autre membre, elle, vient toujours de la lecture.
// Logique pure, testée ; aucun import de React Native. Imports relatifs : vitest.
import type { ChatMessage, MessageReaction } from "@monapp/shared-types";
import { reactionsOf, withReaction } from "./conversations";

interface Choice {
  chosen: MessageReaction | null;
  /** Ce que le serveur a gardé en dernier. */
  kept: MessageReaction | null;
  /** Le moment où le serveur l'a gardé ; null : en route. */
  keptAt: number | null;
  done: Promise<void>;
}

export type ReactionOutcome =
  | { kind: "saved"; message: ChatMessage }
  /** Un autre choix l'a remplacé : rien à montrer. */
  | { kind: "replaced" }
  | { kind: "refused"; back: MessageReaction | null; error: unknown };

export interface ReactionsUnderway {
  /** Une lecture de la conversation part : son repère, à rendre à `over`. */
  reading(): number;
  /** Envoie votre choix (`before` : votre réaction à l'écran juste avant). Ne lève jamais. */
  choose(messageId: string, before: MessageReaction | null, chosen: MessageReaction | null, send: () => Promise<ChatMessage>): Promise<ReactionOutcome>;
  /** Les messages d'une lecture, avec votre choix quand elle ne pouvait pas encore le connaître. */
  over(messages: readonly ChatMessage[], reading: number): ChatMessage[];
}

export function createReactionsUnderway(): ReactionsUnderway {
  const choices = new Map<string, Choice>();
  let moment = 0;

  return {
    reading: () => (moment += 1),
    choose(messageId, before, chosen, send) {
      const last = choices.get(messageId);
      const waiting = last && last.keptAt === null ? last : null;
      const choice: Choice = { chosen, kept: waiting ? waiting.kept : before, keptAt: null, done: Promise.resolve() };
      choices.set(messageId, choice);
      const isLast = () => choices.get(messageId) === choice;
      const run = async (): Promise<ReactionOutcome> => {
        if (waiting) {
          await waiting.done;
          if (!isLast()) return { kind: "replaced" };
        }
        try {
          const message = await send();
          const latest = choices.get(messageId);
          if (latest !== choice) {
            // Un choix plus récent attend : s'il est refusé, c'est celui-ci qui reviendra.
            if (latest) latest.kept = chosen;
            return { kind: "replaced" };
          }
          choice.kept = chosen;
          choice.keptAt = moment += 1;
          return { kind: "saved", message };
        } catch (error) {
          if (!isLast()) return { kind: "replaced" };
          choices.delete(messageId);
          return { kind: "refused", back: choice.kept, error };
        }
      };
      const outcome = run();
      choice.done = outcome.then(() => {});
      return outcome;
    },
    over(messages, reading) {
      return messages.map((message) => {
        const choice = choices.get(message.id);
        if (!choice) return message;
        if (choice.keptAt !== null && choice.keptAt < reading) {
          // Lue après que le serveur l'a gardé : c'est elle qui fait foi.
          choices.delete(message.id);
          return message;
        }
        if (message.deleted || reactionsOf(message).mine === choice.chosen) return message;
        return withReaction(message, choice.chosen);
      });
    },
  };
}
