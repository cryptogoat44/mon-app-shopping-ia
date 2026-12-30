// Affiliation, réseau Awin : l'accès à son API (gratuite), commun à la lecture
// des programmes (awin.ts) et à celle des achats (awinSales.ts).
//
// Awin accepte 20 appels par minute, tous appels confondus : ils passent donc
// un par un dans la même file, un départ toutes les 3,5 secondes au plus.
import { env } from "../../env.js";

export const AWIN_CALL_GAP_MS = 3_500;
const API = "https://api.awin.com";
const TIMEOUT_MS = 20_000;

export interface AwinAccount {
  publisherId: string;
  token: string;
}

export interface AwinTools {
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Le compte Awin, s'il est renseigné. */
export function awinAccount(): AwinAccount | null {
  const { AWIN_PUBLISHER_ID: publisherId, AWIN_API_TOKEN: token } = env;
  return publisherId && token ? { publisherId, token } : null;
}

/** Refus ou panne d'Awin : le numéro de la réponse, jamais la clé ni l'adresse. */
export class AwinError extends Error {
  constructor(readonly status: number) {
    super(`Awin a répondu ${status}`);
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());

let queue: Promise<unknown> = Promise.resolve();
let lastCallAt = -Infinity;

/** Une question à Awin, à son tour (lève AwinError si la réponse n'est pas bonne). */
export function askAwin(account: AwinAccount, path: string, tools: AwinTools, timeoutMs: number = TIMEOUT_MS): Promise<unknown> {
  const now = tools.now ?? Date.now;
  const answer = queue.then(async () => {
    // Au plus l'écart entier : une horloge qui recule ne bloque pas la file.
    const left = Math.min(lastCallAt + AWIN_CALL_GAP_MS - now(), AWIN_CALL_GAP_MS);
    if (left > 0) await (tools.wait ?? pause)(left);
    lastCallAt = now();
    const response = await (tools.fetch ?? fetch)(`${API}/publishers/${account.publisherId}/${path}`, {
      headers: { authorization: `Bearer ${account.token}`, accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
    if (!response.ok) throw new AwinError(response.status);
    return response.json() as Promise<unknown>;
  });
  // Un refus n'arrête pas les questions suivantes.
  queue = answer.catch(() => undefined);
  return answer;
}

/** Tests seulement : la file vidée, sans écart à attendre. */
export async function resetAwinQueue(): Promise<void> {
  await queue;
  lastCallAt = -Infinity;
}
