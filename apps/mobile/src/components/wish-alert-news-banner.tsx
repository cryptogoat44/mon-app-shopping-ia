import { Text, View } from "react-native";
import type { WishAlertNews } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { newsDetail, newsLine } from "@/lib/wish-alert-news";
import { ActionLine, ActionLines } from "@/components/action-line";
import { PieceTile } from "@/components/piece-tile";
import { SectionTitle } from "@/components/section-title";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Lot « alertes visibles » : les nouveautés en tête de vos Envies. Chaque ligne dit la pièce, le prix vu, son jour et sa
// boutique ; la toucher ouvre l'Envie. « Masquer » les retire tout de suite. Rien sans nouveauté.
// Version 6 : une partie comme une autre (titre, lignes), sans cadre ; la photo de l'envie devant sa ligne.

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
      <ActionLines>
        {items.map((item) => {
          const photo = photoOf?.(item) ?? null;
          return (
            <ActionLine
              key={item.id}
              label={item.title}
              detail={newsDetail(item, locale)}
              leading={
                photo ? <PieceTile variant="grid" size="small" aspectRatio={4 / 5} corner="vignette" hdUri={photo.imageHdUrl ?? null} fallbackUri={photo.imageUrl} edgeColor={photo.edgeColor ?? null} recyclingKey={item.wishlistItemId} style={styles.photo} /> : undefined
              }
              onPress={() => onOpen(item)}
              accessibilityRole="link"
              accessibilityLabel={newsLine(item, locale)}
              accessibilityHint={t.wishAlerts.newsOpenHint}
              testID="ligne-nouveaute"
            />
          );
        })}
      </ActionLines>
    </View>
  );
}

const styles = themedStyles(() => ({
  title: { marginBottom: 0 },
  source: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.xs },
  photo: { width: 40 },
}));
