import { useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { ImageViewer } from "@/components/image-viewer";
import { PhotoEdge } from "@/components/photo-edge";
import { PieceTile } from "@/components/piece-tile";
import { cardPriceText } from "@/components/proposal-card";
import { Sheet, SheetScroll } from "@/components/sheet";
import { comparedPiece, spottedZoneBox } from "@/lib/compare-pieces";
import type { IndexedPiece } from "@/lib/result-sections";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { useHoldBelow } from "@/lib/windows-above";
import type { YourPieceImage } from "@/lib/your-piece";
import { lienSouligne } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";

// « Comparer » (demande du fondateur, 1er janvier 2027 : « en cliquant sur "votre pièce" après les résultats […] voir la
// pièce qu'on a spotté afin que l'utilisateur puisse la comparer avec les résultats »). À gauche, la zone spottée ; à
// droite, une proposition ; dessous, toutes les propositions : en toucher une la met à droite. Toucher une des deux
// photos l'ouvre en grand (components/image-viewer.tsx). L'image spottée reste sur l'appareil : rien n'est envoyé, rien
// n'est lancé. « Entourer à nouveau », que portait « Votre pièce » jusqu'ici, est sous elle.

/** La forme des deux photos : assez haute pour une robe, la même pour les deux. */
const PHOTO_ASPECT = 3 / 4;
/** Une proposition de la bande : 56 points de large, à la même forme. */
const THUMB_WIDTH = 56;

type Enlarged = { hdUri?: string | null; uri: string; label: string };

export interface CompareSheetProps {
  visible: boolean;
  onClose: () => void;
  /** La zone spottée, encore sur l'appareil. */
  image: YourPieceImage;
  /** La grande carte d'abord, puis les autres dans l'ordre de la page (lib/compare-pieces.ts). */
  pieces: readonly IndexedPiece[];
  /** « Entourer à nouveau », quand la page le permet. */
  onCircleAgain?: () => void;
  /** « Voir cette pièce » : elle passe en grand sur la page. */
  onSee: (index: number) => void;
}

export function CompareSheet({ visible, onClose, image, pieces, onCircleAgain, onSee }: CompareSheetProps) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  // À chaque ouverture, la comparaison repart de la grande carte.
  const [wasVisible, setWasVisible] = useState(visible);
  if (wasVisible !== visible) {
    setWasVisible(visible);
    if (visible) setPickedId(null);
  }
  const shown = comparedPiece(pieces, pickedId);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t.result.compare.title}
      footer={shown ? <Button label={t.result.compare.see} onPress={() => onSee(shown.index)} fullWidth testID="comparer-voir" /> : undefined}
      testID="comparer"
    >
      <CompareBody image={image} pieces={pieces} shown={shown} onPick={setPickedId} onCircleAgain={onCircleAgain} />
    </Sheet>
  );
}

function CompareBody({ image, pieces, shown, onPick, onCircleAgain }: { image: YourPieceImage; pieces: readonly IndexedPiece[]; shown: IndexedPiece | null; onPick: (id: string) => void; onCircleAgain?: () => void }) {
  const { width: windowWidth } = useWindowDimensions();
  const [enlarged, setEnlarged] = useState<Enlarged | null>(null);
  // La photo ouverte en grand retient la feuille qui la porte (lib/windows-above.ts).
  useHoldBelow(enlarged !== null);
  const width = Math.floor((Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page - space.cell) / 2);
  const photo = { width, height: Math.round(width / PHOTO_ASPECT) };
  const box = spottedZoneBox(image, photo.width, photo.height);
  const piece = shown?.piece ?? null;
  const price = piece ? cardPriceText(piece) : null;
  return (
    <SheetScroll>
      <View style={styles.pair}>
        <View style={{ width }}>
          <Pressable
            onPress={() => setEnlarged({ uri: image.uri, label: t.result.yourPiece })}
            style={withPressed([styles.photo, photo])}
            accessibilityRole="imagebutton"
            accessibilityLabel={t.result.yourPiece}
            accessibilityHint={t.common.imageViewer.openHint}
            testID="comparer-votre-piece"
          >
            <View style={box ? [styles.absolute, box] : styles.fill}>
              {/* En mémoire seulement : aucune copie de plus de la photo sur le disque. */}
              <Image source={{ uri: image.uri }} style={styles.fill} contentFit={box ? "fill" : "contain"} cachePolicy="memory" accessibilityIgnoresInvertColors />
            </View>
            <PhotoEdge corner={radius.photo} />
          </Pressable>
          <Text style={styles.name} maxFontSizeMultiplier={wordSafeMaxScale(t.result.yourPiece, font.secondary, width)}>
            {t.result.yourPiece}
          </Text>
          {onCircleAgain ? (
            <Pressable onPress={onCircleAgain} style={withPressed(styles.again)} accessibilityRole="button" accessibilityLabel={t.result.circleAgainLabel} testID="comparer-entourer">
              <Text style={styles.againLabel} maxFontSizeMultiplier={wordSafeMaxScale(t.result.circleAgain, font.caption, width)}>
                {t.result.circleAgain}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {piece ? (
          <View style={{ width }}>
            <Pressable
              onPress={() => setEnlarged({ hdUri: piece.imageHdUrl, uri: piece.imageUrl, label: piece.name })}
              style={withPressed(photo)}
              accessibilityRole="imagebutton"
              accessibilityLabel={t.result.compare.proposal(piece.name)}
              accessibilityHint={t.common.imageViewer.openHint}
              testID="comparer-proposition"
            >
              <PieceTile key={piece.id} variant="hero" framed aspectRatio={PHOTO_ASPECT} hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} />
            </Pressable>
            <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={wordSafeMaxScale(piece.name, font.secondary, width)}>
              {piece.name}
            </Text>
            {/* Le prix entier d'abord, la boutique ensuite : jamais un prix coupé. */}
            <Text style={styles.meta} maxFontSizeMultiplier={wordSafeMaxScale([price, piece.merchantName].filter(Boolean).join(" "), font.caption, width)}>
              {price ? <Text style={styles.price}>{price}</Text> : null}
              {price && piece.merchantName ? " ·\u00a0" : null}
              {piece.merchantName}
            </Text>
          </View>
        ) : null}
      </View>
      {pieces.length > 1 ? (
        <FlatList
          horizontal
          data={pieces}
          keyExtractor={(entry) => entry.piece.id}
          extraData={piece?.id}
          initialNumToRender={8}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.band}
          testID="comparer-bande"
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onPick(item.piece.id)}
              style={withPressed(styles.thumb)}
              accessibilityRole="button"
              accessibilityLabel={[item.piece.name, cardPriceText(item.piece), item.piece.merchantName].filter(Boolean).join(", ")}
              accessibilityState={{ selected: item.piece.id === piece?.id }}
              testID={`comparer-${item.index}`}
            >
              <PieceTile variant="grid" size="card" corner="vignette" aspectRatio={PHOTO_ASPECT} hdUri={item.piece.imageHdUrl} fallbackUri={item.piece.imageUrl} recyclingKey={item.piece.id} />
              {item.piece.id === piece?.id ? <View style={styles.ring} pointerEvents="none" /> : null}
            </Pressable>
          )}
        />
      ) : null}
      {enlarged ? <ImageViewer hdUri={enlarged.hdUri} fallbackUri={enlarged.uri} label={enlarged.label} onClose={() => setEnlarged(null)} /> : null}
    </SheetScroll>
  );
}

const styles = themedStyles(() => ({
  pair: { flexDirection: "row", justifyContent: "center", gap: space.cell, paddingHorizontal: space.page, paddingTop: space.sm },
  photo: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
  name: { marginTop: space.sm, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.medium, color: color.encre },
  meta: { marginTop: 2, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  price: { fontWeight: weight.medium, color: color.encre },
  again: { minHeight: size.touchTarget, justifyContent: "center", alignSelf: "flex-start", marginTop: -space.sm },
  againLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert },
  // La bande : l'anneau de la proposition choisie dépasse de sa vignette ; la marge le laisse entier.
  band: { paddingHorizontal: space.page, paddingVertical: space.md, gap: space.cell },
  thumb: { width: THUMB_WIDTH },
  ring: { position: "absolute", top: -space.xs, left: -space.xs, right: -space.xs, bottom: -space.xs, borderRadius: radius.vignette + space.xs, borderCurve: "continuous", borderWidth: 2, borderColor: color.encre },
}));
