// « Nous écrire » : ce que le serveur a dit au compte connecté, partagé entre Réglages, l'Aide et la page. Un autre
// compte ne voit jamais la réponse du précédent. Imports relatifs : fichier testé par vitest.
import type { SupportConversation, SupportDetails, SupportOverview, SupportReceipt, SupportTopic } from "@monapp/shared-types";
import { authorizedFetch } from "./api";
import { ApiError } from "./api-error";
import { readSupportConversation, readSupportOverview, SUPPORT_CLOSED } from "./support";

interface Known {
  userId: string | null;
  overview: SupportOverview;
}

let known: Known = { userId: null, overview: SUPPORT_CLOSED };
const listeners = new Set<() => void>();

export function knownSupport(): Known {
  return known;
}

export function onSupport(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function keep(userId: string, overview: SupportOverview): void {
  if (known.userId === userId && JSON.stringify(known.overview) === JSON.stringify(overview)) return;
  known = { userId, overview };
  for (const listener of listeners) listener();
}

/** Deux écrans empilés qui relisent ensemble ne font qu'un appel. */
let reading: { userId: string; done: Promise<SupportOverview> } | null = null;

/** Un serveur plus ancien (404) : fermé. Hors ligne : l'erreur est rendue, ce qui était connu reste. */
export function readSupport(userId: string): Promise<SupportOverview> {
  if (reading?.userId === userId) return reading.done;
  const asked = {
    userId,
    done: fetchOverview().then(
      (overview) => {
        if (reading === asked) reading = null;
        keep(userId, overview);
        return overview;
      },
      (error: unknown) => {
        if (reading === asked) reading = null;
        throw error;
      }
    ),
  };
  reading = asked;
  return asked.done;
}

async function fetchOverview(): Promise<SupportOverview> {
  try {
    const response = await authorizedFetch("/api/support", { cache: "no-store" });
    return readSupportOverview(await response.json());
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return SUPPORT_CLOSED;
    throw error;
  }
}

/** L'ouvrir marque ses réponses comme lues, sur le serveur et ici. */
export async function openSupportConversation(id: string): Promise<SupportConversation> {
  const response = await authorizedFetch(`/api/support/${encodeURIComponent(id)}`, { cache: "no-store" });
  const talk = readSupportConversation(await response.json());
  if (!talk) throw new SyntaxError("Conversation illisible.");
  if (known.userId) keep(known.userId, { ...known.overview, threads: known.overview.threads.map((thread) => (thread.id === id ? { ...thread, unread: false } : thread)) });
  return talk;
}

/** Le numéro de la conversation ouverte par ce message. */
export async function sendSupportMessage(topic: SupportTopic, body: string, details: SupportDetails): Promise<string> {
  const response = await authorizedFetch("/api/support", { method: "POST", body: JSON.stringify({ topic, body, details }) });
  return ((await response.json()) as SupportReceipt).id;
}

export async function sendSupportReply(id: string, body: string): Promise<void> {
  await authorizedFetch(`/api/support/${encodeURIComponent(id)}/messages`, { method: "POST", body: JSON.stringify({ body }) });
}

// ---- Une réponse arrive, app ouverte (lib/push.ts) : les écrans ouverts se relisent ----

const newsListeners = new Set<() => void>();

export function noteSupportNews(): void {
  for (const listener of newsListeners) listener();
}

export function onSupportNews(listener: () => void): () => void {
  newsListeners.add(listener);
  return () => newsListeners.delete(listener);
}
