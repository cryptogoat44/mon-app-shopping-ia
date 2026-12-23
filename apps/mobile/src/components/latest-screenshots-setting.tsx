import { useCallback, useState } from "react";
import { Linking, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { latestScreenshotsSettings, loadLatestScreenshots, saveScreenshotsChoice } from "@/lib/latest-screenshots";
import type { ScreenshotsChoice } from "@/lib/latest-screenshots-state";
import type { GalleryAccess } from "@/lib/latest-video-state";
import { SettingsError, SettingsHelp, SettingsRow } from "@/components/settings-rows";

// Croquis 32 (validé par le fondateur le 16 décembre 2026) : Réglages → Vos données (app iPhone), « Afficher mes
// dernières captures », juste sous « Proposer ma dernière vidéo » et sur son modèle (components/latest-video-setting.tsx,
// mêmes lignes de la carte « Vos données ») : l'interrupteur, ce qu'il fait, l'accès réellement accordé par iOS, et le
// chemin vers les Réglages de l'iPhone. Activer fait demander l'accès par iOS (une fois) ; désactiver ne retire pas
// l'accès accordé à iOS — on dit où le faire. Version 6 : une ligne du bloc « galerie », comme la dernière vidéo. C'est aussi la seule façon de revenir sur « Afficher » ou « Plus tard ».

type Settings = { choice: ScreenshotsChoice | null; access: GalleryAccess };

/** Ce que fait l'option en ce moment, et l'accès réellement accordé par iOS. */
function describe({ choice, access }: Settings): { body: string; accessLeft: boolean } {
  if (choice?.kind === "yes") return { body: access === "full" ? t.settings.screenshotsOn : t.settings.screenshotsOnNoAccess, accessLeft: false };
  return { body: t.settings.screenshotsOff, accessLeft: access === "full" || access === "limited" };
}

export function LatestScreenshotsSetting() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"read" | "save" | "open" | null>(null);

  const reload = useCallback(async () => {
    if (Platform.OS !== "ios" || !userId) return;
    try {
      setSettings(await latestScreenshotsSettings(userId));
    } catch {
      setError("read");
    }
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  async function toggle(enabled: boolean) {
    if (!userId) return;
    setSaving(true);
    setError(null);
    try {
      await saveScreenshotsChoice(userId, enabled ? { kind: "yes" } : { kind: "no" });
      // Après « oui », iOS demande l'accès s'il ne l'a jamais fait.
      if (enabled) await loadLatestScreenshots(userId);
      setSettings(await latestScreenshotsSettings(userId));
    } catch {
      setError("save");
    } finally {
      setSaving(false);
    }
  }

  if (Platform.OS !== "ios") return null;
  const on = settings?.choice?.kind === "yes";
  const described = settings ? describe(settings) : null;
  const showOpenSettings = settings !== null && (described?.accessLeft || (on && settings.access !== "full"));
  // Allumé sans l'accès complet : pourquoi il ne marche pas, au-dessus de « Ouvrir les Réglages de l'iPhone ». Éteint alors
  // que l'accès reste : le geste seul, avec sa phrase si l'autre réglage de la galerie est éteint aussi.
  const noAccess = showOpenSettings && !described?.accessLeft ? described?.body : undefined;
  return (
    <>
      <SettingsRow
        title={t.settings.screenshotsTitle}
        detail={[t.settings.screenshotsOn, t.settings.screenshotsOff, ...(noAccess ? [noAccess] : []), ...(described?.accessLeft ? [t.settings.latestVideoAccessLeft] : [])]}
        switchLabel={t.settings.screenshotsSwitchLabel}
        switchValue={on}
        onSwitchChange={(enabled) => void toggle(enabled)}
        switchDisabled={!settings || saving}
        footnote={!settings && error === "read" ? t.settings.latestVideoUnavailable : undefined}
      />
      {error === "save" ? <SettingsError>{t.settings.latestVideoFailed}</SettingsError> : null}
      {error === "open" ? <SettingsError>{t.settings.latestVideoOpenFailed}</SettingsError> : null}
      {showOpenSettings ? (
        <SettingsHelp
          id="acces-photos"
          text={noAccess}
          shared={noAccess ? t.settings.galleryNoAccess : t.settings.latestVideoAccessLeft}
          label={t.settings.latestVideoOpenSettings}
          onPress={() => void Linking.openSettings().catch(() => setError("open"))}
        />
      ) : null}
    </>
  );
}
