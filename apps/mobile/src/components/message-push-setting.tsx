import { useCallback, useState } from "react";
import { Linking, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { disablePush, enablePush, loadPushDecision, pushPermission, pushSupported } from "@/lib/push";
import { pushSwitchValue, pushSwitchVisible, type PushDecision, type PushPermission } from "@/lib/push-state";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { PushOfferSheet } from "@/components/push-offer-sheet";
import { SettingsError, SettingsHelp, SettingsRow } from "@/components/settings-rows";

type Settings = { supported: boolean; decision: PushDecision | null; permission: PushPermission };

// Réglages, première ligne du bloc « Notifications » (lot notifications) : « Notifications
// de messages ». Caché sur le site, et tant que le serveur ne les propose pas
// (ou que ce build n'a pas le module). Allumer : si iOS n'a encore rien
// demandé, la feuille d'explication d'abord, puis la fenêtre d'iOS ; si iOS
// les a refusées, on dit où les autoriser. Couper : cet appareil est oublié
// sur le serveur (l'autorisation d'iOS, elle, reste).
// Version 6 : une ligne du bloc ; ce que fait le réglage, allumé et éteint, est dans « En savoir plus » du bloc ; iOS
// les refuse : l'aide et son bouton, une seule fois en bas du bloc (l'activité demande la même).
export function MessagePushSetting() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const status = useMessagesStatus();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [error, setError] = useState<"save" | "open" | null>(null);

  const reload = useCallback(async () => {
    if (Platform.OS !== "ios" || !userId) return;
    try {
      const [supported, decision, permission] = await Promise.all([pushSupported(), loadPushDecision(userId), pushPermission()]);
      setSettings({ supported, decision, permission });
    } catch {
      setSettings(null);
    }
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  async function toggle(on: boolean) {
    if (!userId || !settings) return;
    setError(null);
    // Jamais demandé par iOS : l'explication d'abord (la feuille demande ensuite).
    if (on && settings.permission === "undetermined") {
      setExplaining(true);
      return;
    }
    setSaving(true);
    try {
      if (on) await enablePush(userId);
      else await disablePush(userId);
    } catch {
      setError("save");
    } finally {
      setSaving(false);
      await reload();
    }
  }

  if (!pushSwitchVisible({ platform: Platform.OS, status, supported: settings?.supported ?? false })) return null;
  const value = settings ? pushSwitchValue(settings.decision, settings.permission) : false;
  return (
    <>
      <SettingsRow
        title={t.push.settingTitle}
        detail={[t.push.settingOn, t.push.settingOff]}
        switchLabel={t.push.settingSwitchLabel}
        switchValue={value}
        onSwitchChange={(on) => void toggle(on)}
        switchDisabled={!settings || saving}
      />
      {error === "save" ? <SettingsError>{t.push.settingFailed}</SettingsError> : null}
      {error === "open" ? <SettingsError>{t.push.openSettingsFailed}</SettingsError> : null}
      {settings?.permission === "denied" ? (
        <SettingsHelp id="notifications" text={t.push.deniedHint} label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(() => setError("open"))} />
      ) : null}
      <PushOfferSheet
        visible={explaining}
        onClose={() => {
          setExplaining(false);
          void reload();
        }}
      />
    </>
  );
}
