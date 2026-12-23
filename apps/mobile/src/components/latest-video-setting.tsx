import { useCallback, useState } from "react";
import { Linking, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { latestVideoSettings, loadLatestVideo, saveLatestVideoChoice } from "@/lib/latest-video";
import type { GalleryAccess, LatestVideoChoice } from "@/lib/latest-video-state";
import { SettingsError, SettingsHelp, SettingsRow } from "@/components/settings-rows";

type Settings = { choice: LatestVideoChoice | null; access: GalleryAccess };

/** Ce que fait l'option en ce moment, et l'accès réellement accordé par iOS. */
function describe({ choice, access }: Settings): { body: string; accessLeft: boolean } {
  if (choice === "yes") return { body: access === "full" ? t.settings.latestVideoOn : t.settings.latestVideoOnNoAccess, accessLeft: false };
  return { body: t.settings.latestVideoOff, accessLeft: access === "full" || access === "limited" };
}

/** Réglages → Vos données (app iPhone) : « Proposer automatiquement ma
 * dernière vidéo » (lot 4 ter). Activer fait demander l'accès par iOS (une
 * fois) ; désactiver ne retire pas l'accès accordé à iOS — on dit où le faire.
 * Version 6 : une ligne du bloc « galerie » ; ses textes complets sont dans « En savoir plus » ; ce qui empêche l'option
 * de marcher (pas d'accès complet) reste écrit sous la ligne ; l'accès qui ne sert plus est dit une fois pour les deux. */
export function LatestVideoSetting() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"read" | "save" | "open" | null>(null);

  const reload = useCallback(async () => {
    if (Platform.OS !== "ios" || !userId) return;
    try {
      setSettings(await latestVideoSettings(userId));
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
      await saveLatestVideoChoice(userId, enabled ? "yes" : "no");
      // Après un « oui », iOS demande l'accès s'il ne l'a jamais fait.
      if (enabled) await loadLatestVideo(userId);
      setSettings(await latestVideoSettings(userId));
    } catch {
      setError("save");
    } finally {
      setSaving(false);
    }
  }

  if (Platform.OS !== "ios") return null;
  const described = settings ? describe(settings) : null;
  const showOpenSettings = settings !== null && (described?.accessLeft || (settings.choice === "yes" && settings.access !== "full"));
  return (
    <>
      <SettingsRow
        title={t.settings.latestVideoTitle}
        detail={[t.settings.latestVideoOn, t.settings.latestVideoOff, ...(described?.accessLeft ? [t.settings.latestVideoAccessLeft] : [])]}
        switchLabel={t.settings.latestVideoSwitchLabel}
        switchValue={settings?.choice === "yes"}
        onSwitchChange={(enabled) => void toggle(enabled)}
        switchDisabled={!settings || saving}
        footnote={settings ? (showOpenSettings && !described?.accessLeft ? described?.body : undefined) : error === "read" ? t.settings.latestVideoUnavailable : undefined}
      />
      {error === "save" ? <SettingsError>{t.settings.latestVideoFailed}</SettingsError> : null}
      {error === "open" ? <SettingsError>{t.settings.latestVideoOpenFailed}</SettingsError> : null}
      {showOpenSettings ? (
        <SettingsHelp
          id={described?.accessLeft ? "acces-inutile" : "acces-photos"}
          text={described?.accessLeft ? t.settings.latestVideoAccessLeft : undefined}
          from={described?.accessLeft ? 2 : 1}
          label={t.settings.latestVideoOpenSettings}
          onPress={() => void Linking.openSettings().catch(() => setError("open"))}
        />
      ) : null}
    </>
  );
}
