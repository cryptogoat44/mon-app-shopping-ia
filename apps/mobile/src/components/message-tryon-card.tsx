import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { MessageTryonCard as TryonCard, MessageWishCard as PieceCard } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { wishCardPrice } from "@/lib/conversations";
import { afterForeignScreen } from "@/lib/foreign-screen";
import { openMerchantLink } from "@/lib/merchant-links";
import { ACCESSIBILITY_TEXT_SCALE_FROM, wordSafeMaxScale } from "@/lib/text-fit";
import { fitFrame } from "@/lib/tryon-cabin";
import { AffiliateMention } from "@/components/affiliate-mention";
import { ImageUnavailable } from "@/components/image-unavailable";
import { MAX_TRYON_WIDTH, messageMaxWidth } from "@/components/message-photo";
import { SpotImage } from "@/components/spot-image";
import { LeaveSign } from "@/components/text-signs";
import { TryonMessageImage } from "@/components/tryon-message-image";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Un essai envoyé à un ami pour avoir son avis (« Avis · dans la conversation », croquis validé par le fondateur le
// 30 décembre 2026) : l'image, puis une ligne par pièce essayée (une à cinq : le miroir en enverra plusieurs) : sa photo,
// son nom, son prix et sa boutique. Toucher une ligne ouvre la pièce chez sa boutique, comme toute pièce envoyée. Ni boîte ni
// bulle, comme les autres partages. Au bout de 30 jours, l'image n'existe plus : les pièces restent, avec un mot.

/** La photo la plus haute : 9:16, comme un écran de téléphone. */
const TALLEST = 16 / 9;
const THUMB = { width: 44, height: 52 };

export function messageTryonWidth(windowWidth: number): number {
  return Math.min(MAX_TRYON_WIDTH, messageMaxWidth(windowWidth));
}

/** Le cadre de l'image : entière, jamais rognée. */
export function messageTryonFrame(image: { width: number; height: number }, windowWidth: number): { width: number; height: number } {
  const width = messageTryonWidth(windowWidth);
  return fitFrame(image, { width, height: Math.floor(width * TALLEST) });
}

/** Ouvre la pièce, par le point de passage unique des liens marchands. Rend l'adresse que le navigateur a bloquée (site). */
export async function openTriedPiece(piece: PieceCard, mine: boolean): Promise<string | null> {
  if (!piece.merchantUrl) return null;
  const outcome = await openMerchantLink({ matchId: piece.productMatchId, url: piece.merchantUrl, context: mine ? "wishlist" : "received" });
  return outcome.blocked ? outcome.url : null;
}

export function triedPieceLabel(piece: PieceCard): string {
  const label = tryonText.message.openPiece(piece.title, piece.merchantName);
  return piece.isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label;
}

export function MessageTryonCard({ messageId, card, mine, onLongPress }: { messageId: string; card: TryonCard; mine: boolean; onLongPress?: () => void }) {
  const { width: windowWidth } = useWindowDimensions();
  const frame = card.image ? messageTryonFrame(card.image, windowWidth) : null;
  // Les lignes des pièces suivent le bord de l'image : une photo très haute est un peu moins large que les autres.
  const width = frame ? frame.width : messageTryonWidth(windowWidth);
  return (
    <View style={[styles.card, { width }]} testID="carte-essai">
      {frame ? (
        <TryonMessageImage messageId={messageId} {...frame} onLongPress={onLongPress} />
      ) : (
        <View style={styles.erased} testID="essai-efface">
          <Text style={styles.erasedText}>{tryonText.message.erased}</Text>
        </View>
      )}
      <View>
        {card.pieces.map((piece, index) => (
          <PieceLine key={index} piece={piece} mine={mine} width={width} first={index === 0} onLongPress={onLongPress} />
        ))}
      </View>
    </View>
  );
}

function PieceLine({ piece, mine, width, first, onLongPress }: { piece: PieceCard; mine: boolean; width: number; first: boolean; onLongPress?: () => void }) {
  const { fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const words = large ? width : width - THUMB.width - space.cell - (piece.merchantUrl ? 12 + space.cell : 0);
  // Aux très grandes tailles de texte : la photo au-dessus des mots, le prix puis la boutique chacun sur sa ligne.
  const facts = [wishCardPrice(piece, getActiveLocale()), piece.merchantName].filter((fact): fact is string => Boolean(fact));
  const line = (
    <>
      {piece.imageThumbUrl ? (
        <SpotImage hdUri={piece.imageUrl} fallbackUri={piece.imageThumbUrl} size="small" fit="cover" ground style={styles.thumb} />
      ) : (
        <View style={styles.thumb}>
          <ImageUnavailable variant="thumb" accessible={false} />
        </View>
      )}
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
        <AffiliateMention isAffiliate={piece.isAffiliate} />
      </View>
    </>
  );
  const box = [styles.line, large ? styles.lineLarge : null, first ? null : styles.lineNext];
  if (!piece.merchantUrl) return <View style={box}>{line}</View>;
  return (
    <>
      <Pressable
        onPress={() => void openTriedPiece(piece, mine).then(setBlockedUrl)}
        onLongPress={onLongPress}
        style={withPressed(box)}
        accessibilityRole="link"
        accessibilityLabel={triedPieceLabel(piece)}
        testID="piece-essayee"
      >
        {line}
        {large ? null : <LeaveSign />}
      </Pressable>
      {blockedUrl ? (
        <Pressable
          onPress={() => {
            afterForeignScreen(WebBrowser.openBrowserAsync(blockedUrl)).catch(() => {});
            setBlockedUrl(null);
          }}
          accessibilityRole="link"
          style={withPressed(styles.blocked)}
        >
          <Text style={styles.facts}>{t.result.merchantLinkBlocked}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = themedStyles(() => ({
  card: { gap: space.xs },
  line: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: space.cell, paddingVertical: space.xs },
  lineLarge: { flexWrap: "wrap", justifyContent: "space-between", rowGap: space.xs, paddingVertical: space.sm },
  lineNext: { borderTopWidth: 1, borderTopColor: color.filet },
  thumb: { width: THUMB.width, height: THUMB.height, borderRadius: 8, borderCurve: "continuous", overflow: "hidden" },
  words: { flex: 1, minWidth: 0 },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  facts: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  blocked: { minHeight: size.touchTarget, justifyContent: "center" },
  erased: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.bubble, borderCurve: "continuous", backgroundColor: color.plinthe },
  erasedText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
}));
