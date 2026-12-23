import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateDiscoverable } from "@/lib/api";
import { discoverableSettingShown } from "@/lib/for-you";
import { SettingsError, SettingsRow } from "@/components/settings-rows";

// Réglages, bloc « Confidentialité du compte » (lot « découverte », migration
// 0050) : « Proposer mon compte aux autres membres », allumé par défaut.
// Éteint, ni « Pour vous » ni les suggestions ne montrent le compte ou ses
// publications aux membres qui ne le suivent pas. Caché tant que le serveur
// n'a pas le réglage (le profil n'en dit alors rien). L'interrupteur bouge
// tout de suite ; si l'enregistrement échoue, il revient et un message le dit.
// Version 6 : une ligne du bloc ; son texte complet est dans « En savoir plus » du bloc.
export function DiscoverableSetting() {
  const { profile, refreshProfile } = useAuth();
  const stored = profile?.discoverable;
  const [value, setValue] = useState(stored !== false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (stored !== undefined) setValue(stored);
  }, [stored]);

  async function toggle(next: boolean) {
    if (saving) return;
    const previous = value;
    setValue(next);
    setSaving(true);
    setError(false);
    try {
      await updateDiscoverable(next);
      await refreshProfile();
    } catch {
      setValue(previous);
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!discoverableSettingShown(profile)) return null;
  return (
    <>
      <SettingsRow
        title={t.forYou.settingTitle}
        detail={t.forYou.settingHelp}
        switchValue={value}
        onSwitchChange={(next) => void toggle(next)}
        switchDisabled={saving}
        testID="interrupteur-proposer-compte"
      />
      {error ? <SettingsError>{t.forYou.settingError}</SettingsError> : null}
    </>
  );
}
