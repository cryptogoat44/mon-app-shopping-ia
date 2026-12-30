import { useState, type Ref } from "react";
import { Pressable, Text, TextInput, useWindowDimensions } from "react-native";
import { tryonText } from "@/i18n/tryon";
import { typeBirthDate } from "@/lib/birth-date-field";
import { contentWidth, lineValueStacked } from "@/lib/text-fit";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La date de naissance (croquis « accord », validé par le fondateur le 30 décembre 2026) : son nom à gauche, la date à droite, l'un
// sous l'autre dès qu'ils ne tiennent plus sur la ligne. Le même champ avant le premier essayage et avant un abonnement.

export function BirthDateField({ value, onChange, onFocusChange, problem, editable, inputRef }: { value: string; onChange: (next: string) => void; onFocusChange?: (focused: boolean) => void; /** Le refus de cette date, lu par VoiceOver. */ problem: string | null; editable: boolean; inputRef: { current: TextInput | null } }) {
  const [focused, setFocused] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const stacked = lineValueStacked(contentWidth(width) - 2 * space.page, fontScale, tryonText.age.label, tryonText.first.birthPlaceholder, space.md);
  const follow = (next: boolean) => {
    setFocused(next);
    onFocusChange?.(next);
  };
  return (
    // Toute la capsule ouvre le clavier ; VoiceOver ne lit que le champ, sous son nom.
    <Pressable onPress={() => inputRef.current?.focus()} accessible={false} style={[styles.field, stacked ? styles.fieldStacked : null, focused ? styles.fieldFocused : null, problem ? styles.fieldInvalid : null]}>
      <Text style={styles.label} accessible={false} accessibilityElementsHidden importantForAccessibility="no">
        {tryonText.age.label}
      </Text>
      <TextInput
        ref={inputRef as Ref<TextInput>}
        value={value}
        onChangeText={(typed) => onChange(typeBirthDate(value, typed))}
        onFocus={() => follow(true)}
        onBlur={() => follow(false)}
        editable={editable}
        placeholder={tryonText.first.birthPlaceholder}
        placeholderTextColor={color.acier}
        keyboardType="number-pad"
        keyboardAppearance={getActiveScheme()}
        textContentType="birthdate"
        autoComplete="off"
        accessibilityLabel={tryonText.age.label}
        accessibilityHint={problem ?? tryonText.first.birthPlaceholder}
        style={[styles.input, stacked ? styles.inputStacked : null]}
        testID="date-de-naissance"
      />
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // Le champ commun (components/text-field.tsx), avec son nom dedans.
  field: {
    minHeight: size.field,
    borderRadius: radius.field,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: getActiveScheme() === "dark" ? color.poseBloc : color.plinthe,
    backgroundColor: getActiveScheme() === "dark" ? color.poseBloc : color.plinthe,
    paddingHorizontal: space.page - 1,
    flexDirection: "row",
    alignItems: "center",
    columnGap: space.md,
  },
  fieldStacked: { flexDirection: "column", alignItems: "stretch", paddingTop: space.cell, paddingBottom: space.xs },
  fieldFocused: { borderColor: color.encre },
  fieldInvalid: { borderColor: color.erreur },
  label: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  input: { flex: 1, minWidth: 0, minHeight: size.touchTarget, fontSize: font.button, color: color.encre, textAlign: "right", fontVariant: ["tabular-nums"], outlineStyle: "solid", outlineWidth: 0 },
  inputStacked: { flex: 0, textAlign: "left" },
}));
