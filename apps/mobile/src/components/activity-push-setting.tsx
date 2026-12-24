import { useCallback, useState } from "react";
import { Linking, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { ACTIVITY_PUSH_KINDS, type ActivityPushKind } from "@monapp/shared-types";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { disablePush, enablePush, loadActivityDecisions, pushPermission, pushSupported } from "@/lib/push";
import { activityPushPossible, pushSwitchValue, switchRolledBack, type ActivityDecisions, type PushPermission } from "@/lib/push-state";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useToast } from "@/lib/toast-context";
import { SettingsDetail, SettingsHelp, SettingsRow } from "@/components/settings-rows";

type Device = { supported: boolean; decisions: ActivityDecisions; permission: PushPermission };

// Réglages, bloc « Notifications », sous « Notifications de messages » (lot « découverte »,
// migration 0051) : « Notifications d'activité », quatre interrupteurs
// (« j'aime », commentaires et réponses, abonnés et demandes, mentions et
// identifications), tous éteints au départ, pour CET iPhone. Caché sur le
// site, tant que le serveur ne les propose pas (`activityPush`), et si ce
// build n'a pas le module. Allumer une sorte : si iOS n'a encore rien
// demandé, sa fenêtre (seulement à ce geste, jamais au lancement). Couper :
// le serveur ne l'envoie plus ; l'appareil est oublié s'il ne reçoit plus
// rien. Hors réseau, couper reste fait : « off » est gardé sur l'iPhone et le
// serveur l'apprend au retour du réseau (push-forget.ts), sans message. Un
// interrupteur qui revient en arrière (rien n'a pu être enregistré) le dit,
// avec un message. iOS les refuse : on dit où les autoriser.
// Version 6 : quatre lignes du bloc ; leur phrase d'aide est la note du bloc et, entière, dans « En savoir plus ».
export function ActivityPushSetting() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const status = useMessagesStatus();
  const { showToast } = useToast();
  const [device, setDevice] = useState<Device | null>(null);
  // La sorte en cours d'enregistrement, et la valeur montrée pendant ce temps.
  const [pending, setPending] = useState<{ kind: ActivityPushKind; on: boolean } | null>(null);

  const reload = useCallback(async (): Promise<Device | null> => {
    if (Platform.OS !== "ios" || !userId) return null;
    try {
      const [supported, decisions, permission] = await Promise.all([pushSupported(), loadActivityDecisions(userId), pushPermission()]);
      const read: Device = { supported, decisions, permission };
      setDevice(read);
      return read;
    } catch {
      setDevice(null);
      return null;
    }
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  async function toggle(kind: ActivityPushKind, on: boolean) {
    if (!userId || !device || pending) return;
    setPending({ kind, on });
    let failed = false;
    try {
      if (!on) await disablePush(userId, kind);
      else if ((await enablePush(userId, kind)) !== "granted") showToast(t.activityPush.denied);
    } catch {
      failed = true;
    } finally {
      setPending(null);
      // Relu sur l'appareil : la valeur enregistrée, ou l'ancienne si rien n'a pu l'être.
      const saved = await reload();
      // Le message seulement si l'interrupteur revient en arrière (couper hors réseau : « off » reste gardé).
      if (failed && switchRolledBack(on, saved && { decision: saved.decisions[kind], permission: saved.permission })) showToast(t.push.settingFailed);
    }
  }

  if (!activityPushPossible({ platform: Platform.OS, status, supported: device?.supported ?? false })) return null;
  const denied = device?.permission === "denied";
  return (
    <>
      <SettingsDetail title={t.activityPush.title} text={t.activityPush.help} />
      {ACTIVITY_PUSH_KINDS.map((kind) => (
        <SettingsRow
          key={kind}
          title={t.activityPush[kind]}
          switchValue={pending?.kind === kind ? pending.on : device ? pushSwitchValue(device.decisions[kind], device.permission) : false}
          onSwitchChange={(next) => void toggle(kind, next)}
          switchDisabled={!device || pending !== null || denied}
          testID={`interrupteur-activite-${kind}`}
        />
      ))}
      {denied ? (
        <SettingsHelp id="notifications" text={t.activityPush.denied} label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(() => showToast(t.push.openSettingsFailed))} />
      ) : null}
    </>
  );
}
