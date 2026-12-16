// Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : une recherche confiée à
// l'arrière-plan aboutit pendant que l'app n'est plus à l'écran → une notification locale, faite par l'iPhone lui-même
// (rien ne passe par nos serveurs ni par Expo). Seulement si iOS permet DÉJÀ les notifications à Spotto : jamais de
// demande d'autorisation ici (seul « Activer » la demande, lib/push.ts). Toucher la notification ouvre le résultat.
// Le module natif expo-notifications (déjà dans l'app) n'est chargé qu'à la demande, et seulement s'il est dans ce
// build ; sans lui, rien (aucune erreur). Version site : search-ready-notification.web.ts (aucune notification).
// Ce que la notification emporte : le seul numéro de la recherche, sous une clé à elle — jamais lue comme une
// notification des messages, de l'activité ou des alertes (lib/push-state.ts, notificationTarget l'ignore).
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { permissionFrom } from "./push-state";

type NotificationsModule = typeof import("expo-notifications");

/** La clé des données de la notification : le numéro de la recherche à ouvrir. */
export const SEARCH_READY_DATA_KEY = "readySearchId";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let loading: Promise<NotificationsModule | null> | null = null;

function loadNotifications(): Promise<NotificationsModule | null> {
  if (Platform.OS !== "ios") return Promise.resolve(null);
  loading ??= (async () => {
    // Build sans le module natif : pas de notification, sans erreur.
    if (!requireOptionalNativeModule("ExpoNotificationScheduler")) return null;
    try {
      return await import("expo-notifications");
    } catch {
      return null;
    }
  })();
  return loading;
}

/** Le numéro de recherche d'une notification touchée, ou null (une autre notification). */
export function searchIdFromNotification(data: unknown): string | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const value = (data as Record<string, unknown>)[SEARCH_READY_DATA_KEY];
  return typeof value === "string" && UUID.test(value) ? value : null;
}

/** La notification locale, tout de suite, si iOS la permet déjà. Ne lève jamais d'erreur. */
export async function notifySearchReady(content: { title: string; body: string | null; searchId: string | null }): Promise<void> {
  try {
    const notifications = await loadNotifications();
    if (!notifications) return;
    if (permissionFrom(await notifications.getPermissionsAsync()) !== "granted") return;
    await notifications.scheduleNotificationAsync({
      content: { title: content.title, body: content.body, data: content.searchId ? { [SEARCH_READY_DATA_KEY]: content.searchId } : { [SEARCH_READY_DATA_KEY]: null } },
      trigger: null,
    });
  } catch {
    // Rien : la bannière et la mention « Nouveau » attendent le retour dans l'app.
  }
}

/** Une de nos notifications touchée → `open(numéro)`. Renvoie de quoi arrêter d'écouter. */
export async function listenToSearchReady(open: (searchId: string) => void): Promise<() => void> {
  const notifications = await loadNotifications();
  if (!notifications) return () => {};
  const subscription = notifications.addNotificationResponseReceivedListener((response) => {
    if (response.actionIdentifier !== notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const searchId = searchIdFromNotification(response.notification.request.content.data);
    if (searchId) open(searchId);
  });
  return () => subscription.remove();
}
