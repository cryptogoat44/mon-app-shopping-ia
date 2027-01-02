import { useEffect, useState } from "react";
import { SettingsError, SettingsGroup, SettingsRow } from "@/components/settings-rows";
import { TryonAccessSheet } from "@/components/tryon-access-sheet";
import { TryonLiveSettings, liveSettingsShown } from "@/components/tryon-live-settings";
import { tryonText } from "@/i18n/tryon";
import { useAuth } from "@/lib/auth-context";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { canWithdrawConsent, failureOf, withdrawFailureMessage } from "@/lib/tryon-flow";
import { deleteOwnPhoto, onOwnPhoto, readOwnPhoto } from "@/lib/tryon-own-photo";
import { updateTryonStatus } from "@/lib/tryon-status";
import { withdrawPhotoConsent } from "@/lib/tryon-withdraw";
import { useTryonConsentsGiven } from "@/lib/use-tryon-consent";
import { useTryonStatus } from "@/lib/use-tryon-status";

// Réglages, « Essayage virtuel » (croquis « réglages » validé par le fondateur le 30 décembre 2026 : « Chaque accord se retire
// d'un geste »). « Photo » : l'accord d'envoyer sa photo à FASHN, donné ou retiré ; visible dès que l'essayage est ouvert, ou
// qu'un accord est donné même s'il est fermé (le droit de retrait prime). « Ma photo d'essayage » : seulement s'il y en a une
// sur cet iPhone. « Vidéo » et « Miroir » : leur accord, propre à Decart, chacun sa ligne (components/tryon-live-settings.tsx).
// Rien de tout cela : aucun groupe.
export function TryonSettings() {
  const status = useTryonStatus();
  const consents = useTryonConsentsGiven();
  const given = consents.photo;
  const { showToast } = useToast();
  const userId = useAuth().session?.user.id ?? null;
  // Ce que ce geste vient de changer, jusqu'à la prochaine lecture du serveur.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState(() => readOwnPhoto(userId) !== null);
  // La feuille ne se monte qu'au premier « oui ».
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    const read = () => setPhoto(readOwnPhoto(userId) !== null);
    read();
    return onOwnPhoto(read);
  }, [userId]);
  useEffect(() => setChosen(null), [userId, given]);

  const accepted = chosen ?? canWithdrawConsent(given, status);
  const offered = accepted || (status.enabled && status.ageGate !== "minor");
  if (!offered && !photo && !asking && !liveSettingsShown(status, consents)) return null;

  async function toggle(next: boolean) {
    setError(null);
    if (next) {
      setAsked(true);
      return setAsking(true);
    }
    setSaving(true);
    try {
      updateTryonStatus({ consent: await withdrawPhotoConsent(showToast) });
      setChosen(false);
    } catch (e) {
      setError(withdrawFailureMessage(failureOf(e)));
    } finally {
      setSaving(false);
    }
  }

  const { own } = tryonText;
  return (
    <SettingsGroup label={tryonText.settings.title}>
      {offered ? <SettingsRow title={own.switchTitle} footnote={own.switchDetail} switchLabel={own.switchLabel} switchValue={accepted} onSwitchChange={(next) => void toggle(next)} switchDisabled={saving} testID="accord-essayage" /> : null}
      {error ? <SettingsError>{error}</SettingsError> : null}
      <TryonLiveSettings status={status} given={consents} />
      {photo ? (
        <SettingsRow
          title={own.title}
          value={own.remove}
          footnote={own.detail}
          sign="none"
          onPress={() =>
            confirmDestructive({
              title: own.confirmTitle,
              message: own.confirmBody,
              confirmLabel: own.remove,
              onConfirm: () => {
                deleteOwnPhoto();
                showToast(own.removed);
              },
            })
          }
          testID="supprimer-photo-essayage"
        />
      ) : null}
      {asked ? (
        <TryonAccessSheet
          visible={asking}
          onClose={() => setAsking(false)}
          onDismiss={() => {}}
          onGranted={() => {
            setAsking(false);
            setChosen(true);
          }}
        />
      ) : null}
    </SettingsGroup>
  );
}
