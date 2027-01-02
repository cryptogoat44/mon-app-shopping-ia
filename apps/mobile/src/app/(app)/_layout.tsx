import { View } from "react-native";
import { Stack, useSegments } from "expo-router";
import { AppNotices } from "@/components/app-notices";
import { SearchReadyBanner } from "@/components/search-ready-banner";
import { EDGE_BACK_GESTURE, NO_BACK_GESTURE } from "@/lib/back-gesture";
import { routeBackGesture } from "@/lib/use-back-gesture";
import { SHARED_LINK_ENTRY } from "@/lib/use-link-entry";
import { useSharedItemArrival } from "@/lib/use-shared-item";
import { usePushNotifications } from "@/lib/use-push-notifications";
import { useStatusesLoaded } from "@/lib/use-statuses-loaded";
import { useStorePurchases } from "@/lib/use-store-purchases";
import { WAITING_ENTRY } from "@/lib/waiting-timeline";
import { PHOTO_ENTRY } from "@/lib/photo-flight";
import { PhotoFlight } from "@/components/photo-flight";
import { PurchaseArrivals } from "@/components/purchase-arrivals";
import { RewardQuestionHost } from "@/components/reward-question";
import { useMembership } from "@/lib/use-membership";
import { useRewards } from "@/lib/use-rewards";
import { themedStyles } from "@/theme/themed-styles";
// Le fondu court commun (theme/motion.ts) pour le lecteur ouvert par un partage.
import { duration } from "@/theme/motion";

/** Le paramètre `entree` de l'adresse des résultats (« attente » quand ils s'ouvrent depuis l'attente) et du lecteur
 * (« partage » quand il s'ouvre par un partage). */
function resultEntry(params: unknown): unknown {
  return params && typeof params === "object" ? (params as { entree?: unknown }).entree : undefined;
}

export default function AppLayout() {
  // Partage reçu pendant qu'un autre écran est affiché : retour au Spotter, qui
  // l'ouvre, si rien ne se perd (le parcours du Spotter se referme comme
  // « Fermer ») ; pendant une saisie, il attend le retour au Spotter.
  useSharedItemArrival();
  // Lot notifications (app iPhone) : une notification touchée ouvre sa
  // conversation ; jamais de demande d'autorisation ici.
  usePushNotifications();
  // Messagerie, collections, alertes : sont-elles disponibles ? Demandé ici,
  // au-dessus de la barre d'onglets, pour qu'un écran ouvert directement par
  // son adresse ou rechargé (profil d'un membre, collection d'un ami, envie,
  // Réglages…) montre lui aussi « Message », « Collections »…
  useStatusesLoaded();
  // Les achats de l'App Store encore à enregistrer (app fermée trop tôt, achat accepté plus tard).
  useStorePurchases();
  // Les boutiques partenaires : lues en arrière-plan, pour qu'une boutique n'attende jamais le serveur.
  useMembership();
  useRewards();
  // Charte d'homogénéité (R10, 16 décembre 2026) : les bandeaux discrets (politique, statistiques) seulement à la
  // racine d'un onglet, à la place des messages courts au-dessus de la pilule ; jamais sur un écran poussé, où ils
  // couvraient la zone d'écriture d'une conversation ou le bouton du bas. Cachés (pas retirés) : ils reviennent tels
  // quels au retour sur un onglet, sans relire le serveur.
  const segments = useSegments() as string[];
  const onTabRoot = segments[1] === "(tabs)" && segments.length <= 3;
  return (
    <>
      {/* Charte d'homogénéité (R6, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
          partout où « ‹ » revient simplement en arrière, le geste de l'iPhone revient en arrière. Build 12, lot 6
          (point 66, 18 décembre 2026) : chaque écran reçoit le geste de SON classement (lib/back-gesture.ts) :
          n'importe où sur les écrans de lecture à partir d'iOS 26 (le geste natif, comme Instagram), depuis le bord
          gauche là où glisser sur le côté sert déjà (frises, tracés, lecteur, bulles, barre des résultats). Chaque
          écran qui perdrait quelque chose le coupe lui-même (lib/use-back-gesture.ts). */}
      <Stack screenOptions={({ route }) => ({ headerShown: false, ...routeBackGesture(route.name) })}>
        <Stack.Screen name="(tabs)" />
        {/* Build 11, troisième vague (« slider vers la droite pour retourner, avec une transition fluide », essai du
            fondateur du 15 décembre 2026 ; lib/back-gesture.ts) : sur les écrans du parcours de Spotter, l'iPhone revient
            en arrière en glissant DEPUIS LE BORD GAUCHE seulement (iOS 26 l'accepte sinon n'importe où : il prenait le
            tracé de la zone, la frise, la barre du lecteur, lots 4 et « premier essai »). Chaque écran le coupe pendant
            une recherche (lib/use-back-gesture.ts) : la quitter abandonnerait une recherche peut-être payée, sans son
            résultat (lot recherche coupée) ; retour par « Annuler » ou « Fermer ». « ‹ Retour » reste écrit. */}
        {/* L'attente de l'identification : sans geste au départ ; ouvert seulement sur une recherche restée sans issue. */}
        <Stack.Screen name="spot/analysis" options={NO_BACK_GESTURE} />
        {/* Les feuilles (classées « none ») : aucun retour de pile ; leur fermeture vers le bas, ouverte ou tenue par
            l'écran lui-même dès son affichage (SHEET_OPEN / SHEET_LOCKED). */}
        <Stack.Screen name="post-item/new" options={{ presentation: "modal" }} />
        {/* Lot 2 (Vault) : ajout d'une pièce à la main, présenté comme « Nouvelle publication ». */}
        <Stack.Screen name="vault-item/new" options={{ presentation: "modal" }} />
        <Stack.Screen name="spot/video" options={EDGE_BACK_GESTURE} />
        <Stack.Screen name="spot/ciblage" options={EDGE_BACK_GESTURE} />
        {/* Le lancement peut partir tout seul (`auto`) : sans geste au départ, ouvert dès que la question est posée. */}
        <Stack.Screen name="spot/lancer" options={NO_BACK_GESTURE} />
        {/* Build 10 : ouvert par un partage depuis une autre app, il arrive en fondu, sans glisser depuis la droite (et
            repartirait en fondu, sans suivre le doigt : le geste y reste coupé). */}
        <Stack.Screen
          name="spot/lecteur"
          options={({ route }) => (resultEntry(route.params) === SHARED_LINK_ENTRY ? { gestureEnabled: false, animation: "fade", animationDuration: duration.quick } : EDGE_BACK_GESTURE)}
        />
        {/* Build 7 (l'attente) : venue de l'attente, la page de résultats s'ouvre sans animation, par-dessus le
            même squelette, qui s'efface ensuite (calque d'entrée de spot/result.tsx). Depuis une photo de « Récemment
            spottées » qui grandit (26 décembre 2026, lib/photo-flight.ts) : en fondu. Toute autre ouverture : inchangée. */}
        <Stack.Screen
          name="spot/result"
          options={({ route }) => {
            const entry = resultEntry(route.params);
            return entry === WAITING_ENTRY ? { animation: "none" } : entry === PHOTO_ENTRY ? { animation: "fade", animationDuration: duration.standard } : {};
          }}
        />
      </Stack>
      {/* La photo touchée, le temps qu'elle grandisse ; au-dessus des écrans, sous les messages. */}
      <PhotoFlight />
      {/* Messages discrets (information de mise à jour, demande « statistiques ») et réglage de la collecte. */}
      <View pointerEvents="box-none" style={[styles.notices, onTabRoot ? null : styles.hidden]}>
        <AppNotices />
      </View>
      {/* Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : une recherche
          laissée en cours (« Continuer à naviguer ») prévient ici quand elle aboutit, sur n'importe quel écran. */}
      <SearchReadyBanner />
      {/* « Vos achats vous rapportent », devant une boutique partenaire. Une boutique ouverte depuis une feuille ou la cabine
          a sa propre place dedans : l'iPhone n'ouvre une fenêtre que depuis celle du dessus. */}
      <RewardQuestionHost />
      {/* L'achat signalé par la boutique : il arrive tout seul, à l'ouverture et à chaque retour dans l'app. */}
      <PurchaseArrivals />
    </>
  );
}

const styles = themedStyles(() => ({
  notices: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  hidden: { display: "none" },
}));
