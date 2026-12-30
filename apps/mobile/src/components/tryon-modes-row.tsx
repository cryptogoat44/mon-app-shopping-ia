import { Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { tryonLiveText } from "@/i18n/tryon-live";
import { TAB_ROLE } from "@/lib/accessibility";
import { SYSTEM_FONT_MARGIN, wordWidthEm } from "@/lib/text-fit";
import type { CabinMode } from "@/lib/tryon-modes";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Photo · Vidéo · Miroir », tout en bas de la cabine (croquis validés par le fondateur le 30 décembre 2026) : une capsule sur
// le mode choisi, les autres en gris. Toujours sur une ligne : en très grand texte, les mots s'arrêtent de grandir avant de
// sortir de l'écran. Posée sur le noir de la cabine, le jour comme la nuit.

const GAP = space.xs;

/** Le plafond des trois mots, d'après la largeur de l'écran ; jamais sous 1,4 (lib/text-fit.ts). */
function rowMaxScale(width: number, labels: readonly string[]): number {
  const free = width - 2 * space.sm - labels.length * 2 * space.page - (labels.length - 1) * GAP;
  const words = labels.reduce((sum, label) => sum + wordWidthEm(label), 0) * font.secondary * SYSTEM_FONT_MARGIN;
  return Math.max(1.4, free / words);
}

export function TryonModesRow({ modes, value, onChange }: { modes: readonly CabinMode[]; value: CabinMode; onChange: (mode: CabinMode) => void }) {
  const { width } = useWindowDimensions();
  const names = tryonLiveText.modes;
  const cap = rowMaxScale(width, modes.map((mode) => names[mode]));
  return (
    <View style={styles.row} accessibilityRole={Platform.OS === "ios" ? undefined : "tablist"} accessibilityLabel={names.label} testID="facon-d-essayer">
      {modes.map((mode) => {
        const chosen = mode === value;
        return (
          <Pressable
            key={mode}
            onPress={() => {
              if (chosen) return;
              if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
              onChange(mode);
            }}
            accessibilityRole={TAB_ROLE}
            accessibilityState={{ selected: chosen }}
            accessibilityLabel={names[mode]}
            accessibilityHint={chosen ? undefined : names.label}
            style={withPressed([styles.cell, chosen ? styles.cellChosen : null])}
            testID={`mode-${mode}`}
          >
            <Text style={[styles.label, chosen ? styles.labelChosen : null]} numberOfLines={1} maxFontSizeMultiplier={cap}>
              {names[mode]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row", justifyContent: "center", gap: GAP, paddingHorizontal: space.sm, paddingVertical: space.sm },
  cell: { minHeight: size.touchTarget, justifyContent: "center", paddingHorizontal: space.page, borderRadius: radius.full, borderCurve: "continuous" },
  cellChosen: { backgroundColor: color.capsule },
  label: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.brume },
  labelChosen: { color: color.surNuit, fontWeight: weight.semibold },
}));
