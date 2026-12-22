import { useRef } from "react";
import { ScrollView, Text, View } from "react-native";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { themedStyles } from "@/theme/themed-styles";

// La page look (lot « page look ») : la feuille de confirmation, à chaque
// création d'un lien (même forme que les feuilles des mentions,
// components/offer-mark.tsx) : ce que la page montre et ne montre pas, sa
// durée, où l'arrêter ; « Créer le lien » / « Annuler ».

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement (« Créer le lien » part une fois la
// feuille descendue).
// Charte d'homogénéité (croquis 27 « La feuille type » et R9 ; décision du fondateur du 16 décembre 2026) : le titre
// centré de la feuille commune, puis en bas le bouton principal commun et « Annuler » en texte seul.
export function LookConfirmSheet({ date, onConfirm, onClose }: { date: string; onConfirm: () => void; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  const footer = (
    <View style={styles.footer}>
      <Button label={t.look.confirm} onPress={() => sheet.current?.close(onConfirm)} fullWidth testID="look-creer" />
      <Button variant="tertiary" label={t.look.cancel} onPress={() => sheet.current?.close()} testID="look-annuler" />
    </View>
  );
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={t.look.sheetTitle} footer={footer}>
      {/* Grand texte sur un petit écran : le texte défile, les boutons restent visibles. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Text style={styles.body}>{t.look.sheetBody(date)}</Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 20 pt de marge (croquis 27).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  scroll: { maxHeight: 320 },
  scrollContent: { paddingHorizontal: space.page },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "center" },
  footer: { alignItems: "center", gap: space.xs },
}));
