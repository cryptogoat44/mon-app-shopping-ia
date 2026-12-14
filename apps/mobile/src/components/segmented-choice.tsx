import { Pressable, StyleSheet, Text, View } from "react-native";
import { color, font, radius, space } from "@/theme/tokens";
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
export function SegmentedChoice<V extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  compact = false,
}: {
  label: string;
  options: readonly { value: V; label: string }[];
  value: V | null;
  onChange: (value: V) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            aria-checked={selected}
            accessibilityLabel={option.label}
            disabled={disabled}
            onPress={() => (selected ? undefined : onChange(option.value))}
            hitSlop={compact ? COMPACT_HIT_SLOP : undefined}
            style={[styles.pill, compact ? styles.pillCompact : null, selected ? styles.pillActive : null]}
          >
            <Text style={[styles.pillLabel, compact ? styles.pillLabelCompact : null, selected ? styles.pillLabelActive : null]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** 32 pt dessinés + 6 pt au-dessus et au-dessous : 44 pt sous le doigt. */
const COMPACT_HIT_SLOP = { top: 6, bottom: 6 };

const styles = themedStyles(() => ({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  pill: {
    minHeight: 44,
    minWidth: 44,
    maxWidth: "100%",
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.filet,
    alignItems: "center",
    justifyContent: "center",
  },
  pillCompact: { minHeight: 32, paddingHorizontal: 12, paddingVertical: 0, borderWidth: StyleSheet.hairlineWidth },
  pillActive: { backgroundColor: color.vert, borderColor: color.vert },
  pillLabel: { fontSize: font.secondary, color: color.encre, textAlign: "center" },
  pillLabelCompact: { fontSize: font.caption },
  pillLabelActive: { color: color.blanc, fontWeight: "600" },
}));
