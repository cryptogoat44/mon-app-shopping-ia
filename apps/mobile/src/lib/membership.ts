// Les formules : l'état lu sur le serveur, gardé en mémoire et partagé entre
// le Spotter, les feuilles, la cabine et Réglages. Il commence à null (« on ne
// sait pas ») : rien n'est montré ni bloqué. null aussi quand le serveur n'a
// pas les formules (404), quand sa réponse est illisible, et au changement de
// compte : rien du compte précédent n'est montré au suivant.
// Le serveur décide toujours : ces compteurs informent, ils n'accordent rien.
import type { MembershipStatus } from "@monapp/shared-types";
import { fetchMembership } from "./membership-api";
import { isNetworkError } from "./network-error";
import { createStatusLoader } from "./status-loading";

let current: MembershipStatus | null = null;
const listeners = new Set<() => void>();

export const membership = (): MembershipStatus | null => current;

function setMembership(next: MembershipStatus | null): void {
  if (current === next) return;
  current = next;
  for (const listener of listeners) listener();
}

export function onMembership(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function load(): Promise<MembershipStatus | null> {
  let next: MembershipStatus | null = null;
  try {
    next = await fetchMembership();
  } catch (e) {
    // Hors ligne : l'état connu reste, redemandé plus tard.
    if (isNetworkError(e)) throw e;
  }
  setMembership(next);
  return next;
}

const loader = createStatusLoader({ membership: load }, () => setMembership(null));

/** Demandé une fois par compte, quel que soit l'écran ouvert en premier. */
export function ensureMembership(userId: string | null | undefined): Promise<void> {
  return loader.ensure(userId);
}

/** Relu après une recherche, un essai, un achat, et à l'ouverture d'un écran de formule. */
export function refreshMembership(): Promise<MembershipStatus | null> {
  return loader.request("membership");
}
