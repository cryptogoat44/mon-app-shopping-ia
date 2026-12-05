import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { t } from "@/i18n";
import { removeAll } from "@/lib/media-library";
import { megabytes } from "@/lib/media-library-rules";
import { useKeptMedia } from "@/lib/use-media-library";
import { useToast } from "@/lib/toast-context";
import { settingsGroup } from "@/components/settings-group";
import { MediaRemoveSheet } from "@/components/media-remove-sheet";

// Réglages → Vos données : « Retirer toutes les vidéos gardées » (build 7,
// lot « garder »), avec dessous combien de publications et quelle place, sur
// ce téléphone seulement. Rien du tout (ni la ligne, ni son filet) tant que
// rien n'est gardé, et jamais sur le site. La même feuille que l'appui long
// de « Mes vidéos » ; l'historique des recherches ne change pas.
export function MediaLibrarySetting() {
  const { items, userId } = useKeptMedia();
  const { showToast } = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (items.length === 0 || !userId) return null;
  const bytes = items.reduce((sum, item) => sum + item.bytes, 0);

  async function confirm(owner: string) {
    setAsking(false);
    setBusy(true);
    await removeAll(owner, "all");
    setBusy(false);
    showToast(t.retrouverPieces.library.removedAll);
  }

  return (
    <>
      <View style={settingsGroup.divider} />
      <Pressable accessibilityRole="button" onPress={() => setAsking(true)} disabled={busy} accessibilityState={{ disabled: busy, busy }} style={settingsGroup.linkRow} testID="reglages-retirer-videos">
        <Text style={settingsGroup.link}>{t.retrouverPieces.library.settingsEntry}</Text>
      </Pressable>
      <Text style={settingsGroup.hint}>{t.retrouverPieces.library.settingsHint(items.length, megabytes(bytes))}</Text>
      {asking ? <MediaRemoveSheet target={{ scope: "all" }} onConfirm={() => void confirm(userId)} onClose={() => setAsking(false)} /> : null}
    </>
  );
}
