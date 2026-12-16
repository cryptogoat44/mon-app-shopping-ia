// Build 11 (croquis « Rechercher un profil, sur place », validé par le
// fondateur le 14 décembre 2026) : « Récents », les profils ouverts depuis la
// recherche de profils, sous le champ du Fil. Gardés SUR CE TÉLÉPHONE
// SEULEMENT (jamais envoyés au serveur ni aux statistiques), 10 au plus, pour
// le compte connecté seulement : la liste porte l'identifiant de son compte,
// et celle d'un autre compte se lit vide. Retirés un par un (×), tous par
// « Tout effacer », et à la déconnexion (lib/auth-context.tsx).
// Logique pure, testée ; le stockage (AsyncStorage) est passé en paramètre,
// chaque lecture et écriture protégée : un stockage indisponible ne bloque
// jamais la recherche ni la déconnexion. Imports relatifs : fichier lu par vitest.

export const RECENT_PROFILES_KEY = "spotto.profils-recents";
/** 10 profils au plus : le plus ancien sort quand un onzième arrive. */
export const RECENT_PROFILES_MAX = 10;

/** Ce qui est gardé d'un profil : de quoi afficher sa ligne (nom, @pseudo, photo), rien de plus. */
export interface RecentProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

/** Ce qu'il faut du stockage (AsyncStorage dans l'app, localStorage sur le site). */
export interface RecentProfilesStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

/** Un profil lisible, réduit à ce qui est gardé ; null sinon. */
export function recentProfileOf(value: unknown): RecentProfile | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (!text(record.id, 200) || !text(record.username, 100) || !text(record.displayName, 200)) return null;
  const avatarUrl = typeof record.avatarUrl === "string" && /^https?:\/\//i.test(record.avatarUrl) && record.avatarUrl.length <= 2048 ? record.avatarUrl : null;
  return { id: record.id, username: record.username, displayName: record.displayName, avatarUrl };
}

/** La liste du compte `owner`, lue dans le stockage : vide si elle est
 * illisible ou appartient à un autre compte (jamais montrée à quelqu'un d'autre). */
export function parseRecentProfiles(raw: string | null, owner: string): RecentProfile[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null) return [];
  const record = data as Record<string, unknown>;
  if (record.owner !== owner || !Array.isArray(record.profiles)) return [];
  const seen = new Set<string>();
  const profiles: RecentProfile[] = [];
  for (const item of record.profiles) {
    const profile = recentProfileOf(item);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    profiles.push(profile);
    if (profiles.length === RECENT_PROFILES_MAX) break;
  }
  return profiles;
}

/** Ce qui est écrit dans le stockage. */
export function serializeRecentProfiles(owner: string, profiles: readonly RecentProfile[]): string {
  return JSON.stringify({ owner, profiles: profiles.slice(0, RECENT_PROFILES_MAX) });
}

/** Un profil ouvert : en tête, sans doublon (déjà là : il remonte, avec son nom et sa photo du jour), 10 au plus. */
export function withRecentProfile(list: readonly RecentProfile[], profile: RecentProfile): RecentProfile[] {
  return [profile, ...list.filter((item) => item.id !== profile.id)].slice(0, RECENT_PROFILES_MAX);
}

/** La croix d'une ligne. */
export function withoutRecentProfile(list: readonly RecentProfile[], id: string): RecentProfile[] {
  return list.filter((item) => item.id !== id);
}

export interface RecentProfilesStore {
  /** La liste du compte connecté (vide en cas d'échec). */
  load(owner: string): Promise<RecentProfile[]>;
  /** Un profil ouvert depuis la recherche ; rend la nouvelle liste. */
  remember(owner: string, profile: RecentProfile): Promise<RecentProfile[]>;
  /** La croix d'une ligne ; rend la nouvelle liste. */
  forget(owner: string, id: string): Promise<RecentProfile[]>;
  /** « Tout effacer », et la déconnexion : plus rien sur le téléphone. */
  clear(): Promise<void>;
  /** Compte de la session changé : la liste d'un autre compte (toute liste si personne n'est connecté) est effacée. */
  keepOnly(owner: string | null): Promise<void>;
}

export function createRecentProfilesStore(storage: RecentProfilesStorage): RecentProfilesStore {
  // Une écriture à la fois : deux profils ouverts coup sur coup sont gardés tous les deux.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };
  const read = async (): Promise<string | null> => {
    try {
      return await storage.getItem(RECENT_PROFILES_KEY);
    } catch {
      return null;
    }
  };
  const write = async (owner: string, profiles: RecentProfile[]): Promise<RecentProfile[]> => {
    try {
      if (profiles.length === 0) await storage.removeItem(RECENT_PROFILES_KEY);
      else await storage.setItem(RECENT_PROFILES_KEY, serializeRecentProfiles(owner, profiles));
    } catch {
      // Stockage indisponible : la liste affichée vaut pour cette visite.
    }
    return profiles;
  };
  const remove = async (): Promise<void> => {
    try {
      await storage.removeItem(RECENT_PROFILES_KEY);
    } catch {
      // Rien à faire de plus : la liste d'un autre compte se lit vide de toute façon.
    }
  };
  return {
    load: (owner) => serial(async () => parseRecentProfiles(await read(), owner)),
    remember: (owner, profile) => {
      const kept = recentProfileOf(profile);
      return serial(async () => {
        const current = parseRecentProfiles(await read(), owner);
        return kept ? write(owner, withRecentProfile(current, kept)) : current;
      });
    },
    forget: (owner, id) => serial(async () => write(owner, withoutRecentProfile(parseRecentProfiles(await read(), owner), id))),
    clear: () => serial(remove),
    keepOnly: (owner) =>
      serial(async () => {
        const raw = await read();
        if (raw === null) return;
        if (owner === null || parseRecentProfiles(raw, owner).length === 0) await remove();
      }),
  };
}
