import type { Session } from "@supabase/supabase-js";
import type { Profile } from "@monapp/shared-types";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { ApiError, fetchMyProfile } from "./api";
import { PROFILE_ATTEMPT_TIMEOUT_MS, PROFILE_RETRY_DELAYS_MS, RetryCancelledError, retryWithDelays, withTimeout } from "./retry";
import type { ProfileStatus } from "./root-route";
import { confirmSessionRejected, noteSessionEnded, onSessionRejected } from "./session-expiry";
import { flushPendingForget, forgetPushToken, queueForgetPushToken } from "./push";
import { sessionUserChanged } from "./pending-video-link";
import { pendingVideoLinks } from "./pending-video-link-store";
import { keepOnlyOwner } from "./media-library";
import { recentProfiles } from "./recent-profiles-store";
import { knownMembership } from "./known-membership-store";
import { knownProfile } from "./known-profile-store";
import { knownVaultTotal } from "./known-vault-total-store";
import { ensureMembership, recallMembership } from "./membership";
import { keepOwnPhotoOf } from "./tryon-own-photo";
import { keepOpenMirror } from "./tryon-open-mirror-store";
import { waitingVideos } from "./tryon-waiting-store";
import { supabase } from "./supabase";
import { isNetworkError } from "./network-error";

interface AuthContextValue {
  /** undefined tant que le premier appel à getSession() n'a pas répondu. */
  session: Session | null | undefined;
  profile: Profile | null;
  profileStatus: ProfileStatus;
  /** Build 11 (erreurs, point 12) : le dernier essai du chargement du profil a échoué faute de réseau (mode avion au
   * lancement) : l'écran de connexion dit « Pas de connexion internet », pas « le serveur se réveille ». */
  profileOffline: boolean;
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
  const [profileOffline, setProfileOffline] = useState(false);
  // Chaque chargement reçoit un numéro : un chargement plus ancien (session
  // changée, "Réessayer" appuyé entre-temps) n'a plus le droit d'écrire.
  const loadRunRef = useRef(0);
  // Build 11 (erreurs, lib/session-expiry.ts) : l'e-mail de la session en cours, repris par la connexion si elle finit
  // sans que le membre l'ait choisi ; et ce choix (« Se déconnecter », suppression du compte).
  const emailRef = useRef<string | null>(null);
  const signOutChosenRef = useRef(false);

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
      emailRef.current = data.session?.user.email ?? null;
      setSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // Session terminée, quelle qu'en soit la raison (fermée sur un autre
      // appareil, mot de passe changé, jeton refusé) : cet appareil ne doit
      // plus recevoir les notifications du compte.
      if (event === "SIGNED_OUT") queueForgetPushToken().catch(() => {});
      // Build 11 (erreurs, point 5) : finie sans que le membre l'ait choisi, la connexion le dit, e-mail rempli.
      if (event === "SIGNED_OUT" && !signOutChosenRef.current) noteSessionEnded(emailRef.current);
      if (event === "SIGNED_IN") signOutChosenRef.current = false;
      emailRef.current = nextSession?.user.email ?? (event === "SIGNED_OUT" ? null : emailRef.current);
      setSession(nextSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  // `initialStatus` : "loading" au démarrage ou à la connexion (l'écran de
  // démarrage couvre le premier essai) ; "retrying" quand la personne
  // appuie sur "Réessayer" (l'écran de connexion reste affiché, jamais un
  // écran vide).
  const loadProfile = useCallback(async (initialStatus: "loading" | "retrying" = "loading", owner: string | null = null) => {
    const runId = ++loadRunRef.current;
    const isStale = () => runId !== loadRunRef.current;

    setProfileStatus(initialStatus);
    // « Réessayer » hors ligne : la phrase reste jusqu'à la réponse (pas de « se réveille » entre deux essais).
    if (initialStatus === "loading") setProfileOffline(false);
    // Analyse « fluidité » du 16 décembre 2026 (point « must », lib/known-profile.ts) : à l'ouverture, le dernier profil
    // réellement chargé de CE compte, complet, ouvre l'app tout de suite (avant, l'écran de démarrage restait figé
    // jusqu'à la réponse du serveur, 15 s quand il dort) ; le serveur est relu derrière et remplace ce profil. Rien de
    // gardé (première connexion, autre compte, site) : l'attente d'avant, inchangée.
    // La dernière formule de ce compte avec lui (lib/known-membership.ts) : lue en même temps, elle n'ajoute aucune attente, et
    // le compteur de Spotter a sa place dès le premier écran.
    const [known, formula] = initialStatus === "loading" && owner ? await Promise.all([knownProfile.read(owner), knownMembership.read(owner)]) : [null, null];
    if (isStale()) return;
    if (owner) recallMembership(owner, formula);
    if (known) {
      setProfile(known);
      setProfileStatus("ready");
    }
    try {
      // Chaque essai a une durée maximale : un appel sans réponse est relancé, l'écran n'est jamais figé.
      const nextProfile = await retryWithDelays(() => withTimeout(PROFILE_ATTEMPT_TIMEOUT_MS, (signal) => fetchMyProfile(signal)), {
        delaysMs: PROFILE_RETRY_DELAYS_MS,
        shouldRetry: (error) => !isAuthRejected(error),
        onRetry: (_attempt, error) => {
          // L'app déjà ouverte avec le profil gardé : les essais continuent derrière, sans écran d'attente.
          if (isStale() || known) return;
          setProfileStatus("retrying");
          // Build 11 (erreurs, point 12) : pas de réseau (immédiat en mode avion) : dit tout de suite ; les essais
          // continuent, et l'écran réessaie dès que la connexion revient (app/connexion.tsx).
          setProfileOffline(isNetworkError(error));
        },
        isCancelled: isStale,
      });
      if (isStale()) return;
      setProfile(nextProfile);
      setProfileOffline(false);
      setProfileStatus("ready");
      // Gardé pour la prochaine ouverture (un profil incomplet efface ce qui était gardé).
      void knownProfile.keep(nextProfile).catch(() => {});
    } catch (error) {
      if (isStale() || error instanceof RetryCancelledError) return;
      if (isAuthRejected(error)) {
        // Déconnexion seulement si Supabase confirme le refus (session fermée,
        // compte supprimé), et sur cet appareil seulement. Sinon (panne
        // passagère), l'écran « momentanément injoignable » propose de
        // réessayer : jamais de déconnexion au hasard (lot 4 ter, incident du
        // 2026-10-07 : une coupure de 2 ms avait déconnecté l'app, partout).
        // Build 11 : la même question que pour un 401 en cours de route (lib/session-expiry.ts), posée une fois.
        const rejected = await confirmSessionRejected();
        if (isStale()) return;
        if (rejected) {
          // Build 11 (erreurs) : la connexion dira pourquoi, avec l'e-mail déjà rempli.
          noteSessionEnded(emailRef.current);
          // Plus de session pour oublier l'appareil normalement : il est
          // noté « à oublier » et oublié par son seul jeton (lib/push.ts).
          await queueForgetPushToken().catch(() => {});
          await supabase.auth.signOut({ scope: "local" });
        } else if (!known) setProfileStatus("failed");
        return;
      }
      console.error("Impossible de charger le profil", error);
      // L'app est ouverte avec le profil gardé : elle le reste (chaque écran dit lui-même s'il ne charge pas).
      if (known) return;
      setProfileOffline(isNetworkError(error));
      setProfileStatus("failed");
    }
  }, []);

  // Build 11 (erreurs, point 4) : un 401 de notre serveur en cours de route, confirmé par Supabase
  // (lib/session-expiry.ts) : la session se ferme sur cet appareil, comme au démarrage. Tout l'espace connecté se
  // ferme avec elle (feuilles comprises) ; la connexion s'ouvre avec « Votre session a pris fin » et l'e-mail.
  useEffect(
    () =>
      onSessionRejected(async () => {
        noteSessionEnded(emailRef.current);
        await queueForgetPushToken().catch(() => {});
        await supabase.auth.signOut({ scope: "local" });
      }),
    []
  );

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
    // Le profil gardé pour ouvrir l'app tout de suite (lib/known-profile.ts) : celui du compte connecté seulement.
    void knownProfile.keepOnly(current).catch(() => {});
    // Sa dernière formule aussi ; personne de connecté : une réponse encore en route ne sera ni montrée, ni gardée.
    void knownMembership.keepOnly(current).catch(() => {});
    if (current === null) void ensureMembership(null);
    // Et son dernier nombre d'achats lu (lib/known-vault-total.ts).
    void knownVaultTotal.keepOnly(current).catch(() => {});
    // La photo d'essayage (iPhone, lib/tryon-own-photo.ts) : celle du compte connecté seulement ; effacée si personne.
    keepOwnPhotoOf(current);
    // Les vidéos d'essayage qui se préparent (lib/tryon-waiting.ts, leur numéro seulement) : même règle.
    void waitingVideos.keepOnly(current).catch(() => {});
    // Le miroir resté ouvert (lib/tryon-open-mirror.ts, son numéro seulement) : gardé pour le retour du même compte, sa fin est
    // encore à dire ; un AUTRE compte l'efface.
    if (current) void keepOpenMirror(current).catch(() => {});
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

    loadProfile("loading", userId);
  }, [userId, sessionResolved, loadProfile]);

  const refreshProfile = useCallback(async () => {
    try {
      const nextProfile = await fetchMyProfile();
      // Build 12, lot 7 (fluidité, cause 7 de l'audit du 18 décembre 2026) : relu à chaque ouverture de Profil, le profil
      // garde l'objet affiché quand rien n'a changé ; avant, tous les écrans montés qui lisent `useAuth` (une
      // cinquantaine) se redessinaient pour rien.
      setProfile((current) => sameProfileOr(current, nextProfile));
      setProfileStatus("ready");
      void knownProfile.keep(nextProfile).catch(() => {});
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
    // Le profil gardé pour ouvrir l'app tout de suite (lib/known-profile.ts) quitte aussi le téléphone.
    await knownProfile.clear().catch(() => {});
    await knownMembership.clear().catch(() => {});
    await knownVaultTotal.clear().catch(() => {});
    // La photo d'essayage aussi, à chaque déconnexion comme à la suppression du compte.
    keepOwnPhotoOf(null);
    // Et les vidéos d'essayage en route : leur suivi s'arrête, leurs fichiers s'effacent (lib/tryon-video-jobs.ts).
    await waitingVideos.clear().catch(() => {});
    // Et la note d'un miroir resté ouvert (lib/tryon-open-mirror.ts).
    await keepOpenMirror(null).catch(() => {});
    // Lot « durcissement des alertes » : CET appareil seulement (« local »).
    // Avant, la portée par défaut de la bibliothèque (« global ») fermait
    // aussi les sessions des autres appareils, qui restaient enregistrés.
    // Build 11 (erreurs) : un départ choisi ; la connexion ne dira pas « Votre session a pris fin ».
    signOutChosenRef.current = true;
    const { error } = await supabase.auth.signOut({ scope: "local" });
    // Build 11 (erreurs, point 22) : hors ligne avec un jeton expiré, Supabase ne peut pas relire la session et la
    // garde (« Se déconnecter » semblait ne rien faire) : elle est retirée de CET appareil quand même.
    if (error) await removeLocalSession();
  }, []);
  const signOut = useCallback(() => closeSession(false), [closeSession]);
  const signOutAfterDeletion = useCallback(() => closeSession(true), [closeSession]);

  return (
    <AuthContext.Provider value={{ session, profile, profileStatus, profileOffline, refreshProfile, patchProfile, retryProfile, signOut, signOutAfterDeletion }}>
      {children}
    </AuthContext.Provider>
  );
}

/** Le profil affiché s'il est identique au profil relu (même contenu), sinon le profil relu (lot 7, cause 7). */
function sameProfileOr(current: Profile | null, next: Profile): Profile {
  return current !== null && JSON.stringify(current) === JSON.stringify(next) ? current : next;
}

/** La session retirée de l'appareil sans appeler Supabase (build 11, erreurs, point 22 ; à vérifier sur un iPhone hors
 * ligne avec un jeton expiré). La bibliothèque n'offre pas de « déconnexion locale » qui ne passe pas par la relecture
 * de la session : son retrait interne, qui vide le stockage et annonce « SIGNED_OUT » comme une déconnexion. */
async function removeLocalSession(): Promise<void> {
  const auth = supabase.auth as unknown as { _removeSession?: () => Promise<void> };
  await auth._removeSession?.().catch(() => {});
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé à l'intérieur de <AuthProvider>.");
  return ctx;
}
