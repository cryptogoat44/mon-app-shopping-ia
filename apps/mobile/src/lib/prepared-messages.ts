// Les messages sont déjà là quand on les ouvre (essai du build 16, 1er janvier 2027 : « fais quelque chose de propre pour les
// messages »). Avant, l'onglet Messages puis chaque conversation montraient « Chargement… » le temps d'un aller-retour. Désormais :
// - peu après l'ouverture de l'app, la liste est lue d'avance ;
// - dès que la liste est connue, les conversations du haut sont lues d'avance, une à la fois ;
// - le doigt se pose sur une ligne : la conversation part aussitôt, l'écran reprend cette lecture au lieu d'en demander une autre.
// Lire d'avance ne marque rien comme lu (c'est une autre demande, faite par l'écran ouvert) : « Vu » ne part jamais trop tôt.
// Gardé en mémoire seulement, par compte (lib/known-content.ts). Un échec ne se voit pas : l'écran demande, comme avant.
// Logique pure, testée : les lectures viennent de lib/prepare-messages.ts. Imports relatifs : vitest.
import type { ConversationsPage, ConversationSummary, ConversationThread } from "@monapp/shared-types";
import { knownInbox, knownThreads, threadToKeep, timesForgotten } from "./known-content";

/** Les conversations du haut de la liste, lues d'avance. */
export const PREPARED_THREADS = 4;
/** Une lecture plus vieille que cela ne vaut plus pour un écran qui s'ouvre. */
const STARTED_MS = 5_000;

type Owner = string | null | undefined;

export interface PreparedMessages {
  /** La liste, puis les conversations du haut. */
  inbox(owner: Owner): Promise<void>;
  /** Les conversations du haut d'une liste qui vient d'être lue. */
  threads(owner: Owner, page: ConversationsPage): Promise<void>;
  /** Le doigt se pose sur une conversation pas encore connue. */
  start(owner: Owner, summary: ConversationSummary): void;
  /** La lecture déjà partie pour cet écran, une seule fois ; null : aucune. */
  take(owner: Owner, id: string): Promise<ConversationThread> | null;
}

export function createPreparedMessages(reads: { inbox: () => Promise<ConversationsPage>; thread: (id: string) => Promise<ConversationThread> }, now: () => number = Date.now): PreparedMessages {
  const started = new Map<string, { reading: Promise<ConversationThread>; at: number }>();
  /** Le dernier message pour lequel une conversation a déjà été lue d'avance : la liste, relue toutes les 5 s, ne la redemande pas. */
  const readFor = new Map<string, string>();
  let busy = false;

  function start(owner: string, { id, lastMessageAt }: ConversationSummary): Promise<ConversationThread> {
    const key = `${owner}/${id}`;
    const going = started.get(key);
    if (going && now() - going.at < STARTED_MS) return going.reading;
    const reading = reads.thread(id);
    const before = timesForgotten();
    started.set(key, { reading, at: now() });
    reading.then(
      (thread) => {
        readFor.set(key, lastMessageAt);
        // Un membre bloqué entre-temps : rien de ce qui était en route ne se garde.
        if (timesForgotten() === before) keep(owner, id, thread);
      },
      () => {
        if (started.get(key)?.reading === reading) started.delete(key);
      }
    );
    return reading;
  }

  async function threads(owner: Owner, page: ConversationsPage): Promise<void> {
    if (!owner) return;
    forgetUnsent(owner, page);
    if (busy) return;
    busy = true;
    const top = page.conversations.filter((summary) => summary.state === "open").slice(0, PREPARED_THREADS);
    for (const summary of top) {
      const key = `${owner}/${summary.id}`;
      if (isKnown(owner, summary) || readFor.get(key) === summary.lastMessageAt) continue;
      const read = await start(owner, summary).then(
        () => true,
        () => false
      );
      started.delete(key);
      // Réseau absent ou faible : rien de plus.
      if (!read) break;
    }
    busy = false;
  }

  return {
    async inbox(owner) {
      if (!owner || knownInbox.get(owner, INBOX)) return;
      const before = timesForgotten();
      const page = await reads.inbox().catch(() => null);
      if (!page || timesForgotten() !== before) return;
      if (!knownInbox.get(owner, INBOX)) knownInbox.keep(owner, INBOX, page);
      await threads(owner, page);
    },
    threads,
    start(owner, summary) {
      if (owner && !isKnown(owner, summary)) void start(owner, summary);
    },
    take(owner, id) {
      const key = `${owner}/${id}`;
      const going = started.get(key);
      started.delete(key);
      return going && now() - going.at < STARTED_MS ? going.reading : null;
    },
  };
}

/** La seule liste. */
export const INBOX = "messages";

function keep(owner: string, id: string, thread: ConversationThread): void {
  // L'écran ouvert entre-temps en sait au moins autant.
  const known = knownThreads.get(owner, id);
  if (known && newest(known.messages) > newest(thread.messages)) return;
  const kept = threadToKeep(thread, thread.messages);
  knownThreads.keep(owner, id, kept);
  knownThreads.keep(owner, thread.other.id, kept);
}

const newest = (messages: ConversationThread["messages"]): string => messages[messages.length - 1]?.createdAt ?? "";

/** « Retirer » (1er janvier 2027) : la mémoire va plus loin que la liste, l'autre membre a retiré son message. Cette mémoire
 * s'oublie, pour qu'il ne reparaisse pas à l'ouverture ; les conversations du haut sont relues aussitôt. Oubliée à tort (la liste
 * était partie juste avant un envoi) : elle se relit, rien de plus. */
function forgetUnsent(owner: string, page: ConversationsPage): void {
  for (const { id, other, lastMessageAt } of page.conversations) {
    const known = knownThreads.get(owner, id);
    if (!known || !(Date.parse(newest(known.messages)) > Date.parse(lastMessageAt))) continue;
    knownThreads.forget(id);
    knownThreads.forget(other.id);
  }
}

/** Déjà connue, avec son dernier message. */
function isKnown(owner: string, { id, lastMessageAt }: ConversationSummary): boolean {
  const known = knownThreads.get(owner, id);
  return known !== null && Date.parse(newest(known.messages)) >= Date.parse(lastMessageAt);
}
