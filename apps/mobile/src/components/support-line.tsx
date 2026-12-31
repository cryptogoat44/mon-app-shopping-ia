import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronIcon, iconEdge } from "@/components/icons";
import { NoticeDot } from "@/components/notice-fill";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** L'heure grandit moins que le sujet, qui garde la place (comme dans Messages). */
const WHEN_MAX_SCALE = 1.6;

/** Une ligne de « Nous écrire » (croquis validé par le fondateur le 31 décembre 2026) : un sujet à choisir (« › ») ou une
 * conversation déjà commencée (`when` : sa date, à la place du signe). Dans ActionLines, qui coupe le premier filet. */
export function SupportLine({
  label,
  detail,
  excerpt,
  when,
  unread = false,
  spoken,
  onPress,
  testID,
}: {
  label: string;
  /** Ce que couvre le sujet, en entier. */
  detail?: string;
  /** Le début du dernier message, sur une ligne. */
  excerpt?: string;
  when?: string;
  unread?: boolean;
  spoken?: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <View>
      <Pressable
        {...listRowPress}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={spoken ?? [label, detail].filter(Boolean).join(", ")}
        testID={testID}
        style={({ pressed }) => [styles.row, detail ? styles.rowDetailed : null, pressed ? pressedStyle : null]}
      >
        <View style={styles.words}>
          <View style={styles.top}>
            <Text style={[styles.label, detail ? styles.labelDetailed : null]}>{label}</Text>
            {unread ? <NoticeDot /> : null}
          </View>
          {detail ? <Text style={styles.detail}>{detail}</Text> : null}
          {excerpt ? (
            <Text style={styles.detail} numberOfLines={1}>
              {excerpt}
            </Text>
          ) : null}
        </View>
        {when === undefined ? (
          <View style={styles.next}>
            <ChevronIcon direction="right" size={16} tint={color.acier} />
          </View>
        ) : (
          <Text style={styles.when} maxFontSizeMultiplier={WHEN_MAX_SCALE}>
            {when}
          </Text>
        )}
      </Pressable>
      <View pointerEvents="none" style={styles.divider} />
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { minHeight: size.settingsRow, paddingVertical: space.cell, flexDirection: "row", alignItems: "center", gap: space.cell },
  rowDetailed: { paddingVertical: 14 },
  words: { flex: 1, minWidth: 0 },
  top: { flexDirection: "row", alignItems: "center", gap: space.sm },
  label: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  labelDetailed: { fontSize: font.button, lineHeight: lineHeight.button },
  detail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  when: { alignSelf: "flex-start", marginTop: 2, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Le signe finit sur la marge par son dessin, pas par sa boîte (comme components/action-line.tsx).
  next: { marginRight: -iconEdge("next", 16) },
  divider: { position: "absolute", top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
}));
