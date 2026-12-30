import { useEffect, useState } from "react";
import { ACCEPTED_CONSENT_VERSIONS, type ConsentStatus } from "@monapp/shared-types";
import { SettingsError, SettingsRow } from "@/components/settings-rows";
import { t } from "@/i18n";
import { fetchConsentStatus } from "@/lib/api";
import { memberSees } from "@/lib/formulas";
import { chooseRewards, rewardGain, rewardText } from "@/lib/rewards";
import { useMembership } from "@/lib/use-membership";
import { useRewards } from "@/lib/use-rewards";
import { useTryonStatus } from "@/lib/use-tryon-status";

/** Réglages, « Récompenses » (croquis « reglages » validé par le fondateur le 30 décembre 2026 : « Chaque accord se retire
 * d'un geste ») : l'accord donné devant une boutique partenaire (components/reward-question.tsx), dans les deux sens.
 * Montré quand l'accord est donné (le droit de retrait prime, même si plus rien n'est annoncé), ou quand une récompense
 * existe et que le serveur a des boutiques partenaires. Un refus compte aussi : le serveur ne nomme plus ses boutiques
 * après lui, et « Votre choix se change à tout moment dans Réglages » doit rester vrai. */
export function RewardsSetting({ consents, onChange }: { consents: ConsentStatus[] | null; onChange: (statuses: ConsentStatus[]) => void }) {
  const status = useRewards();
  const gain = rewardGain(memberSees(useMembership(), useTryonStatus()));
  // Le geste d'abord, jusqu'à la prochaine lecture du serveur.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => setChosen(null), [consents]);

  const consent = consents?.find((item) => item.type === "affiliate_links");
  const granted = consent ? Boolean(consent.grantedAt && consent.version && ACCEPTED_CONSENT_VERSIONS.affiliate_links.includes(consent.version)) : (status?.granted ?? false);
  const on = chosen ?? granted;

  async function toggle(next: boolean) {
    setSaving(true);
    setError(false);
    setChosen(next);
    try {
      await chooseRewards(next);
      fetchConsentStatus().then(onChange, () => {});
    } catch {
      setChosen(null);
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const offered = gain !== null && ((status?.askFor.length ?? 0) > 0 || Boolean(consent?.decidedAt));
  if (!on && !offered) return null;
  const text = t.rewards;
  return (
    <>
      <SettingsRow
        title={text.settingTitle}
        detail={gain ? [text.body(rewardText(gain, text.gain)), text.whenOff] : text.whenOff}
        footnote={gain ? rewardText(gain, text.perPurchase) : text.reported}
        switchValue={on}
        onSwitchChange={(next) => void toggle(next)}
        switchDisabled={saving}
        testID="accord-recompenses"
      />
      {error ? <SettingsError>{t.settings.videoAiFailed}</SettingsError> : null}
    </>
  );
}
