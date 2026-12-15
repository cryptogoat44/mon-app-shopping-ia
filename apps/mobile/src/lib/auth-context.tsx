import type { Session } from "@supabase/supabase-js";
import type { Profile } from "@monapp/shared-types";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { ApiError, fetchMyProfile } from "./api";
import { PROFILE_ATTEMPT_TIMEOUT_MS, PROFILE_RETRY_DELAYS_MS, RetryCancelledError, retryWithDelays, withTimeout } from "./retry";
import type { ProfileStatus } from "./root-route";
import { sessionRejectedBySupabase } from "./session-check";
import { flushPendingForget, forgetPushToken, queueForgetPushToken } from "./push";
import { sessionUserChanged } from "./pending-video-link";
import { pendingVideoLinks } from "./pending-video-link-store";
import { keepOnlyOwner } from "./media-library";
import { recentProfiles } from "./recent-profiles-store";
import { supabase } from "./supabase";

interface AuthContextValue {
  /** undefined tant que le premier appel à getSession() n'a pas répondu. */
  session: Session | null | undefined;
  profile: Profile | null;
  profileStatus: ProfileStatus;
  /** Recharge le profil déjà affiché (après une modification). En cas
   * d'échec, le profil actuel est conservé : un simple rafraîchissement
   * raté ne doit jamais déconnecter l'app de son profil. */
  refreshProfile: () => Promise<void>;
  /** Applique tout de suite au profil affiché un changement que le serveur
   * vient d'accepter (seulement si c'est toujours ce membre), pour que l'app
   * dise vrai même si le rechargement qui suit échoue. */
  patchProfile: (memberId: string, patch: Partial<Profile>) => void;
  /** Relance le chargement complet (bouton "Réessayer" de l'écran de connexion au serveur). */
  retryProfile: () => void;
  signOut: () => Promise<void>;
  /** Après la suppression du compte : la session se ferme ET « Mes vidéos et photos » quitte ce téléphone. */
  signOutAfterDeletion: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Une session refusée par le serveur (jeton expiré ou compte supprimé) ne
// se réparera pas en réessayant — mais on ne déconnecte que si Supabase le
// confirme (lib/session-check.ts).
function isAuthRejected(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>("idle");
  // Chaque chargement reçoit un numéro : un chargement plus ancien (session
  // changée, "Réessayer" appuyé entre-temps) n'a plus le droit d'écrire.
  const loadRunRef = useRef(0);

  // Auto-refresh du jeton uniquement quand l'app est au premier plan,
  // recommandation officielle Supabase pour React Native.
  // Lot « durcissement des alertes » : un appareil resté « à oublier »
  // (déconnexion forcée, ou faite hors réseau) est oublié sur le serveur à
  // l'ouverture et à chaque retour au premier plan (lib/push-forget.ts).
  useEffect(() => {
    flushPendingForget().catch(() => {});
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        supabase.auth.startAutoRefresh();
        flushPendingForget().catch(() => {});
      } else supabase.auth.stopAutoRefresh();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // Session terminée, quelle qu'en soit la raison (fermée sur un autre
      // appareil, mot de passe changé, jeton refusé) : cet appareil ne doit
      // plus recevoir les notifications du compte.
      if (event === "SIGNED_OUT") queueForgetPushToken().catch(() => {});
      setSession(nextSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  // `initialStatus` : "loading" au démarrage ou à la connexion (l'écran de
  // démarrage couvre le premier essai) ; "retrying" quand la personne
  // appuie sur "Réessayer" (l'écran de connexion reste affiché, jamais un
  // écran vide).
  const loadProfile = useCallback(async (initialStatus: "loading" | "retrying" = "loading") => {
    const runId = ++loadRunRef.current;
    const isStale = () => runId !== loadRunRef.current;

    setProfileStatus(initialStatus);
    try {
      // Chaque essai a une durée maximale : un appel sans réponse est relancé, l'écran n'est jamais figé.
      const nextProfile = await retryWithDelays(() => withTimeout(PROFILE_ATTEMPT_TIMEOUT_MS, (signal) => fetchMyProfile(signal)), {
        delaysMs: PROFILE_RETRY_DELAYS_MS,
        shouldRetry: (error) => !isAuthRejected(error),
        onRetry: () => {
          if (!isStale()) setProfileStatus("retrying");
        },
        isCancelled: isStale,
      });
      if (isStale()) return;
      setProfile(nextProfile);
      setProfileStatus("ready");
    } catch (error) {
      if (isStale() || error instanceof RetryCancelledError) return;
      if (isAuthRejected(error)) {
        // Déconnexion seulement si Supabase confirme le refus (session fermée,
        // compte supprimé), et sur cet appareil seulement. Sinon (panne
        // passagère), l'écran « momentanément injoignable » propose de
        // réessayer : jamais de déconnexion au hasard (lot 4 ter, incident du
        // 2026-10-07 : une coupure de 2 ms avait déconnecté l'app, partout).
        const rejected = await sessionRejectedBySupabase();
        if (isStale()) return;
        if (rejected) {
          // Plus de session pour oublier l'appareil normalement : il est
          // noté « à oublier » et oublié par son seul jeton (lib/push.ts).
          await queueForgetPushToken().catch(() => {});
          await supabase.auth.signOut({ scope: "local" });
        } else setProfileStatus("failed");
        return;
      }
      console.error("Impossible de charger le profil", error);
      setProfileStatus("failed");
    }
  }, []);

  // Dépend de l'identifiant de l'utilisateur, pas de l'objet session : le
  // renouvellement automatique du jeton (toutes les heures) remplace
  // l'objet sans changer d'utilisateur, et ne doit pas recharger le profil.
  const userId = session?.user.id;
  const sessionResolved = session !== undefined;
  // Compte de la session changé (déconnexion d'ailleurs, autre compte) : le
  // lien de vidéo en attente de la personne d'avant est oublié.
  const previousUserRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!sessionResolved) return;
    const current = userId ?? null;
    if (sessionUserChanged(previousUserRef.current, current)) void pendingVideoLinks.clear();
    // Build 7, lot « garder » : « Mes vidéos » n'appartient qu'au compte connecté — les dossiers de tout
    // autre compte sont effacés du téléphone. Build 11 (décision B du fondateur du 15 décembre 2026, « Oui garder
    // (B) ») : personne de connecté (déconnexion, session fermée ailleurs) ne touche plus à rien ; les dossiers restent,
    // invisibles, jusqu'au retour du même compte, et un AUTRE compte qui se connecte les efface.
    if (current) void keepOnlyOwner(current).catch(() => {});
    // Build 11 : les profils « Récents » de la recherche n'appartiennent qu'au compte connecté (effacés si personne).
    void recentProfiles.keepOnly(current).catch(() => {});
    previousUserRef.current = current;
  }, [userId, sessionResolved]);

  // À chaque connexion : un oubli resté en attente part d'abord (avant tout
  // nouvel enregistrement de l'appareil, que lib/push.ts fait passer après lui).
  useEffect(() => {
    if (userId) flushPendingForget().catch(() => {});
  }, [userId]);

  useEffect(() => {
    if (!sessionResolved) return;

    if (!userId) {
      loadRunRef.current++;
      setProfile(null);
      setProfileStatus("idle");
      return;
    }

    loadProfile();
  }, [userId, sessionResolved, loadProfile]);

  const refreshProfile = useCallback(async () => {
    try {
      const nextProfile = await fetchMyProfile();
      setProfile(nextProfile);
      setProfileStatus("ready");
    } catch (error) {
      console.error("Impossible de rafraîchir le profil", error);
    }
  }, []);

  const patchProfile = useCallback((memberId: string, patch: Partial<Profile>) => {
    setProfile((current) => (current && current.id === memberId ? { ...current, ...patch } : current));
  }, []);

  const retryProfile = useCallback(() => {
    loadProfile("retrying");
  }, [loadProfile]);

  // Build 11 (décision B du fondateur du 15 décembre 2026) : se déconnecter GARDE « Mes vidéos et photos » sur ce
  // téléphone ; seule la suppression du compte les efface (erasePhone).
  const closeSession = useCallback(async (erasePhone: boolean) => {
    // Lot notifications : cet appareil ne reçoit plus rien pour ce compte
    // (4 s au plus ; un échec n'empêche jamais la déconnexion : l'appareil
    // reste alors « à oublier », et l'est à la prochaine ouverture).
    await forgetPushToken().catch(() => {});
    // Revue de sécurité : le lien de vidéo en attente ne passe jamais au compte suivant.
    await pendingVideoLinks.clear();
    // Suppression du compte : les vidéos et photos gardées quittent ce téléphone avant la fermeture de la session.
    if (erasePhone) await keepOnlyOwner(null).catch(() => {});
    // Build 11 (décision du fondateur du 14 décembre 2026) : les profils « Récents » de la recherche quittent le téléphone.
    await recentProfiles.clear().catch(() => {});
    // Lot « durcissement des alertes » : CET appareil seulement (« local »).
    // Avant, la portée par défaut de la bibliothèque (« global ») fermait
    // aussi les sessions des autres appareils, qui restaient enregistrés.
    await supabase.auth.signOut({ scope: "local" });
  }, []);
  const signOut = useCallback(() => closeSession(false), [closeSession]);
  const signOutAfterDeletion = useCallback(() => closeSession(true), [closeSession]);

  return (
    <AuthContext.Provider value={{ session, profile, profileStatus, refreshProfile, patchProfile, retryProfile, signOut, signOutAfterDeletion }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé à l'intérieur de <AuthProvider>.");
  return ctx;
}
