import { useEffect, useState } from "react";
import { DEFAULT_MENTIONS_FROM, type MentionsFrom } from "@monapp/shared-types";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateMentionsFrom } from "@/lib/api";
import { choiceActions, SettingsError, SettingsRow } from "@/components/settings-rows";

// Réglages, bloc « Qui peut… », première ligne (lot « vie sociale »,
// migration 0046) : « Qui peut me mentionner » — tout le monde, les comptes
// que je suis (valeur de départ), ou personne. Caché tant que le serveur n'a
// pas les mentions (le profil ne dit alors rien du réglage). Le choix bouge
// tout de suite ; si l'enregistrement échoue, il revient et un message le dit.
// Version 6 : une ligne, le choix en cours à droite, le menu d'iOS coché ; du
// plus ouvert au plus fermé, mêmes mots dans les trois lignes du bloc.
export function MentionsFromSetting() {
  const { profile, refreshProfile } = useAuth();
  const stored = profile?.mentionsFrom;
  const [value, setValue] = useState<MentionsFrom>(stored ?? DEFAULT_MENTIONS_FROM);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (stored !== undefined) setValue(stored);
  }, [stored]);

  async function choose(next: MentionsFrom) {
    const previous = value;
    setValue(next);
    setError(false);
    try {
      await updateMentionsFrom(next);
      await refreshProfile();
    } catch {
      setValue(previous);
      setError(true);
    }
  }

  if (stored === undefined) return null;
  const options: { value: MentionsFrom; label: string }[] = [
    { value: "everyone", label: t.commentThreads.everyone },
    { value: "following", label: t.commentThreads.following },
    { value: "nobody", label: t.commentThreads.nobody },
  ];
  return (
    <>
      <SettingsRow
        title={t.settings.whoCanMention}
        detail={t.commentThreads.settingHelp}
        value={options.find((option) => option.value === value)?.label}
        menu={{ label: t.commentThreads.settingTitle, title: t.commentThreads.settingTitle, actions: choiceActions(options, value, (next) => void choose(next)) }}
        testID="qui-peut-mentionner"
      />
      {error ? <SettingsError>{t.commentThreads.settingError}</SettingsError> : null}
    </>
  );
}
