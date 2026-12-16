// La connexion vue des écrans (build 11, croquis 35 « Hors ligne, un seul message » ; la logique : lib/connectivity.ts).
import { useEffect, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { probeServer } from "./api";
import { connectivity, type ConnectionState } from "./connectivity";

const onlineOnServer = (): ConnectionState => "online";
const notCheckingOnServer = () => false;

/** « online », « offline » (pas de réseau) ou « waking » (le serveur se réveille). */
export function useConnectionState(): ConnectionState {
  return useSyncExternalStore(connectivity.subscribe, connectivity.state, onlineOnServer);
}

/** Une vérification demandée (« Réessayer ») est en cours. */
export function useConnectionChecking(): boolean {
  return useSyncExternalStore(connectivity.subscribe, connectivity.checking, notCheckingOnServer);
}

/** Branche la sonde, une fois, à la racine (components/connection-capsule.tsx) : elle repasse hors ligne, tout de suite
 * au retour dans l'app ; sur le site, le réseau du navigateur (« offline » / « online ») le dit aussi. */
export function useConnectivityWatch(): void {
  useEffect(() => {
    const stop = connectivity.start(probeServer);
    const app = AppState.addEventListener("change", (next) => {
      if (next === "active") connectivity.retryNow();
    });
    let stopWeb = () => {};
    if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.addEventListener === "function") {
      const offline = () => connectivity.browserOffline();
      const online = () => connectivity.retryNow();
      window.addEventListener("offline", offline);
      window.addEventListener("online", online);
      if (typeof navigator !== "undefined" && navigator.onLine === false) connectivity.browserOffline();
      stopWeb = () => {
        window.removeEventListener("offline", offline);
        window.removeEventListener("online", online);
      };
    }
    return () => {
      stop();
      app.remove();
      stopWeb();
    };
  }, []);
}
