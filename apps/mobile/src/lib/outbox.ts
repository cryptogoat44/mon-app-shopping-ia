// Les messages qui partent (essai du build 16, 1er janvier 2027 : « au niveau des messages tu peux faire mieux […] ce chargement »).
// Avant, un message attendait la réponse du serveur dans le champ, une roue dans le rond d'envoi, et ne paraissait qu'après. Il
// paraît maintenant à sa place dès le toucher, comme dans Messages d'iOS : le champ se vide aussitôt, on peut écrire la suite.
// - les messages d'une conversation partent l'un après l'autre, dans l'ordre où ils ont été écrits ;
// - un envoi raté reste à sa place, avec sa raison, « Réessayer » et « Supprimer » : rien de ce qui a été écrit ne se perd, même
//   en quittant la conversation (en mémoire seulement, comme les brouillons ; rien n'est écrit sur l'iPhone) ;
// - resté sans réponse, il a pu arriver quand même : dès qu'une lecture de la conversation le montre, il n'est plus « non
//   envoyé », et « Réessayer » relit d'abord (jamais de doublon, comme lib/lost-reply.ts).
// Logique pure, testée ; aucun import de React Native. Imports relatifs : vitest.
import type { ChatMessage, MessageQuote, SendMessageResponse } from "@monapp/shared-types";
import { landedMessage } from "./lost-reply";

export interface Outgoing {
  /** Son nom à l'écran, avant et après le serveur : la bulle reste la même. */
  key: string;
  text: string;
  quote: MessageQuote | null;
  /** L'heure du téléphone, jamais avant le dernier message affiché. */
  createdAt: string;
  state: "sending" | "failed" | "sent";
  /** Pourquoi il n'est pas parti. */
  reason: string | null;
  /** Resté sans réponse : peut-être arrivé. */
  uncertain: boolean;
  /** Le dernier essai (horloge du téléphone). */
  startedAt: number;
  /** Vos messages au même texte qui étaient déjà là : ce n'est pas lui. */
  twins: readonly string[];
  /** Une fois arrivé, tel que le serveur l'a gardé. */
  message: ChatMessage | null;
}

export interface SendFailure {
  reason: string;
  uncertain: boolean;
  /** Ce message seul est refusé (trop long…) : les suivants partent. Sinon (réseau coupé), ils attendraient pour rien. */
  alone: boolean;
}

/** Comment un message part : `check` relit la conversation (un envoi resté sans réponse), `send` l'envoie. */
export interface Delivery {
  check: () => Promise<readonly ChatMessage[]>;
  send: (message: Outgoing) => Promise<SendMessageResponse>;
  failure: (error: unknown) => SendFailure;
  /** Arrivé : la réponse du serveur ; raté : l'erreur. */
  onSent: (sent: SendMessageResponse) => void;
  onFailed: (error: unknown) => void;
}

const NONE: readonly Outgoing[] = [];
/** Les bulles déjà envoyées dont on garde le nom, au plus. */
const KEPT_NAMES = 300;

export interface Outbox {
  list(conversation: string | null): readonly Outgoing[];
  subscribe(listener: () => void): () => void;
  /** Un message de plus : il part à son tour. */
  add(conversation: string, message: { text: string; quote: MessageQuote | null }, shown: readonly ChatMessage[], delivery: Delivery): Outgoing;
  retry(conversation: string, key: string, delivery: Delivery): void;
  /** Un message raté, abandonné. */
  discard(conversation: string, key: string): void;
  /** Ce qu'une lecture de la conversation montre : un message en route, ou resté sans réponse, est peut-être arrivé. */
  arrived(conversation: string | null, messages: readonly ChatMessage[]): void;
  /** Les messages arrivés sont maintenant dans la conversation de l'écran. */
  settle(conversation: string, keys: readonly string[]): void;
  /** Le nom d'un message à l'écran. */
  nameOf(messageId: string): string;
}

export function createOutbox(now: () => number = Date.now): Outbox {
  const boxes = new Map<string, readonly Outgoing[]>();
  const names = new Map<string, string>();
  const running = new Set<string>();
  const listeners = new Set<() => void>();
  let count = 0;

  const list = (conversation: string | null): readonly Outgoing[] => (conversation ? (boxes.get(conversation) ?? NONE) : NONE);

  function change(conversation: string, next: readonly Outgoing[]): void {
    if (next.length === 0) boxes.delete(conversation);
    else boxes.set(conversation, next);
    for (const listener of listeners) listener();
  }

  function update(conversation: string, key: string, patch: Partial<Outgoing>): void {
    change(
      conversation,
      list(conversation).map((entry) => (entry.key === key ? { ...entry, ...patch } : entry))
    );
  }

  function landed(conversation: string, key: string, message: ChatMessage): void {
    names.set(message.id, key);
    if (names.size > KEPT_NAMES) names.delete(names.keys().next().value!);
    update(conversation, key, { state: "sent", message, reason: null, uncertain: false });
  }

  function arrived(conversation: string | null, messages: readonly ChatMessage[]): void {
    if (!conversation) return;
    for (const entry of list(conversation)) {
      if (entry.state !== "sending" && !entry.uncertain) continue;
      const message = landedMessage(
        messages.filter((candidate) => !names.has(candidate.id) && !entry.twins.includes(candidate.id)),
        entry
      );
      if (message) landed(conversation, entry.key, message);
    }
  }

  /** Envoie ce qui attend, un message à la fois. */
  async function run(conversation: string, delivery: Delivery): Promise<void> {
    if (running.has(conversation)) return;
    running.add(conversation);
    for (;;) {
      const entry = list(conversation).find((candidate) => candidate.state === "sending");
      if (!entry) break;
      try {
        if (entry.uncertain) {
          arrived(conversation, await delivery.check());
          if (list(conversation).find((candidate) => candidate.key === entry.key)?.state !== "sending") continue;
        }
        const sent = await delivery.send(entry);
        // Une lecture a pu le montrer avant la réponse : il a déjà son nom.
        if (!names.has(sent.message.id)) landed(conversation, entry.key, sent.message);
        delivery.onSent(sent);
      } catch (error) {
        const { reason, uncertain, alone } = delivery.failure(error);
        // Montré par une lecture entre-temps : il est arrivé, il le reste. Ceux qui attendaient derrière lui s'arrêtent avec lui.
        change(
          conversation,
          list(conversation).map((candidate) => {
            if (candidate.state !== "sending") return candidate;
            if (candidate.key === entry.key) return { ...candidate, state: "failed", reason, uncertain };
            return alone ? candidate : { ...candidate, state: "failed", reason };
          })
        );
        delivery.onFailed(error);
      }
    }
    running.delete(conversation);
  }

  return {
    list,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    add(conversation, { text, quote }, shown, delivery) {
      count += 1;
      const at = now();
      const last = shown[shown.length - 1]?.createdAt ?? "";
      const here = new Date(at).toISOString();
      const entry: Outgoing = {
        key: `envoi-${count}`,
        text,
        quote,
        createdAt: here > last ? here : last,
        state: "sending",
        reason: null,
        uncertain: false,
        startedAt: at,
        twins: shown.filter((message) => message.mine && (message.text ?? "").trim() === text).map((message) => message.id),
        message: null,
      };
      change(conversation, [...list(conversation), entry]);
      void run(conversation, delivery);
      return entry;
    },
    retry(conversation, key, delivery) {
      const entry = list(conversation).find((candidate) => candidate.key === key);
      if (entry?.state !== "failed") return;
      // Il repart à la suite des autres. L'heure du premier essai reste celle d'un envoi peut-être arrivé.
      change(conversation, [
        ...list(conversation).filter((candidate) => candidate.key !== key),
        { ...entry, state: "sending", reason: null, createdAt: new Date(now()).toISOString(), startedAt: entry.uncertain ? entry.startedAt : now() },
      ]);
      void run(conversation, delivery);
    },
    discard(conversation, key) {
      change(
        conversation,
        list(conversation).filter((entry) => entry.key !== key || entry.state !== "failed")
      );
    },
    arrived,
    settle(conversation, keys) {
      change(
        conversation,
        list(conversation).filter((entry) => !keys.includes(entry.key))
      );
    },
    nameOf: (messageId) => names.get(messageId) ?? messageId,
  };
}

/** La même file pour toute l'app. */
export const outbox = createOutbox();

/** La clé d'une conversation : le compte, puis l'autre membre (une conversation nouvelle n'a pas encore d'identifiant). */
export function outboxKey(owner: string | null | undefined, otherId: string | null | undefined): string | null {
  return owner && otherId ? `${owner}/${otherId}` : null;
}

/** La conversation telle que l'écran la montre : les messages du serveur, ceux qui partent à la fin ; un message qui n'est pas parti
 * reste à son heure, les suivants passent dessous. */
export function withOutgoing(messages: readonly ChatMessage[], outgoing: readonly Outgoing[]): readonly ChatMessage[] {
  if (outgoing.length === 0) return messages;
  const here = new Set(messages.map((message) => message.id));
  const shown = [...messages];
  for (const entry of outgoing) {
    if (entry.message && here.has(entry.message.id)) continue;
    const message: ChatMessage = entry.message ?? { id: entry.key, mine: true, text: entry.text, wish: null, createdAt: entry.createdAt, replyTo: entry.quote };
    const later = entry.state === "failed" ? shown.findIndex((other) => Date.parse(other.createdAt) > Date.parse(entry.createdAt)) : -1;
    shown.splice(later === -1 ? shown.length : later, 0, message);
  }
  return shown;
}
