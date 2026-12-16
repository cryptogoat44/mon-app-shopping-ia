import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, type StyleProp, type TextStyle } from "react-native";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Message d'erreur affiché à l'écran. Avant, les erreurs utilisaient le même
// gris que les libellés et n'étaient jamais annoncées aux lecteurs d'écran
// (audit Lot Q, A11Y-03). Ici : couleur d'erreur contrastée (AA), rôle
// « alerte » (web), zone annoncée (Android), annonce explicite (iOS).
// Charte d'homogénéité (croquis 26 « Un écran vide », validé par le fondateur le 16 décembre 2026) : l'état
// « erreur » d'un écran (components/empty-state.tsx) dit l'échec dans le texte de l'écran (`tone="plain"`), annoncé
// de la même façon ; les mots portent le sens, jamais la couleur seule (R22).
export function ErrorMessage({ children, style, tone = "error" }: { children: string; style?: StyleProp<TextStyle>; tone?: "error" | "plain" }) {
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(children);
  }, [children]);

  return (
    <Text style={[style, tone === "plain" ? styles.plain : styles.error]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      {children}
    </Text>
  );
}

const styles = themedStyles(() => ({
  error: { color: color.erreur },
  plain: { color: color.encre },
}));
