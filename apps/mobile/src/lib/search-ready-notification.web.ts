// Site : jamais de notification (croquis 45) — aucun module natif. La bannière et la mention « Nouveau » suffisent.
// Version app iPhone : search-ready-notification.ts.

export const SEARCH_READY_DATA_KEY = "readySearchId";

export function searchIdFromNotification(): string | null {
  return null;
}

export async function notifySearchReady(): Promise<void> {}

export async function listenToSearchReady(): Promise<() => void> {
  return () => {};
}
