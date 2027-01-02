import { useId } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { SettingsLine } from "@/components/settings-rows";
import type { CounterLine } from "@/lib/formulas";
import { asOneWord, settingsRowTitleMaxScale, settingsValueStacked, stackedValueMaxScale } from "@/lib/text-fit";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** Un compteur de « Il vous reste » : son nom, ce qui reste, et une barre fine qui se vide. Un arrêt pour VoiceOver. */
export function CounterRow({ line }: { line: CounterLine }) {
  const { width, fontScale } = useWindowDimensions();
  // Le nom entier compte, pas son plus long mot : « Essais / photo » à côté de « 181 sur / 200 » se lirait mal.
  const stacked = settingsValueStacked(width, fontScale, asOneWord(line.title), line.value, false);
  return (
    <SettingsLine>
      <View style={styles.row} accessible accessibilityLabel={`${line.title}, ${line.spoken}`} testID={`compteur-${line.key}`}>
        <View style={stacked ? null : styles.words}>
          <Text style={styles.title} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, line.title)}>
            {line.title}
          </Text>
          <Text style={[styles.value, stacked ? null : styles.valueBeside]} maxFontSizeMultiplier={stackedValueMaxScale(width, line.value, false)}>
            {line.value}
          </Text>
        </View>
        {line.share === null ? null : <CounterBar share={line.share} />}
      </View>
    </SettingsLine>
  );
}

/** Dessiné une fois sur ce carré, puis étiré : react-native-svg ne recalcule pas un tracé déjà fait (components/notice-fill.tsx). */
const SIDE = 20;

/** Ce qui reste, dans le bronze du logo. */
function CounterBar({ share }: { share: number }) {
  const id = `compteur${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${share * 100}%` }]}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${SIDE} ${SIDE}`} preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={color.pointClair} />
              <Stop offset="1" stopColor={color.pointFonce} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width={SIDE} height={SIDE} fill={`url(#${id})`} />
        </Svg>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { minHeight: size.settingsRow, paddingHorizontal: space.md, paddingVertical: space.cell, gap: space.sm, justifyContent: "center" },
  words: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  title: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  value: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.acier },
  valueBeside: { textAlign: "right" },
  track: { height: 3, borderRadius: radius.full, backgroundColor: color.filet, overflow: "hidden" },
  fill: { height: "100%", borderRadius: radius.full, overflow: "hidden" },
}));
