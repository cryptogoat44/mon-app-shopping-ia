import { useState } from "react";
import { ActivityIndicator, Text, useWindowDimensions, View } from "react-native";
import type { TextSearchStatus } from "@monapp/shared-types";
import { color, font, lineHeight, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { useAnnounce } from "@/lib/accessibility";
import { sectionTitleMaxScale } from "@/lib/text-fit";
import { COMPLEMENT_SHOWN_FIRST, firstShown, rowHasMarksAt, type IndexedPiece } from "@/lib/result-sections";
import type { ClickPlacement } from "@/lib/price-first";
import { Button } from "@/components/button";
import { ProposalCard } from "@/components/proposal-card";
import { themedStyles } from "@/theme/themed-styles";

// Voie C (lot c) : une section du complément, sous les propositions de la
// recherche visuelle — jamais à leur place. « ai » : la même pièce dans
// d'autres boutiques (requête tirée des titres des propositions) ; « words » :
// la recherche lancée avec les mots de la personne. Même grille et mêmes
// cartes que « Autres propositions » (components/proposal-card.tsx), 6
// d'emblée puis son propre « Voir plus ». Pas de nom de fournisseur (décision
// du fondateur du 2026-10-21) ; la requête de la section « ai » dit qu'elle est
// écrite par une IA (point 4.3 du document pour l'avocat, 2026-11-05).

/** Issue de la recherche par les mots quand elle n'a rien montré : une phrase,
 * sous les résultats ou après « rien trouvé » ; null sinon. */
export function textSearchStatusNote(textStatus: TextSearchStatus | null | undefined): string | null {
  if (textStatus === "empty") return t.result.textSearchEmpty;
  if (textStatus === "shopping_failed") return t.result.textSearchFailed;
  return null;
}

/** Boutiques ensuite (2026-11-08) : ligne discrète à la place de « Cette
 * pièce dans d'autres boutiques », le temps de la recherche ; elle disparaît
 * à l'arrivée des boutiques, ou sans message si rien n'est trouvé. */
export function ShopsPending() {
  // « Boutiques en attente », dit aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(t.result.shopsPending);
  return (
    <View style={styles.pending} accessibilityLiveRegion="polite" testID="shops-pending">
      <ActivityIndicator size="small" color={color.acier} />
      <Text style={styles.pendingText}>{t.result.shopsPending}</Text>
    </View>
  );
}

export function ResultComplement({
  source,
  others,
  query,
  textStatus,
  onSelect,
  placements,
  cheapestIndex = null,
}: {
  source: "ai" | "words";
  /** Propositions de la section, sans celle montrée en grand ; `index` désigne la liste complète de l'écran. */
  others: IndexedPiece[];
  /** Section « ai » : requête envoyée (réponse du lancement seulement). */
  query?: string | null;
  /** Section « words » : issue de la recherche par les mots, pour dire qu'elle n'a rien donné. */
  textStatus?: TextSearchStatus | null;
  onSelect: (index: number) => void;
  /** Place de chaque proposition à l'écran, pour les statistiques du clic (lib/price-first.ts). */
  placements?: ReadonlyMap<number, ClickPlacement>;
  /** Proposition marquée « Le moins cher » (lib/result-sort.ts), indice dans la liste complète de l'écran. */
  cheapestIndex?: number | null;
}) {
  const [showAll, setShowAll] = useState(false);
  // Recette du lot 8 (AX5, 375 et 390 points) : « boutique / s » coupé en deux dans « Cette pièce dans d'autres
  // boutiques ». Le titre grandit tant que chacun de ses mots tient sur la largeur du contenu (lib/text-fit.ts).
  const { width: windowWidth } = useWindowDimensions();
  const title = source === "ai" ? t.result.complementTitleAi : t.result.complementTitleWords;
  const note = source === "words" && others.length === 0 ? textSearchStatusNote(textStatus) : null;
  if (others.length === 0 && !note) return null;
  const { visible, hiddenCount } = firstShown(others, showAll, COMPLEMENT_SHOWN_FIRST);

  return (
    <>
      <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={sectionTitleMaxScale(windowWidth, title)}>
        {title}
      </Text>
      {query ? <Text style={styles.caption}>{t.result.complementQuery(query)}</Text> : null}
      {note ? <Text style={styles.caption}>{note}</Text> : null}
      {visible.length > 0 ? (
        <View style={styles.grid}>
          {visible.map(({ piece, index }, i, list) => (
            <ProposalCard key={piece.id} piece={piece} onSelect={() => onSelect(index)} placement={placements?.get(index)} cheapest={index === cheapestIndex} column={i % 2 === 0 ? "left" : "right"} rowHasMarks={rowHasMarksAt(list.map((entry) => entry.piece), i)} neighbour={list[i ^ 1]?.piece} />
          ))}
        </View>
      ) : null}
      {hiddenCount > 0 ? (
        // Charte d'homogénéité (R9, 16 décembre 2026) : le bouton secondaire commun.
        <Button variant="secondary" label={t.result.showMore(hiddenCount)} onPress={() => setShowAll(true)} fullWidth style={styles.more} />
      ) : null}
    </>
  );
}

// Mêmes mesures que la grille « Autres propositions » de l'écran Résultat.
const styles = themedStyles(() => ({
  // Titre de section en Bodoni 23/34, comme « Autres propositions » (lot « fidélité aux maquettes »).
  sectionTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.xl, marginBottom: space.md },
  caption: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: -space.sm, marginBottom: space.md },
  // Deux colonnes à 8 pt, portés par chaque carte (lot « fidélité aux maquettes »).
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.lg },
  more: { marginTop: space.sm },
  pending: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xl, minHeight: 24 },
  pendingText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
