// Croquis 53, variante A (validée par le fondateur le 16 décembre 2026 : « Messages devient l'onglet central ») :
// Messages est un onglet ordinaire, au milieu de la barre du bas (Spotter · Fil · Messages · Activité · Profil), avec
// le nombre de conversations non lues. Jamais un onglet mort : quand le serveur dit que la messagerie n'est pas
// disponible (`enabled: false`, base sans la migration 0032), l'onglet est caché.
// Mais la disponibilité n'arrive qu'après une lecture du serveur, et l'état gardé en mémoire commence à
// « indisponible » (lib/conversations.ts) : décider d'après lui cacherait l'onglet à chaque lancement, puis le ferait
// paraître une fraction de seconde plus tard ; la barre sauterait (quatre places, puis cinq). La décision vient donc de
// la DERNIÈRE réponse claire du serveur, gardée sur le téléphone :
// - aucune réponse connue (première ouverture) : l'onglet est montré, le cas de tous les jours (la messagerie est en
//   service) ;
// - seule une réponse claire compte (`enabled` vrai ou faux) : une erreur du serveur, l'absence de réseau ou un
//   changement de compte ne changent rien (l'onglet ne disparaît pas sur un serveur qui hoquette) ;
// - la disponibilité vaut pour tout le serveur, pas pour un compte : rien de personnel n'est gardé (un oui ou un non).
// Logique pure, testée, sans React Native (lue par vitest, et par lib/api.ts qui lui passe chaque réponse) ; le
// stockage (AsyncStorage dans l'app) est branché par lib/messages-tab-store.ts.

export const MESSAGES_TAB_KEY = "spotto.onglet-messages";

/** Ce qu'il faut du stockage (AsyncStorage dans l'app). */
export interface MessagesTabStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** La réponse de GET /api/messages/status lue pour l'onglet : vrai ou faux quand le serveur le dit clairement
 * (`enabled` booléen), null sinon (corps illisible, réponse d'erreur, rien). */
export function messagesAnswer(body: unknown): boolean | null {
  if (typeof body !== "object" || body === null) return null;
  const enabled = (body as { enabled?: unknown }).enabled;
  return typeof enabled === "boolean" ? enabled : null;
}

/** L'onglet Messages est-il montré ? `known` : la dernière réponse claire du serveur (null : aucune encore). Montré
 * par défaut ; caché seulement quand le serveur a dit, la dernière fois, que la messagerie n'est pas disponible. */
export function messagesTabShown(known: boolean | null): boolean {
  return known !== false;
}

/** Ce qui est gardé sur le téléphone : « 1 » (disponible) ou « 0 » ; toute autre valeur est ignorée. */
export function parseMessagesTab(raw: string | null): boolean | null {
  return raw === "1" ? true : raw === "0" ? false : null;
}

export interface MessagesTabMemory {
  /** L'onglet est-il montré, d'après ce qui est connu maintenant ? */
  shown(): boolean;
  /** Une réponse du serveur à GET /api/messages/status (son corps) : gardée si elle est claire. */
  note(body: unknown): void;
  /** Être prévenu quand l'onglet paraît ou disparaît ; renvoie de quoi se désabonner. */
  subscribe(listener: (shown: boolean) => void): () => void;
  /** Branche le stockage (une fois, au chargement de l'app) : ce qui y est gardé est relu, sauf si une réponse du
   * serveur est déjà arrivée (elle l'emporte, et y est gardée). */
  attach(storage: MessagesTabStorage): Promise<void>;
}

export function createMessagesTabMemory(): MessagesTabMemory {
  let known: boolean | null = null;
  /** Une réponse du serveur est arrivée pendant ce lancement : ce qui est gardé ne la remplace jamais. */
  let answered = false;
  let storage: MessagesTabStorage | null = null;
  const listeners = new Set<(shown: boolean) => void>();

  function set(next: boolean | null): void {
    const before = messagesTabShown(known);
    known = next;
    const after = messagesTabShown(known);
    if (after !== before) for (const listener of listeners) listener(after);
  }

  function keep(answer: boolean): void {
    storage?.setItem(MESSAGES_TAB_KEY, answer ? "1" : "0").catch(() => {});
  }

  return {
    shown: () => messagesTabShown(known),
    note(body) {
      const answer = messagesAnswer(body);
      if (answer === null) return;
      const changed = !answered || answer !== known;
      answered = true;
      set(answer);
      if (changed) keep(answer);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async attach(next) {
      storage = next;
      if (answered && known !== null) {
        keep(known);
        return;
      }
      let raw: string | null = null;
      try {
        raw = await next.getItem(MESSAGES_TAB_KEY);
      } catch {
        return;
      }
      if (!answered) set(parseMessagesTab(raw));
    },
  };
}

/** L'onglet Messages de cette app : une seule mémoire, nourrie par lib/api.ts, lue par la barre des onglets et celle
 * des résultats (lib/messages-tab-store.ts). */
export const messagesTab = createMessagesTabMemory();
