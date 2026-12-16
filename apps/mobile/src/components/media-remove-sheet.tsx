import { useRef } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatDayMonth } from "@/lib/format";
import { localDay, type KeptMedia } from "@/lib/media-library-rules";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { themedStyles } from "@/theme/themed-styles";

// « Mes vidéos » (build 7, lot « garder ») : la feuille qui confirme un
// retrait — une publication (appui long sur son affiche, croquis du circuit
// 4, écran 4) ou toutes (Réglages → Vos données). Même forme que la feuille
// « Effacer l'historique » (components/history-erase-sheet.tsx) : « Retirer »
// en couleur de danger, « Annuler » plein et gras, le bouton par défaut ; le
// titre en Bodoni, comme le croquis. Tout le reste (« Annuler », toucher hors
// de la feuille, retour d'Android) annule : rien n'est retiré sans ce bouton.
// Elle dit jusqu'à quand la publication reste gardée, et que l'historique reste.
// Build 9 (lot « traces », branché) : ce qui reste, c'est le lien et le moment spotté (plus aucun fichier).

export type MediaRemoveTarget = { scope: "one"; item: KeptMedia } | { scope: "all" };

/** Le titre, la phrase et le bouton de la feuille (règle pure, testée par la lecture du source). */
export function mediaRemoveText(target: MediaRemoveTarget): { title: string; body: string; confirm: string } {
  const library = t.retrouverPieces.library;
  if (target.scope === "all") return { title: library.traces.removeAllTitle, body: library.traces.removeAllBody, confirm: library.traces.removeAllConfirm };
  const date = formatDayMonth(localDay(target.item.expiresAt), getActiveLocale());
  return { title: library.removeTitle(target.item.kind), body: library.traces.removeBody(target.item.kind, date), confirm: library.removeAction };
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement (« Retirer » part une fois la feuille
// descendue).
export function MediaRemoveSheet({ target, onConfirm, onClose }: { target: MediaRemoveTarget; onConfirm: () => void; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  const text = mediaRemoveText(target);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet}>
      <Text style={styles.title} accessibilityRole="header">
        {text.title}
      </Text>
      {/* Grand texte sur un petit écran : le texte défile, les boutons restent visibles. */}
      <ScrollView style={styles.scroll}>
        <Text style={styles.body}>{text.body}</Text>
      </ScrollView>
      <Pressable style={styles.confirm} onPress={() => sheet.current?.close(onConfirm)} accessibilityRole="button" testID="retirer-video-confirmer">
        <Text style={styles.confirmLabel}>{text.confirm}</Text>
      </Pressable>
      <Pressable style={styles.cancel} onPress={() => sheet.current?.close()} accessibilityRole="button" testID="retirer-video-annuler">
        <Text style={styles.cancelLabel}>{t.retrouverPieces.library.cancel}</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: {
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.sm },
  scroll: { maxHeight: 320 },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 21, marginTop: space.sm },
  // Action destructrice nette, sans être le bouton plein : « Annuler » est le bouton par défaut (history-erase-sheet.tsx).
  confirm: { marginTop: space.lg, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  confirmLabel: { fontSize: font.body, fontWeight: "600", color: color.danger, textAlign: "center" },
  cancel: { marginTop: space.sm, minHeight: 48, borderRadius: radius.md, backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  cancelLabel: { fontSize: font.body, fontWeight: "600", color: color.encre, textAlign: "center" },
}));
