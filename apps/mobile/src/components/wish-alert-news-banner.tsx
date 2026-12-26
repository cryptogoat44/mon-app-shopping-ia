import { Pressable, Text, View, useWindowDimensions } from "react-native";
import type { WishAlertNews } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { newsDetail, newsLine } from "@/lib/wish-alert-news";
import { ChevronIcon, iconEdge } from "@/components/icons";
import { PieceTile } from "@/components/piece-tile";
import { SectionTitle } from "@/components/section-title";
import { listRowPress, withPressed } from "@/theme/pressed";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Lot « alertes visibles » : les nouveautés en tête de vos Envies. Chaque ligne dit la pièce, le prix vu, son jour et sa
// boutique ; la toucher ouvre l'Envie. « Masquer » les retire tout de suite. Rien sans nouveauté.
// Version 6 : une partie comme une autre (titre, lignes), sans cadre ; la photo de l'envie, son nom, la phrase d'Activité
// (« 245 €, 15 % sous votre seuil de 289 € »), puis le jour et la boutique en gris.

/** La photo d'une envie déjà lue ; null : la ligne sans photo. */
export interface NewsPhoto {
  imageUrl: string;
  imageHdUrl?: string | null;
  edgeColor?: string | null;
}

export function WishAlertNewsBanner({
  items,
  photoOf,
  onOpen,
  onHide,
  first = false,
}: {
  items: readonly WishAlertNews[];
  photoOf?: (item: WishAlertNews) => NewsPhoto | null;
  onOpen: (item: WishAlertNews) => void;
  onHide: () => void;
  /** Rien au-dessus : pas de vide avant le titre. */
  first?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  if (items.length === 0) return null;
  const locale = getActiveLocale();
  return (
    <View testID="bandeau-nouveautes">
      <SectionTitle
        title={t.wishAlerts.newsTitle(items.length)}
        action={{ label: t.wishAlerts.newsHide, onPress: onHide, accessibilityLabel: t.wishAlerts.newsHideLabel, testID: "masquer-nouveautes" }}
        first={first}
        style={styles.title}
      />
      <Text style={styles.source}>{t.wishAlerts.newsSource}</Text>
      <View style={styles.rows}>
        {items.map((item) => {
          const photo = photoOf?.(item) ?? null;
          const { change, meta } = newsDetail(item, locale);
          return (
            <Pressable
              key={item.id}
              {...listRowPress}
              onPress={() => onOpen(item)}
              style={withPressed(styles.row)}
              accessibilityRole="link"
              accessibilityLabel={newsLine(item, locale)}
              accessibilityHint={t.wishAlerts.newsOpenHint}
              testID="ligne-nouveaute"
            >
              {photo ? <PieceTile variant="grid" size="small" aspectRatio={4 / 5} corner="vignette" hdUri={photo.imageHdUrl ?? null} fallbackUri={photo.imageUrl} edgeColor={photo.edgeColor ?? null} recyclingKey={item.wishlistItemId} style={styles.photo} /> : null}
              <View style={styles.text}>
                <Text style={styles.name} numberOfLines={fontScale > 1.3 ? undefined : 1}>
                  {item.title}
                </Text>
                <Text style={[styles.change, item.kind === "price_drop" ? styles.changeDrop : null]}>{change}</Text>
                <Text style={styles.meta}>{meta}</Text>
              </View>
              <View style={styles.next}>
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
  title: { marginBottom: 0 },
  source: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.cell },
  rows: { gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.cell, minHeight: 60 },
  photo: { width: 40 },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  change: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  // Une baisse de prix : la couleur de Spotto.
  changeDrop: { color: color.signeMot },
  meta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  next: { marginRight: -iconEdge("next", 16) },
}));
