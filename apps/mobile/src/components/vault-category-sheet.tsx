import { Pressable, StyleSheet, Text } from "react-native";
import type { VaultCategory } from "@monapp/shared-types";
import { color, font, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { VAULT_CATEGORIES } from "@/lib/vault-labels";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";

/** « Dans quelle catégorie ? » avant d'ajouter une pièce au Vault : la même
 * feuille que l'écran des résultats (spot/result.tsx), pour la fiche d'une
 * envie (lot « Retrouver ses pièces »). */
export function VaultCategorySheet({
  visible,
  onClose,
  onChoose,
}: {
  visible: boolean;
  onClose: () => void;
  onChoose: (category: VaultCategory) => void;
}) {
  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer ; elle garde la place de la barre d'accueil de l'iPhone.
  return (
    <Sheet visible={visible} onClose={onClose} style={styles.sheet}>
      <Text style={styles.sheetTitle} accessibilityRole="header">
        {t.result.categoryTitle}
      </Text>
      {VAULT_CATEGORIES.map((category) => (
        <Pressable key={category} style={styles.sheetRow} onPress={() => onChoose(category)} accessibilityRole="button">
          <Text style={styles.sheetRowLabel}>{t.vaultLabels.categories[category]}</Text>
        </Pressable>
      ))}
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { paddingHorizontal: space.lg, paddingBottom: space.xl },
  sheetTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginBottom: space.sm },
  sheetRow: { minHeight: 48, justifyContent: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.filet },
  sheetRowLabel: { fontSize: font.body, color: color.encre },
}));
