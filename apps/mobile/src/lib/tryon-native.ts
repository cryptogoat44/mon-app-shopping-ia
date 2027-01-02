import { requireOptionalNativeModule } from "expo";
import { Platform, UIManager } from "react-native";
import type { NewCabinMode } from "./tryon-modes";

// L'app installée sait-elle filmer, ou allumer le miroir ? Un ancien build de l'iPhone n'a pas ces modules natifs : le mode
// n'y est pas montré, plutôt qu'un écran qui casse. Demandé seulement quand le serveur propose le mode (offeredModes), et
// sans rien allumer : ni caméra, ni module du direct, donc rien qui touche au son des lecteurs.
// iPhone seulement ; le site n'a pas de cabine (tryon-window.web.tsx).

const RTC_VIEW = "RTCVideoView";
const known = new Map<NewCabinMode, boolean>();

function look(mode: NewCabinMode): boolean {
  if (Platform.OS !== "ios") return false;
  try {
    // La vue du direct : iOS dit si elle existe dans l'app, sans créer le module (WebRTCModule ouvrirait son moteur audio).
    if (mode === "miroir") return UIManager.hasViewManagerConfig(RTC_VIEW);
    return requireOptionalNativeModule("ExpoCamera") !== null;
  } catch {
    return false;
  }
}

export function modePresent(mode: NewCabinMode): boolean {
  const before = known.get(mode);
  if (before !== undefined) return before;
  const found = look(mode);
  known.set(mode, found);
  return found;
}
