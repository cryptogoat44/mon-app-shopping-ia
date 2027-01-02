import { useState } from "react";
import type { ConsentStatus } from "@monapp/shared-types";
import { t } from "@/i18n";
import { fetchConsentStatus, recordPieceTrendsChoice } from "@/lib/api";
import { hasCurrentConsent, pieceTrendsShown } from "@/lib/policy-notice";
import { SettingsError, SettingsRow } from "@/components/settings-rows";

/** Réglages → Vos données : l'accord « pièces qui plaisent », à part des statistiques d'usage (avis de l'avocat du
 * 30 décembre 2026, point 13) : l'un ne change jamais l'autre. Montré seulement au membre à qui le serveur le propose,
 * ou qui l'a déjà donné : sinon ni ligne ni question. L'interrupteur vaut accord : le texte entier reste écrit dessous.
 * Un retrait efface aussitôt le détail (serveur). */
export function PieceTrendsSetting({ consents, onChange }: { consents: ConsentStatus[] | null; onChange: (statuses: ConsentStatus[]) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function toggle(granted: boolean) {
    setSaving(true);
    setError(false);
    try {
      await recordPieceTrendsChoice(granted);
      onChange(await fetchConsentStatus());
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!consents || !pieceTrendsShown(consents)) return null;
  return (
    <>
      <SettingsRow
        title={t.settings.pieceTrendsTitle}
        footnote={t.legal.pieceTrendsConsent}
        switchLabel={t.settings.pieceTrendsSwitchLabel}
        switchValue={hasCurrentConsent(consents, "piece_trends")}
        onSwitchChange={(granted) => void toggle(granted)}
        switchDisabled={saving}
      />
      {error ? <SettingsError>{t.settings.analyticsFailed}</SettingsError> : null}
    </>
  );
}
