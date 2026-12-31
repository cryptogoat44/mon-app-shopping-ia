import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, TextInput, View, useWindowDimensions, type TextInputProps, type TextStyle } from "react-native";
import { ArrowUpIcon } from "@/components/icons";
import { FieldSilk } from "@/components/silk";
import { useInSheet } from "@/lib/in-sheet";
import { contentWidth, sideBySideMaxScale } from "@/lib/text-fit";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, getActiveScheme, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Retour du fondateur sur le build 15 (point 9 : « on peut rendre tout ceci plus harmonieux » ; croquis validé le 28 décembre
// 2026) : une seule barre pour écrire un mot et l'envoyer, la même que dans Messages : la capsule, et le rond noir qui paraît
// dedans dès qu'on écrit. Elle remplace le champ et le grand bouton posés l'un sur l'autre, qui se ressemblaient.

const DISC = 40;
/** Du rond au bord de la capsule. */
const DISC_EDGE = 6;
/** Plusieurs lignes (`multiline`) : la capsule grandit jusqu'à six lignes, puis le texte défile dedans. */
const GROWN_MAX = 160;
const useNativeDriver = Platform.OS !== "web";
/** Site : une zone de texte part de deux lignes et ne grandit pas d'elle-même (comme dans Messages). */
const WEB_ONE_ROW = Platform.OS === "web" ? { rows: 1 } : null;
const WEB_GROWS = Platform.OS === "web" ? ({ fieldSizing: "content" } as unknown as TextStyle) : null;

export function WriteBar({
  label,
  value,
  onChangeText,
  onSend,
  sendLabel,
  ready,
  sending = false,
  testID,
  ...input
}: Omit<TextInputProps, "style" | "placeholder" | "value" | "onChangeText" | "onSubmitEditing" | "submitBehavior"> & {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  sendLabel: string;
  /** Ce qui est écrit peut partir : le rond paraît, et « OK » du clavier l'envoie. */
  ready: boolean;
  sending?: boolean;
}) {
  const inSheet = useInSheet();
  const grows = input.multiline === true;
  // À la plus grande taille du texte : le libellé reste entier sur sa ligne, à côté de la place du rond (comme le champ
  // commun, lib/text-fit.ts ; aucun effet à la taille normale).
  const { width: windowWidth } = useWindowDimensions();
  const [barWidth, setBarWidth] = useState(0);
  const textCap = sideBySideMaxScale(barWidth > 0 ? barWidth : contentWidth(windowWidth), [{ text: label, size: font.body, fixed: space.page + DISC + 2 * DISC_EDGE }]);
  const reduceMotion = useReduceMotion();
  const shown = ready || sending;
  const [rise] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    Animated.timing(rise, { toValue: shown ? 1 : 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
  }, [rise, shown]);
  const scale = useMemo(() => rise.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }), [rise]);
  return (
    <View style={[styles.bar, grows ? styles.barGrows : null, inSheet ? styles.barInSheet : null]} onLayout={(event) => setBarWidth(Math.floor(event.nativeEvent.layout.width))}>
      {value ? null : <FieldSilk text={label} textStyle={styles.words} left={space.page} maxFontSizeMultiplier={textCap} />}
      <TextInput
        {...input}
        {...(grows ? WEB_ONE_ROW : null)}
        value={value}
        onChangeText={onChangeText}
        maxFontSizeMultiplier={textCap}
        placeholder={label}
        placeholderTextColor={color.acier}
        accessibilityLabel={label}
        keyboardAppearance={getActiveScheme()}
        onSubmitEditing={ready && !grows ? onSend : undefined}
        // Envoyé, le clavier reste (un refus se corrige tout de suite) ; rien à envoyer, « OK » le ferme. Sur plusieurs
        // lignes, « retour » va à la ligne : seul le rond envoie.
        submitBehavior={grows ? "newline" : ready ? "submit" : "blurAndSubmit"}
        style={[styles.input, grows ? styles.inputGrows : null, grows ? WEB_GROWS : null]}
      />
      <Animated.View style={[grows ? styles.discGrows : null, { opacity: rise, transform: reduceMotion ? [] : [{ scale }] }]} pointerEvents={shown ? "auto" : "none"} accessibilityElementsHidden={!shown} importantForAccessibility={shown ? "auto" : "no-hide-descendants"}>
        <Pressable onPress={onSend} disabled={!ready || sending} hitSlop={space.xs} style={withPressed(styles.disc)} accessibilityRole="button" accessibilityLabel={sendLabel} accessibilityState={{ disabled: !ready, busy: sending }} testID={testID}>
          {sending ? <ActivityIndicator size="small" color={color.surAction} /> : <ArrowUpIcon size={20} tint={color.surAction} />}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  bar: { minHeight: size.field, flexDirection: "row", alignItems: "center", paddingLeft: space.page, paddingRight: DISC_EDGE, borderRadius: radius.field, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  barInSheet: getActiveScheme() === "dark" ? { backgroundColor: color.poseBloc } : {},
  barGrows: { alignItems: "flex-end" },
  words: { fontSize: font.body },
  input: { flex: 1, minWidth: 0, alignSelf: "stretch", minHeight: size.field, fontSize: font.body, color: color.encre, outlineStyle: "solid", outlineWidth: 0 },
  // (52 − 20) / 2 : la première ligne tombe où tombe celle d'une barre d'une ligne.
  inputGrows: { maxHeight: GROWN_MAX, paddingTop: 16, paddingBottom: 16, textAlignVertical: "top" },
  discGrows: { marginBottom: DISC_EDGE },
  disc: { width: DISC, height: DISC, borderRadius: radius.full, backgroundColor: color.action, alignItems: "center", justifyContent: "center" },
}));
