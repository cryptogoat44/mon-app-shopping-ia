import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatDayMonth } from "@/lib/format";
import { localDay, type KeptMedia } from "@/lib/media-library-rules";
import { MOMENT_TRACES } from "@/lib/player-flags";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";

// « Mes vidéos » (build 7, lot « garder ») : la feuille qui confirme un
// retrait — une publication (appui long sur son affiche, croquis du circuit
// 4, écran 4) ou toutes (Réglages → Vos données). Même forme que la feuille
// « Effacer l'historique » (components/history-erase-sheet.tsx) : « Retirer »
// en couleur de danger, « Annuler » plein et gras, le bouton par défaut ; le
// titre en Bodoni, comme le croquis. Tout le reste (« Annuler », toucher hors
// de la feuille, retour d'Android) annule : rien n'est retiré sans ce bouton.
// Elle dit jusqu'à quand la publication reste gardée, et que l'historique reste.
// Build 9 (lot « traces », MOMENT_TRACES) : ce qui reste, c'est le lien et le moment spotté (plus aucun fichier).

export type MediaRemoveTarget = { scope: "one"; item: KeptMedia } | { scope: "all" };

/** Le titre, la phrase et le bouton de la feuille (règle pure, testée par la lecture du source). */
export function mediaRemoveText(target: MediaRemoveTarget, traces: boolean = MOMENT_TRACES): { title: string; body: string; confirm: string } {
  const library = t.retrouverPieces.library;
  if (target.scope === "all") return { title: traces ? library.traces.removeAllTitle : library.removeAllTitle, body: traces ? library.traces.removeAllBody : library.removeAllBody, confirm: traces ? library.traces.removeAllConfirm : library.removeAllConfirm };
  const date = formatDayMonth(localDay(target.item.expiresAt), getActiveLocale());
  return { title: library.removeTitle(target.item.kind), body: traces ? library.traces.removeBody(target.item.kind, date) : library.removeBody(target.item.kind, date), confirm: library.removeAction };
}

export function MediaRemoveSheet({ target, onConfirm, onClose }: { target: MediaRemoveTarget; onConfirm: () => void; onClose: () => void }) {
  const reduceMotion = useReduceMotion();
  const text = mediaRemoveText(target);
  return (
    <Modal visible transparent animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.common.close} />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.handle} />
        <Text style={styles.title} accessibilityRole="header">
          {text.title}
        </Text>
        {/* Grand texte sur un petit écran : le texte défile, les boutons restent visibles. */}
        <ScrollView style={styles.scroll}>
          <Text style={styles.body}>{text.body}</Text>
        </ScrollView>
        <Pressable style={styles.confirm} onPress={onConfirm} accessibilityRole="button" testID="retirer-video-confirmer">
          <Text style={styles.confirmLabel}>{text.confirm}</Text>
        </Pressable>
        <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button" testID="retirer-video-annuler">
          <Text style={styles.cancelLabel}>{t.retrouverPieces.library.cancel}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  backdrop: { flex: 1, backgroundColor: color.voile },
  sheet: {
    backgroundColor: color.porcelaine,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: color.filet, alignSelf: "center", marginTop: 9, marginBottom: space.sm },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.sm },
  scroll: { maxHeight: 320 },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 21, marginTop: space.sm },
  // Action destructrice nette, sans être le bouton plein : « Annuler » est le bouton par défaut (history-erase-sheet.tsx).
  confirm: { marginTop: space.lg, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  confirmLabel: { fontSize: font.body, fontWeight: "600", color: color.danger, textAlign: "center" },
  cancel: { marginTop: space.sm, minHeight: 48, borderRadius: radius.md, backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  cancelLabel: { fontSize: font.body, fontWeight: "600", color: color.encre, textAlign: "center" },
}));
