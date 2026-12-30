import { useEffect, useState } from "react";
import type { TryonStatus } from "@monapp/shared-types";
import { SettingsError, SettingsRow } from "@/components/settings-rows";
import { TryonLiveAccessSheet } from "@/components/tryon-live-access-sheet";
import { tryonLiveText } from "@/i18n/tryon-live";
import { withdrawFailureMessage, type TryonFailure } from "@/lib/tryon-flow";
import { withdrawLiveConsent } from "@/lib/tryon-live-api";
import { liveFailureOf } from "@/lib/tryon-live-flow";
import { applyLiveConsent, liveConsent, offeredModes, type NewCabinMode } from "@/lib/tryon-modes";
import { modePresent } from "@/lib/tryon-native";
import type { ConsentsGiven } from "@/lib/use-tryon-consent";

// Réglages, « Essayage virtuel » : sous « Photo », une ligne « Vidéo » et une ligne « Miroir » (croquis « réglages » du
// 30 décembre 2026 : une seule ligne pour les deux ; séparées le même jour, avec leurs deux accords). L'accord d'envoyer ses
// images à Decart se donne et se retire à part de celui de la photo, et l'un sans l'autre. Une ligne est là dès que son mode est
// proposé ici, ou que son accord est donné, même fonction éteinte ou absente de ce build : le droit de retrait prime.

const MODES: readonly NewCabinMode[] = ["video", "miroir"];

/** `given` : la réponse de GET /api/tryon/consent (null : inconnu, ou rien à retirer). */
function accordGiven(status: TryonStatus, given: ConsentsGiven, mode: NewCabinMode): boolean {
  const consent = liveConsent(status, mode);
  return given[mode] === true || (consent !== null && !consent.required);
}

function rowShown(status: TryonStatus, given: ConsentsGiven, mode: NewCabinMode): boolean {
  return accordGiven(status, given, mode) || (status.enabled && status.ageGate !== "minor" && offeredModes(status, modePresent).includes(mode));
}

export function liveSettingsShown(status: TryonStatus, given: ConsentsGiven): boolean {
  return MODES.some((mode) => rowShown(status, given, mode));
}

export function TryonLiveSettings({ status, given }: { status: TryonStatus; given: ConsentsGiven }) {
  return MODES.map((mode) => <AccordRow key={mode} mode={mode} status={status} given={given} />);
}

function AccordRow({ mode, status, given }: { mode: NewCabinMode; status: TryonStatus; given: ConsentsGiven }) {
  // Ce que ce geste vient de changer, jusqu'à la prochaine lecture du serveur.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  // La feuille ne se monte qu'au premier « oui ».
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setChosen(null), [given]);

  const accepted = chosen ?? accordGiven(status, given, mode);
  if (!accepted && chosen === null && !rowShown(status, given, mode)) return null;
  const { settings, modes } = tryonLiveText;

  async function withdraw() {
    setSaving(true);
    try {
      applyLiveConsent(mode, await withdrawLiveConsent(mode));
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
      <SettingsRow title={modes[mode]} footnote={settings.detail} switchLabel={settings[mode]} switchValue={accepted} onSwitchChange={toggle} switchDisabled={saving} testID={`accord-${mode}`} />
      {error ? <SettingsError>{error}</SettingsError> : null}
      {asked ? (
        <TryonLiveAccessSheet
          mode={mode}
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
