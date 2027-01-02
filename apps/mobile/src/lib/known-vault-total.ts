// Essai du build 16 (30 décembre 2026) : hors ligne, le Profil affichait « 0 Achats » à un membre qui en a deux. Un nombre qui
// n'a pas été lu ne s'affiche jamais comme un zéro : le dernier que le serveur a donné reste sur ce téléphone ; sans lui, rien.
// Mêmes règles que le profil gardé (lib/known-profile.ts) : pour le compte de la session seulement, effacé à la déconnexion, à
// la suppression du compte et dès que personne n'est connecté.
// Logique pure, testée ; le stockage (AsyncStorage) est passé en paramètre. Imports relatifs : fichier lu par vitest.
import type { KnownProfileStorage } from "./known-profile";

export const KNOWN_VAULT_TOTAL_KEY = "spotto.achats-connus";
/** Version du format gardé : un autre format est ignoré. */
const VERSION = 1;

function parse(raw: string | null): { owner: string; total: number } | null {
  if (!raw) return null;
  try {
    const { v, owner, total } = JSON.parse(raw) as { v?: unknown; owner?: unknown; total?: unknown };
    return v === VERSION && typeof owner === "string" && typeof total === "number" && Number.isInteger(total) && total >= 0 ? { owner, total } : null;
  } catch {
    return null;
  }
}

export interface KnownVaultTotalStore {
  /** Le dernier nombre d'achats lu pour ce compte ; null : aucun, celui d'un autre, ou illisible. */
  read(owner: string): Promise<number | null>;
  /** Ce que le serveur vient de donner. */
  keep(owner: string, total: number): Promise<void>;
  /** Personne de connecté (null) ou un autre compte : ce qui était gardé pour un autre quitte le téléphone. */
  keepOnly(owner: string | null): Promise<void>;
  clear(): Promise<void>;
}

/** `enabled` à faux (le site) : rien n'est lu ni gardé ; ce qui serait resté est quand même effacé. */
export function createKnownVaultTotalStore(storage: KnownProfileStorage, enabled = true): KnownVaultTotalStore {
  const clear = () => storage.removeItem(KNOWN_VAULT_TOTAL_KEY);
  return {
    async read(owner) {
      if (!enabled) return null;
      const kept = parse(await storage.getItem(KNOWN_VAULT_TOTAL_KEY).catch(() => null));
      return kept?.owner === owner ? kept.total : null;
    },
    async keep(owner, total) {
      if (enabled) await storage.setItem(KNOWN_VAULT_TOTAL_KEY, JSON.stringify({ v: VERSION, owner, total }));
    },
    async keepOnly(owner) {
      const raw = await storage.getItem(KNOWN_VAULT_TOTAL_KEY);
      if (raw !== null && (owner === null || parse(raw)?.owner !== owner)) await clear();
    },
    clear,
  };
}
