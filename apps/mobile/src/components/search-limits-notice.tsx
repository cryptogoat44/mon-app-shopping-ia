import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { Link } from "expo-router";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { ChevronIcon } from "@/components/icons";
import { LinkPressable } from "@/components/link-pressable";
import { isQuietNotice, noticeText, type LimitsNotice } from "@/lib/search-limits";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useDayStart } from "@/lib/use-clock";
import { themedStyles } from "@/theme/themed-styles";

// Lot limites annoncées (2026-11-03) : Spotter en pause ou part du jour
// épuisée, dit AVANT de choisir une photo (accueil) ou de la cadrer — un
// encadré annoncé aux lecteurs d'écran, sans couleur d'erreur (rien n'a
// échoué). Les dernières recherches du jour (ou, lot quotas, du mois) : une
// ligne discrète. Formules : le compteur du mois d'un compte gratuit, toujours là (SearchCounter).
// `room` : garder la place du compteur, le temps de lire celui du mois qui commence.
export function SearchLimitsNotice({ notice, room = false, style }: { notice: LimitsNotice | null; room?: boolean; style?: StyleProp<ViewStyle> }) {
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

  if (!notice || !text)
    return room ? (
      <View style={style}>
        <View style={styles.counter} />
      </View>
    ) : null;
  if (notice.kind === "counter") return <SearchCounter label={text.title} today={notice.today === null ? null : noticeText({ kind: "low", remaining: notice.today }, now, getActiveLocale()).title} style={style} />;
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

/** « 212 recherches restantes › » (croquis « spotter » validé par le fondateur le 30 décembre 2026) : le compteur du mois,
 * qui mène à « Ma formule ». `today` : la part du jour, plus petite, dite juste au-dessus. */
function SearchCounter({ label, today, style }: { label: string; today: string | null; style?: StyleProp<ViewStyle> }) {
  const { width } = useWindowDimensions();
  return (
    <View style={style}>
      {today ? <Text style={styles.low}>{today}</Text> : null}
      <Link href="/ma-formule" asChild>
        <LinkPressable accessibilityRole="link" accessibilityLabel={label} accessibilityHint={t.searchLimits.month.counterHint} style={styles.counter} testID="compteur-recherches">
          <View style={styles.counterLine}>
            <Text style={styles.counterLabel} maxFontSizeMultiplier={wordSafeMaxScale(label, font.caption, contentWidth(width) - CHEVRON - space.xs)}>
              {label}
            </Text>
            <ChevronIcon direction="right" size={CHEVRON} tint={color.acier} />
          </View>
        </LinkPressable>
      </Link>
    </View>
  );
}

const CHEVRON = 14;

const styles = themedStyles(() => ({
  // Charte (R27) : UN rayon pour les cartes et encadrés (radius.card, 12 ; croquis 28).
  box: { backgroundColor: color.surface, borderColor: color.filet, borderWidth: 1, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, marginTop: space.md },
  title: { fontSize: font.secondary, color: color.encre, fontWeight: "600", lineHeight: lineHeight.secondary },
  body: { fontSize: font.caption, color: color.acier, marginTop: space.xs, lineHeight: lineHeight.caption },
  low: { fontSize: font.caption, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.caption },
  // 44 pt sous le doigt ; la zone suit le texte, pas toute la largeur.
  counter: { minHeight: size.touchTarget, alignSelf: "flex-start", justifyContent: "center" },
  counterLine: { flexDirection: "row", alignItems: "center", gap: space.xs },
  counterLabel: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"] },
}));
