import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Choix exclusif en pastilles (lot 3 : langue, apparence). Annoncé comme un
// groupe de boutons radio ; chaque pastille fait au moins 44 pt de haut.
// Lot 2 (Vault) : `value` à null tant que rien n'est choisi (catégorie d'une
// pièce à ajouter) ; `disabled` pendant un envoi. Sur le site, l'état coché
// passe par aria-checked : react-native-web ignore accessibilityState.
// Lot « propositions » : une pastille ne dépasse jamais la largeur de l'écran
// (maxWidth) ; un long libellé (nom d'une pièce, texte agrandi) passe à la ligne.
// Build 11 (croquis 16 « Premier écran », 14 décembre 2026) : `compact`, des pastilles de 32 pt dessinées, dont la
// zone de toucher garde 44 pt (hitSlop).
// Charte d'homogénéité (R14, 16 décembre 2026 : « une application homogène… ») : ajout compatible pour les onglets
// du Profil (Vault · Lifestyle · Envies) : une pastille peut porter son nom pour VoiceOver (`accessibilityLabel`) et
// une petite marque après son libellé (`badge`, ex. la pastille des nouveautés des Envies). Sans eux : inchangé.
// Charte (R17, R23) : changer de choix donne le petit toucher de la barre d'onglets (iPhone seulement, jamais au
// choix déjà pris) ; la pastille touchée pâlit comme tout ce qui se touche. Les écrans n'ont plus à le faire.
export function SegmentedChoice<V extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  compact = false,
  block = false,
  maxFontSizeMultiplier,
}: {
  label: string;
  options: readonly { value: V; label: string; accessibilityLabel?: string; badge?: ReactNode }[];
  value: V | null;
  onChange: (value: V) => void;
  disabled?: boolean;
  compact?: boolean;
  /** Les choix dans un seul bloc clair, sur une ligne (la langue, posée sur l'eau du premier écran, dont il prend l'ivoire). */
  block?: boolean;
  /** Le plafond de taille des libellés (un écran qui sait la place de la rangée : le premier écran, recette AX5). */
  maxFontSizeMultiplier?: number;
}) {
  return (
    <View style={block ? [styles.row, styles.rowBlock] : styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            aria-checked={selected}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            disabled={disabled}
            onPress={() => {
              if (selected) return;
              if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
              onChange(option.value);
            }}
            hitSlop={compact ? COMPACT_HIT_SLOP : undefined}
            style={({ pressed }) => [
              styles.pill,
              compact ? styles.pillCompact : null,
              block ? styles.pillBlock : null,
              selected ? styles.pillActive : null,
              option.badge ? styles.pillWithBadge : null,
              pressed && !selected ? pressedStyle : null,
            ]}
          >
            <Text style={[styles.pillLabel, compact ? styles.pillLabelCompact : null, selected ? styles.pillLabelActive : null, selected && block ? styles.pillLabelBlock : null]} maxFontSizeMultiplier={maxFontSizeMultiplier}>
              {option.label}
            </Text>
            {option.badge ? (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {option.badge}
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** 32 pt dessinés + 6 pt au-dessus et au-dessous : 44 pt sous le doigt. */
const COMPACT_HIT_SLOP = { top: 6, bottom: 6 };

/** Version 6 : des capsules ; un libellé agrandi sur deux lignes garde ce même arrondi doux. */
const PILL_RADIUS = { regular: size.touchTarget / 2, compact: 16 };

const styles = themedStyles(() => ({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  rowBlock: { flexWrap: "nowrap", gap: 2, padding: 3, borderRadius: PILL_RADIUS.compact + 3, borderCurve: "continuous", backgroundColor: color.eauSurface, boxShadow: "0 0 0 0.5px " + color.filet + ", 0 4px 14px " + color.ombreDouce },
  pill: {
    minHeight: 44,
    minWidth: 44,
    maxWidth: "100%",
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: PILL_RADIUS.regular,
    borderCurve: "continuous",
    backgroundColor: color.pose,
    alignItems: "center",
    justifyContent: "center",
  },
  pillCompact: { minHeight: 32, paddingHorizontal: 14, paddingVertical: 0, borderRadius: PILL_RADIUS.compact },
  pillBlock: { backgroundColor: "transparent" },
  pillActive: { backgroundColor: color.vert },
  pillWithBadge: { flexDirection: "row", gap: space.xs },
  pillLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, textAlign: "center" },
  pillLabelCompact: { fontSize: font.caption, lineHeight: lineHeight.caption },
  pillLabelActive: { color: color.blanc, fontWeight: weight.semibold },
  pillLabelBlock: { color: color.eau },
}));
