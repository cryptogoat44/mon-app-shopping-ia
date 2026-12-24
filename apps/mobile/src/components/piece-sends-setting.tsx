import { useEffect, useState } from "react";
import type { PieceSendsFrom } from "@monapp/shared-types";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updatePieceSendsFrom } from "@/lib/api";
import { choiceActions, SettingsError, SettingsRow } from "@/components/settings-rows";

// Réglages, bloc « Qui peut… » : « Qui peut m'envoyer des pièces » (lot 5, 5.C) : les comptes que je suis
// (par défaut), tout le monde, ou personne. Effet immédiat ; le serveur
// l'applique à chaque envoi, blocages compris.
// Version 6 : une ligne, le choix en cours à droite, le menu d'iOS coché ; du
// plus ouvert au plus fermé, mêmes mots dans les trois lignes du bloc.
export function PieceSendsSetting() {
  const { profile, refreshProfile } = useAuth();
  const [value, setValue] = useState<PieceSendsFrom>(profile?.pieceSendsFrom ?? "following");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (profile) setValue(profile.pieceSendsFrom);
  }, [profile]);

  async function choose(next: PieceSendsFrom) {
    const previous = value;
    setValue(next);
    setError(false);
    try {
      await updatePieceSendsFrom(next);
      await refreshProfile();
    } catch {
      setValue(previous);
      setError(true);
    }
  }

  const options: { value: PieceSendsFrom; label: string }[] = [
    { value: "everyone", label: t.settings.pieceSendsEveryone },
    { value: "following", label: t.settings.pieceSendsFollowing },
    { value: "nobody", label: t.settings.pieceSendsNobody },
  ];
  return (
    <>
      <SettingsRow
        title={t.settings.whoCanSend}
        detail={t.settings.pieceSendsHint}
        value={options.find((option) => option.value === value)?.label}
        menu={{ label: t.settings.pieceSendsTitle, title: t.settings.pieceSendsTitle, actions: choiceActions(options, value, (next) => void choose(next)) }}
        testID="qui-peut-envoyer"
      />
      {error ? <SettingsError>{t.settings.pieceSendsError}</SettingsError> : null}
    </>
  );
}
