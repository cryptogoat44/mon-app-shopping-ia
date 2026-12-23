// Site, Réglages → Vos données : « Essayage virtuel : retirer mon
// consentement », dès qu'un consentement est donné, essayage allumé ou
// éteint : le droit de retrait prime (GET /api/tryon/consent se lit même
// fonction éteinte). Le retrait (DELETE /api/tryon/consent) passe par une
// confirmation ; le consentement sera redemandé avant le prochain essai.
// Version iPhone : rien (extra-data-settings.tsx), règle 2.5.19 d'Apple.
// Version 6 : une ligne ; à droite l'état de l'accord, le retrait dans son menu, puis la boîte de confirmation commune
// du site (lib/confirm.ts, R3) ; la règle complète est dans « En savoir plus » du bloc.
import { useRef, useState } from "react";
import { t } from "@/i18n";
import { tryonText } from "@/i18n/tryon.web";
import { withdrawTryonConsent } from "@/lib/tryon-api.web";
import { canWithdrawConsent, failureOf, withdrawFailureMessage } from "@/lib/tryon-flow.web";
import { updateTryonStatus } from "@/lib/tryon-status.web";
import { useTryonConsentGiven } from "@/lib/use-tryon-consent.web";
import { useTryonStatus } from "@/lib/use-tryon-status.web";
import { confirmDestructive } from "@/lib/confirm";
import { SettingsError, SettingsRow } from "@/components/settings-rows";

type Phase = "idle" | "withdrawing" | "withdrawn";

/** Le titre de cette ligne, pour « En savoir plus » du bloc. */
export const extraDataTitles = (): readonly string[] => [tryonText.settings.title];

export function ExtraDataSettings() {
  const status = useTryonStatus();
  const given = useTryonConsentGiven();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  // Double appui avant le nouveau rendu : un seul retrait part.
  const withdrawing = useRef(false);

  async function withdraw() {
    if (withdrawing.current) return;
    withdrawing.current = true;
    setPhase("withdrawing");
    setError(null);
    try {
      const consent = await withdrawTryonConsent();
      updateTryonStatus({ consent });
      setPhase("withdrawn");
    } catch (e) {
      setError(withdrawFailureMessage(failureOf(e)));
      setPhase("idle");
    } finally {
      withdrawing.current = false;
    }
  }

  if (phase === "withdrawn") {
    return <SettingsRow title={tryonText.settings.title} detail={tryonText.settings.withdrawn} value={t.player.settings.gone} footnote={tryonText.settings.withdrawn} />;
  }
  if (!canWithdrawConsent(given, status)) return null;
  const busy = phase === "withdrawing";
  const ask = () =>
    confirmDestructive({ title: tryonText.settings.title, message: tryonText.settings.confirm, confirmLabel: tryonText.settings.confirmWithdraw, onConfirm: () => void withdraw() });
  return (
    <>
      <SettingsRow
        title={tryonText.settings.title}
        detail={tryonText.settings.body}
        value={busy ? tryonText.settings.withdrawing : t.player.settings.given}
        menu={{
          label: tryonText.settings.title,
          title: tryonText.settings.title,
          actions: [{ key: "withdraw", label: tryonText.settings.withdraw, destructive: true, disabled: busy, onPress: ask }],
        }}
      />
      {error ? <SettingsError>{error}</SettingsError> : null}
    </>
  );
}
