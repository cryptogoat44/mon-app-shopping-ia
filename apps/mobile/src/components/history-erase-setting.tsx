import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { t } from "@/i18n";
import { useToast } from "@/lib/toast-context";
import { deleteAllSearches, eraseMessage, useHistoryEraseAvailable } from "@/lib/history-erase";
import { useAuth } from "@/lib/auth-context";
import { removeAll } from "@/lib/media-library";
import { settingsGroup } from "@/components/settings-group";
import { HistoryEraseSheet } from "@/components/history-erase-sheet";

// Réglages → Vos données : « Effacer l'historique des recherches » (lot
// « effacer l'historique »). La même feuille que le lien « Effacer » de
// l'accueil. Rien du tout (ni la ligne, ni son filet) tant que le serveur n'a
// pas dit « disponible » (migration 0059). L'accueil relit l'historique à
// chaque retour sur Spotter : il le trouve vide, sans rien d'autre à faire.
export function HistoryEraseSetting() {
  const available = useHistoryEraseAvailable();
  const { showToast } = useToast();
  const userId = useAuth().session?.user.id ?? null;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!available) return null;

  async function confirm() {
    setAsking(false);
    setBusy(true);
    const result = await deleteAllSearches();
    // Build 7, lot « garder » (décision B du fondateur) : l'historique effacé emporte « Mes vidéos ».
    if (result === "done" && userId) await removeAll(userId, "history").catch(() => {});
    setBusy(false);
    showToast(eraseMessage("all", result), result === "done" ? undefined : { durationMs: 4000 });
  }

  return (
    <>
      <View style={settingsGroup.divider} />
      <Pressable accessibilityRole="button" onPress={() => setAsking(true)} disabled={busy} accessibilityState={{ disabled: busy, busy }} style={settingsGroup.linkRow} testID="reglages-effacer-historique">
        <Text style={settingsGroup.link}>{t.retrouverPieces.eraseSettingsEntry}</Text>
      </Pressable>
      {asking ? <HistoryEraseSheet scope="all" onConfirm={() => void confirm()} onClose={() => setAsking(false)} /> : null}
    </>
  );
}
