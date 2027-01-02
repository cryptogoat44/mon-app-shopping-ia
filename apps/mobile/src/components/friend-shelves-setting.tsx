import { useEffect, useState } from "react";
import { View } from "react-native";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateFriendShelves } from "@/lib/api";
import { friendShelvesInformed, friendShelvesSettingShown, shelfToast, showsVault, showsWishes } from "@/lib/friend-shelves";
import { purchasesCanBeReported } from "@/lib/rewards";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useToast } from "@/lib/toast-context";
import { SettingsError, SettingsRow } from "@/components/settings-rows";

type Shelf = "wishes" | "vault";

// Réglages, bloc « Confidentialité du compte » (lot « étagères des amis »,
// migration 0058, refonte selon le fondateur) : « Montrer mes Envies à mes
// amis » et « Montrer mon Vault à mes amis », allumés par défaut. Éteindre ou
// rallumer se fait d'un geste, sans confirmation ; un message court confirme
// chaque changement. Tant que le membre n'a pas vu l'information « Ce que vos
// amis peuvent voir », elle est aussi montrée dans Réglages, au-dessus du bloc
// (app/(app)/settings.tsx ; rien n'est montré aux amis avant sa réponse).
// Caché tant que le serveur n'a pas les réglages (le profil n'en dit alors rien). Si
// l'enregistrement échoue, l'interrupteur revient et un message le dit.
// Version 6 : deux lignes du bloc, l'échec sous la ligne touchée ; les textes
// complets sont dans « En savoir plus » du bloc.
export function FriendShelvesSetting() {
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const collections = useCollectionsStatus();
  const stored = { wishes: showsWishes(profile), vault: showsVault(profile) };
  const [value, setValue] = useState(stored);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Shelf | null>(null);

  useEffect(() => {
    setValue({ wishes: stored.wishes, vault: stored.vault });
  }, [stored.wishes, stored.vault]);

  async function save(shelf: Shelf, next: boolean) {
    if (saving) return;
    const previous = value;
    setValue({ ...value, [shelf]: next });
    setSaving(true);
    setError(null);
    try {
      await updateFriendShelves({ [shelf]: next });
      await refreshProfile();
      showToast(shelfToast(shelf, next, friendShelvesInformed(profile), collections.enabled));
    } catch {
      setValue(previous);
      setError(shelf);
    } finally {
      setSaving(false);
    }
  }

  if (!friendShelvesSettingShown(profile)) return null;

  const row = (shelf: Shelf, title: string, help: string[]) => (
    <>
      <SettingsRow
        title={title}
        detail={help}
        switchValue={value[shelf]}
        onSwitchChange={(next) => void save(shelf, next)}
        switchDisabled={saving}
        testID={shelf === "wishes" ? "interrupteur-envies-amis" : "interrupteur-vault-amis"}
      />
      {error === shelf ? <SettingsError>{t.friendShelves.settingError}</SettingsError> : null}
    </>
  );

  return (
    <View testID="etageres-amis">
      {row("wishes", t.friendShelves.settingWishesTitle, [t.friendShelves.settingWishesHelp])}
      {row("vault", t.friendShelves.settingVaultTitle, [t.friendShelves.settingVaultHelp, ...(purchasesCanBeReported() ? [t.friendShelves.vaultAddedAlone] : [])])}
    </View>
  );
}
