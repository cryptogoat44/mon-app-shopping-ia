import { useEffect, useState } from "react";
import type { TryonStatus } from "@monapp/shared-types";
import { SettingsError, SettingsRow } from "@/components/settings-rows";
import { TryonLiveAccessSheet } from "@/components/tryon-live-access-sheet";
import { tryonLiveText } from "@/i18n/tryon-live";
import { withdrawFailureMessage, type TryonFailure } from "@/lib/tryon-flow";
import { withdrawLiveConsent } from "@/lib/tryon-live-api";
import { liveFailureOf } from "@/lib/tryon-live-flow";
import { applyLiveConsent, liveConsent, offeredModes } from "@/lib/tryon-modes";
import { modePresent } from "@/lib/tryon-native";

// Réglages, « Essayage virtuel » : la ligne « Vidéo et miroir » (croquis « réglages » validé par le fondateur le 30 décembre
// 2026). L'accord d'envoyer son image à Decart se donne et se retire à part de celui de la photo. Visible dès qu'un des deux
// modes est proposé ici, ou qu'un accord est donné, même fonction éteinte ou absente de ce build : le droit de retrait prime.

/** `given` : la réponse de GET /api/tryon/consent (null : inconnu, ou rien à retirer). */
function accordGiven(status: TryonStatus, given: boolean | null): boolean {
  const consent = liveConsent(status);
  return given === true || (consent !== null && !consent.required);
}

export function liveSettingsShown(status: TryonStatus, given: boolean | null): boolean {
  return accordGiven(status, given) || (status.enabled && status.ageGate !== "minor" && offeredModes(status, modePresent).length > 1);
}

export function TryonLiveSettings({ status, given }: { status: TryonStatus; given: boolean | null }) {
  // Ce que ce geste vient de changer, jusqu'à la prochaine lecture du serveur.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  // La feuille ne se monte qu'au premier « oui ».
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setChosen(null), [given]);

  const accepted = chosen ?? accordGiven(status, given);
  if (!accepted && chosen === null && !liveSettingsShown(status, given)) return null;
  const texts = tryonLiveText.settings;

  async function withdraw() {
    setSaving(true);
    try {
      applyLiveConsent(await withdrawLiveConsent());
      setChosen(false);
    } catch (e) {
      const failure: TryonFailure = liveFailureOf(e) ?? { kind: "unexpected" };
      setError(withdrawFailureMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  function toggle(next: boolean) {
    setError(null);
    if (!next) return void withdraw();
    setAsked(true);
    setAsking(true);
  }

  return (
    <>
      <SettingsRow title={texts.title} footnote={texts.detail} switchLabel={texts.switchLabel} switchValue={accepted} onSwitchChange={toggle} switchDisabled={saving} testID="accord-video-miroir" />
      {error ? <SettingsError>{error}</SettingsError> : null}
      {asked ? (
        <TryonLiveAccessSheet
          visible={asking}
          onClose={() => setAsking(false)}
          onDismiss={() => {}}
          onGranted={() => {
            setAsking(false);
            setChosen(true);
          }}
        />
      ) : null}
    </>
  );
}
