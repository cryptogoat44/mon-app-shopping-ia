// La session à l'ouverture de l'app (vitesse, 31 décembre 2026). Avant, l'app attendait getSession() : quand le jeton d'une
// heure est périmé, Supabase le renouvelle AVANT de répondre (1 à 4 s sur un réseau lent), réessaie près de 26 s sans réseau, puis
// rend « pas de session », alors qu'elle est toujours enregistrée : l'accueil « Créer un compte » s'ouvrait, et le profil gardé
// était effacé. Désormais la session enregistrée sur l'appareil ouvre l'app tout de suite, et le jeton se renouvelle derrière
// (lib/auth-context.tsx) ; les appels au serveur attendent le nouveau jeton (authorizedFetch, lib/api.ts). Règles :
// - rien n'est montré sans session enregistrée sur l'appareil ; le profil gardé reste celui de CE compte (lib/known-profile.ts) ;
// - ne pas avoir eu de réponse (réseau coupé, service en panne) n'est jamais une déconnexion ;
// - un refus de Supabase (session fermée, compte supprimé) en est toujours une : il retire lui-même la session de l'appareil et
//   l'annonce (« SIGNED_OUT »).
// Logique pure, testée avec la vraie bibliothèque (tests/session-au-demarrage.test.ts). Imports relatifs.
import { isAuthError, isAuthRefreshDiscardedError, isAuthRetryableFetchError, type AuthChangeEvent, type Session } from "@supabase/supabase-js";

/** Se déconnecter n'attend pas plus longtemps un renouvellement du jeton qui ne répond pas. */
export const SIGN_OUT_RENEWAL_MS = 3_000;

/** Ce qu'on vient d'apprendre de la session. */
export type SessionNews =
  /** La session enregistrée sur l'appareil, lue telle quelle, son jeton peut-être périmé (null : aucune, ou illisible). */
  | { from: "device"; session: Session | null }
  /** La réponse de getSession() au démarrage, et son erreur (rendue ou levée). */
  | { from: "supabase"; session: Session | null; error: unknown }
  /** Une annonce de Supabase (onAuthStateChange). */
  | { from: "event"; event: AuthChangeEvent; session: Session | null };

/** Supabase n'a pas pu répondre (réseau, service en panne, rangement illisible), ou a jeté le jeton reçu parce que la session de
 * l'appareil a changé pendant ce temps (il l'annonce alors lui-même) : rien n'est refusé. */
function unanswered(error: unknown): boolean {
  return Boolean(error) && (!isAuthError(error) || isAuthRetryableFetchError(error) || isAuthRefreshDiscardedError(error));
}

/** La même session, redonnée (même jeton, compte inchangé) : l'objet affiché est gardé, l'app n'est pas redessinée pour rien. À
 * l'ouverture, Supabase la redonne jusqu'à trois fois, maintenant sous les yeux du membre. */
function sameOr(current: Session | null | undefined, next: Session): Session {
  const same =
    current?.access_token === next.access_token &&
    current.refresh_token === next.refresh_token &&
    current.expires_at === next.expires_at &&
    current.user.id === next.user.id &&
    current.user.updated_at === next.user.updated_at;
  return same ? current : next;
}

/** La session de l'app après cette nouvelle (undefined : on ne sait pas encore ; null : personne de connecté). */
export function sessionAfter(current: Session | null | undefined, news: SessionNews): Session | null | undefined {
  if (news.from === "device") {
    // Elle n'ouvre que ce que personne n'a encore décidé : Supabase a toujours le dernier mot.
    return current === undefined && news.session ? news.session : current;
  }
  if (news.from === "event") {
    if (news.event === "SIGNED_OUT") return null;
    if (news.event === "USER_UPDATED" && news.session) return news.session;
    // « INITIAL_SESSION » est vide aussi quand le réseau manque, sans dire pourquoi : getSession() le dit, on l'attend.
    return news.session ? sameOr(current, news.session) : current;
  }
  // Fermée pendant qu'on attendait (« Se déconnecter ») : seule une nouvelle connexion la rouvre.
  if (current === null) return null;
  if (news.session) return sameOr(current, news.session);
  return unanswered(news.error) ? (current ?? null) : null;
}

/** Un changement du compte parti avant la déconnexion (sa langue, lib/preferences-context.tsx) ré-enregistre la session en
 * revenant après elle : la bibliothèque ne s'en garde que pour les renouvellements du jeton. `closed` : la session est finie, et
 * aucune autre n'a été annoncée depuis. Une ouverture s'annonce toujours avant ses changements : « SIGNED_IN » (connexion),
 * « PASSWORD_RECOVERY » (lien « Mot de passe oublié »), « TOKEN_REFRESHED » (setSession, jeton périmé). Vrai : à retirer de nouveau. */
export function revivesClosedSession(closed: boolean, event: AuthChangeEvent): boolean {
  return closed && event === "USER_UPDATED";
}

/** Ce qu'il faut du rangement de l'appareil (AsyncStorage dans l'app). */
export interface SessionStorage {
  getItem(key: string): Promise<string | null>;
}

const isFilled = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** La session que Supabase a enregistrée sous `key`, sans rien lui demander ni rien changer. null : aucune, illisible, ou
 * sans de quoi la renouveler ou savoir à qui elle est (Supabase tranche alors seul, comme avant). */
export async function readStoredSession(storage: SessionStorage, key: string): Promise<Session | null> {
  try {
    const value: unknown = JSON.parse((await storage.getItem(key)) ?? "null");
    if (!value || typeof value !== "object") return null;
    const { access_token, refresh_token, expires_at, user } = value as Partial<Record<keyof Session, unknown>>;
    if (!isFilled(access_token) || !isFilled(refresh_token) || typeof expires_at !== "number") return null;
    if (!user || typeof user !== "object" || !isFilled((user as { id?: unknown }).id)) return null;
    return value as Session;
  } catch {
    return null;
  }
}
