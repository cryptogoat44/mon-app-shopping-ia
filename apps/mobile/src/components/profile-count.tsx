import { Text } from "react-native";
import { color, font, lineHeight, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** Un compteur du profil (« 1 532 abonnés »), le sien et celui d'un ami : le nombre à l'encre en demi-gras, le mot en gris.
 * Le nombre garde l'espace de ses milliers. VoiceOver lit la phrase entière. */
export function ProfileCount({ text, maxFontSizeMultiplier }: { text: string; maxFontSizeMultiplier?: number }) {
  const number = /^[\d\s.,]*\d/.exec(text)?.[0] ?? "";
  return (
    <Text style={styles.word} maxFontSizeMultiplier={maxFontSizeMultiplier}>
      <Text style={styles.number}>{number}</Text>
      {text.slice(number.length)}
    </Text>
  );
}

const styles = themedStyles(() => ({
  word: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  number: { fontWeight: weight.semibold, color: color.encre },
}));
