import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";

// « Aucune de ces propositions n'affiche de prix » (petit lot ; textes validés
// par le fondateur le 2026-10-21) : au-dessus des propositions, visible sans
// défilement, annoncé aux lecteurs d'écran (charte, règle 8). Il ne promet ni
// vente ni prix, et ne cache aucune proposition (charte, règle 4).
// Version 6 : sous la ligne du prix de la grande pièce, en deux textes de 13, sans cadre ; sans grande pièce (`alone`),
// en tête des propositions.
export function NoPriceNotice({ alone = false }: { alone?: boolean }) {
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(`${t.result.noPriceTitle} ${t.result.noPriceText}`);
  }, []);

  return (
    <View style={alone ? styles.alone : styles.box} accessibilityLiveRegion="polite" testID="no-price-notice">
      <Text style={styles.title} accessibilityRole="header">
        {t.result.noPriceTitle}
      </Text>
      <Text style={styles.text}>{t.result.noPriceText}</Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  box: { marginTop: space.xs },
  alone: { marginBottom: space.md },
  title: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  text: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
}));
