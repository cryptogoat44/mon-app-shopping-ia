import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { firstShown, rowHasMarksAt, type IndexedPiece } from "@/lib/result-sections";
import { hasPrice, type ClickPlacement } from "@/lib/price-first";
import { PRICE_LIST_SHOWN_FIRST } from "@/lib/result-sort";
import { ProposalCard } from "@/components/proposal-card";
import { shownPrice } from "@/lib/shop-offer";
import { themedStyles } from "@/theme/themed-styles";

// Tri par prix (lib/result-sort.ts). Retours du build 5 (« le même écrin
// partout ») : sous la grande carte et le titre « Autres propositions » de
// l'écran, les mêmes cartes à deux colonnes qu'en « Pertinence », dans l'ordre
// du tri ; les propositions sans prix, en fin de tri, sous « Sans prix
// affiché » (même titre qu'en « Pertinence »). Chaque carte et son lien visent
// sa propre pièce (`index` : liste complète de l'écran) ; toucher une carte la
// met en grand. « Envoyer à un ami » et « Plus disponible ? » ne sont que sur
// la grande carte.

export function PriceSortedList({
  items,
  cheapestIndex,
  onSelect,
  placements,
}: {
  items: IndexedPiece[];
  cheapestIndex: number | null;
  onSelect: (index: number) => void;
  placements: ReadonlyMap<number, ClickPlacement>;
}) {
  const [showAll, setShowAll] = useState(false);
  const { visible, hiddenCount } = firstShown(items, showAll, PRICE_LIST_SHOWN_FIRST);
  const priced = visible.filter(({ piece }) => hasPrice(piece));
  const withoutPrice = visible.filter(({ piece }) => !hasPrice(piece));
  // Relecture du lot : un prix lu arrivé pendant la visite s'écrit sur sa carte, qui reste à sa place ; le titre reste
  // au même endroit mais ne dit plus « Sans prix affiché » au-dessus d'un prix affiché.
  const someShowPrice = withoutPrice.some(({ piece }) => shownPrice(piece) !== null);

  // Deux colonnes à 8 pt, comme « Autres propositions » (spot/result.tsx) ; chaque grille repart à gauche.
  const grid = (list: IndexedPiece[]) => (
    <View style={styles.grid}>
      {list.map(({ piece, index }, i) => (
        <ProposalCard
          key={piece.id}
          piece={piece}
          onSelect={() => onSelect(index)}
          placement={placements.get(index)}
          cheapest={index === cheapestIndex}
          column={i % 2 === 0 ? "left" : "right"}
          rowHasMarks={rowHasMarksAt(
            list.map((entry) => entry.piece),
            i
          )}
        />
      ))}
    </View>
  );

  return (
    <>
      {priced.length > 0 ? grid(priced) : null}
      {withoutPrice.length > 0 ? (
        <>
          {/* Le titre seulement sous des cartes avec prix (tout sans prix : rien à séparer). */}
          {priced.length > 0 ? (
            <Text style={styles.subtitle} accessibilityRole="header">
              {someShowPrice ? t.result.morePiecesTitle : t.result.withoutPriceTitle}
            </Text>
          ) : null}
          {grid(withoutPrice)}
        </>
      ) : null}
      {hiddenCount > 0 ? (
        <Pressable style={styles.more} onPress={() => setShowAll(true)} accessibilityRole="button">
          <Text style={styles.moreLabel}>{t.result.showMore(hiddenCount)}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = themedStyles(() => ({
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.md },
  // Même titre que la section « Sans prix affiché » de « Pertinence » (components/no-price-section.tsx).
  subtitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.xl, marginBottom: space.md },
  // Même bouton que « Voir plus » sous « Autres propositions ».
  more: {
    borderWidth: 1,
    borderColor: color.filet,
    borderRadius: radius.md,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: space.md,
  },
  moreLabel: { color: color.encre, fontSize: font.body, fontWeight: "500" },
}));
