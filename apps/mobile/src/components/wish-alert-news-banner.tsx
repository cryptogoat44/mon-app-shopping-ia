import { Pressable, StyleSheet, Text, View } from "react-native";
import type { WishAlertNews } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { newsLine } from "@/lib/wish-alert-news";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { Button } from "@/components/button";
import { ChevronIcon } from "@/components/icons";
import { themedStyles } from "@/theme/themed-styles";

// Lot « alertes visibles » : le bandeau « 2 nouveautés » en tête de vos
// Envies. Chaque ligne dit le prix vu, son jour et sa boutique ; la toucher
// ouvre l'Envie. Texte libre de passer à la ligne (petits écrans, grand
// texte) ; « Masquer » le retire tout de suite. Rien sans nouveauté.
// Charte d'homogénéité (16 décembre 2026, règles R9, R22, R23, R31) : une carte posée sur la surface (coins de 12,
// comme les groupes des Réglages, croquis 28), jamais sur la plinthe, réservée aux photos (le gris secondaire n'y
// atteignait pas 4,5:1 en thème clair) ; « Masquer » est le bouton texte commun ; la flèche de chaque ligne est
// l'icône commune (plus un « › » écrit) ; une ligne touchée pâlit.
export function WishAlertNewsBanner({ items, onOpen, onHide }: { items: readonly WishAlertNews[]; onOpen: (item: WishAlertNews) => void; onHide: () => void }) {
  if (items.length === 0) return null;
  const locale = getActiveLocale();
  return (
    <View style={styles.wrap}>
      <View style={styles.box} testID="bandeau-nouveautes">
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">
            {t.wishAlerts.newsTitle(items.length)}
          </Text>
          <Button variant="tertiary" label={t.wishAlerts.newsHide} onPress={onHide} accessibilityLabel={t.wishAlerts.newsHideLabel} testID="masquer-nouveautes" style={styles.hide} />
        </View>
        <Text style={styles.source}>{t.wishAlerts.newsSource}</Text>
        {items.map((item) => {
          const line = newsLine(item, locale);
          return (
            <Pressable
              key={item.id}
              onPress={() => onOpen(item)}
              style={withPressed(styles.line)}
              accessibilityRole="link"
              accessibilityLabel={line}
              accessibilityHint={t.wishAlerts.newsOpenHint}
              testID="ligne-nouveaute"
            >
              <Text style={styles.lineText}>{line}</Text>
              <View accessible={false}>
                <ChevronIcon direction="right" size={16} tint={color.acier} />
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  // En tête de la grille des Envies : ses marges sont celles de la liste.
  wrap: { paddingTop: space.sm, paddingBottom: space.xs },
  box: {
    paddingHorizontal: space.md,
    paddingTop: space.xs,
    paddingBottom: space.xs,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
    borderColor: color.filet,
  },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: size.touchTarget },
  title: { flex: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // Le bouton texte rejoint le bord droit de la carte (sa marge intérieure dépasse dans celle de la carte).
  hide: { marginRight: -space.sm },
  source: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.xs },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: size.touchTarget, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  lineText: { flex: 1, flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
}));
