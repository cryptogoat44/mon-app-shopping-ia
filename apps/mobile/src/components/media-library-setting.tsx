import { useState } from "react";
import { t } from "@/i18n";
import { removeAll } from "@/lib/media-library";
import { useKeptMedia } from "@/lib/use-media-library";
import { useToast } from "@/lib/toast-context";
import { SettingsRow } from "@/components/settings-rows";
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
      <SettingsRow
        title={t.retrouverPieces.library.traces.settingsEntry}
        footnote={t.retrouverPieces.library.traces.settingsHint(items.length)}
        onPress={() => setAsking(true)}
        sign="none"
        destructive
        busy={busy}
        testID="reglages-retirer-videos"
      />
      {asking ? <MediaRemoveSheet target={{ scope: "all" }} onConfirm={() => void confirm(userId)} onClose={() => setAsking(false)} /> : null}
    </>
  );
}
