import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Switch } from "@/components/switch";
import { couleursInterrupteur } from "@/theme/accent";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updatePrivateAccount } from "@/lib/api";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { settingsGroup, settingsGroupValues, useGroupLabelCap, useSwitchRowTitleCap } from "@/components/settings-group";
import { themedStyles } from "@/theme/themed-styles";

// Réglages, bloc « Confidentialité du compte » (lot « vie sociale »,
// migration 0045) : « Compte privé », coupé par défaut. Caché tant que le
// serveur n'a pas le compte privé (le profil ne dit alors rien du réglage).
// Allumer : immédiat, les abonnés actuels restent. Couper : une confirmation
// d'abord, car les demandes en attente sont effacées. L'interrupteur bouge
// tout de suite ; si l'enregistrement échoue, il revient et un message le dit.
// Charte d'homogénéité (R3, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») : la
// confirmation est l'alerte au centre (lib/confirm.ts : celle d'iOS sur l'iPhone, la boîte au centre de la page sur le
// site) : la question, une ligne sur les demandes en attente, « Annuler » et « Repasser en public ». Pendant la
// question, l'interrupteur reste sur « privé » ; « Annuler » le laisse ainsi. Avant : un cadre et deux boutons sous
// l'interrupteur.
export function PrivateAccountSetting() {
  // Point 75 (recette du lot 8) : le titre à côté de l'interrupteur ne coupe aucun mot (components/settings-group.tsx).
  const titleCap = useSwitchRowTitleCap();
  // Le surtitre du groupe : plafonné pour qu'aucun mot ne se coupe (components/settings-group.tsx, useGroupLabelCap).
  const labelCap = useGroupLabelCap(t.privateAccount.sectionTitle);
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const stored = profile?.isPrivate;
  const [value, setValue] = useState(stored === true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (stored !== undefined) setValue(stored);
  }, [stored]);

  async function apply(next: boolean) {
    const previous = value;
    setValue(next);
    setSaving(true);
    try {
      await updatePrivateAccount(next);
      await refreshProfile();
    } catch {
      setValue(previous);
      showToast(t.privateAccount.settingError);
    } finally {
      setSaving(false);
    }
  }

  function toggle(next: boolean) {
    if (saving) return;
    // Repasser en public efface les demandes en attente : on demande d'abord.
    if (!next) askGoPublic();
    else void apply(true);
  }

  /** L'alerte au centre ; rien n'est envoyé avant « Repasser en public ». */
  function askGoPublic() {
    confirmDestructive({
      title: t.privateAccount.goPublicConfirm,
      message: t.privateAccount.goPublicConfirmLine,
      confirmLabel: t.privateAccount.goPublicYes,
      onConfirm: () => void apply(false),
    });
  }

  if (stored === undefined) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.label} maxFontSizeMultiplier={labelCap}>{t.privateAccount.sectionTitle}</Text>
      <View style={settingsGroup.card}>
        <View style={styles.row}>
          {/* VoiceOver lit l'interrupteur, qui porte ce titre, une seule fois ; l'aide, visible, est lue juste après (la règle de
              components/settings-rows.tsx ; analyse VoiceOver du 16 décembre 2026 : titre et aide étaient lus deux fois). */}
          <Text style={styles.title} maxFontSizeMultiplier={titleCap(t.privateAccount.settingTitle)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {t.privateAccount.settingTitle}
          </Text>
          <Switch
            accessibilityLabel={t.privateAccount.settingTitle}
            value={value}
            disabled={saving}
            onValueChange={toggle}
            {...couleursInterrupteur(value)}
            testID="interrupteur-compte-prive"
          />
        </View>
        <Text style={styles.hint}>{t.privateAccount.settingHelp}</Text>
      </View>
    </View>
  );
}

// Bloc groupé de Réglages (components/settings-group.tsx) : surtitre, puis une carte.
const styles = themedStyles(() => {
  const g = settingsGroupValues();
  return {
    section: g.section,
    label: g.label,
    row: g.row,
    title: g.rowTitle,
    hint: g.hint,
  };
});
