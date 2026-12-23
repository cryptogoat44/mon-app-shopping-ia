import { useState } from "react";
import type { ConsentStatus } from "@monapp/shared-types";
import { t } from "@/i18n";
import { fetchConsentStatus, recordNamedPieceChoice } from "@/lib/api";
import { namedPieceChoice, namedPieceSettingShown } from "@/lib/named-piece-ai";
import { useSearchLimits } from "@/lib/use-search-limits";
import { SettingsError, SettingsRow } from "@/components/settings-rows";

/** Réglages → Vos données (lot 7B, corrections) : l'accord « préciser la pièce
 * avec l'IA », séparé de l'analyse des vidéos, retirable ici comme les autres.
 * Montré seulement quand le serveur annonce la fonction ou que l'accord est
 * donné : interrupteurs éteints et rien accepté, l'écran ne change pas. Chaque
 * changement est un nouvel événement daté ; un retrait vaut dès la recherche suivante.
 * Version 6 : l'interrupteur vaut accord : ce qui part à l'IA (allumé) ou n'y part pas (éteint) reste écrit sous la
 * ligne, mot pour mot ; les deux textes sont aussi dans « En savoir plus » du bloc. */
export function NamedPieceSetting({ consents, onChange }: { consents: ConsentStatus[] | null; onChange: (statuses: ConsentStatus[]) => void }) {
  const limits = useSearchLimits();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const choice = consents ? namedPieceChoice(consents) : null;
  const enabled = choice === "granted";

  async function toggle(granted: boolean) {
    setSaving(true);
    setError(false);
    try {
      await recordNamedPieceChoice(granted);
      onChange(await fetchConsentStatus());
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!namedPieceSettingShown(limits.namedPieceAi, choice)) return null;
  return (
    <>
      <SettingsRow
        title={t.settings.namedPieceTitle}
        detail={[t.settings.namedPieceOn, t.settings.namedPieceOff]}
        footnote={enabled ? t.settings.namedPieceOn : t.settings.namedPieceOff}
        switchLabel={t.settings.namedPieceSwitchLabel}
        switchValue={enabled}
        onSwitchChange={(granted) => void toggle(granted)}
        switchDisabled={saving}
      />
      {error ? <SettingsError>{t.settings.videoAiFailed}</SettingsError> : null}
    </>
  );
}
