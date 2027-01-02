import { Text, View, useWindowDimensions } from "react-native";
import type { MerchantLinkContext, MessageTryonCard as TryonCard } from "@monapp/shared-types";
import { tryonText } from "@/i18n/tryon";
import { fitFrame } from "@/lib/tryon-cabin";
import { MAX_TRYON_WIDTH, messageMaxWidth } from "@/components/message-photo";
import { TriedPieceLine } from "@/components/tried-piece-line";
import { TryonMessageImage } from "@/components/tryon-message-image";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Un essai envoyé à un ami pour avoir son avis (« Avis · dans la conversation », croquis validé par le fondateur le
// 30 décembre 2026) : l'image, puis une ligne par pièce essayée (une à cinq : le miroir en enverra plusieurs) : sa photo,
// son nom, son prix et sa boutique. Toucher une ligne ouvre la pièce chez sa boutique, comme toute pièce envoyée. Ni boîte ni
// bulle, comme les autres partages. Au bout de 30 jours, l'image n'existe plus : les pièces restent, avec un mot.

/** La photo la plus haute : 9:16, comme un écran de téléphone. */
const TALLEST = 16 / 9;

/** D'où une pièce de cet essai est ouverte, pour la mesure des liens marchands. */
export const triedPieceContext = (mine: boolean): MerchantLinkContext => (mine ? "wishlist" : "received");

export function messageTryonWidth(windowWidth: number): number {
  return Math.min(MAX_TRYON_WIDTH, messageMaxWidth(windowWidth));
}

/** Le cadre de l'image : entière, jamais rognée. */
export function messageTryonFrame(image: { width: number; height: number }, windowWidth: number): { width: number; height: number } {
  const width = messageTryonWidth(windowWidth);
  return fitFrame(image, { width, height: Math.floor(width * TALLEST) });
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
          <TriedPieceLine key={index} piece={piece} context={triedPieceContext(mine)} width={width} first={index === 0} onLongPress={onLongPress} />
        ))}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  card: { gap: space.xs },
  erased: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.bubble, borderCurve: "continuous", backgroundColor: color.plinthe },
  erasedText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
}));
