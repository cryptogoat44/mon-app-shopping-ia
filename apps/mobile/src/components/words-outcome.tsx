import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet, Text, View } from "react-native";
import type { Piece } from "@/api/types";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { t } from "@/i18n";
import { firstShown, type IndexedPiece } from "@/lib/result-sections";
import { PIECE_GRID } from "@/lib/piece-grid";
import type { ClickPlacement } from "@/lib/price-first";
import { WORDS_SHOP_SHOWN_FIRST, type WordsOutcome as Outcome } from "@/lib/words-outcome";
import { Button } from "@/components/button";
import { SectionNote, ShowMore } from "@/components/price-sorted-list";
import { ProposalGrid } from "@/components/proposal-card";
import { SectionTitle } from "@/components/section-title";
import { themedStyles } from "@/theme/themed-styles";

// Retours du build 4, lot 7A (29 novembre 2026) : ce que les mots écrits sous
// la photo ont donné, posé au-dessus de la grande carte de l'écran Résultat
// (lib/words-outcome.ts décide). Aucune proposition ne nomme la pièce : une
// ligne honnête au lieu d'un faux « Triées selon vos mots » ; quand les mots
// sont partis vers les boutiques (WORDS_SHOP_SEARCH_ENABLED), la place
// réservée, puis « Trouvé avec vos mots » et ses cartes, ou « Rien trouvé non
// plus ». « Entourer une autre pièce » à un toucher, quand l'image est encore
// là (onReframe). Rien quand des propositions nomment la pièce (« Triées
// selon vos mots » le dit déjà). La grande carte reste celle de l'image, dessous.
// Rien ne saute (correction du tour 1) : pendant l'attente, la place réservée
// a la hauteur de l'issue « trouvé » (titre, deux rangées de vraies cartes
// rendues invisibles, « Voir plus ») ; à l'arrivée, si l'issue est plus courte
// (rien trouvé, moins de cartes, recherche de l'IA à la place), l'écart se
// referme d'UN seul mouvement doux (Animated), jamais d'un saut.
// Build 11 (décision du fondateur du 15 décembre 2026 : « talons » écrit, les
// mêmes jupes, et rien ne le disait) : quand les mots n'ont rien changé
// (issue « ignored »), UNE ligne courte le dit et dit quoi faire — rien
// d'autre (quand l'image est encore là, « Entourer à nouveau » est déjà juste
// au-dessus, avec « Votre pièce »).

/** Durée du mouvement qui referme la place réservée (ce qui change de taille sur place : theme/motion.ts). */
const CLOSE_GAP_MS = duration.standard;

/** Une proposition fictive, jamais montrée : elle donne aux cartes invisibles de l'attente la hauteur d'une vraie
 * carte (nom sur deux lignes, boutique et prix, « Voir chez … »). Aucune image, aucun lien ouvert. */
const GHOST_PIECE: Piece = {
  id: "words-outcome-ghost",
  // Le nom d'une carte réserve toujours deux lignes (minHeight 40) : un signe suffit.
  name: "·",
  reference: null,
  material: null,
  // Vide : aucune image n'est chargée (lib/piece-image.ts écarte les adresses vides).
  imageUrl: "",
  imageHdUrl: null,
  edgeColor: null,
  priceFrom: 100,
  currency: "EUR",
  merchantName: "Boutique",
  merchantUrl: "https://boutique.invalid/attente",
  affiliateUrl: "https://boutique.invalid/attente",
  real: true,
  feedbackReason: null,
};
const GHOSTS: IndexedPiece[] = [0, 1, 2, 3].map((index) => ({ piece: { ...GHOST_PIECE, id: `${GHOST_PIECE.id}-${index}` }, index }));

export function WordsOutcome({
  outcome,
  words,
  pieces,
  onSelect,
  placements,
  cheapestIndex = null,
  onReframe,
  foundByAi = false,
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
  /** Lot 7B : l'IA a resserré la recherche sur la pièce écrite (lib/words-outcome.ts, pieceFoundByAiShown). */
  foundByAi?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = outcome !== null && outcome !== "matched";
  const quoted = words.trim();
  const announced = useRef<Outcome | null>(null);
  // La place réservée : la hauteur mesurée pendant l'attente, tenue à l'arrivée, puis refermée d'un seul mouvement.
  const held = useRef(new Animated.Value(0)).current;
  const pendingHeight = useRef(0);
  const wasPending = useRef(false);
  useEffect(() => {
    if (outcome === "unmatched-pending") {
      wasPending.current = true;
      return;
    }
    if (!wasPending.current) return;
    wasPending.current = false;
    held.stopAnimation();
    held.setValue(pendingHeight.current);
    // Un seul mouvement : de la place tenue jusqu'à la hauteur de l'issue (minHeight 0 : l'issue elle-même). « Réduire
    // les animations » : le réglage commun, lu à cet instant (suivi en direct, lib/use-reduce-motion.ts).
    Animated.timing(held, { toValue: 0, duration: reduceMotionNow() ? 0 : CLOSE_GAP_MS, easing: easing.standard, useNativeDriver: false }).start();
  }, [outcome, held]);
  // VoiceOver ne lit pas les zones annoncées : la ligne honnête, puis l'issue des boutiques, dites une fois chacune.
  useEffect(() => {
    if (!shown || announced.current === outcome || Platform.OS !== "ios") return;
    const first = announced.current === null;
    announced.current = outcome;
    const sentence =
      outcome === "ignored"
        ? t.result.wordsIgnored(quoted)
        : outcome === "unmatched-found"
          ? t.result.wordsFoundTitle(quoted)
          : outcome === "unmatched-empty"
            ? t.result.wordsShopsEmpty(quoted)
            : first
              ? t.result.wordsUnmatched(quoted)
              : null;
    if (sentence) AccessibilityInfo.announceForAccessibilityWithOptions(sentence, { queue: true });
  }, [shown, outcome, quoted]);
  // Lot 7B : une ligne simple, lue dans l'ordre, au-dessus de tout le reste.
  const aiLine =
    foundByAi && quoted !== "" ? (
      <Text style={styles.foundByAi} testID="words-found-by-ai">
        {t.result.pieceFoundByAi(quoted)}
      </Text>
    ) : null;
  if (!shown) return aiLine ? <View style={styles.block}>{aiLine}</View> : null;
  if (outcome === "ignored") {
    return (
      <View style={styles.block} accessibilityLiveRegion="polite" testID="words-ignored">
        <Text style={styles.unmatched}>{t.result.wordsIgnored(quoted)}</Text>
      </View>
    );
  }
  const { visible, hiddenCount } = firstShown(pieces, showAll, WORDS_SHOP_SHOWN_FIRST);
  const pending = outcome === "unmatched-pending";

  return (
    <Animated.View
      style={[styles.block, { minHeight: pending ? undefined : held }]}
      accessibilityLiveRegion="polite"
      testID="words-outcome"
      onLayout={
        pending
          ? (event) => {
              // Tenue d'avance : au rendu de l'issue, la place est déjà là (aucune image où l'écart se ferme d'un coup).
              pendingHeight.current = event.nativeEvent.layout.height;
              held.setValue(pendingHeight.current);
            }
          : undefined
      }
    >
      {aiLine}
      <Text style={styles.unmatched}>{t.result.wordsUnmatched(quoted)}</Text>
      {pending ? (
        <View testID="words-outcome-pending">
          {/* La place de l'issue « trouvé », à l'identique : le titre (invisible, la phrase d'attente posée dessus), deux
              rangées de vraies cartes invisibles avec des tuiles vides par-dessus, et la place de « Voir plus ». */}
          <View>
            <View style={styles.invisible} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <SectionTitle title={t.result.wordsFoundTitle(quoted)} />
            </View>
            <View style={styles.pendingCaption}>
              <SectionNote tight>{t.result.wordsShopsPending(quoted)}</SectionNote>
            </View>
          </View>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
            <View>
              <View style={styles.invisible}>
                <ProposalGrid items={GHOSTS} onSelect={() => undefined} />
              </View>
              <View style={[StyleSheet.absoluteFill, styles.ghostRows]}>
                {[0, 1].map((row) => (
                  <View key={row} style={styles.ghostRow}>
                    <View style={styles.ghost} />
                    <View style={styles.ghost} />
                  </View>
                ))}
              </View>
            </View>
            <View style={[styles.moreGhost, styles.invisible]} />
          </View>
        </View>
      ) : null}
      {outcome === "unmatched-found" && visible.length > 0 ? (
        <>
          <SectionTitle title={t.result.wordsFoundTitle(quoted)} />
          <ProposalGrid items={visible} onSelect={onSelect} placements={placements} cheapestIndex={cheapestIndex} />
          {hiddenCount > 0 ? <ShowMore count={hiddenCount} onPress={() => setShowAll(true)} /> : null}
        </>
      ) : null}
      {outcome === "unmatched-empty" ? <Text style={styles.caption}>{t.result.wordsShopsEmpty(quoted)}</Text> : null}
      {onReframe ? (
        <Button variant="tertiary" label={t.result.reframe} onPress={onReframe} style={styles.reframe} />
      ) : null}
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  block: { marginBottom: space.md },
  unmatched: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  foundByAi: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginBottom: space.xs },
  caption: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.xs },
  invisible: { opacity: 0 },
  // La phrase d'attente, posée sur la place du titre (même hauteur que « Trouvé avec vos mots : … »).
  pendingCaption: { position: "absolute", left: 0, right: 0, top: space.section + space.sm },
  // Les photos à venir, sur les deux rangées de cartes invisibles (la même grille).
  ghostRows: { rowGap: PIECE_GRID.rowGap },
  ghostRow: { flex: 1, flexDirection: "row", columnGap: space.md, alignItems: "flex-start" },
  ghost: { flex: 1, aspectRatio: 4 / 5, borderRadius: radius.tile, borderCurve: "continuous", backgroundColor: color.plinthe },
  // La place de « Voir plus » pendant l'attente : la hauteur du bouton commun.
  moreGhost: { minHeight: size.touchTarget, marginTop: space.md },
  // Le texte seul s'aligne sur le texte voisin (sa marge de 8 pt rentrée dans la colonne).
  reframe: { alignSelf: "flex-start", marginLeft: -space.sm },
}));
