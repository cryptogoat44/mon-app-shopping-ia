import { useState } from "react";
import { Text } from "react-native";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { firstShown, type IndexedPiece } from "@/lib/result-sections";
import { hasPrice, type ClickPlacement } from "@/lib/price-first";
import { PRICE_LIST_SHOWN_FIRST } from "@/lib/result-sort";
import { Button } from "@/components/button";
import { ProposalGrid } from "@/components/proposal-card";
import { SectionTitle } from "@/components/section-title";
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

  const grid = (list: IndexedPiece[]) => <ProposalGrid items={list} onSelect={onSelect} placements={placements} cheapestIndex={cheapestIndex} />;

  return (
    <>
      {priced.length > 0 ? grid(priced) : null}
      {withoutPrice.length > 0 ? (
        <>
          {/* Le titre seulement sous des cartes avec prix (tout sans prix : rien à séparer). */}
          {priced.length > 0 ? <SectionTitle title={someShowPrice ? t.result.morePiecesTitle : t.result.withoutPriceTitle} /> : null}
          {grid(withoutPrice)}
        </>
      ) : null}
      {hiddenCount > 0 ? <ShowMore count={hiddenCount} onPress={() => setShowAll(true)} /> : null}
    </>
  );
}

/** « Voir 6 de plus » : la suite d'une grille, en texte seul (version 6 : un seul bouton plein par écran). */
export function ShowMore({ count, onPress }: { count: number; onPress: () => void }) {
  return <Button variant="tertiary" label={t.result.showMore(count)} onPress={onPress} fullWidth style={styles.more} />;
}

/** Une ligne grise sous le titre d'une partie. `tight` : sous un titre qui garde 12 pt dessous, elle en reprend 8. */
export function SectionNote({ children, tight = false }: { children: string; tight?: boolean }) {
  return <Text style={[styles.note, tight ? styles.tight : null]}>{children}</Text>;
}

const styles = themedStyles(() => ({
  more: { marginTop: space.md },
  tight: { marginTop: -space.sm },
  note: { marginBottom: space.cell, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
