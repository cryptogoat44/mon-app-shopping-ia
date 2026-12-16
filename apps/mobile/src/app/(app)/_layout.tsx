import { Stack } from "expo-router";
import { AppNotices } from "@/components/app-notices";
import { EDGE_BACK_GESTURE, NO_BACK_GESTURE } from "@/lib/back-gesture";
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
        {/* Build 11, troisième vague (« slider vers la droite pour retourner, avec une transition fluide », essai du
            fondateur du 15 décembre 2026 ; lib/back-gesture.ts) : sur les écrans du parcours de Spotter, l'iPhone revient
            en arrière en glissant DEPUIS LE BORD GAUCHE seulement (iOS 26 l'accepte sinon n'importe où : il prenait le
            tracé de la zone, la frise, la barre du lecteur, lots 4 et « premier essai »). Chaque écran le coupe pendant
            une recherche (lib/use-back-gesture.ts) : la quitter abandonnerait une recherche peut-être payée, sans son
            résultat (lot recherche coupée) ; retour par « Annuler » ou « Fermer ». « ‹ Retour » reste écrit. */}
        {/* L'attente de l'identification : sans geste au départ ; ouvert seulement sur une recherche restée sans issue. */}
        <Stack.Screen name="spot/analysis" options={NO_BACK_GESTURE} />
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
          options={({ route }) => (resultEntry(route.params) === SHARED_LINK_ENTRY ? { gestureEnabled: false, animation: "fade", animationDuration: 200 } : EDGE_BACK_GESTURE)}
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
