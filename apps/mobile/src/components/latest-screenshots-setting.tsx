import { useCallback, useState } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Switch } from "@/components/switch";
import { couleursInterrupteur } from "@/theme/accent";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { latestScreenshotsSettings, loadLatestScreenshots, saveScreenshotsChoice } from "@/lib/latest-screenshots";
import type { ScreenshotsChoice } from "@/lib/latest-screenshots-state";
import type { GalleryAccess } from "@/lib/latest-video-state";
import { ErrorMessage } from "@/components/error-message";
import { settingsGroup, settingsGroupValues, useSwitchRowTitleCap } from "@/components/settings-group";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 32 (validé par le fondateur le 16 décembre 2026) : Réglages → Vos données (app iPhone), « Afficher mes
// dernières captures », juste sous « Proposer ma dernière vidéo » et sur son modèle (components/latest-video-setting.tsx,
// mêmes lignes de la carte « Vos données ») : l'interrupteur, ce qu'il fait, l'accès réellement accordé par iOS, et le
// chemin vers les Réglages de l'iPhone. Activer fait demander l'accès par iOS (une fois) ; désactiver ne retire pas
// l'accès accordé à iOS — on dit où le faire. C'est aussi la seule façon de revenir sur « Afficher » ou « Plus tard ».

type Settings = { choice: ScreenshotsChoice | null; access: GalleryAccess };

/** Texte sous l'interrupteur : ce que fait l'option, et l'accès réellement accordé par iOS. */
function describe({ choice, access }: Settings): { body: string; accessLeft: boolean } {
  if (choice?.kind === "yes") return { body: access === "full" ? t.settings.screenshotsOn : t.settings.screenshotsOnNoAccess, accessLeft: false };
  return { body: t.settings.screenshotsOff, accessLeft: access === "full" || access === "limited" };
}

export function LatestScreenshotsSetting() {
  // Point 75 (recette du lot 8) : le titre à côté de l'interrupteur ne coupe aucun mot (components/settings-group.tsx).
  const titleCap = useSwitchRowTitleCap();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"read" | "save" | "open" | null>(null);

  const reload = useCallback(async () => {
    if (Platform.OS !== "ios" || !userId) return;
    try {
      setSettings(await latestScreenshotsSettings(userId));
    } catch {
      setError("read");
    }
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  async function toggle(enabled: boolean) {
    if (!userId) return;
    setSaving(true);
    setError(null);
    try {
      await saveScreenshotsChoice(userId, enabled ? { kind: "yes" } : { kind: "no" });
      // Après « oui », iOS demande l'accès s'il ne l'a jamais fait.
      if (enabled) await loadLatestScreenshots(userId);
      setSettings(await latestScreenshotsSettings(userId));
    } catch {
      setError("save");
    } finally {
      setSaving(false);
    }
  }

  if (Platform.OS !== "ios") return null;
  const on = settings?.choice?.kind === "yes";
  const described = settings ? describe(settings) : null;
  const showOpenSettings = settings !== null && (described?.accessLeft || (on && settings.access !== "full"));
  return (
    <>
      {/* Lignes posées dans la carte « Vos données » de Réglages (components/settings-group.tsx) : un filet, jamais une carte à elles. */}
      <View style={settingsGroup.divider} />
      <View style={styles.row}>
        <Text style={styles.title} maxFontSizeMultiplier={titleCap(t.settings.screenshotsTitle)}>
          {t.settings.screenshotsTitle}
        </Text>
        <Switch
          accessibilityLabel={t.settings.screenshotsSwitchLabel}
          value={on}
          disabled={!settings || saving}
          onValueChange={(enabled) => void toggle(enabled)}
          {...couleursInterrupteur(on)}
        />
      </View>
      <Text style={styles.body}>{described ? described.body : error === "read" ? t.settings.latestVideoUnavailable : t.settings.analyticsLoading}</Text>
      {described?.accessLeft ? <Text style={styles.body}>{t.settings.latestVideoAccessLeft}</Text> : null}
      {showOpenSettings ? (
        <Pressable onPress={() => void Linking.openSettings().catch(() => setError("open"))} accessibilityRole="link" style={withPressed(styles.link)}>
          <Text style={styles.linkLabel}>{t.settings.latestVideoOpenSettings}</Text>
        </Pressable>
      ) : null}
      {error === "save" ? <ErrorMessage style={styles.body}>{t.settings.latestVideoFailed}</ErrorMessage> : null}
      {error === "open" ? <ErrorMessage style={styles.body}>{t.settings.latestVideoOpenFailed}</ErrorMessage> : null}
    </>
  );
}

const styles = themedStyles(() => {
  const g = settingsGroupValues();
  return {
    row: g.row,
    title: g.rowTitle,
    body: g.hint,
    link: g.linkRow,
    linkLabel: g.link,
  };
});
