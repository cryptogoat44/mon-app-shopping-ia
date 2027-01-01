import type { Profile } from "@monapp/shared-types";
import { isProfileComplete } from "@monapp/shared-types";
import { RECOVERY_PATH } from "./password-recovery";
import { LOOK_PATH } from "./look-page";

/** État du chargement du profil de la personne connectée.
 * - "idle" : pas de session, rien à charger ;
 * - "loading" : premier essai en cours (l'écran de démarrage reste affiché) ;
 * - "retrying" : le premier essai a échoué, de nouveaux essais sont en
 *   cours (typiquement : le serveur se réveille) ;
 * - "failed" : tous les essais ont échoué ;
 * - "ready" : profil chargé. */
export type ProfileStatus = "idle" | "loading" | "retrying" | "failed" | "ready";

export type RootRoute = "splash" | "welcome" | "unavailable" | "complete-profile" | "app";

/** Décide quel groupe d'écrans afficher à la racine de l'app.
 *
 * Point clé (audit Lot Q, ROB-01) : un profil qu'on n'a PAS PU charger
 * (serveur lent ou injoignable) n'est jamais confondu avec un profil
 * INCOMPLET. Seul un profil réellement chargé et sans nom d'utilisateur
 * mène à "Dernière étape" — sinon une utilisatrice déjà inscrite pourrait
 * y écraser son nom d'utilisateur pendant une simple panne. */
export function resolveRootRoute(input: {
  session: unknown | null | undefined;
  profileStatus: ProfileStatus;
  profile: Profile | null;
}): RootRoute {
  const { session, profileStatus, profile } = input;

  if (session === undefined) return "splash";
  if (session === null) return "welcome";

  if (profileStatus === "idle" || profileStatus === "loading") return "splash";
  if (profileStatus === "retrying" || profileStatus === "failed" || profile === null) return "unavailable";

  return isProfileComplete(profile) ? "app" : "complete-profile";
}

/** Juste après la connexion, le temps de charger le profil : l'écran où l'on vient de toucher « Se connecter » reste, avec
 * sa roue, jusqu'à ce que l'app soit prête. Essai du build 17 (31 décembre 2026) : la roue s'arrêtait avant la fin, sur
 * près d'une seconde de page vide. `last` : la dernière destination réellement montrée. Au lancement, il n'y en a pas
 * encore : l'écran de démarrage, comme avant. */
export function shownRoute(route: RootRoute, last: RootRoute): RootRoute {
  return route === "splash" && last === "welcome" ? last : route;
}

/** Pendant l'écran de démarrage (« splash »), la navigation est retirée le
 * temps de charger la police éditoriale, puis de connaître la session et le
 * profil. Exception, une fois la police prête : l'écran du nouveau mot de
 * passe, ouvert par le lien de l'e-mail. La session qu'il ouvre fait
 * recharger le profil ; retirer la navigation à ce moment ramenait à
 * l'accueil de l'app, sans le formulaire (constaté sur iPhone, lot 3bis).
 * Cet écran est hors des groupes protégés : il reste affiché. Même exception
 * pour la page look (lot « page look ») : un visiteur connecté n'attend pas le
 * chargement de son profil (donc le réveil du serveur) pour la voir ; elle
 * est aussi hors des groupes protégés et ne lit rien du compte. */
export function showsNavigator(route: RootRoute, pathname: string, fontsReady: boolean): boolean {
  if (!fontsReady) return false;
  return route !== "splash" || pathname === RECOVERY_PATH || pathname === LOOK_PATH;
}

/** Après ce délai d'attente au démarrage, l'écran dit honnêtement que le
 * serveur se réveille (demande du fondateur, 2026-10-16). */
export const WAKING_NOTICE_AFTER_MS = 3_000;

/** Ce que montre la racine : la navigation ; sinon, pendant le démarrage,
 * un écran d'attente sur le site — jamais une page vide (charte, règle 1 ;
 * défaut repéré le 2026-10-16) — et rien sur iPhone, où l'écran de démarrage
 * du système reste affiché.
 *
 * Build 11 (point 3 des retours du build 10, décision du fondateur du 14
 * décembre 2026) : juste après la connexion, le profil se charge (route
 * « splash », ~0,6 s) alors que l'écran de démarrage du système est déjà
 * retiré, et il ne revient jamais. « Rien » laissait alors voir le fond de la
 * fenêtre d'iOS : noir en thème sombre. Une fois cet écran retiré
 * (`nativeSplashHidden`), l'iPhone montre le fond de l'app (« app-background ») ;
 * la navigation y paraît ensuite en fondu (app/_layout.tsx). */
export function rootContent(
  route: RootRoute,
  pathname: string,
  fontsReady: boolean,
  platform: string,
  nativeSplashHidden = false
): "navigator" | "waiting" | "native-splash" | "app-background" {
  if (showsNavigator(route, pathname, fontsReady)) return "navigator";
  if (platform === "web") return "waiting";
  return nativeSplashHidden ? "app-background" : "native-splash";
}
