import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { t } from "@/i18n";
import { entryScriptOf, isNewVersion } from "@/lib/site-version";
import { NoticeBanner } from "@/components/notice-banner";

/** Une vérification au plus par minute. */
const MIN_INTERVAL_MS = 60_000;

/** Site seulement : quand on revient sur l'onglet (il redevient visible, ou
 * la fenêtre reprend la main), la page en ligne est relue sans cache et
 * comparée à celle qui est chargée. Aucune vérification à intervalle
 * régulier : rien ne tourne quand personne ne regarde. */
function useNewVersionAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const script = document.querySelector('script[src*="/_expo/static/js/web/entry-"]');
    const loaded = entryScriptOf(script?.getAttribute("src") ?? "");
    if (!loaded) return;
    let last = 0;
    async function check() {
      if (document.visibilityState !== "visible" || Date.now() - last < MIN_INTERVAL_MS) return;
      last = Date.now();
      try {
        const response = await fetch(`/?version=${last}`, { cache: "no-store" });
        if (response.ok && isNewVersion(loaded, entryScriptOf(await response.text()))) setAvailable(true);
      } catch {
        // Hors ligne : nouvel essai au prochain retour sur l'onglet.
      }
    }
    const onChange = () => void check();
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("focus", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("focus", onChange);
    };
  }, []);
  return available;
}

/** Site : « Nouvelle version disponible. Recharger ».
 * Charte d'homogénéité (R10, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
 * le bandeau commun des annonces (components/notice-banner.tsx), à la même place et avec le même aspect que les
 * autres (avant : une barre à lui en haut du site, qui poussait la page vers le bas), « Recharger » pour seule action.
 * Posé par-dessus la navigation (app/_layout.tsx) : il ne se déclare pas aux messages courts. */
export function NewVersionBanner() {
  const available = useNewVersionAvailable();
  if (!available) return null;
  return <NoticeBanner overNavigation message={t.siteVersion.available} actions={[{ label: t.siteVersion.reload, role: "button", emphasis: true, onPress: () => window.location.reload() }]} />;
}
