// Ouvrir l'app tout de suite (analyse « fluidité » du 16 décembre 2026, point « must ») : avant, chaque ouverture de
// l'app attendait la réponse du serveur (/api/me) derrière l'écran de démarrage figé ; quand le serveur gratuit dort,
// jusqu'à 15 s sans rien qui bouge, comme une app bloquée (risque de refus à l'App Store, règle 2.1).
// Désormais, le dernier profil RÉELLEMENT chargé du compte connecté, et complet, est gardé sur ce téléphone : à
// l'ouverture suivante, la même session (même compte) ouvre l'app aussitôt avec lui, et le serveur est relu derrière
// (lib/auth-context.tsx). Règles, jamais assouplies :
// - ROB-01 (audit lot Q) tient toujours : un profil gardé est un profil qui A ÉTÉ chargé et complet, jamais une
//   supposition ; seul un profil relu au serveur et sans nom d'utilisateur mène à « Dernière étape » ;
// - seulement pour le compte de la session (l'identifiant gardé doit être celui de la session) ; un autre compte ne
//   le voit jamais ; effacé à la déconnexion, à la suppression du compte, et dès que personne n'est connecté ;
// - le rôle d'administrateur n'est jamais repris du téléphone (faux jusqu'à la réponse du serveur, qui le revérifie
//   de toute façon à chaque route d'administration) ;
// - une session refusée par Supabase déconnecte comme avant, dès la réponse du serveur.
// Logique pure, testée ; le stockage (AsyncStorage) est passé en paramètre. Imports relatifs : fichier lu par vitest.
import type { Profile } from "@monapp/shared-types";

export const KNOWN_PROFILE_KEY = "spotto.profil-connu";
/** Version du format gardé : un autre format (plus ancien ou plus récent) est ignoré. */
const VERSION = 1;

/** Ce qu'il faut du stockage (AsyncStorage dans l'app). */
export interface KnownProfileStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const isString = (value: unknown): value is string => typeof value === "string";
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Le profil gardé, s'il appartient au compte `owner`, a toutes ses informations de base et est complet ; sinon null.
 * Le rôle d'administrateur repart toujours à faux. */
export function parseKnownProfile(raw: string | null, owner: string): Profile | null {
  if (!raw || !owner) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const { v, owner: keptFor, profile } = value as { v?: unknown; owner?: unknown; profile?: unknown };
  if (v !== VERSION || keptFor !== owner || !profile || typeof profile !== "object") return null;
  const p = profile as Partial<Record<keyof Profile, unknown>>;
  if (p.id !== owner) return null;
  // Complet seulement : un profil sans nom d'utilisateur n'est jamais gardé, ni repris.
  if (!isString(p.username) || p.username.length === 0) return null;
  if (!isString(p.displayName) || !isString(p.locale) || !isString(p.createdAt) || !isString(p.updatedAt)) return null;
  if (!(p.avatarUrl === null || isString(p.avatarUrl)) || !(p.bio === null || isString(p.bio))) return null;
  if (!isString(p.defaultPrivacy) || !isString(p.pieceSendsFrom) || !isString(p.messagesFrom)) return null;
  if (!isCount(p.followersCount) || !isCount(p.followingCount) || !isCount(p.postsCount)) return null;
  return { ...(profile as Profile), isAdmin: false };
}

/** Ce qui est gardé pour `profile` ; null pour un profil incomplet (jamais gardé). */
export function serializeKnownProfile(profile: Profile): string | null {
  if (!profile.id || !profile.username) return null;
  return JSON.stringify({ v: VERSION, owner: profile.id, profile });
}

export interface KnownProfileStore {
  /** Le profil gardé pour ce compte (null : aucun, un autre compte, incomplet, illisible). */
  read(owner: string): Promise<Profile | null>;
  /** Garde ce profil, que le serveur vient de donner (un profil incomplet efface ce qui était gardé). */
  keep(profile: Profile): Promise<void>;
  /** Personne de connecté (null) ou un autre compte : ce qui était gardé pour un autre quitte le téléphone. */
  keepOnly(owner: string | null): Promise<void>;
  /** Efface ce qui est gardé (déconnexion, suppression du compte). */
  clear(): Promise<void>;
}

/** `enabled` à faux (le site) : rien n'est lu ni gardé ; ce qui serait resté est quand même effacé. */
export function createKnownProfileStore(storage: KnownProfileStorage, enabled = true): KnownProfileStore {
  return {
    async read(owner) {
      if (!enabled) return null;
      try {
        return parseKnownProfile(await storage.getItem(KNOWN_PROFILE_KEY), owner);
      } catch {
        return null;
      }
    },
    async keep(profile) {
      if (!enabled) return;
      const value = serializeKnownProfile(profile);
      if (value === null) await storage.removeItem(KNOWN_PROFILE_KEY);
      else await storage.setItem(KNOWN_PROFILE_KEY, value);
    },
    async keepOnly(owner) {
      if (owner === null) {
        await storage.removeItem(KNOWN_PROFILE_KEY);
        return;
      }
      const raw = await storage.getItem(KNOWN_PROFILE_KEY);
      if (raw === null) return;
      let keptFor: unknown = null;
      try {
        keptFor = (JSON.parse(raw) as { owner?: unknown } | null)?.owner ?? null;
      } catch {
        keptFor = null;
      }
      if (keptFor !== owner) await storage.removeItem(KNOWN_PROFILE_KEY);
    },
    async clear() {
      await storage.removeItem(KNOWN_PROFILE_KEY);
    },
  };
}
