import { Stack } from "expo-router";
import { AppNotices } from "@/components/app-notices";
import { SHARED_LINK_ENTRY } from "@/lib/use-link-entry";
import { useSharedItemArrival } from "@/lib/use-shared-item";
import { usePushNotifications } from "@/lib/use-push-notifications";
import { useStatusesLoaded } from "@/lib/use-statuses-loaded";
import { WAITING_ENTRY } from "@/lib/waiting-timeline";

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
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        {/* iPhone : glisser vers la droite (n'importe où sous iOS 26) fait revenir en
            arrière. Pendant l'attente de l'identification, ce geste quittait l'écran et
            abandonnait la requête : une recherche peut-être payée, sans son résultat
            (lot recherche coupée). Retour par « Annuler » ou « Fermer ». */}
        <Stack.Screen name="spot/analysis" options={{ gestureEnabled: false }} />
        <Stack.Screen name="post-item/new" options={{ presentation: "modal" }} />
        {/* Lot 2 (Vault) : ajout d'une pièce à la main, présenté comme « Nouvelle publication ». */}
        <Stack.Screen name="vault-item/new" options={{ presentation: "modal" }} />
        {/* iPhone : glisser vers la droite fait revenir en arrière (iOS 26 : n'importe
            où sur l'écran). Ce geste du système coupait le curseur de la frise et le
            recadrage dès qu'on allait vers la droite (lot 4). Retour par « ‹ ». */}
        <Stack.Screen name="spot/video" options={{ gestureEnabled: false }} />
        <Stack.Screen name="spot/ciblage" options={{ gestureEnabled: false }} />
        {/* Le cadre « Entourez la pièce » vit aussi ici depuis le lot 4 ter : tirer
            le cadre vers la droite risquait de ramener à Spotter, cadre et mots
            perdus (lot « premier essai », à confirmer sur iPhone). Retour par « ‹ »
            ou « Fermer ». */}
        <Stack.Screen name="spot/lancer" options={{ gestureEnabled: false }} />
        {/* Lecteur intégré (app iPhone) : glisser vers la droite (n'importe où sous
            iOS 26) ramènerait à Spotter pendant qu'on fait avancer la vidéo ou
            défiler les photos d'une publication. Retour par « ‹ » ou « Fermer ». */}
        {/* Build 10 : ouvert par un partage depuis une autre app, il arrive en fondu, sans glisser depuis la droite. */}
        <Stack.Screen
          name="spot/lecteur"
          options={({ route }) => (resultEntry(route.params) === SHARED_LINK_ENTRY ? { gestureEnabled: false, animation: "fade", animationDuration: 200 } : { gestureEnabled: false })}
        />
        {/* Build 7 (l'attente) : venue de l'attente, la page de résultats s'ouvre sans animation, par-dessus le
            même squelette, qui s'efface ensuite (calque d'entrée de spot/result.tsx). Toute autre ouverture : inchangée. */}
        <Stack.Screen name="spot/result" options={({ route }) => (resultEntry(route.params) === WAITING_ENTRY ? { animation: "none" } : {})} />
      </Stack>
      {/* Messages discrets (information de mise à jour, demande « statistiques ») et réglage de la collecte. */}
      <AppNotices />
    </>
  );
}
