import { useEffect, useState } from "react";
import { DEFAULT_MESSAGES_FROM, type MessagesFrom } from "@monapp/shared-types";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateMessagesFrom } from "@/lib/api";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { choiceActions, SettingsError, SettingsRow } from "@/components/settings-rows";

// Réglages, bloc « Qui peut… » : « Qui peut m'écrire » (lot messages) : les invitations des membres qui ne
// sont pas vos amis — tout le monde (par défaut), les comptes que je suis,
// ou mes amis seulement. Vos amis peuvent toujours vous écrire. Caché tant
// que la messagerie n'est pas disponible sur le serveur.
// Version 6 : une ligne, le choix en cours à droite, le menu d'iOS coché ; du
// plus ouvert au plus fermé, mêmes mots dans les trois lignes du bloc.
export function MessagesFromSetting() {
  const { profile, refreshProfile } = useAuth();
  const { enabled } = useMessagesStatus();
  const [value, setValue] = useState<MessagesFrom>(profile?.messagesFrom ?? DEFAULT_MESSAGES_FROM);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (profile?.messagesFrom) setValue(profile.messagesFrom);
  }, [profile]);

  async function choose(next: MessagesFrom) {
    const previous = value;
    setValue(next);
    setError(false);
    try {
      await updateMessagesFrom(next);
      await refreshProfile();
    } catch {
      setValue(previous);
      setError(true);
    }
  }

  if (!enabled) return null;
  const options: { value: MessagesFrom; label: string }[] = [
    { value: "everyone", label: t.settings.messagesFromEveryone },
    { value: "following", label: t.settings.messagesFromFollowing },
    { value: "nobody", label: t.settings.messagesFromNobody },
  ];
  return (
    <>
      <SettingsRow
        title={t.settings.whoCanWrite}
        detail={t.settings.messagesFromHint}
        value={options.find((option) => option.value === value)?.label}
        menu={{ label: t.settings.messagesFromTitle, title: t.settings.messagesFromTitle, actions: choiceActions(options, value, (next) => void choose(next)) }}
        testID="qui-peut-ecrire"
      />
      {error ? <SettingsError>{t.settings.messagesFromError}</SettingsError> : null}
    </>
  );
}
