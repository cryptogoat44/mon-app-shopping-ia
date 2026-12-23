import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateReadReceipts } from "@/lib/api";
import { changeReadReceipts, readReceiptsOffered } from "@/lib/read-receipts";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { SettingsError, SettingsRow } from "@/components/settings-rows";

// « Confirmations de lecture » (lot « messages vus »), dans le bloc
// « Confidentialité du compte » : allumé par défaut. Éteint, l'autre membre ne voit plus « Vu »
// pour vos lectures, et vous ne voyez plus les siennes (réciproque). Effet
// immédiat : le serveur l'applique à chaque lecture d'une conversation.
// Rallumé : le serveur ne montre que vos lectures faites à partir de ce
// moment, jamais celles faites pendant qu'il était éteint.
// Caché tant que la messagerie n'est pas disponible, ou que le serveur ne
// propose pas ce réglage (profil sans `readReceipts`).
// Version 6 : une ligne du bloc ; son texte complet est dans « En savoir plus » du bloc.
export function ReadReceiptsSetting() {
  const { profile, refreshProfile } = useAuth();
  const { enabled } = useMessagesStatus();
  const [value, setValue] = useState(profile?.readReceipts ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (typeof profile?.readReceipts === "boolean") setValue(profile.readReceipts);
  }, [profile]);

  async function choose(next: boolean) {
    setSaving(true);
    await changeReadReceipts(next, value, { show: setValue, failed: setError, save: updateReadReceipts, refresh: refreshProfile });
    setSaving(false);
  }

  if (!readReceiptsOffered(enabled, profile)) return null;
  return (
    <>
      <SettingsRow
        title={t.settings.readReceiptsTitle}
        detail={t.settings.readReceiptsHint}
        switchLabel={t.settings.readReceiptsSwitchLabel}
        switchValue={value}
        onSwitchChange={(next) => void choose(next)}
        switchDisabled={saving}
      />
      {error ? <SettingsError>{t.settings.readReceiptsError}</SettingsError> : null}
    </>
  );
}
