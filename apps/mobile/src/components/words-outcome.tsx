import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, Pressable, Text, View } from "react-native";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { firstShown, rowHasMarksAt, type IndexedPiece } from "@/lib/result-sections";
import type { ClickPlacement } from "@/lib/price-first";
import { WORDS_SHOP_SHOWN_FIRST, type WordsOutcome as Outcome } from "@/lib/words-outcome";
import { ProposalCard } from "@/components/proposal-card";
import { themedStyles } from "@/theme/themed-styles";

// Retours du build 4, lot 7A (29 novembre 2026) : ce que les mots écrits sous
// la photo ont donné, posé au-dessus de la grande carte de l'écran Résultat
// (lib/words-outcome.ts décide). Aucune proposition ne nomme la pièce : une
// ligne honnête au lieu d'un faux « Triées selon vos mots » ; quand le serveur
// cherche dans les boutiques avec les mots (WORDS_SHOP_SEARCH_ENABLED), une
// place réservée de hauteur fixe (rien ne saute), puis « Trouvé avec vos
// mots » et ses cartes, ou « Rien trouvé non plus ». « Entourer une autre
// pièce » à un toucher, quand l'image est encore là (onReframe). Rien quand
// des propositions nomment la pièce (« Triées selon vos mots » le dit déjà).
// La grande carte reste celle de l'image, dessous.

export function WordsOutcome({
  outcome,
  words,
  pieces,
  onSelect,
  placements,
  cheapestIndex = null,
  onReframe,
}: {
  outcome: Outcome | null;
  /** Les mots tels que tapés (jamais enregistrés : rien pour un résultat rouvert). */
  words: string;
  /** Les propositions trouvées avec les mots (lib/words-outcome.ts, wordsShopPieces). */
  pieces: IndexedPiece[];
  onSelect: (index: number) => void;
  placements?: ReadonlyMap<number, ClickPlacement>;
  cheapestIndex?: number | null;
  /** « Entourer une autre pièce » : seulement quand l'image est encore sur l'appareil. */
  onReframe?: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = outcome !== null && outcome !== "matched";
  const quoted = words.trim();
  const announced = useRef<Outcome | null>(null);
  // VoiceOver ne lit pas les zones annoncées : la ligne honnête, puis l'issue des boutiques, dites une fois chacune.
  useEffect(() => {
    if (!shown || announced.current === outcome || Platform.OS !== "ios") return;
    const first = announced.current === null;
    announced.current = outcome;
    const sentence =
      outcome === "unmatched-found" ? t.result.wordsFoundTitle(quoted) : outcome === "unmatched-empty" ? t.result.wordsShopsEmpty(quoted) : first ? t.result.wordsUnmatched(quoted) : null;
    if (sentence) AccessibilityInfo.announceForAccessibilityWithOptions(sentence, { queue: true });
  }, [shown, outcome, quoted]);
  if (!shown) return null;
  const { visible, hiddenCount } = firstShown(pieces, showAll, WORDS_SHOP_SHOWN_FIRST);

  return (
    <View style={styles.block} accessibilityLiveRegion="polite" testID="words-outcome">
      <Text style={styles.unmatched}>{t.result.wordsUnmatched(quoted)}</Text>
      {outcome === "unmatched-pending" ? (
        <>
          <Text style={styles.caption}>{t.result.wordsShopsPending(quoted)}</Text>
          {/* Place réservée : deux tuiles fantômes de hauteur fixe, pour que la grande carte ne saute pas à l'arrivée. */}
          <View style={styles.grid} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.ghostCell, styles.ghostLeft]}>
              <View style={styles.ghost} />
            </View>
            <View style={[styles.ghostCell, styles.ghostRight]}>
              <View style={styles.ghost} />
            </View>
          </View>
        </>
      ) : null}
      {outcome === "unmatched-found" && visible.length > 0 ? (
        <>
          <Text style={styles.title} accessibilityRole="header">
            {t.result.wordsFoundTitle(quoted)}
          </Text>
          <View style={styles.grid}>
            {visible.map(({ piece, index }, i, list) => (
              <ProposalCard
                key={piece.id}
                piece={piece}
                onSelect={() => onSelect(index)}
                placement={placements?.get(index)}
                cheapest={index === cheapestIndex}
                column={i % 2 === 0 ? "left" : "right"}
                rowHasMarks={rowHasMarksAt(list.map((entry) => entry.piece), i)}
              />
            ))}
          </View>
          {hiddenCount > 0 ? (
            <Pressable style={styles.secondary} onPress={() => setShowAll(true)} accessibilityRole="button">
              <Text style={styles.secondaryLabel}>{t.result.showMore(hiddenCount)}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      {outcome === "unmatched-empty" ? <Text style={styles.caption}>{t.result.wordsShopsEmpty(quoted)}</Text> : null}
      {onReframe ? (
        <Pressable onPress={onReframe} style={styles.reframe} accessibilityRole="button">
          <Text style={styles.reframeLabel}>{t.result.reframe}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// Mêmes mesures que les sections du complément (components/result-complement.tsx).
const styles = themedStyles(() => ({
  block: { marginBottom: space.md },
  unmatched: { fontSize: font.secondary, color: color.encre, lineHeight: 21 },
  caption: { fontSize: font.caption, color: color.acier, lineHeight: 18, marginTop: space.xs },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.lg, marginBottom: space.md },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.lg, marginTop: space.sm },
  // Deux colonnes à 8 pt, comme les cartes ; la tuile au format 4:5 de toutes les tuiles.
  ghostCell: { width: "50%" },
  ghostLeft: { paddingRight: 4 },
  ghostRight: { paddingLeft: 4 },
  // Une place vide (pas un cadre de photo) : la surface des cartes, jamais la plinthe.
  ghost: { aspectRatio: 4 / 5, borderRadius: radius.sm, backgroundColor: color.surface },
  secondary: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: space.sm },
  secondaryLabel: { color: color.encre, fontSize: font.body, fontWeight: "500" },
  reframe: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  reframeLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600" },
}));
