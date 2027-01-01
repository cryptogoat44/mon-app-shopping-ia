import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, type Theme } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState, type ReactNode } from "react";
import { Animated, Platform, View } from "react-native";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { ToastProvider } from "@/lib/toast-context";
import { PreferencesProvider } from "@/lib/preferences-context";
import { AnalyticsSession } from "@/components/analytics-session";
import { WebTitle } from "@/components/web-title";
import { NewVersionBanner } from "@/components/new-version-banner";
import { resolveRootRoute, shownRoute, rootContent } from "@/lib/root-route";
import { StartupWaiting } from "@/components/connecting";
import { Opening } from "@/components/opening";
import { openingAllowed } from "@/lib/opening";
import { useShareIntake } from "@/lib/share-intake";
import { useVisualSearchIntake } from "@/lib/visual-search-intake";
import { clearPlayerSnapshots } from "@/lib/player-snapshot-files";
import { useSharedItemWaitingNotice } from "@/lib/use-shared-item";
import { useAppFonts } from "@/theme/fonts";
import { useAppCountry } from "@/lib/use-app-country";
import { useMinimumVersionCheck, useUpdateRequired } from "@/lib/use-app-update";
import { UpdateRequiredScreen } from "@/components/update-required";
import { useUnderMinimumAge } from "@/lib/use-age-signal";
import { UnderMinimumAgeScreen } from "@/components/under-minimum-age";
import { color, getActiveScheme } from "@/theme/tokens";
import { routeBackGesture } from "@/lib/use-back-gesture";
import { refreshClock } from "@/lib/use-clock";
import { noteScreen } from "@/lib/contact-trail";
import { themedStyles } from "@/theme/themed-styles";
import { duration, easing } from "@/theme/motion";
import { APP_NAME_DISPLAY } from "@/constants/brand";
// Capture l'adresse d'arrivée (jetons du lien « mot de passe oublié ») avant
// que la navigation ne la réécrive.
import "@/lib/initial-url";
import { initErrorTracking } from "@/lib/error-tracking";
import { EmailConfirmationLanding } from "@/components/email-confirmation-landing";
import { ConfirmDialogHost } from "@/components/confirm-dialog";
import { ConnectionCapsule, ConnectivityWatch } from "@/components/connection-capsule";

// Suivi des erreurs (site : lot 2 ; iPhone : lot 3bis) : actif seulement avec une adresse Sentry UE.
initErrorTracking();

SplashScreen.preventAutoHideAsync();
// Analyse « fluidité » du 16 décembre 2026 : l'écran de démarrage du système fond dans le premier écran (fondu court
// commun, theme/motion.ts), comme la navigation après la connexion, au lieu de disparaître d'un coup (iPhone ; un
// fondu reste sous « Réduire les animations », R13 ; rien sur le site).
SplashScreen.setOptions({ fade: true, duration: duration.quick });

/** Un changement de contexte à la racine (entrer dans l'app, en sortir) : le fondu court commun (theme/motion.ts). */
const CONTEXT_CHANGE = { animation: "fade", animationDuration: duration.quick } as const;

// Couleurs de la navigation (fond des transitions entre écrans) selon le
// thème actif — lot 3.
function navigationTheme(): Theme {
  const base = getActiveScheme() === "dark" ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: { ...base.colors, background: color.porcelaine, card: color.porcelaine, text: color.encre, border: color.filet, primary: color.vert },
  };
}

function RootNavigator() {
  const { session, profile, profileStatus } = useAuth();
  const pathname = usePathname();
  // Point 74 des retours du build 12 : à chaque changement d'écran (retour sur l'historique, un autre onglet), l'heure
  // commune est relue (lib/use-clock.ts) : « Aujourd'hui », « Hier » et « il y a 5 min » de l'écran qui revient sont
  // justes tout de suite, même si un minuteur a pris du retard. Rien n'est redessiné si la minute n'a pas changé.
  useEffect(() => {
    refreshClock();
  }, [pathname]);
  // Pour « Nous contacter » : les derniers écrans, en mémoire seulement.
  useEffect(() => {
    noteScreen(pathname);
  }, [pathname]);
  // La police éditoriale (theme/fonts.ts) n'était jamais chargée : tous les
  // titres tombaient dans une police par défaut (audit Lot Q, UX-01). On
  // garde l'écran de démarrage tant qu'elle n'est pas prête — sauf en cas
  // d'échec de chargement, où l'app démarre quand même avec la police de
  // secours plutôt que de rester bloquée.
  const [fontsLoaded, fontError] = useAppFonts();
  const fontsReady = fontsLoaded || fontError !== null;
  const destination = fontsReady ? resolveRootRoute({ session, profileStatus, profile }) : "splash";
  // Après « Se connecter », l'écran et sa roue restent jusqu'à ce que l'app soit prête (lib/root-route.ts).
  const [last, setLast] = useState(destination);
  if (destination !== "splash" && destination !== last) setLast(destination);
  const route = shownRoute(destination, last);
  // Partage reçu sans être connecté : il s'ouvrira après la connexion, on le dit.
  useSharedItemWaitingNotice(route === "welcome");
  // App iPhone sous le build minimal réglé sur le serveur (lot « app iPhone
  // prête ») : « Mettez à jour Spotto » remplace toute l'app, connecté ou non.
  useMinimumVersionCheck();
  // Le pays de l'App Store, transmis au serveur (essayage, statistiques, âge minimum : lot « États-Unis »).
  useAppCountry();
  const updateRequired = useUpdateRequired();
  const showUpdate = updateRequired !== null && fontsReady;

  // Build 11 (point 3 des retours du build 10, décision du fondateur du 14 décembre 2026) : un écran noir d'environ
  // 0,6 s juste après la connexion. La session arrive, le profil se charge (route « splash ») : la navigation était
  // retirée et rien n'était affiché, sur le fond de la fenêtre d'iOS (noir en sombre), car l'écran de démarrage du
  // système, déjà retiré, ne revient jamais. Une fois retiré, l'attente montre le fond de l'app (lib/root-route.ts).
  const [nativeSplashHidden, setNativeSplashHidden] = useState(false);
  if (!nativeSplashHidden && (route !== "splash" || showUpdate)) setNativeSplashHidden(true);

  // Version 9 : l'ouverture (components/opening.tsx), au vrai démarrage seulement. L'écran de démarrage du système
  // (le fond de l'ouverture, nu) s'efface dès qu'elle est posée, sur une page nue de la même couleur : rien ne saute.
  // L'accueil, lui, ouvre lui-même (choix du fondateur, 25 décembre 2026 ; app/bienvenue.tsx) : le « S » y sort de l'eau et y
  // reste. L'écran de démarrage s'efface alors aussitôt, sur une page nue de la même couleur.
  const [opening, setOpening] = useState(openingAllowed);
  if (opening && route === "welcome") setOpening(false);
  useEffect(() => {
    if (showUpdate || (route !== "splash" && !opening)) SplashScreen.hideAsync();
  }, [route, showUpdate, opening]);

  // La tranche d'âge d'Apple, là où la loi l'exige (lib/age-signal.ts) ; jamais une attente : l'app s'ouvre pendant ce temps.
  const underAge = useUnderMinimumAge(route !== "splash" && !opening && !showUpdate);

  // Site : un écran d'attente pendant le démarrage, jamais une page vide ;
  // iPhone : l'écran de démarrage du système reste affiché, puis le fond de l'app.
  const content = rootContent(route, pathname, fontsReady, Platform.OS, nativeSplashHidden);
  // Après le fond de l'app, la navigation (les onglets) paraît en fondu, posée sur ce fond ; au démarrage, elle est là
  // d'emblée sous l'écran du système, qui s'efface de lui-même.
  // Valeur gardée par useState (et non useRef lu au rendu) : le compilateur React continue d'optimiser ce composant.
  const [navigatorOpacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (content === "app-background") navigatorOpacity.setValue(0);
    else if (content === "navigator") {
      Animated.timing(navigatorOpacity, { toValue: 1, duration: duration.quick, easing: easing.standard, useNativeDriver: Platform.OS !== "web" }).start();
    }
  }, [content]);

  if (showUpdate) return <UpdateRequiredScreen storeUrl={updateRequired.storeUrl} />;
  if (underAge) return <UnderMinimumAgeScreen />;
  if (content === "native-splash") return null;
  if (content === "waiting") return <StartupWaiting />;
  if (content === "app-background") return <View style={styles.appBackground} />;

  return (
    <ThemeProvider value={navigationTheme()}>
      <OnAppBackground opacity={navigatorOpacity} water={route === "welcome"}>
        {/* Charte d'homogénéité (R6), puis build 12, lot 6 (point 66) : le geste de retour de chaque écran selon son
            classement (lib/back-gesture.ts), comme dans l'app (app/(app)/_layout.tsx) : n'importe où sur les
            documents et l'aide à partir d'iOS 26 ; depuis le bord gauche sur la connexion, l'inscription, le mot de
            passe (des saisies sans garde). */}
        <Stack screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}>
          {/* Analyse « mouvement » du 16 décembre 2026 : entrer dans l'app ou en sortir (déconnexion, profil complété,
              serveur revenu) change de contexte sans qu'on ait touché un lien : un fondu court, comme après la
              connexion, jamais un glissement de côté. Les écrans poussés depuis l'accueil (connexion, inscription)
              glissent comme partout. */}
          <Stack.Protected guard={route === "app"}>
            <Stack.Screen name="(app)" options={CONTEXT_CHANGE} />
          </Stack.Protected>

          <Stack.Protected guard={route === "complete-profile"}>
            <Stack.Screen name="complete-profile" options={CONTEXT_CHANGE} />
          </Stack.Protected>

          <Stack.Protected guard={route === "unavailable"}>
            <Stack.Screen name="connexion" options={CONTEXT_CHANGE} />
          </Stack.Protected>

          <Stack.Protected guard={route === "welcome"}>
            <Stack.Screen name="bienvenue" options={{ ...CONTEXT_CHANGE, contentStyle: styles.water }} />
            <Stack.Screen name="sign-in" />
            <Stack.Screen name="sign-up" />
            <Stack.Screen name="mot-de-passe-oublie" />
          </Stack.Protected>

          {/* Ouvert depuis l'e-mail de réinitialisation, avec ou sans session. */}
          <Stack.Screen name="nouveau-mot-de-passe" />

          {/* Documents juridiques : lisibles par tous, connecté ou non (bloc 5). */}
          <Stack.Screen name="conditions" />
          <Stack.Screen name="confidentialite" />
          {/* Aide et contact (chantier 3) : lisible par tous, adresse d'assistance de l'App Store. */}
          <Stack.Screen name="aide" />
          {/* La page look (lot « page look ») : lisible par tous, sans compte, en lecture seule. */}
          <Stack.Screen name="look" />
        </Stack>
        {/* Site : « Nouvelle version disponible » (lot 4 ter), le bandeau commun des annonces, posé par-dessus la
            navigation (charte d'homogénéité, R10). */}
        <NewVersionBanner />
        {/* Build 11 (croquis 35, validé le 16 décembre 2026) : LA capsule « Pas de connexion · Réessayer » /
            « Spotto se réveille… », une seule pour toute l'app, au même endroit sur chaque écran. */}
        <ConnectionCapsule />
        {opening ? <Opening onShown={() => void SplashScreen.hideAsync()} onEnd={() => setOpening(false)} /> : null}
      </OnAppBackground>
    </ThemeProvider>
  );
}

/** La navigation, posée sur le fond de l'app (build 11, point 3) : pendant son fondu d'apparition, c'est ce fond qui
 * transparaît, jamais celui de la fenêtre d'iOS (noir en sombre). `water` : sous l'accueil, sa couleur à lui. */
function OnAppBackground({ opacity, water, children }: { opacity: Animated.Value; water: boolean; children: ReactNode }) {
  return (
    <View style={[styles.appBackground, water ? styles.water : null]}>
      <Animated.View style={[styles.fill, { opacity }]}>{children}</Animated.View>
    </View>
  );
}

/** Feuille de partage d'iOS (lot « partager vers Spotto ») : reçue ici, connecté
 * ou non. Composant à part : ses changements ne redessinent pas toute l'app. */
function ShareIntake() {
  useShareIntake();
  // Recherche d'image d'iOS (mission « liens vidéo ») : la capture attend le Spotter comme une image partagée.
  useVisualSearchIntake();
  // Instantanés du lecteur laissés par une app fermée en plein parcours : effacés au lancement.
  useEffect(clearPlayerSnapshots, []);
  return null;
}

export default function RootLayout() {
  return (
    <AuthProvider>
      {/* Build 11 (croquis 35) : la connexion suivie dès le lancement (lib/connectivity.ts). */}
      <ConnectivityWatch />
      <ShareIntake />
      <WebTitle title={APP_NAME_DISPLAY} />
      <AnalyticsSession />
      <PreferencesProvider>
        <ToastProvider>
          {/* Chantier 3 : lien de confirmation d'un e-mail ouvert sur le site (flux PKCE). */}
          <EmailConfirmationLanding />
          <RootNavigator />
          {/* Charte d'homogénéité (R3) : la question avant une action qui détruit, au centre de la page (site seulement ;
              le téléphone a son alerte, lib/confirm.ts). */}
          <ConfirmDialogHost />
        </ToastProvider>
      </PreferencesProvider>
    </AuthProvider>
  );
}

const styles = themedStyles(() => ({
  fill: { flex: 1 },
  // Build 11 (point 3) : le fond de l'app, sous la navigation et pendant le chargement du profil après la connexion.
  appBackground: { flex: 1, backgroundColor: color.porcelaine },
  water: { backgroundColor: color.eau },
}));
