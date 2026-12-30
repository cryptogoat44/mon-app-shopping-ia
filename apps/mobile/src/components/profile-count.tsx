import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { getActiveLocale } from "@/i18n";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** Un compteur : le nombre (null : pas encore lu ; sa place reste vide, jamais un zéro), son mot, ce que VoiceOver lit d'un seul
 * arrêt ; `onPress` : il ouvre sa liste. */
export type ProfileStat = { value: number | null; label: string; accessibilityLabel: string; onPress?: () => void; testID?: string };

/** Les compteurs du profil, le sien (Publications, Achats, Abonnés, Abonnements) et celui d'un ami : le nombre au-dessus de
 * son mot, à parts égales sur la largeur, comme dans l'app d'aujourd'hui (version 8 ; la version 6 en avait retiré deux).
 * Au très grand texte, ils passent à la ligne sans couper un mot. */
export function ProfileStats({ items }: { items: readonly ProfileStat[] }) {
  const large = useWindowDimensions().fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  return (
    <View style={[styles.row, large ? styles.rowLarge : null]}>
      {items.map((item) => {
        const content = (
          <>
            <Text style={styles.number}>{item.value === null ? "\u00A0" : item.value.toLocaleString(getActiveLocale())}</Text>
            <Text style={styles.word}>{item.label}</Text>
          </>
        );
        return item.onPress ? (
          <Pressable key={item.label} onPress={item.onPress} style={withPressed(styles.item)} accessibilityRole="link" accessibilityLabel={item.accessibilityLabel} testID={item.testID}>
            {content}
          </Pressable>
        ) : (
          <View key={item.label} style={styles.item} accessible accessibilityLabel={item.accessibilityLabel} testID={item.testID}>
            {content}
          </View>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.sm },
  rowLarge: { justifyContent: "flex-start", columnGap: space.lg },
  item: { flexGrow: 1, flexShrink: 0, flexBasis: "auto", minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  number: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  word: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
