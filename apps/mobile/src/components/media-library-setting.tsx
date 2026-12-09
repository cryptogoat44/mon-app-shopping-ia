import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { t } from "@/i18n";
import { removeAll } from "@/lib/media-library";
import { useKeptMedia } from "@/lib/use-media-library";
import { useToast } from "@/lib/toast-context";
import { settingsGroup } from "@/components/settings-group";
import { MediaRemoveSheet } from "@/components/media-remove-sheet";

// Réglages → Vos données : « Retirer toutes les vidéos gardées » (build 7,
// lot « garder »), avec dessous combien de publications et quelle place, sur
// ce téléphone seulement. Rien du tout (ni la ligne, ni son filet) tant que
// rien n'est gardé, et jamais sur le site. La même feuille que l'appui long
// de « Mes vidéos » ; l'historique des recherches ne change pas.
// Build 9 (lot « traces », branché) : « Vider Mes vidéos » (liens et moments spottés, plus aucun fichier).
export function MediaLibrarySetting() {
  const { items, userId } = useKeptMedia();
  const { showToast } = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (items.length === 0 || !userId) return null;

  async function confirm(owner: string) {
    setAsking(false);
    setBusy(true);
    await removeAll(owner, "all");
    setBusy(false);
    showToast(t.retrouverPieces.library.traces.removedAll);
  }

  return (
    <>
      <View style={settingsGroup.divider} />
      <Pressable accessibilityRole="button" onPress={() => setAsking(true)} disabled={busy} accessibilityState={{ disabled: busy, busy }} style={settingsGroup.linkRow} testID="reglages-retirer-videos">
        <Text style={settingsGroup.link}>{t.retrouverPieces.library.traces.settingsEntry}</Text>
      </Pressable>
      <Text style={settingsGroup.hint}>{t.retrouverPieces.library.traces.settingsHint(items.length)}</Text>
      {asking ? <MediaRemoveSheet target={{ scope: "all" }} onConfirm={() => void confirm(userId)} onClose={() => setAsking(false)} /> : null}
    </>
  );
}
