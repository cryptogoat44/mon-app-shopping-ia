import { useState } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import type { SearchVerdict } from "@monapp/shared-types";
import type { Piece } from "@/api/types";
import { getActiveLocale, t } from "@/i18n";
import { FadeSwap } from "@/components/fade-swap";
import { VerdictLine, verdictLineShown } from "@/components/verdict-line";
import { formatPrice, formatReadAt } from "@/lib/format";
import { shownPrice, shownStock } from "@/lib/shop-offer";
import { INFO_FADE_MS, infoLineContent, infoLineFadeKey, keepTallest, reservedInfoHeight, tallestAtScale, type TallestSeen } from "@/lib/shops-wave";
import { contentWidth, oneLineWidth } from "@/lib/text-fit";
import { useDayStart } from "@/lib/use-clock";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { fadeMs } from "@/lib/waiting-timeline";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : les faits de la pièce, entre son prix et « Voir chez … » : trois lignes de 13 au plus, sans pastille. La
// première, à l'encre, dit ce que Spotto sait de la pièce ; les autres, en gris.
// 1. « ✓ Pièce identifiée d'après les titres de 3 boutiques », ou « Pas de pièce exacte trouvée… » ;
// 2. « De 99 € à 149 € au moment de la recherche » (rouverte un autre jour : « … , prix vus le 12 décembre ») ;
// 3. la place de la pièce et son offre : « Autre proposition, boutique connue, en stock, le moins cher ».
// Sans verdict : l'offre à l'encre, puis les prix trouvés, ou « D'autres boutiques arrivent… ».
// Boutiques attendues : la place de trois lignes est gardée dès le départ, puis toute la visite ; rien ne descend sous le
// doigt quand elles arrivent (lib/shops-wave.ts). Les mentions sont expliquées dans « À propos de ces résultats ».

/** La place gardée quand des boutiques sont attendues. */
export const FACT_LINES_MAX = 3;

interface FactInput {
  piece: Piece;
  /** « Le moins cher » de toutes les propositions (sauf quand `rank` le dit déjà). */
  cheapest: boolean;
  verdict: SearchVerdict | undefined;
  /** « 4 offres, à partir de … », sans verdict. */
  summary: string | null;
  shopsAwaited: boolean;
  /** La place de la pièce : « Meilleure proposition », « Correspond à vos mots », « Autre proposition »… */
  rank: string;
  /** La proposition montrée d'office : sa place n'est écrite que si toute la ligne tient. */
  best: boolean;
  /** Ce qui manque à la pièce pour le filtre choisi (elle reste là, estompée). */
  outside: string | null;
  /** « 12 décembre » : une recherche rouverte un autre jour. */
  seenOn: string | null;
}

interface Fact {
  key: "verdict" | "prices" | "offer" | "summary" | "awaited" | "seen";
  text: string;
  /** Lu par VoiceOver à la place du texte (d'où cela vient, et quand). */
  spoken?: string;
  /** Déjà dit par la phrase du verdict. */
  silent?: boolean;
}

const lower = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1);
const sentence = (parts: readonly string[]) => parts.map((part, index) => (index === 0 ? part : lower(part))).join(", ");

/** L'offre de cette pièce, dans l'ordre : ce que le filtre lui reproche, sa place, la boutique, le stock, le prix. */
function offerFact({ piece, cheapest, rank, best, outside }: FactInput, today: Date, room: number, fontScale: number): Fact | null {
  const stock = shownStock(piece);
  const price = shownPrice(piece);
  const readAt = piece.shopOffer ? formatReadAt(piece.shopOffer.readAt, getActiveLocale(), today) : null;
  const parts: { text: string; source?: string | null }[] = [];
  if (piece.offerMark) parts.push({ text: t.result.offerMark[piece.offerMark] });
  if (stock) parts.push({ text: stock.inStock ? t.result.stock.inStock : t.result.stock.soldOut, source: stock.read ? [t.result.shopPrice.stockSource, readAt].filter(Boolean).join(", ") : t.result.stock.source });
  if (price?.read && piece.shopOffer) parts.push({ text: t.result.shopPrice.label, source: readAt });
  if (cheapest) parts.push({ text: t.result.cheapestBadge });
  if (outside && !parts.some((part) => part.text === outside)) parts.unshift({ text: outside });
  const texts = parts.map((part) => part.text);
  // La meilleure proposition : VoiceOver le dit avec le nom ; à l'écran, seulement si la ligne tient.
  const shown = best && (parts.length === 0 || oneLineWidth(sentence([rank, ...texts]), font.caption, fontScale) > room) ? texts : [rank, ...texts];
  if (shown.length === 0) return null;
  return { key: "offer", text: sentence(shown), spoken: parts.length > 0 ? parts.map((part) => [part.text, part.source].filter(Boolean).join(", ")).join(". ") : undefined };
}

/** Les lignes, dans l'ordre. */
export function resultFacts(input: FactInput, today: Date, room: number, fontScale: number): Fact[] {
  const { verdict, summary, shopsAwaited, seenOn } = input;
  const texts = t.result.verdict.short;
  const offer = offerFact(input, today, room, fontScale);
  const content = infoLineContent({ awaited: shopsAwaited, verdict: verdictLineShown(verdict), summary });
  const facts: Fact[] = [];
  let dated = seenOn === null;
  if (content === "verdict" && verdict) {
    facts.push({ key: "verdict", text: "" });
    const range = verdict.priceRange;
    if (range) {
      const price = (value: number) => formatPrice(value, range.currency, getActiveLocale());
      const prices = range.min === range.max ? texts.onePrice(price(range.min)) : texts.range(price(range.min), price(range.max));
      facts.push(seenOn ? { key: "prices", text: texts.seenOn(prices, seenOn) } : { key: "prices", text: texts.atSearch(prices), silent: true });
      dated = true;
    }
  }
  if (offer) facts.push(offer);
  if (content === "awaited") facts.push({ key: "awaited", text: t.result.shopsPending });
  if (content === "summary" && summary) facts.push({ key: "summary", text: summary });
  if (!dated && seenOn) facts.push({ key: "seen", text: t.result.pricesSeenOn(seenOn) });
  return facts;
}

/** Les faits de cette pièce sur cet écran. */
export function useResultFacts(input: FactInput | null): Fact[] {
  const { width, fontScale } = useWindowDimensions();
  const today = new Date(useDayStart());
  return input ? resultFacts(input, today, contentWidth(width), fontScale) : [];
}

export function ResultFacts({ facts, verdict, shopsAwaited, reserved }: { facts: Fact[]; verdict: SearchVerdict | undefined; shopsAwaited: boolean; /** Des boutiques ont été attendues pendant cette visite. */ reserved: boolean }) {
  const { fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  // Point 62 : la plus grande hauteur vue vaut pour UNE taille du texte.
  const [seen, setSeen] = useState<TallestSeen>({ scale: fontScale, height: 0 });
  const least = Math.max(reservedInfoHeight(fontScale, tallestAtScale(seen, fontScale)), FACT_LINES_MAX * lineHeight.caption * Math.max(1, fontScale));
  return (
    <View style={styles.facts} accessibilityLiveRegion="polite" testID="info-line">
      <View
        style={reserved ? { minHeight: least } : null}
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height;
          setSeen((previous) => keepTallest(previous, height, fontScale));
        }}
      >
        <FadeSwap swapKey={infoLineFadeKey(shopsAwaited)} durationMs={fadeMs(INFO_FADE_MS, reduceMotion)}>
          {facts.map((fact, index) =>
            fact.key === "verdict" ? (
              <VerdictLine key={fact.key} verdict={verdict} />
            ) : (
              <Text
                key={fact.key}
                style={[styles.line, index === 0 && fact.key === "offer" ? styles.ink : null]}
                accessibilityLabel={fact.spoken ?? fact.text}
                accessibilityElementsHidden={fact.silent}
                importantForAccessibility={fact.silent ? "no" : "auto"}
                testID={TEST_IDS[fact.key]}
              >
                {fact.text}
              </Text>
            )
          )}
        </FadeSwap>
      </View>
    </View>
  );
}

const TEST_IDS: Record<Exclude<Fact["key"], "verdict">, string> = { prices: "verdict-prix", offer: "mention-offre", summary: "price-summary", awaited: "shops-awaited", seen: "prix-vus-le" };

const styles = themedStyles(() => ({
  facts: { marginTop: space.xs },
  line: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  ink: { color: color.encre },
}));
