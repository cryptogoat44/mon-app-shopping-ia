// Élément partagé en attente (lot « partager vers Spotto »), vu des écrans :
// pas connecté, on dit qu'il s'ouvrira après la connexion ; connecté, la zone
// de l'app ramène le Spotter au premier plan quand rien ne se perd, et le
// Spotter, affiché et libre, le prend pour l'ouvrir. Les décisions (logique
// pure, testée) et la mise en attente : shared-item.ts.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useNavigation, useNavigationContainerRef, useRouter } from "expo-router";
import { useToast } from "./toast-context";
import { backToSpotterForShare } from "./spot-navigation";
import { isShareReading, onSharedItemArrival, onSharedItemSignedOut, peekSharedItem, sharedMessageDurationMs, subscribeShareReading, subscribeSharedItem, takeSharedItem, type SharedItem } from "./shared-item";

const nothingOnServer = () => null;

export function usePendingSharedItem(): SharedItem | null {
  return useSyncExternalStore(subscribeSharedItem, peekSharedItem, nothingOnServer);
}

const notReading = () => false;

/** Un partage est en cours de lecture (l'app vient d'être ouverte par l'extension). */
export function useShareReading(): boolean {
  return useSyncExternalStore(subscribeShareReading, isShareReading, notReading);
}

/** Message du partage : il arrive au retour d'une autre app, on le laisse
 * affiché le temps de le lire (2,2 s pour une confirmation ordinaire). */
function useSharedMessage(): (message: string) => void {
  const { showToast } = useToast();
  return useCallback((message: string) => showToast(message, { durationMs: sharedMessageDurationMs(message) }), [showToast]);
}

/** Pas connecté : on dit une fois que l'élément s'ouvrira après la connexion ;
 * un élément refusé, lui, est dit tout de suite. */
export function useSharedItemWaitingNotice(waiting: boolean): void {
  const pending = usePendingSharedItem();
  const say = useSharedMessage();
  useEffect(() => {
    if (waiting && pending) onSharedItemSignedOut(say);
  }, [waiting, pending, say]);
}

/** Zone connectée : un partage arrive pendant qu'un autre écran est affiché.
 * Rien à perdre (onglets, pages de simple lecture, parcours du Spotter pour un
 * élément ouvrable) : retour au Spotter, qui l'ouvrira — comme « Fermer » quand
 * des écrans sont empilés, sinon simple changement d'onglet. Saisie en cours,
 * écran hors de la zone, ou partage refusé pendant le parcours : on reste, on
 * dit que l'élément attend le Spotter, qui l'ouvrira à la prochaine visite
 * (shared-item.ts, onSharedItemArrival).
 * Les écrans ouverts sont lus au moment de l'arrivée (état de navigation). */
export function useSharedItemArrival(): void {
  const router = useRouter();
  const navigation = useNavigationContainerRef();
  const say = useSharedMessage();
  useEffect(
    () =>
      subscribeSharedItem(() =>
        onSharedItemArrival(navigation.isReady() ? navigation.getRootState() : null, {
          backToSpotter: () => backToSpotterForShare(router),
          say,
        })
      ),
    [router, navigation, say]
  );
}

/** Spotter affiché et libre (aucun import en cours) : il prend l'élément et l'ouvre, une seule fois. */
export function useSharedItemOpener(open: (item: SharedItem) => void, idle: boolean): void {
  const pending = usePendingSharedItem();
  // Fluidité (30 décembre 2026) : devant ou non, lu au moment utile (un état redessinait tout Spotter à chaque changement d'onglet).
  const navigation = useNavigation();
  useEffect(() => {
    if (!pending || !idle) return;
    const take = () => {
      const item = takeSharedItem();
      if (item) open(item);
    };
    if (navigation.isFocused()) return take();
    return navigation.addListener("focus", take);
  }, [pending, idle, open, navigation]);
}
