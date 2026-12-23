import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { getActiveLocale } from "@/i18n";
import { isQuietNotice, noticeText, type LimitsNotice } from "@/lib/search-limits";
import { useDayStart } from "@/lib/use-clock";
import { themedStyles } from "@/theme/themed-styles";

// Lot limites annoncées (2026-11-03) : Spotter en pause ou part du jour
// épuisée, dit AVANT de choisir une photo (accueil) ou de la cadrer — un
// encadré annoncé aux lecteurs d'écran, sans couleur d'erreur (rien n'a
// échoué). Les dernières recherches du jour (ou, lot quotas, du mois) : une
// ligne discrète.
export function SearchLimitsNotice({ notice, style }: { notice: LimitsNotice | null; style?: StyleProp<ViewStyle> }) {
  // Point 70 (même cause), puis point 74 des retours du build 12 : le jour de l'horloge commune (lib/use-clock.ts) ; le
  // compilateur React gardait sinon le texte du premier affichage. « Jusqu'à 14 h » ou « demain à 14 h » ne dépendent
  // que du jour en cours (lib/search-limits.ts, reopenWhen) : le texte suit à minuit, au retour sur l'écran et sur l'app.
  const now = useDayStart();
  const text = notice ? noticeText(notice, now, getActiveLocale()) : null;
  const spoken = text && !isQuietNotice(notice) ? [text.title, text.body].filter(Boolean).join(" ") : null;

  // VoiceOver ignore les zones annoncées (Android seulement) : dit une fois, à l'apparition.
  useEffect(() => {
    if (spoken && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  if (!notice || !text) return null;
  // Le style reçu (marges, place dans l'écran) est un style de bloc : il va sur
  // un conteneur, jamais sur le texte (la CI, avec les types de routes Expo, le refuse).
  if (isQuietNotice(notice))
    return (
      <View style={style}>
        <Text style={styles.low}>{text.title}</Text>
      </View>
    );
  return (
    <View style={[styles.box, style]} accessibilityLiveRegion="polite" testID="search-limits-notice">
      <Text style={styles.title} accessibilityRole="header">
        {text.title}
      </Text>
      {text.body ? <Text style={styles.body}>{text.body}</Text> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  // Charte (R27) : UN rayon pour les cartes et encadrés (radius.card, 12 ; croquis 28).
  box: { backgroundColor: color.surface, borderColor: color.filet, borderWidth: 1, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, marginTop: space.md },
  title: { fontSize: font.secondary, color: color.encre, fontWeight: "600", lineHeight: lineHeight.secondary },
  body: { fontSize: font.caption, color: color.acier, marginTop: space.xs, lineHeight: lineHeight.caption },
  low: { fontSize: font.caption, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.caption },
}));
