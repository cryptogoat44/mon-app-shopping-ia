// La dernière formule lue du compte connecté, gardée sur ce téléphone : le compteur des recherches de Spotter n'arrivait
// qu'avec la réponse du serveur, et la page descendait d'une ligne à chaque ouverture. Il a maintenant sa place dès le
// premier écran, avec le dernier nombre connu ; la réponse ne change plus que ce nombre.
// Mêmes règles que le profil gardé (lib/known-profile.ts) : pour le compte de la session seulement, effacée à la
// déconnexion, à la suppression du compte et dès que personne n'est connecté. Elle n'accorde rien : le serveur décide.
// Logique pure, testée ; le stockage (AsyncStorage) est passé en paramètre. Imports relatifs : fichier lu par vitest.
import type { MembershipStatus } from "@monapp/shared-types";
import type { KnownProfileStorage } from "./known-profile";
import { readMembership } from "./membership-read";

export const KNOWN_MEMBERSHIP_KEY = "spotto.formule-connue";
/** Version du format gardé : un autre format est ignoré. */
const VERSION = 1;

/** Ce qui est gardé, et pour qui ; null : rien de lisible. */
function parse(raw: string | null): { owner: string; status: MembershipStatus } | null {
  if (!raw) return null;
  try {
    const { v, owner, status } = JSON.parse(raw) as { v?: unknown; owner?: unknown; status?: unknown };
    // Relue comme une réponse du serveur : abîmée, elle ne vaut rien.
    const read = readMembership(status);
    return v === VERSION && typeof owner === "string" && read ? { owner, status: read } : null;
  } catch {
    return null;
  }
}

export interface KnownMembershipStore {
  /** La formule gardée pour ce compte ; null : aucune, celle d'un autre, ou illisible. */
  read(owner: string): Promise<MembershipStatus | null>;
  /** Ce que le serveur vient de dire de ce compte ; null (il n'a pas les formules) : plus rien n'est gardé. */
  keep(owner: string, status: MembershipStatus | null): Promise<void>;
  /** Personne de connecté (null) ou un autre compte : ce qui était gardé pour un autre quitte le téléphone. */
  keepOnly(owner: string | null): Promise<void>;
  clear(): Promise<void>;
}

/** `enabled` à faux (le site) : rien n'est lu ni gardé ; ce qui serait resté est quand même effacé. */
export function createKnownMembershipStore(storage: KnownProfileStorage, enabled = true): KnownMembershipStore {
  const clear = () => storage.removeItem(KNOWN_MEMBERSHIP_KEY);
  return {
    async read(owner) {
      if (!enabled) return null;
      const kept = parse(await storage.getItem(KNOWN_MEMBERSHIP_KEY).catch(() => null));
      return kept?.owner === owner ? kept.status : null;
    },
    async keep(owner, status) {
      if (!enabled) return;
      if (status === null) await clear();
      else await storage.setItem(KNOWN_MEMBERSHIP_KEY, JSON.stringify({ v: VERSION, owner, status }));
    },
    async keepOnly(owner) {
      const raw = await storage.getItem(KNOWN_MEMBERSHIP_KEY);
      if (raw !== null && (owner === null || parse(raw)?.owner !== owner)) await clear();
    },
    clear,
  };
}
