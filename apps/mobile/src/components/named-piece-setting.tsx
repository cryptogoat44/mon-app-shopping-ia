import { useState } from "react";
import { Text, View } from "react-native";
import { Switch } from "@/components/switch";
import type { ConsentStatus } from "@monapp/shared-types";
import { couleursInterrupteur } from "@/theme/accent";
import { t } from "@/i18n";
import { fetchConsentStatus, recordNamedPieceChoice } from "@/lib/api";
import { namedPieceChoice, namedPieceSettingShown } from "@/lib/named-piece-ai";
import { useSearchLimits } from "@/lib/use-search-limits";
import { ErrorMessage } from "@/components/error-message";
import { settingsGroup, settingsGroupValues, useSwitchRowTitleCap } from "@/components/settings-group";
import { themedStyles } from "@/theme/themed-styles";

/** Réglages → Vos données (lot 7B, corrections) : l'accord « préciser la pièce
 * avec l'IA », séparé de l'analyse des vidéos, retirable ici comme les autres.
 * Montré seulement quand le serveur annonce la fonction ou que l'accord est
 * donné : interrupteurs éteints et rien accepté, l'écran ne change pas. Chaque
 * changement est un nouvel événement daté ; un retrait vaut dès la recherche suivante. */
export function NamedPieceSetting({ consents, onChange }: { consents: ConsentStatus[] | null; onChange: (statuses: ConsentStatus[]) => void }) {
  // Point 75 (recette du lot 8) : le titre à côté de l'interrupteur ne coupe aucun mot (components/settings-group.tsx).
  const titleCap = useSwitchRowTitleCap();
  const limits = useSearchLimits();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const choice = consents ? namedPieceChoice(consents) : null;
  const enabled = choice === "granted";

  async function toggle(granted: boolean) {
    setSaving(true);
    setError(false);
    try {
      await recordNamedPieceChoice(granted);
      onChange(await fetchConsentStatus());
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!namedPieceSettingShown(limits.namedPieceAi, choice)) return null;
  return (
    <>
      <View style={settingsGroup.divider} />
      <View style={styles.row}>
        <Text style={styles.title} maxFontSizeMultiplier={titleCap(t.settings.namedPieceTitle)}>
          {t.settings.namedPieceTitle}
        </Text>
        <Switch
          accessibilityLabel={t.settings.namedPieceSwitchLabel}
          value={enabled}
          disabled={saving}
          onValueChange={(granted) => void toggle(granted)}
          {...couleursInterrupteur(enabled)}
        />
      </View>
      <Text style={styles.body}>{enabled ? t.settings.namedPieceOn : t.settings.namedPieceOff}</Text>
      {error ? <ErrorMessage style={styles.body}>{t.settings.videoAiFailed}</ErrorMessage> : null}
    </>
  );
}

const styles = themedStyles(() => {
  const g = settingsGroupValues();
  return {
    row: g.row,
    title: g.rowTitle,
    body: g.hint,
  };
});
