import { useState, type Ref } from "react";
import { Pressable, Text, TextInput, View, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { t } from "@/i18n";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { BAR_TEXT_MAX_SCALE } from "@/components/screen-header";
import { PlaceholderMeasure } from "@/components/placeholder-measure";
import { useInSheet } from "@/lib/in-sheet";
import { contentWidth, PLACEHOLDER_AIR, placeholderFor, SEARCH_FIELD, wordSafeMaxScale } from "@/lib/text-fit";
import { withPressed } from "@/theme/pressed";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { FieldSilk } from "@/components/silk";
import { themedStyles } from "@/theme/themed-styles";

// LE champ de recherche de l'app (version 6) : Spotter, le Fil, Messages, les Envies, les listes de membres, « Envoyer
// à… », les personnes à identifier. Avant, dix copies de 40 ou 44 pt, avec trois marges et deux tailles de texte.
// - Une capsule pleine de 44, sans bord : 16 pt, la loupe de 18 en gris, 8 pt, le texte de 16 (et le texte d'attente, de
//   la même taille, en gris), puis la croix qui efface, dans ses 44 pt, dès qu'il y a un mot.
// - `onActivate` : l'apparence du champ seulement ; le toucher ouvre la recherche en haut de l'écran (accueil de Spotter).
// - `placeholderShort` : le texte d'attente court, pris quand le long serait coupé (mesuré : placeholder-measure.tsx).
// - SearchCancel : « Annuler », à droite, 12 pt après le champ (l'écart est celui de la ligne qui les porte).
// Un champ de recherche n'a rien à remplir : jamais la bulle « Remplir » d'iOS, ni majuscule ni correction ; le clavier
// suit le thème de l'app (R12). Les libellés de VoiceOver, le focus et les noms de test viennent de l'écran.

export type SearchFieldProps = Omit<TextInputProps, "style" | "value" | "onChangeText" | "placeholder" | "placeholderTextColor" | "accessibilityLabel"> & {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  placeholderShort?: string;
  /** Le nom du champ pour VoiceOver. */
  accessibilityLabel: string;
  /** La croix ; absent : elle vide le champ (`onChangeText("")`). */
  onClear?: () => void;
  /** Le nom de la croix pour VoiceOver (« Effacer la recherche » par défaut). */
  clearLabel?: string;
  clearTestID?: string;
  onActivate?: () => void;
  inputRef?: Ref<TextInput>;
  /** Placement seulement : `flex: 1` dans une ligne avec « Annuler », les marges ailleurs. */
  style?: StyleProp<ViewStyle>;
};

export function SearchField({
  value,
  onChangeText,
  placeholder,
  placeholderShort,
  accessibilityLabel,
  accessibilityHint,
  onClear,
  clearLabel,
  clearTestID,
  onActivate,
  inputRef,
  style,
  testID,
  onFocus,
  onBlur,
  ...input
}: SearchFieldProps) {
  const { fontScale: deviceScale, width: windowWidth } = useWindowDimensions();
  // Plus grande taille du texte : il ne grandit que tant que chaque mot du plus court texte d'attente tient dans le champ
  // (« Rechercher » était coupé ; lib/text-fit.ts, jamais sous 1,4, aucun effet à la taille normale).
  const [fieldWidth, setFieldWidth] = useState(0);
  const cap = wordSafeMaxScale(placeholderShort ?? placeholder, font.button, (fieldWidth > 0 ? fieldWidth : contentWidth(windowWidth)) - SEARCH_FIELD.fixed - PLACEHOLDER_AIR);
  const fontScale = Math.min(deviceScale, cap);
  const measureField = (event: LayoutChangeEvent) => setFieldWidth(Math.floor(event.nativeEvent.layout.width));
  const inSheet = useInSheet();
  const [inputWidth, setInputWidth] = useState(0);
  const [longWidth, setLongWidth] = useState<number | null>(null);
  const waiting = placeholderShort ? placeholderFor(placeholder, placeholderShort, inputWidth, font.button, fontScale, longWidth) : placeholder;
  const measure = placeholderShort ? <PlaceholderMeasure text={placeholder} style={styles.input} onWidth={setLongWidth} maxFontSizeMultiplier={cap} /> : null;
  const loupe = (
    <View style={styles.loupe}>
      <SearchIcon size={SEARCH_FIELD.icon} tint={color.acier} />
    </View>
  );
  if (onActivate) {
    return (
      <Pressable style={[styles.field, inSheet ? styles.fieldInSheet : null, style]} onLayout={measureField} onPress={onActivate} accessibilityRole="search" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} testID={testID}>
        {value ? null : <FieldSilk text={waiting} textStyle={styles.input} left={SEARCH_FIELD.paddingLeft + SEARCH_FIELD.icon + SEARCH_FIELD.gap} maxFontSizeMultiplier={cap} />}
        {measure}
        {loupe}
        <Text style={[styles.input, value ? null : styles.waiting]} numberOfLines={1} maxFontSizeMultiplier={cap} onLayout={(event) => setInputWidth(event.nativeEvent.layout.width)}>
          {value || waiting}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.field, inSheet ? styles.fieldInSheet : null, style]} onLayout={measureField}>
      {value ? null : <FieldSilk text={waiting} textStyle={styles.input} left={SEARCH_FIELD.paddingLeft + SEARCH_FIELD.icon + SEARCH_FIELD.gap} maxFontSizeMultiplier={cap} />}
      {measure}
      {loupe}
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textContentType="none"
        autoComplete="off"
        importantForAutofill="no"
        returnKeyType="search"
        keyboardAppearance={getActiveScheme()}
        {...input}
        ref={inputRef}
        onFocus={onFocus}
        onBlur={onBlur}
        style={styles.input}
        maxFontSizeMultiplier={cap}
        value={value}
        onChangeText={onChangeText}
        placeholder={waiting}
        placeholderTextColor={color.acier}
        onLayout={placeholderShort ? (event) => setInputWidth(event.nativeEvent.layout.width) : undefined}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        testID={testID}
      />
      {value.length > 0 ? (
        <Pressable onPress={onClear ?? (() => onChangeText(""))} style={withPressed(styles.clear)} accessibilityRole="button" accessibilityLabel={clearLabel ?? t.wishlist.clearSearch} testID={clearTestID}>
          <CloseIcon size={SEARCH_FIELD.icon} filled tint={color.acier} cross={inSheet && getActiveScheme() === "dark" ? color.poseBloc : color.plinthe} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** « Annuler », à droite du champ. Une action de barre, plafonnée comme « Fermer » (elle prenait la place du champ à la
 * plus grande taille du texte) ; l'appui long la montre en grand. */
export function SearchCancel({ onPress, testID }: { onPress: () => void; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      style={withPressed(styles.cancel)}
      accessibilityRole="button"
      accessibilityLargeContentTitle={t.common.cancel}
      accessibilityShowsLargeContentViewer
      testID={testID}
    >
      <Text style={styles.cancelLabel} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
        {t.common.cancel}
      </Text>
    </Pressable>
  );
}

/** La hauteur du champ, à la taille normale du texte. */
export const SEARCH_FIELD_HEIGHT = size.touchTarget;

const styles = themedStyles(() => ({
  // Au moins 44, jamais une hauteur fixe : le champ grandit avec le texte.
  field: {
    overflow: "hidden",
    minHeight: SEARCH_FIELD_HEIGHT,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: SEARCH_FIELD.gap,
    paddingLeft: SEARCH_FIELD.paddingLeft,
    borderRadius: radius.field,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
  },
  // La nuit seulement (lib/in-sheet.ts) ; le jour, le gris de la page.
  fieldInSheet: getActiveScheme() === "dark" ? { backgroundColor: color.poseBloc } : {},
  // Touché, le champ ne prend aucun cadre, sur l'iPhone comme sur le site : le curseur, le clavier et « Annuler » disent
  // qu'on cherche (version 8, retour du fondateur ; l'anneau du navigateur est retiré dans app/+html.tsx).
  // Site à 320 pt : sans `minWidth: 0`, le champ garde sa largeur de navigateur et pousse la croix hors de l'écran ; la
  // loupe et la croix ne rétrécissent jamais.
  loupe: { flexShrink: 0 },
  input: { flex: 1, minWidth: 0, paddingVertical: space.sm, paddingRight: SEARCH_FIELD.paddingRight, fontSize: font.button, color: color.encre, outlineStyle: "solid", outlineWidth: 0 },
  waiting: { color: color.acier },
  clear: { flexShrink: 0, minWidth: size.touchTarget, minHeight: size.touchTarget, marginLeft: -SEARCH_FIELD.gap, alignItems: "center", justifyContent: "center" },
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center" },
  cancelLabel: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
}));
