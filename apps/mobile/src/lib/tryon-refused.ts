import { Alert, Linking } from "react-native";
import { t } from "../i18n";
import { tryonLiveText } from "../i18n/tryon-live";

// Vidéo et miroir : un accès refusé par le membre (l'appareil photo, ou l'ajout à Photos). iOS ne repose jamais sa question :
// la phrase, et le chemin vers les réglages de l'iPhone. Rien n'est détruit, rien ne se ferme.

export function showAccessRefused(what: "camera" | "photos"): void {
  const { deniedTitle, deniedBody, openSettings } = what === "camera" ? tryonLiveText.camera : tryonLiveText.save;
  Alert.alert(deniedTitle, deniedBody, [
    { text: t.common.cancel, style: "cancel" },
    { text: openSettings, onPress: () => void Linking.openSettings().catch(() => {}) },
  ]);
}
