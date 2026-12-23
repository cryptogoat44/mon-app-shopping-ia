import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updatePrivateAccount } from "@/lib/api";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { SettingsRow } from "@/components/settings-rows";

// Réglages, première ligne du bloc « Confidentialité du compte » (lot « vie sociale »,
// migration 0045) : « Compte privé », coupé par défaut. Caché tant que le
// serveur n'a pas le compte privé (le profil ne dit alors rien du réglage).
// Allumer : immédiat, les abonnés actuels restent. Couper : une confirmation
// d'abord, car les demandes en attente sont effacées. L'interrupteur bouge
// tout de suite ; si l'enregistrement échoue, il revient et un message le dit.
// Charte d'homogénéité (R3, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») : la
// confirmation est l'alerte au centre (lib/confirm.ts : celle d'iOS sur l'iPhone, la boîte au centre de la page sur le
// site) : la question, une ligne sur les demandes en attente, « Annuler » et « Repasser en public ». Pendant la
// question, l'interrupteur reste sur « privé » ; « Annuler » le laisse ainsi. Avant : un cadre et deux boutons sous
// l'interrupteur. Version 6 : une ligne du bloc ; son texte complet est dans « En savoir plus » du bloc.
export function PrivateAccountSetting() {
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const stored = profile?.isPrivate;
  const [value, setValue] = useState(stored === true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (stored !== undefined) setValue(stored);
  }, [stored]);

  async function apply(next: boolean) {
    const previous = value;
    setValue(next);
    setSaving(true);
    try {
      await updatePrivateAccount(next);
      await refreshProfile();
    } catch {
      setValue(previous);
      showToast(t.privateAccount.settingError);
    } finally {
      setSaving(false);
    }
  }

  function toggle(next: boolean) {
    if (saving) return;
    // Repasser en public efface les demandes en attente : on demande d'abord.
    if (!next) askGoPublic();
    else void apply(true);
  }

  /** L'alerte au centre ; rien n'est envoyé avant « Repasser en public ». */
  function askGoPublic() {
    confirmDestructive({
      title: t.privateAccount.goPublicConfirm,
      message: t.privateAccount.goPublicConfirmLine,
      confirmLabel: t.privateAccount.goPublicYes,
      onConfirm: () => void apply(false),
    });
  }

  if (stored === undefined) return null;
  return (
    <SettingsRow
      title={t.privateAccount.settingTitle}
      detail={t.privateAccount.settingHelp}
      switchValue={value}
      onSwitchChange={toggle}
      switchDisabled={saving}
      testID="interrupteur-compte-prive"
    />
  );
}
