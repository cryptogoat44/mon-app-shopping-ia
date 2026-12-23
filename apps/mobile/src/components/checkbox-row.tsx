import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { CheckIcon } from "@/components/icons";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Case à cocher avec son libellé (consentements : inscription, nouvelle
// version des conditions). Toute la ligne est touchable.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// - le contour de la case vide est en acier : 3:1 au moins sur le fond, dans les deux thèmes (R22 ; le filet d'avant
//   faisait 1,2:1, la case vide se voyait à peine) ; cochée, pleine à l'accent ;
// - la coche est l'icône commune (components/icons.tsx, R31), plus un « ✓ » de texte ;
// - la ligne fait 44 pt sous le doigt (R13), sans zone agrandie qui déborderait sur la ligne voisine ; touchée, elle
//   pâlit (R23).
export const CHECKBOX_SIZE = 22;

export function CheckboxRow({
  label,
  checked,
  onToggle,
  style,
  maxFontSizeMultiplier,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  style?: StyleProp<ViewStyle>;
  /** Texte très grand : le plafond qui garde entier le mot le plus long du libellé. */
  maxFontSizeMultiplier?: number;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, style, pressed ? pressedStyle : null]}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      aria-checked={checked}
      accessibilityLabel={label}
    >
      <View style={[styles.box, checked ? styles.boxChecked : null]}>{checked ? <CheckIcon size={15} tint={color.blanc} /> : null}</View>
      <Text style={styles.label} maxFontSizeMultiplier={maxFontSizeMultiplier}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // 11 + 22 + 11 : 44 pt pour une ligne ; un long libellé passe à la ligne, la case reste en face de sa première ligne.
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.cell, minHeight: size.touchTarget, paddingVertical: (size.touchTarget - CHECKBOX_SIZE) / 2 },
  box: {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    borderRadius: 7,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: color.acier,
    alignItems: "center",
    justifyContent: "center",
  },
  boxChecked: { backgroundColor: color.vert, borderColor: color.vert },
  label: { flex: 1, minWidth: 0, fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: (CHECKBOX_SIZE - lineHeight.caption) / 2 },
}));
