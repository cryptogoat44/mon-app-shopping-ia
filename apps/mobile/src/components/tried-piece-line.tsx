import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { MerchantLinkContext, MessageWishCard as PieceCard } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { wishCardPrice } from "@/lib/conversations";
import { afterForeignScreen } from "@/lib/foreign-screen";
import { openMerchantLink } from "@/lib/merchant-links";
import { ACCESSIBILITY_TEXT_SCALE_FROM, wordSafeMaxScale } from "@/lib/text-fit";
import { AffiliateMention } from "@/components/affiliate-mention";
import { ImageUnavailable } from "@/components/image-unavailable";
import { SpotImage } from "@/components/spot-image";
import { LeaveSign } from "@/components/text-signs";
import { MESSAGE_HOLD_MS } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Une pièce essayée : sa photo, son nom, son prix et sa boutique. La même ligne dans une conversation
// (components/message-tryon-card.tsx) et sous une publication (components/post-tryon.tsx). La toucher ouvre la pièce chez sa
// boutique, comme toute pièce envoyée.

const THUMB = { width: 44, height: 52 };

/** Ouvre la pièce, par le point de passage unique des liens marchands. Rend l'adresse que le navigateur a bloquée (site). */
export async function openTriedPiece(piece: PieceCard, context: MerchantLinkContext): Promise<string | null> {
  if (!piece.merchantUrl) return null;
  const outcome = await openMerchantLink({ matchId: piece.productMatchId, url: piece.merchantUrl, context });
  return outcome.blocked ? outcome.url : null;
}

export function triedPieceLabel(piece: PieceCard): string {
  const label = tryonText.message.openPiece(piece.title, piece.merchantName);
  return piece.isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label;
}

/** Le prix puis la boutique, ceux qu'on connaît. */
export function triedPieceFacts(piece: PieceCard): string[] {
  return [wishCardPrice(piece, getActiveLocale()), piece.merchantName].filter((fact): fact is string => Boolean(fact));
}

export function TriedPieceThumb({ piece }: { piece: PieceCard }) {
  return piece.imageThumbUrl ? (
    <SpotImage hdUri={piece.imageUrl} fallbackUri={piece.imageThumbUrl} size="small" fit="cover" ground style={styles.thumb} />
  ) : (
    <View style={styles.thumb}>
      <ImageUnavailable variant="thumb" accessible={false} />
    </View>
  );
}

/** Le lien que le navigateur a bloqué, à toucher (site). */
export function BlockedShopLink({ url, onOpened }: { url: string; onOpened: () => void }) {
  return (
    <Pressable
      onPress={() => {
        afterForeignScreen(WebBrowser.openBrowserAsync(url)).catch(() => {});
        onOpened();
      }}
      accessibilityRole="link"
      style={withPressed(styles.blocked)}
    >
      <Text style={styles.facts}>{t.result.merchantLinkBlocked}</Text>
    </Pressable>
  );
}

/** `width` : la place de la ligne. `first` : sans filet au-dessus d'elle. */
export function TriedPieceLine({ piece, context, width, first, onLongPress }: { piece: PieceCard; context: MerchantLinkContext; width: number; first: boolean; onLongPress?: () => void }) {
  const { fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const words = large ? width : width - THUMB.width - space.cell - (piece.merchantUrl ? 12 + space.cell : 0);
  // Aux très grandes tailles de texte : la photo au-dessus des mots, le prix puis la boutique chacun sur sa ligne.
  const facts = triedPieceFacts(piece);
  const line = (
    <>
      <TriedPieceThumb piece={piece} />
      {large && piece.merchantUrl ? <LeaveSign /> : null}
      <View style={[styles.words, large ? { flexGrow: 0, flexBasis: width } : null]}>
        <Text style={styles.name} numberOfLines={large ? 3 : 2} maxFontSizeMultiplier={wordSafeMaxScale(piece.title, font.secondary, words)}>
          {piece.title}
        </Text>
        {(large ? facts : [facts.join(" · ")]).filter(Boolean).map((fact) => (
          <Text key={fact} style={styles.facts} numberOfLines={1}>
            {fact}
          </Text>
        ))}
        <AffiliateMention isAffiliate={piece.isAffiliate} url={piece.merchantUrl} />
      </View>
    </>
  );
  const box = [styles.line, large ? styles.lineLarge : null, first ? null : styles.lineNext];
  if (!piece.merchantUrl) return <View style={box}>{line}</View>;
  return (
    <>
      <Pressable
        onPress={() => void openTriedPiece(piece, context).then(setBlockedUrl)}
        onLongPress={onLongPress}
        delayLongPress={MESSAGE_HOLD_MS}
        // Dans un message (`onLongPress`), elle ne pâlit pas sous le doigt : comme la publication envoyée (message-post-card.tsx).
        style={onLongPress ? box : withPressed(box)}
        accessibilityRole="link"
        accessibilityLabel={triedPieceLabel(piece)}
        testID="piece-essayee"
      >
        {line}
        {large ? null : <LeaveSign />}
      </Pressable>
      {blockedUrl ? <BlockedShopLink url={blockedUrl} onOpened={() => setBlockedUrl(null)} /> : null}
    </>
  );
}

const styles = themedStyles(() => ({
  line: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: space.cell, paddingVertical: space.xs },
  lineLarge: { flexWrap: "wrap", justifyContent: "space-between", rowGap: space.xs, paddingVertical: space.sm },
  lineNext: { borderTopWidth: 1, borderTopColor: color.filet },
  thumb: { width: THUMB.width, height: THUMB.height, borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden" },
  words: { flex: 1, minWidth: 0 },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  facts: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  blocked: { minHeight: size.touchTarget, justifyContent: "center" },
}));
