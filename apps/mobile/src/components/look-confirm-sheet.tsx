import { useRef } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { themedStyles } from "@/theme/themed-styles";

// La page look (lot « page look ») : la feuille de confirmation, à chaque
// création d'un lien (même forme que les feuilles des mentions,
// components/offer-mark.tsx) : ce que la page montre et ne montre pas, sa
// durée, où l'arrêter ; « Créer le lien » / « Annuler ».

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement (« Créer le lien » part une fois la
// feuille descendue).
export function LookConfirmSheet({ date, onConfirm, onClose }: { date: string; onConfirm: () => void; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet}>
      <Text style={styles.title} accessibilityRole="header">
        {t.look.sheetTitle}
      </Text>
      {/* Grand texte sur un petit écran : le texte défile, les boutons restent visibles. */}
      <ScrollView style={styles.scroll}>
        <Text style={styles.body}>{t.look.sheetBody(date)}</Text>
      </ScrollView>
      <Pressable style={styles.confirm} onPress={() => sheet.current?.close(onConfirm)} accessibilityRole="button" testID="look-creer">
        <Text style={styles.confirmLabel}>{t.look.confirm}</Text>
      </Pressable>
      <Pressable style={styles.cancel} onPress={() => sheet.current?.close()} accessibilityRole="button" testID="look-annuler">
        <Text style={styles.cancelLabel}>{t.look.cancel}</Text>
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
  title: { fontSize: font.body, fontWeight: "600", color: color.encre, textAlign: "center" },
  scroll: { maxHeight: 320 },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 21, marginTop: space.sm, textAlign: "center" },
  confirm: { marginTop: space.lg, minHeight: 48, borderRadius: radius.md, backgroundColor: color.vert, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  confirmLabel: { fontSize: font.body, fontWeight: "600", color: color.blanc, textAlign: "center" },
  cancel: { marginTop: space.sm, minHeight: 48, alignItems: "center", justifyContent: "center" },
  cancelLabel: { fontSize: font.body, color: color.encre },
}));
