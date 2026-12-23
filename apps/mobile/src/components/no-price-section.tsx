import { useState } from "react";
import { Text, View } from "react-native";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import type { IndexedPiece } from "@/lib/result-sections";
import { withoutPriceShown, type ClickPlacement } from "@/lib/price-first";
import { Button } from "@/components/button";
import { ShowMore } from "@/components/price-sorted-list";
import { ProposalGrid } from "@/components/proposal-card";
import { SectionTitle } from "@/components/section-title";
import { shownPrice } from "@/lib/shop-offer";
import { themedStyles } from "@/theme/themed-styles";

// Prix d'abord (décision du fondateur du 2026-11-03) : les propositions de la
// recherche visuelle sans prix, en dernier, repliées derrière un bouton qui
// dit combien il y en a, sous un titre de section (relecture E5 : à l'œil
// comme à la navigation par titres de VoiceOver, elle ne se confond plus avec
// la section du dessus). Le bouton ne bouge pas : la liste s'ouvre dessous,
// précédée du texte qui dit ce que sont ces pièces (noPriceText), 12 cartes
// d'emblée puis son propre « Voir plus » (relecture E6). VoiceOver : état
// « déplié » sur le bouton. L'écran garde l'état ouvert (result.tsx : « Ce
// n'est pas la bonne pièce ? » peut aussi l'ouvrir), dit ce qui change et la
// rend toujours : elle reste ouverte même si la grande carte la vide un moment.

export function NoPriceSection({
  pieces,
  open,
  onToggle,
  caption = true,
  onSelect,
  placements,
}: {
  /** Propositions sans prix, sans celle montrée en grand ; `index` désigne la liste complète de l'écran. */
  pieces: IndexedPiece[];
  open: boolean;
  onToggle: () => void;
  /** Texte d'explication sous le bouton ; pas quand le même texte est déjà en haut de l'écran (NoPriceNotice). */
  caption?: boolean;
  onSelect: (index: number) => void;
  /** Place de chaque proposition à l'écran, pour les statistiques du clic (lib/price-first.ts). */
  placements: ReadonlyMap<number, ClickPlacement>;
}) {
  const [showAll, setShowAll] = useState(false);
  if (pieces.length === 0) return null;
  const count = pieces.length;
  const { visible, hiddenCount } = withoutPriceShown(pieces, showAll);
  // Relecture du lot : un prix lu arrivé pendant la visite s'écrit sur sa carte, qui reste ici ; le titre ne dit plus
  // « Sans prix affiché » au-dessus d'un prix affiché (même place, rien ne saute).
  const someShowPrice = pieces.some((entry) => shownPrice(entry.piece) !== null);

  return (
    <>
      <SectionTitle title={someShowPrice ? t.result.morePiecesTitle : t.result.withoutPriceTitle} style={styles.title} />
      {/* État « déplié » : accessibilityState pour l'iPhone ; aria-expanded aussi, que le site
          (react-native-web ignore accessibilityState) donne au lecteur d'écran (le bouton commun les pose, `expanded`).
          Version 6 : le texte seul, aligné sur le titre. */}
      <View style={styles.toggle}>
        <Button variant="tertiary" label={open ? t.result.hideWithoutPrice(count) : t.result.showWithoutPrice(count)} onPress={onToggle} expanded={open} testID="sans-prix" />
      </View>
      {open ? (
        <>
          {caption ? <Text style={styles.caption}>{t.result.noPriceText}</Text> : null}
          <View style={styles.grid}>
            <ProposalGrid items={visible} onSelect={onSelect} placements={placements} />
          </View>
          {hiddenCount > 0 ? <ShowMore count={hiddenCount} onPress={() => setShowAll(true)} /> : null}
        </>
      ) : null}
    </>
  );
}

const styles = themedStyles(() => ({
  title: { marginBottom: 0 },
  // Le texte du bouton sur la marge (sa zone de toucher dépasse).
  toggle: { alignSelf: "flex-start", marginLeft: -space.sm },
  caption: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  grid: { marginTop: space.cell },
}));
