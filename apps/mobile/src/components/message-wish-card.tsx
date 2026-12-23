import { Text, View, useWindowDimensions } from "react-native";
import type { MessageWishCard as WishCard } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { wishCardPrice } from "@/lib/conversations";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { MessagePhoto, messageCardWidth } from "@/components/message-photo";
import { themedStyles } from "@/theme/themed-styles";

// Envie jointe à un message (lot messages) : la copie de son image faite par
// Spotto (jamais l'image du marchand), son titre, son prix et le lien vers la
// boutique (mention « lien affilié » quand c'est le cas, affichée par le
// bouton lui-même). Version 6 : sans boîte ; la boutique n'est écrite qu'une
// fois, dans son lien (en gris seulement quand il n'y a pas de lien). Nom, prix
// et boutique au même pas de 21, la mention à 18 sous le lien (`tight`).
export function MessageWishCard({ card, mine }: { card: WishCard; mine: boolean }) {
  const { width: windowWidth } = useWindowDimensions();
  const width = messageCardWidth(windowWidth);
  const price = wishCardPrice(card, getActiveLocale());
  return (
    <View style={[styles.card, { width }]} testID="carte-envie">
      <MessagePhoto hdUri={card.imageUrl} uri={card.imageThumbUrl} label={t.messages.wishLabel(card.title)} />
      <View>
        {/* Très grand texte : aucun mot coupé dans la largeur de la photo (lib/text-fit.ts). */}
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={wordSafeMaxScale(card.title, font.secondary, width)}>
          {card.title}
        </Text>
        {price ? <Text style={styles.price}>{price}</Text> : null}
        {card.merchantUrl ? (
          <MerchantLinkButton
            url={card.merchantUrl}
            merchantName={card.merchantName}
            matchId={card.productMatchId}
            context={mine ? "wishlist" : "received"}
            isAffiliate={card.isAffiliate}
            compact
            tight
            maxWidth={width}
          />
        ) : card.merchantName ? (
          <Text style={styles.shop} numberOfLines={1}>
            {card.merchantName}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  card: { gap: space.sm },
  title: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  price: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  shop: { fontSize: font.caption, lineHeight: lineHeight.secondary, color: color.acier },
}));
