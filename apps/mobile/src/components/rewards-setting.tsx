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

/** Réglages, « Liens affiliés » (croquis « reglages » validé par le fondateur le 30 décembre 2026 : « Chaque accord se retire
 * d'un geste ») : l'accord donné devant une boutique partenaire (components/reward-question.tsx), dans les deux sens.
 * Montré quand l'accord est donné (le droit de retrait prime, même si plus aucune boutique n'est partenaire), ou quand le
 * serveur a des boutiques partenaires, après un refus aussi. L'allumer ici, c'est donner son accord : le réseau, la
 * référence et le cookie sont écrits sous la ligne, sans rien à ouvrir. */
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

  const networks = status?.networks ?? [];
  if (!on && networks.length === 0) return null;
  const text = t.rewards;
  const link = networks.length > 0 ? text.link(networks.reduce(text.eitherNetwork)) : null;
  return (
    <>
      <SettingsRow
        title={text.settingTitle}
        detail={[...(link ? [link, text.commission, text.purchase] : []), ...(gain ? [rewardText(gain, text.perPurchase)] : []), text.withdrawing]}
        footnote={on ? undefined : [text.whenOff, link].filter(Boolean).join(" ")}
        switchValue={on}
        onSwitchChange={(next) => void toggle(next)}
        switchDisabled={saving}
        testID="accord-recompenses"
      />
      {error ? <SettingsError>{t.settings.videoAiFailed}</SettingsError> : null}
    </>
  );
}
