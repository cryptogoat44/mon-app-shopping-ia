import { useCallback, useState } from "react";
import { Linking, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { t } from "@/i18n";
import { fetchWishAlertsStatus, updateWishAlertsSettings } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { loadPushDecision, pushPermission, pushSupported, savePushDecision, syncPushDevice } from "@/lib/push";
import { alertsPushOn, alertsPushPossible, alertsPushStep, type PushDecisions, type PushPermission } from "@/lib/push-state";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { isAlertsUnavailable, pushNote, pushNoteText } from "@/lib/wish-alerts";
import { PushOfferSheet } from "@/components/push-offer-sheet";
import { SettingsError, SettingsHelp, SettingsRow } from "@/components/settings-rows";

type Device = { supported: boolean; decisions: PushDecisions; permission: PushPermission };

// Réglages, bloc « Notifications », sous celles des messages (lot 2) : « Alertes prix et
// stock », coupé par défaut. Caché tant que le serveur n'a pas les alertes
// (migration 0036). Allumer : sur l'iPhone, l'explication des notifications
// d'abord si la personne n'a encore rien répondu ; l'interrupteur s'allume
// quelle que soit la réponse. Couper : plus aucune alerte, les cloches
// restent ; l'appareil n'est oublié que si les messages ne le gardent pas.
// Le site : l'interrupteur se règle, les notifications n'arrivent que sur
// l'app iPhone. Notifications pas encore allumées sur le serveur : on le dit.
// Version 6 : une ligne du bloc ; ses textes complets sont dans « En savoir plus » du bloc ; iOS refuse les
// notifications : l'aide commune en bas du bloc ; coupées pour les alertes seulement : dit sous la ligne, avec son geste.
export function WishAlertsSetting() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const status = useWishAlertsStatus();
  const [device, setDevice] = useState<Device | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"save" | "open" | null>(null);
  // Explication des notifications ouverte : avant d'allumer l'interrupteur,
  // ou pour les recevoir sur cet iPhone (interrupteur déjà allumé).
  const [explaining, setExplaining] = useState<"enable" | "device" | null>(null);

  const reloadDevice = useCallback(async () => {
    if (Platform.OS !== "ios" || !userId) return;
    try {
      const [supported, messages, alerts, permission] = await Promise.all([pushSupported(), loadPushDecision(userId, "messages"), loadPushDecision(userId, "alerts"), pushPermission()]);
      setDevice({ supported, decisions: { messages, alerts }, permission });
    } catch {
      setDevice(null);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      fetchWishAlertsStatus().catch(() => {});
      void reloadDevice();
    }, [reloadDevice])
  );

  async function apply(enabled: boolean) {
    setSaving(true);
    setError(null);
    try {
      await updateWishAlertsSettings(enabled);
      // Coupé : l'appareil est oublié si les messages ne le gardent pas ; allumé : enregistré si la personne a dit oui.
      if (userId) await syncPushDevice(userId).catch(() => {});
    } catch (e) {
      if (!isAlertsUnavailable(e)) setError("save");
    } finally {
      setSaving(false);
      void reloadDevice();
    }
  }

  async function toggle(on: boolean) {
    if (!userId || saving) return;
    setError(null);
    if (on && device) {
      const next = alertsPushStep({ platform: Platform.OS, status, supported: device.supported }, device.decisions, device.permission);
      if (next === "offer") {
        setExplaining("enable");
        return;
      }
      if (next === "adopt") await savePushDecision(userId, "on", "alerts").catch(() => {});
    }
    await apply(on);
  }

  if (!status.available) return null;
  const note = pushNoteText(pushNote(status, Platform.OS));
  // Sur cet iPhone, interrupteur allumé : les notifications des alertes arrivent-elles ?
  const devicePossible = device !== null && status.enabled && alertsPushPossible({ platform: Platform.OS, status, supported: device.supported });
  const deviceDenied = devicePossible && device.permission === "denied";
  const deviceOff = devicePossible && !deviceDenied && !alertsPushOn(device.decisions, device.permission);
  return (
    <>
      <SettingsRow
        title={t.wishAlerts.settingTitle}
        detail={[t.wishAlerts.settingOn, t.wishAlerts.settingOff, ...(note ? [note] : [])]}
        switchLabel={t.wishAlerts.settingSwitchLabel}
        switchValue={status.enabled}
        onSwitchChange={(on) => void toggle(on)}
        switchDisabled={saving}
        // Version 8 : ce que fait l'interrupteur, et où se règle une alerte, se lisent sans rien ouvrir.
        footnote={deviceOff ? t.wishAlerts.devicePushOff : status.enabled ? t.wishAlerts.settingOnShort : t.wishAlerts.settingOff}
        action={deviceOff ? { label: t.wishAlerts.devicePushTurnOn, onPress: () => setExplaining("device") } : undefined}
        testID="interrupteur-alertes-prix"
      />
      {error === "save" ? <SettingsError>{t.wishAlerts.settingFailed}</SettingsError> : null}
      {error === "open" ? <SettingsError>{t.push.openSettingsFailed}</SettingsError> : null}
      {deviceDenied ? (
        <SettingsHelp id="notifications" text={t.push.deniedHint} label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(() => setError("open"))} />
      ) : null}
      <PushOfferSheet
        kind="alerts"
        visible={explaining !== null}
        onClose={() => {
          const reason = explaining;
          setExplaining(null);
          // « Activer » ou « Plus tard » : l'interrupteur s'allume dans les deux cas.
          if (reason === "enable") void apply(true);
          else void reloadDevice();
        }}
      />
    </>
  );
}

// Réglages, sous « Alertes prix et stock » (nouvelle version, 0041) : « Aider les autres membres », un réglage à part, allumé par
// défaut — coupé, vos recherches et vos signalements « Plus disponible » ne servent qu'à vos propres envies (vos alertes
// marchent toujours). Caché avec les alertes. Version 6 : une ligne, et sa phrase dessous ; ses deux textes sont dans « En savoir plus ».
export function HelpOthersSetting() {
  const status = useWishAlertsStatus();
  const [savingHelp, setSavingHelp] = useState(false);
  const [failed, setFailed] = useState(false);

  async function toggleHelp(on: boolean) {
    if (savingHelp) return;
    setSavingHelp(true);
    setFailed(false);
    try {
      await updateWishAlertsSettings({ helpOthers: on });
    } catch (e) {
      if (!isAlertsUnavailable(e)) setFailed(true);
    } finally {
      setSavingHelp(false);
    }
  }

  if (!status.available) return null;
  return (
    <>
      <SettingsRow
        title={t.wishAlerts.helpOthersTitle}
        detail={[t.wishAlerts.helpOthersOn, t.wishAlerts.helpOthersOff]}
        // Allumé par défaut : ce qu'il fait se lit sans rien ouvrir (comme named-piece-setting.tsx).
        footnote={status.helpOthers ? t.wishAlerts.helpOthersOn : t.wishAlerts.helpOthersOff}
        switchLabel={t.wishAlerts.helpOthersSwitchLabel}
        switchValue={status.helpOthers}
        onSwitchChange={(on) => void toggleHelp(on)}
        switchDisabled={savingHelp}
        testID="interrupteur-aider-membres"
      />
      {failed ? <SettingsError>{t.wishAlerts.settingFailed}</SettingsError> : null}
    </>
  );
}
